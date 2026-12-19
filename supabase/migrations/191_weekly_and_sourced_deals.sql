-- 191: deals that repeat on days of the week (e.g. happy hour every Thursday 1pm-5pm), and deals added from
-- a published source (found by Muse) with a link to that page. Owner-posted deals always come first.
-- weekdays: 0 = Sunday ... 6 = Saturday (the same as JavaScript getDay() and Postgres extract(dow)); null = every day.
-- source: 'owner' (posted by the bar) or 'listing' (added by an admin from a published page; source_url required).

alter table public.deals
  add column if not exists weekdays smallint[],
  add column if not exists source text not null default 'owner' check (source in ('owner','listing')),
  add column if not exists source_url text,
  add column if not exists source_label text;
alter table public.deals drop constraint if exists deals_weekdays_ok;
alter table public.deals add constraint deals_weekdays_ok check (weekdays is null or (cardinality(weekdays) between 1 and 7 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]));
alter table public.deals drop constraint if exists deals_listing_has_source;
alter table public.deals add constraint deals_listing_has_source check (source = 'owner' or (source_url ~ '^https?://' and not regulars_only));

-- Is the deal on that day?
create or replace function public._deal_on(d public.deals, p_day date) returns boolean
language sql immutable set search_path to '' as $$
  select p_day between d.from_date and d.to_date and (d.weekdays is null or extract(dow from p_day)::smallint = any(d.weekdays))
$$;

-- "every Thu" style text for notifications
create or replace function public._deal_days_txt(p_days smallint[]) returns text
language sql immutable set search_path to '' as $$
  select case when p_days is null or cardinality(p_days) = 7 then '' else 'every ' ||
    (select string_agg((array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])[x + 1], ', ' order by (x + 6) % 7) from unnest(p_days) x) end
$$;

drop function if exists public.post_deal(text,text,text,date,date,text,text,boolean);
create or replace function public.post_deal(p_venue text, p_title text, p_details text, p_from date, p_to date, p_start text, p_end text,
                                            p_regulars boolean default false, p_weekdays smallint[] default null)
 returns uuid language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); did uuid; t text := btrim(coalesce(p_title, '')); today date := (now() at time zone 'Asia/Nicosia')::date;
        vname text; told boolean; days smallint[]; span int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  if length(t) < 3 or length(t) > 80 then raise exception 'bad_title'; end if;
  select case when count(*) in (0, 7) then null else array_agg(distinct x order by x) end into days from unnest(coalesce(p_weekdays, '{}'::smallint[])) x where x between 0 and 6;
  span := case when days is null then 30 else 366 end; -- a weekly deal can run for up to a year
  if p_from is null or p_to is null or p_from < today or p_to < p_from or p_to > p_from + span or p_from > today + 60 then raise exception 'bad_dates'; end if;
  if days is not null and not exists (select 1 from generate_series(p_from, least(p_to, p_from + 6), interval '1 day') g where extract(dow from g)::smallint = any(days)) then raise exception 'no_days'; end if;
  if (p_start is null) <> (p_end is null) then raise exception 'bad_times'; end if;
  if p_start is not null and (p_start !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_end !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_start = p_end) then raise exception 'bad_times'; end if;
  if (select count(*) from public.deals where venue_id = p_venue and to_date >= today and source = 'owner') >= public._deal_limit(p_venue) then raise exception 'too_many'; end if;
  insert into public.deals (venue_id, title, details, from_date, to_date, start_time, end_time, created_by, regulars_only, weekdays, source)
  values (p_venue, t, left(btrim(coalesce(p_details, '')), 300), p_from, p_to, p_start, p_end, uid, coalesce(p_regulars, false), days, 'owner') returning id into did;
  select name into vname from public.venues where id = p_venue;
  if coalesce(p_regulars, false) then
    insert into public.notifications (user_id, body, kind, venue_id, deal_id)
    select distinct r.user_id, left('👑 A perk for Regulars at ' || vname || ': ' || t || '. Open the bar’s page to get your code.', 400), 'regular_perk', p_venue, did
    from (select user_id from public._regulars_now(p_venue)) r
    where r.user_id <> uid or public._test_venue(p_venue);
    return did;
  end if;
  told := not public._test_venue(p_venue) and exists (select 1 from public.notifications where kind = 'new_deal' and venue_id = p_venue and created_at > now() - interval '24 hours');
  if not told then
    insert into public.notifications (user_id, body, kind, venue_id, deal_id)
    select f.user_id, left(vname || ': ' || t || case when days is not null then ' (' || public._deal_days_txt(days) || ')'
                                                     when p_from = today then ' (today)' else ' (from ' || to_char(p_from, 'FMDy FMDD FMMon') || ')' end, 400), 'new_deal', p_venue, did
    from public.follows f where f.kind = 'venue' and f.target_id = p_venue and (f.user_id <> uid or public._test_venue(p_venue));
  end if;
  return did;
