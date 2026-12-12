-- 102: Remember which bars banned accounts voted for, checked in at and reviewed.
-- Kept after "reset" (the account did cheat); removed after "restore" (the ban was a mistake).
create table if not exists public.ban_ties (
  user_id uuid not null references auth.users(id) on delete cascade,
  venue_id text not null,
  votes int not null default 0,
  checkins int not null default 0,
  reviews int not null default 0,
  last_vote date,
  banned_at timestamptz not null default now(),
  reason text,
  primary key (user_id, venue_id)
);
alter table public.ban_ties enable row level security;
revoke all on public.ban_ties from public, anon, authenticated;

create or replace function public._ban_ties_record(p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare rec record; n int;
begin
  delete from public.ban_ties where user_id = p_user;
  insert into public.ban_ties (user_id, venue_id, votes, checkins, reviews, last_vote, reason)
  select p_user, v, sum(vo)::int, sum(ci)::int, sum(rv)::int, max(lv), left(p_reason, 300) from (
    select venue_id v, 1 vo, 0 ci, 0 rv, month lv from public.bom_votes where user_id = p_user
    union all select venue_id, 0, 1, 0, null from public.visits where user_id = p_user
    union all select r.venue_id, 0, 0, 1, null from public.reviews r join public.review_authors a on a.review_id = r.id
      where a.user_id = p_user and r.venue_id is not null
  ) x where v is not null group by v;
  -- Tell admins when a bar reaches 3, 5 or 10 banned accounts that voted for it.
  for rec in select t.venue_id, coalesce(ve.name, t.venue_id) nm from public.ban_ties t left join public.venues ve on ve.id = t.venue_id
           where t.user_id = p_user and t.votes > 0 loop
    select count(*) into n from public.ban_ties where venue_id = rec.venue_id and votes > 0;
    if n in (3, 5, 10) or (n > 10 and n % 10 = 0) then
      insert into public.notifications (user_id, kind, body)
      select a.user_id, 'safety_flag', '🔎 ' || n || ' banned accounts voted for ' || rec.nm || ' for Bar of the Month. Worth a look: see Admin → Safety → Bars linked to banned accounts.'
      from public.admins a;
    end if;
  end loop;
end $$;
revoke all on function public._ban_ties_record(uuid, text) from public, anon, authenticated;

create or replace function public.admin_ban_ties() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(x order by x.voters desc, x.accounts desc) from (
    select t.venue_id id, coalesce(v.name, t.venue_id) name, v.district,
      count(*) accounts, count(*) filter (where t.votes > 0) voters,
      sum(t.votes)::int votes, sum(t.checkins)::int checkins, sum(t.reviews)::int reviews,
      max(t.banned_at) last_ban,
      jsonb_agg(jsonb_build_object('name', coalesce(p.username, 'member'), 'uid', t.user_id, 'votes', t.votes,
        'checkins', t.checkins, 'reviews', t.reviews, 'reason', t.reason, 'at', t.banned_at,
        'still_banned', exists (select 1 from public.account_holds h where h.kind = 'member' and h.target = t.user_id::text and h.status = 'banned'))
        order by t.banned_at desc) people
    from public.ban_ties t left join public.venues v on v.id = t.venue_id left join public.profiles p on p.id = t.user_id
    group by t.venue_id, v.name, v.district
  ) x), '[]');
end $$;
revoke all on function public.admin_ban_ties() from public, anon;
grant execute on function public.admin_ban_ties() to authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.admin_ban_member(uuid,text,text)'::regprocedure);
  f := replace(f, $a$    res := public._vault_out(p_user);$a$, $a$    perform public._ban_ties_record(p_user, p_reason);
    res := public._vault_out(p_user);$a$);
  f := replace(f, $a$    res := jsonb_build_object('rows', public._vault_in(p_user));$a$, $a$    delete from public.ban_ties where user_id = p_user;
    res := jsonb_build_object('rows', public._vault_in(p_user));$a$);
  if position('_ban_ties_record' in f) = 0 or position('delete from public.ban_ties' in f) = 0 then raise exception 'admin_ban_member edit did not apply'; end if;
  execute f;
end $mig$;
