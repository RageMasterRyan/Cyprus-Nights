-- 051: Perks for Regulars, and friends (following other members by display name).

-- ===== Part 1: perks for Regulars =====
-- A Regulars-only deal is hidden from the public deal list and shown only to the bar's Regulars
-- (this month or last month) and its owner, through bar_perks(). Each Regular gets a one-time code
-- the owner checks in their dashboard.
alter table public.deals add column if not exists regulars_only boolean not null default false;
drop policy if exists "current deals are public" on public.deals;
create policy "current deals are public" on public.deals for select to anon, authenticated
  using (to_date >= current_date - 1 and not regulars_only);

create table if not exists public.perk_codes (
  deal_id uuid not null references public.deals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  primary key (deal_id, user_id),
  unique (deal_id, code)
);
alter table public.perk_codes enable row level security;

create or replace function public._is_regular(p_venue text, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and (
    exists (select 1 from public._regulars(p_venue, date_trunc('month', now() at time zone 'Asia/Nicosia')::date) r where r.user_id = p_uid)
    or exists (select 1 from public._regulars(p_venue, (date_trunc('month', now() at time zone 'Asia/Nicosia') - interval '1 month')::date) r where r.user_id = p_uid))
$$;
revoke all on function public._is_regular(text, uuid) from public, anon, authenticated;

drop function if exists public.post_deal(text, text, text, date, date, text, text);
create function public.post_deal(p_venue text, p_title text, p_details text, p_from date, p_to date, p_start text, p_end text, p_regulars boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); did uuid; t text := btrim(coalesce(p_title, '')); today date := (now() at time zone 'Asia/Nicosia')::date;
        vname text; told boolean; mo date := date_trunc('month', now() at time zone 'Asia/Nicosia')::date;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  if length(t) < 3 or length(t) > 80 then raise exception 'bad_title'; end if;
  if p_from is null or p_to is null or p_from < today or p_to < p_from or p_to > p_from + 30 or p_from > today + 60 then raise exception 'bad_dates'; end if;
  if (p_start is null) <> (p_end is null) then raise exception 'bad_times'; end if;
  if p_start is not null and (p_start !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_end !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_start = p_end) then raise exception 'bad_times'; end if;
  if (select count(*) from public.deals where venue_id = p_venue and to_date >= today) >= 5 then raise exception 'too_many'; end if;
  insert into public.deals (venue_id, title, details, from_date, to_date, start_time, end_time, created_by, regulars_only)
  values (p_venue, t, left(btrim(coalesce(p_details, '')), 300), p_from, p_to, p_start, p_end, uid, coalesce(p_regulars, false)) returning id into did;
  select name into vname from public.venues where id = p_venue;
  if coalesce(p_regulars, false) then
    -- Only the bar's Regulars hear about it.
    insert into public.notifications (user_id, body, kind, venue_id, deal_id)
    select distinct r.user_id, left('👑 A perk for Regulars at ' || vname || ': ' || t || '. Open the bar’s page to get your code.', 400), 'regular_perk', p_venue, did
    from (select user_id from public._regulars(p_venue, mo) union select user_id from public._regulars(p_venue, (mo - interval '1 month')::date)) r
    where r.user_id <> uid or public._test_venue(p_venue);
    return did;
  end if;
  told := not public._test_venue(p_venue) and exists (select 1 from public.notifications where kind = 'new_deal' and venue_id = p_venue and created_at > now() - interval '24 hours');
  if not told then
    insert into public.notifications (user_id, body, kind, venue_id, deal_id)
    select f.user_id, left(vname || ': ' || t || case when p_from = today then ' (today)' else ' (from ' || to_char(p_from, 'FMDy FMDD FMMon') || ')' end, 400), 'new_deal', p_venue, did
    from public.follows f where f.kind = 'venue' and f.target_id = p_venue and (f.user_id <> uid or public._test_venue(p_venue));
  end if;
  return did;
end $$;
revoke all on function public.post_deal(text, text, text, date, date, text, text, boolean) from public, anon;
grant execute on function public.post_deal(text, text, text, date, date, text, text, boolean) to authenticated;

-- What a visitor (or the owner) sees of a bar's Regulars perks.
create or replace function public.bar_perks(p_venue text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); own boolean := public.can_manage_venue(p_venue); reg boolean := public._is_regular(p_venue, uid);
        today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  return jsonb_build_object(
    'regular', reg, 'owner', own,
    'count', (select count(*) from public.deals d where d.venue_id = p_venue and d.regulars_only and d.to_date >= today),
    'deals', case when reg or own then coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'details', d.details, 'from', d.from_date, 'to', d.to_date, 'start', d.start_time, 'end', d.end_time,
        'code', pc.code, 'used', pc.redeemed_at,
        'claimed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id) end,
        'redeemed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id and x.redeemed_at is not null) end) order by d.from_date)
      from public.deals d left join public.perk_codes pc on pc.deal_id = d.id and pc.user_id = uid
      where d.venue_id = p_venue and d.regulars_only and d.to_date >= today), '[]') else '[]' end);