end $function$;
grant execute on function public.post_deal(text,text,text,date,date,text,text,boolean,smallint[]) to authenticated;

-- One-time codes: a weekly deal gives each person a fresh code each day it is on, once the last one was used on an earlier day.
create or replace function public.claim_perk(p_deal uuid)
 returns text language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); d public.deals; c text; old record; today date := (now() at time zone 'Asia/Nicosia')::date; i int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into d from public.deals where id = p_deal;
  if not found or d.to_date < today then raise exception 'no_perk'; end if;
  if d.source <> 'owner' then raise exception 'no_perk'; end if; -- deals from a published page have no codes
  if d.from_date > today then raise exception 'not_started'; end if;
  if not public._deal_on(d, today) then raise exception 'not_today'; end if;
  if d.regulars_only and not public._is_regular(d.venue_id, uid) then raise exception 'not_regular'; end if;
  select code, redeemed_at into old from public.perk_codes where deal_id = p_deal and user_id = uid;
  if found and not (d.weekdays is not null and old.redeemed_at is not null and (old.redeemed_at at time zone 'Asia/Nicosia')::date < today) then return old.code; end if;
  loop
    c := '';
    for i in 1..6 loop c := c || substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1); end loop;
    begin
      insert into public.perk_codes (deal_id, user_id, code) values (p_deal, uid, c)
        on conflict (deal_id, user_id) do update set code = excluded.code, created_at = now(), redeemed_at = null;
      return c;
    exception when unique_violation then null; -- that code is taken for this deal: try another
    end;
  end loop;
end $function$;

-- Staff check a code: a weekly deal's code only works on one of its days
create or replace function public.redeem_perk(p_venue text, p_code text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare pc record; dd public.deals; cd text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  select x.deal_id, x.user_id, x.redeemed_at, d.title, d.to_date, d.regulars_only, coalesce(p.username, 'A Cyprus Nights member') nm into pc
    from public.perk_codes x join public.deals d on d.id = x.deal_id left join public.profiles p on p.id = x.user_id
   where d.venue_id = p_venue and x.code = cd order by d.to_date desc limit 1;
  if not found then raise exception 'unknown_code'; end if;
  if pc.redeemed_at is not null then
    return jsonb_build_object('ok', false, 'used', pc.redeemed_at, 'title', pc.title, 'name', pc.nm);
  end if;
  if pc.to_date < today then raise exception 'perk_ended'; end if;
  select * into dd from public.deals where id = pc.deal_id;
  if not public._deal_on(dd, today) then raise exception 'not_today'; end if;
  update public.perk_codes set redeemed_at = now() where deal_id = pc.deal_id and user_id = pc.user_id;
  insert into public.notifications (user_id, kind, body, venue_id, deal_id)
  select pc.user_id, 'perk_used', case when pc.regulars_only then '👑 Your Regulars perk "' else '🍹 Your deal "' end || pc.title || '" at ' || v.name || ' has been used. Enjoy!', p_venue, pc.deal_id from public.venues v where v.id = p_venue;
  return jsonb_build_object('ok', true, 'title', pc.title, 'name', pc.nm);
end $function$;

-- Regulars perks list also carries the days
create or replace function public.bar_perks(p_venue text)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); own boolean := public.can_manage_venue(p_venue); reg boolean := public._is_regular(p_venue, uid);
        today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  return jsonb_build_object(
    'regular', reg, 'owner', own,
    'name', case when reg then public._pub_name(uid) end,
    'ongoing', coalesce((select jsonb_agg(jsonb_build_object('id', rp.id, 'title', rp.title, 'details', rp.details) order by rp.created_at) from public.regular_perks rp where rp.venue_id = p_venue), '[]'),
    'count', (select count(*) from public.deals d where d.venue_id = p_venue and d.regulars_only and d.to_date >= today),
    'deals', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'details', d.details, 'from', d.from_date, 'to', d.to_date, 'start', d.start_time, 'end', d.end_time, 'weekdays', d.weekdays,
        'code', pc.code, 'used', pc.redeemed_at,
        'claimed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id) end,
        'redeemed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id and x.redeemed_at is not null) end) order by d.from_date)
      from public.deals d left join public.perk_codes pc on pc.deal_id = d.id and pc.user_id = uid
      where d.venue_id = p_venue and d.regulars_only and d.to_date >= today), '[]'),
    'open', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'code', pc.code, 'used', pc.redeemed_at,
        'claimed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id) end,
        'redeemed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id and x.redeemed_at is not null) end))
      from public.deals d left join public.perk_codes pc on pc.deal_id = d.id and pc.user_id = uid
      where d.venue_id = p_venue and not d.regulars_only and d.source = 'owner' and d.to_date >= today), '[]'));
