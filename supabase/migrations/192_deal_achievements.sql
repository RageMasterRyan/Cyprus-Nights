-- 192: Business achievements for bars that run deals.
-- Deals are deleted when they end (and their codes with them), so every used code is copied
-- into deal_redemptions, which the achievements count. Only codes used by someone other than
-- the bar's owner count, so an owner can't farm them with their own account. Deals added by
-- Cyprus Nights from a published page have no codes, so they never count.

create table if not exists public.deal_redemptions (
  id bigint generated always as identity primary key,
  venue_id text not null,
  deal_id uuid,
  user_id uuid not null,
  regulars_only boolean not null default false,
  weekly boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists deal_redemptions_venue on public.deal_redemptions (venue_id, at);
alter table public.deal_redemptions enable row level security; -- no policies: read only through security-definer functions

create or replace function public._deal_redeemed() returns trigger language plpgsql security definer set search_path = '' as $$
declare d public.deals; owner uuid;
begin
  if new.redeemed_at is null or (tg_op = 'UPDATE' and old.redeemed_at is not null) then return new; end if;
  select * into d from public.deals where id = new.deal_id;
  if not found or d.source <> 'owner' then return new; end if;
  select claimed_by into owner from public.venues where id = d.venue_id;
  if owner is not distinct from new.user_id then return new; end if;
  insert into public.deal_redemptions (venue_id, deal_id, user_id, regulars_only, weekly, at)
  values (d.venue_id, d.id, new.user_id, coalesce(d.regulars_only, false), d.weekdays is not null, new.redeemed_at);
  perform public._biz_award('venue', d.venue_id, public._biz_level(public._biz_total('venue', d.venue_id), 'venue'));
  return new;
end $$;
drop trigger if exists perk_codes_redeemed on public.perk_codes;
create trigger perk_codes_redeemed after insert or update of redeemed_at on public.perk_codes
  for each row execute function public._deal_redeemed();

-- backfill codes already used
insert into public.deal_redemptions (venue_id, deal_id, user_id, regulars_only, weekly, at)
select d.venue_id, d.id, pc.user_id, coalesce(d.regulars_only, false), d.weekdays is not null, pc.redeemed_at
  from public.perk_codes pc join public.deals d on d.id = pc.deal_id left join public.venues v on v.id = d.venue_id
 where pc.redeemed_at is not null and d.source = 'owner' and v.claimed_by is distinct from pc.user_id
   and not exists (select 1 from public.deal_redemptions r where r.deal_id = d.id and r.user_id = pc.user_id and r.at = pc.redeemed_at);

-- counts per night / month (night = the evening it belongs to, so 1am counts for the night before)
create or replace function public._deal_biz_occ(p_kind text, p_target text) returns table(metric text, d date, n int)
language sql stable security definer set search_path = '' as $$
  with r as (select ((at at time zone 'Asia/Nicosia') - interval '6 hours')::date night from public.deal_redemptions where p_kind = 'venue' and venue_id = p_target)
  select 'deal_red_n', night, count(*)::int from r group by night
  union all select 'deal_red', date_trunc('month', night)::date, count(*)::int from r group by 2
$$;
-- lifetime counts
create or replace function public._deal_biz_life(p_kind text, p_target text) returns table(metric text, n int)
language sql stable security definer set search_path = '' as $$
  with r as (select * from public.deal_redemptions where p_kind = 'venue' and venue_id = p_target)
  select 'deal_red', (select count(*) from r)::int
  union all select 'deal_used', (select count(distinct deal_id) from r)::int
  union all select 'deal_reg', (select count(*) from r where regulars_only)::int
  union all select 'deal_weeks', coalesce((select max(w) from (select count(distinct date_trunc('week', at at time zone 'Asia/Nicosia')) w from r where weekly group by deal_id) x), 0)::int
$$;
revoke all on function public._deal_biz_occ(text, text), public._deal_biz_life(text, text), public._deal_redeemed() from public, anon, authenticated;

-- plug them into the existing counters (same text change on both, keeps the rest as it was)
do $$ begin
  execute replace(pg_get_functiondef('public._biz_occ(text,text)'::regprocedure),
    'from public._match_biz_occ(p_kind, p_target) m',
    'from public._match_biz_occ(p_kind, p_target) m union all select x.metric, x.d, x.n from public._deal_biz_occ(p_kind, p_target) x');
  execute replace(pg_get_functiondef('public._biz_life(text,text)'::regprocedure),
    'from public._match_biz_life(p_kind, p_target) m',
    'from public._match_biz_life(p_kind, p_target) m union all select x.metric, x.n from public._deal_biz_life(p_kind, p_target) x');
end $$;

-- the achievement list: keep the old list as it was and add the deal ones
alter function public._biz_achv_def() rename to _biz_achv_def_base;
create function public._biz_achv_def() returns table(kind text, code text, name text, tier text, goal integer, period text, metric text)
language sql immutable set search_path = '' as $$
  select * from public._biz_achv_def_base()
  union all values
  ('venue','vd_red1','Deal Done','bronze',1,'life','deal_red'),
  ('venue','vd_red50','Bargain Spot','silver',50,'life','deal_red'),
  ('venue','vd_red250','Deal Destination','gold',250,'life','deal_red'),
  ('venue','vd_red1000','Island Bargain','legend',1000,'life','deal_red'),
  ('venue','vd_used5','Offer Maker','bronze',5,'life','deal_used'),
  ('venue','vd_used25','Deal Factory','silver',25,'life','deal_used'),
  ('venue','vd_weeks4','Happy Hour Hero','silver',4,'life','deal_weeks'),
  ('venue','vd_weeks12','Happy Hour Institution','gold',12,'life','deal_weeks'),
  ('venue','vd_reg10','Treat Your Regulars','silver',10,'life','deal_reg'),
  ('venue','vdm_red20','Deal of the Month','bronze',20,'month','deal_red'),
  ('venue','vdm_red100','Deal Rush','silver',100,'month','deal_red'),
  ('venue','vdn_red10','Happy Hour Rush','silver',10,'night','deal_red_n')
$$;