end $$;
revoke all on function public.bar_perks(text) from public;
grant execute on function public.bar_perks(text) to anon, authenticated;

create or replace function public.claim_perk(p_deal uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); d public.deals; c text; today date := (now() at time zone 'Asia/Nicosia')::date; i int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into d from public.deals where id = p_deal;
  if not found or not d.regulars_only or d.to_date < today then raise exception 'no_perk'; end if;
  if d.from_date > today then raise exception 'not_started'; end if;
  if not public._is_regular(d.venue_id, uid) then raise exception 'not_regular'; end if;
  select code into c from public.perk_codes where deal_id = p_deal and user_id = uid;
  if c is not null then return c; end if;
  loop
    c := '';
    for i in 1..6 loop c := c || substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1); end loop;
    begin
      insert into public.perk_codes (deal_id, user_id, code) values (p_deal, uid, c);
      return c;
    exception when unique_violation then
      if exists (select 1 from public.perk_codes where deal_id = p_deal and user_id = uid) then
        return (select code from public.perk_codes where deal_id = p_deal and user_id = uid);
      end if;
    end;
  end loop;
end $$;
revoke all on function public.claim_perk(uuid) from public, anon;
grant execute on function public.claim_perk(uuid) to authenticated;

create or replace function public.redeem_perk(p_venue text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pc record; cd text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  select x.deal_id, x.user_id, x.redeemed_at, d.title, d.to_date, coalesce(p.username, 'A Regular') nm into pc
    from public.perk_codes x join public.deals d on d.id = x.deal_id left join public.profiles p on p.id = x.user_id
   where d.venue_id = p_venue and x.code = cd order by d.to_date desc limit 1;
  if not found then raise exception 'unknown_code'; end if;
  if pc.redeemed_at is not null then
    return jsonb_build_object('ok', false, 'used', pc.redeemed_at, 'title', pc.title, 'name', pc.nm);
  end if;
  if pc.to_date < today then raise exception 'perk_ended'; end if;
  update public.perk_codes set redeemed_at = now() where deal_id = pc.deal_id and user_id = pc.user_id;
  insert into public.notifications (user_id, kind, body, venue_id, deal_id)
  select pc.user_id, 'perk_used', '👑 Your Regulars perk "' || pc.title || '" at ' || v.name || ' has been used. Enjoy!', p_venue, pc.deal_id from public.venues v where v.id = p_venue;
  return jsonb_build_object('ok', true, 'title', pc.title, 'name', pc.nm);
end $$;
revoke all on function public.redeem_perk(text, text) from public, anon;
grant execute on function public.redeem_perk(text, text) to authenticated;

-- ===== Part 2: friends =====
-- Members follow each other by display name. Only people shown on the leaderboard can be followed,
-- and nothing about where anyone went is ever shared: just achievements and points.
create table if not exists public.member_follows (
  follower uuid not null references auth.users(id) on delete cascade,
  followee uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
alter table public.member_follows enable row level security;
create index if not exists member_follows_followee on public.member_follows (followee);

create or replace function public.follow_member(p_name text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t public.profiles; me text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into t from public.profiles where lower(username) = lower(btrim(coalesce(p_name, '')));
  if not found then raise exception 'unknown_member'; end if;
  if t.id = uid then raise exception 'self'; end if;
  if p_on then
    if not t.on_leaderboard then raise exception 'hidden_member'; end if;
    select username into me from public.profiles where id = uid;
    if me is null then raise exception 'name_required'; end if;
    insert into public.member_follows (follower, followee) values (uid, t.id) on conflict do nothing;
    if found then
      insert into public.notifications (user_id, kind, body) values (t.id, 'member_follow',
        '👋 ' || me || ' is now following your achievements. You can follow them back from their trophy page.');
    end if;
  else
    delete from public.member_follows where follower = uid and followee = t.id;
  end if;
  return jsonb_build_object('following', exists (select 1 from public.member_follows where follower = uid and followee = t.id),
                            'followers', (select count(*) from public.member_follows where followee = t.id));
end $$;
revoke all on function public.follow_member(text, boolean) from public, anon;
grant execute on function public.follow_member(text, boolean) to authenticated;

create or replace function public.member_follow_state(p_name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'following', exists (select 1 from public.member_follows f where f.follower = (select auth.uid()) and f.followee = p.id),
    'follows_you', exists (select 1 from public.member_follows f where f.followee = (select auth.uid()) and f.follower = p.id),
    'followers', (select count(*) from public.member_follows f where f.followee = p.id),
    'following_count', (select count(*) from public.member_follows f join public.profiles q on q.id = f.followee where f.follower = p.id and q.on_leaderboard))
  from public.profiles p where lower(p.username) = lower(btrim(coalesce(p_name, ''))) and p.on_leaderboard
$$;
revoke all on function public.member_follow_state(text) from public;
grant execute on function public.member_follow_state(text) to anon, authenticated;

-- Friends leaderboard: you and the members you follow (only those still shown on the leaderboard).
create or replace function public.friends_board(p_period text default 'month') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); since timestamptz;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  since := case when p_period = 'all' then '-infinity'::timestamptz
                else date_trunc('month', now() at time zone 'Asia/Nicosia') at time zone 'Asia/Nicosia' end;
  return coalesce((select jsonb_agg(jsonb_build_object('name', x.username, 'frame', x.frame, 'badge', x.badge, 'points', x.pts,
                                                       'earned', x.earned, 'me', x.id = uid, 'rank', x.rk) order by x.rk, x.username)
    from (select p.id, p.username, p.frame, p.badge,
                 coalesce((select sum(l.amount) from public.points_ledger l where l.user_id = p.id and (l.amount > 0 or l.reason = 'adjust') and l.created_at >= since), 0)::int pts,
                 coalesce((select sum(l.amount) from public.points_ledger l where l.user_id = p.id and (l.amount > 0 or l.reason = 'adjust')), 0)::int earned,
                 rank() over (order by coalesce((select sum(l.amount) from public.points_ledger l where l.user_id = p.id and (l.amount > 0 or l.reason = 'adjust') and l.created_at >= since), 0) desc) rk
          from public.profiles p
          where p.id = uid or (p.on_leaderboard and p.username is not null and p.id in (select followee from public.member_follows where follower = uid))) x), '[]');
end $$;
revoke all on function public.friends_board(text) from public, anon;
grant execute on function public.friends_board(text) to authenticated;

-- People you follow hear about your achievements (in the app only, never as a phone notification).
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._award(uuid)'::regprocedure);
  f := replace(f, $a$         else '🏆 ' || array_length(names, 1) || ' achievements unlocked: ' || array_to_string(names[1:array_length(names,1)-1], ', ') || ' and ' || names[array_length(names,1)] || '. See them in your Night Out Passport.' end);$a$,
                  $a$         else '🏆 ' || array_length(names, 1) || ' achievements unlocked: ' || array_to_string(names[1:array_length(names,1)-1], ', ') || ' and ' || names[array_length(names,1)] || '. See them in your Night Out Passport.' end);
  insert into public.notifications (user_id, kind, body)
  select mf.follower, 'friend_achievement',
         '🏆 ' || p.username || ' unlocked ' || case when array_length(names, 1) = 1 then names[1]
           else array_to_string(names[1:array_length(names,1)-1], ', ') || ' and ' || names[array_length(names,1)] end || '.'
    from public.member_follows mf join public.profiles p on p.id = mf.followee
   where mf.followee = p_uid and p.on_leaderboard and p.username is not null;$a$);
  execute f;
  if position('friend_achievement' in pg_get_functiondef('public._award(uuid)'::regprocedure)) = 0 then raise exception '_award edit did not apply'; end if;

  f := pg_get_functiondef('public._queue_push()'::regprocedure);
  f := replace(f, $a$  from new_rows n
  where exists$a$, $a$  from new_rows n
  where n.kind is distinct from 'friend_achievement' and exists$a$);
  f := replace(f, $a$when n.kind in ('going_cancelled','new_deal','deal_ended','bar_of_month') and n.venue_id is not null$a$,
                  $a$when n.kind in ('going_cancelled','new_deal','deal_ended','bar_of_month','regular_perk','perk_used') and n.venue_id is not null$a$);
  execute f;
  if position('friend_achievement' in pg_get_functiondef('public._queue_push()'::regprocedure)) = 0
     or position('regular_perk' in pg_get_functiondef('public._queue_push()'::regprocedure)) = 0 then raise exception '_queue_push edit did not apply'; end if;

  f := pg_get_functiondef('public._push_title(text)'::regprocedure);
  f := replace(f, $a$when 'mission' then 'Bonus points'$a$, $a$when 'mission' then 'Bonus points'
    when 'regular_perk' then 'A perk for Regulars'
    when 'perk_used' then 'Perk used'
    when 'member_follow' then 'New follower'
    when 'account_notice' then 'About your account'$a$);
  execute f;
  if position('regular_perk' in pg_get_functiondef('public._push_title(text)'::regprocedure)) = 0 then raise exception '_push_title edit did not apply'; end if;
end $mig$;