end $function$;

-- Ending a deal from a published page tells nobody (nobody was told it started)
create or replace function public.end_deal(p_id uuid)
 returns boolean language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); d public.deals; vname text; today date := (now() at time zone 'Asia/Nicosia')::date; test boolean;
begin
  select * into d from public.deals where id = p_id;
  if not found then return false; end if;
  if not public.can_manage_venue(d.venue_id) then raise exception 'not_owner'; end if;
  delete from public.deals where id = p_id;
  if d.source = 'listing' then
    -- remember it was taken down, so a later import doesn't add it back
    insert into public.deal_source_blocks (venue_id, source_url, title, by_user) values (d.venue_id, d.source_url, lower(btrim(d.title)), uid) on conflict do nothing;
    return true;
  end if;
  if d.to_date >= today then
    select name into vname from public.venues where id = d.venue_id;
    test := public._test_venue(d.venue_id);
    insert into public.notifications (user_id, body, kind, venue_id)
    select f.user_id, left(vname || ': the deal “' || d.title || '” ' ||
             case when d.from_date > today then 'has been cancelled and won’t go ahead.' else 'has ended early and isn’t on any more.' end, 400),
           'deal_ended', d.venue_id
    from public.follows f where f.kind = 'venue' and f.target_id = d.venue_id and (f.user_id <> uid or test);
  end if;
  return true;
end $function$;

create table if not exists public.deal_source_blocks (
  venue_id text not null, source_url text not null, title text not null, by_user uuid, at timestamptz not null default now(),
  primary key (venue_id, source_url, title));
alter table public.deal_source_blocks enable row level security; -- no policies: only security-definer functions use it

-- Admin (or the Muse import): add or update a deal found on a published page. Needs the page's link.
-- Same bar + same link + same title updates the deal in place. A deal the owner or an admin took down is not added back.
create or replace function public.admin_add_listing_deal(p_venue text, p_title text, p_details text, p_weekdays smallint[], p_start text, p_end text,
                                                         p_source_url text, p_source_label text, p_from date default null, p_to date default null)
 returns uuid language plpgsql security definer set search_path to '' as $function$
declare today date := (now() at time zone 'Asia/Nicosia')::date; t text := btrim(coalesce(p_title, '')); did uuid; days smallint[];
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if not exists (select 1 from public.venues where id = p_venue) then raise exception 'unknown_venue'; end if;
  if length(t) < 3 or length(t) > 80 then raise exception 'bad_title'; end if;
  if coalesce(p_source_url, '') !~ '^https?://' then raise exception 'source_required'; end if;
  if (p_start is null) <> (p_end is null) or (p_start is not null and (p_start !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_end !~ '^([01]\d|2[0-3]):[0-5]\d$')) then raise exception 'bad_times'; end if;
  if exists (select 1 from public.deal_source_blocks b where b.venue_id = p_venue and b.source_url = p_source_url and b.title = lower(t)) then return null; end if;
  select case when count(*) in (0, 7) then null else array_agg(distinct x order by x) end into days from unnest(coalesce(p_weekdays, '{}'::smallint[])) x where x between 0 and 6;
  select id into did from public.deals where venue_id = p_venue and source = 'listing' and source_url = p_source_url and lower(btrim(title)) = lower(t);
  if did is not null then
    update public.deals set details = left(btrim(coalesce(p_details, '')), 300), weekdays = days, start_time = p_start, end_time = p_end,
      from_date = coalesce(p_from, from_date), to_date = coalesce(p_to, greatest(to_date, today + 90)), source_label = p_source_label where id = did;
    return did;
  end if;
  insert into public.deals (venue_id, title, details, from_date, to_date, start_time, end_time, created_by, regulars_only, weekdays, source, source_url, source_label)
  values (p_venue, t, left(btrim(coalesce(p_details, '')), 300), coalesce(p_from, today), coalesce(p_to, coalesce(p_from, today) + 90), p_start, p_end,
          (select auth.uid()), false, days, 'listing', p_source_url, nullif(btrim(coalesce(p_source_label, '')), ''))
  returning id into did;
  return did;
end $function$;
revoke execute on function public.admin_add_listing_deal(text,text,text,smallint[],text,text,text,text,date,date) from public, anon;
grant execute on function public.admin_add_listing_deal(text,text,text,smallint[],text,text,text,text,date,date) to authenticated;
