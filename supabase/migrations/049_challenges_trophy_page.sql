-- 049: Bar-funded challenges and the public trophy page.
--
-- Challenges: a bar's verified owner sets one up ("Visit us on 3 different nights before 31 Dec: +20 points"), paying
-- for it from the bar's business points. The full cost (reward x places) is set aside while the challenge runs, so the
-- shop can't spend it; each finisher's reward is then taken from the bar and given to the visitor. Places nobody used are
-- freed automatically when the challenge ends. Limits: 2-10 nights, 5-100 points, 1-500 places, up to 60 days, 3 running.
-- The owner's own visits never count (except on test profiles).
--
-- Trophy page: public_profile(username) shows a member's level, frame, badges, achievements, collectibles and how many bars
-- they're a regular at this month (a number, never which bars). People who hid themselves from the leaderboard stay hidden.

create table if not exists public.biz_challenges (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null references public.venues(id) on delete cascade,
  nights smallint not null check (nights between 2 and 10),
  reward smallint not null check (reward between 5 and 100),
  places smallint not null check (places between 1 and 500),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '61 days')
);
create index if not exists biz_challenges_venue on public.biz_challenges (venue_id, ends_at);
alter table public.biz_challenges enable row level security;
drop policy if exists "challenges public read" on public.biz_challenges;
create policy "challenges public read" on public.biz_challenges for select to anon, authenticated using (true);

create table if not exists public.challenge_done (
  challenge_id uuid not null references public.biz_challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
alter table public.challenge_done enable row level security;
drop policy if exists "challenge done own read" on public.challenge_done;
create policy "challenge done own read" on public.challenge_done for select to authenticated using (user_id = (select auth.uid()));

-- Points a bar has set aside for places still open in running challenges.
create or replace function public._biz_reserved(p_kind text, p_target text) returns int
language sql stable security definer set search_path = '' as $$
  select case when p_kind <> 'venue' then 0 else coalesce((
    select sum(c.reward * greatest(c.places - (select count(*) from public.challenge_done d where d.challenge_id = c.id), 0))
      from public.biz_challenges c where c.venue_id = p_target and c.ended_at is null and c.ends_at > now()), 0)::int end;
$$;

-- The shop can only spend points that aren't set aside for challenges.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.biz_buy(text,text,text)'::regprocedure);
  f := replace(f, $a$bal := public._biz_balance(p_kind, p_target);$a$, $a$bal := public._biz_balance(p_kind, p_target) - public._biz_reserved(p_kind, p_target);$a$);
  execute f;
  if position('_biz_reserved' in pg_get_functiondef('public.biz_buy(text,text,text)'::regprocedure)) = 0 then raise exception 'biz_buy edit did not apply'; end if;
end $mig$;

create or replace function public._ch_json(c public.biz_challenges) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'venue_id', c.venue_id, 'nights', c.nights, 'reward', c.reward, 'places', c.places,
    'starts_at', c.starts_at, 'ends_at', c.ends_at, 'ended_at', c.ended_at,
    'active', c.ended_at is null and c.ends_at > now(),
    'done', (select count(*) from public.challenge_done d where d.challenge_id = c.id),
    'my_nights', case when (select auth.uid()) is null then null else (select count(distinct st.night) from public.stamps st
        where st.user_id = (select auth.uid()) and st.venue_id = c.venue_id
          and st.created_at >= c.starts_at and st.created_at < coalesce(c.ended_at, c.ends_at)) end,
    'me_done', exists (select 1 from public.challenge_done d where d.challenge_id = c.id and d.user_id = (select auth.uid())));
$$;

-- Public list of a bar's challenges (running ones, and for the owner also the last few finished ones).
create or replace function public.bar_challenges(p_venue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'running', coalesce((select jsonb_agg(public._ch_json(c) order by c.ends_at) from public.biz_challenges c
                          where c.venue_id = p_venue and c.ended_at is null and c.ends_at > now()), '[]'),
    'past', case when public._biz_owner_ok('venue', p_venue) then coalesce((select jsonb_agg(public._ch_json(c) order by c.created_at desc)
                 from (select * from public.biz_challenges c where c.venue_id = p_venue and (c.ended_at is not null or c.ends_at <= now())
                       order by c.created_at desc limit 5) c), '[]') else '[]'::jsonb end,
    'reserved', case when public._biz_owner_ok('venue', p_venue) then public._biz_reserved('venue', p_venue) end,
    'available', case when public._biz_owner_ok('venue', p_venue) then public._biz_balance('venue', p_venue) - public._biz_reserved('venue', p_venue) end);
$$;

create or replace function public.create_challenge(p_venue text, p_nights int, p_reward int, p_places int, p_days int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.biz_challenges; avail int;
begin
  if not public._biz_owner_ok('venue', p_venue) then raise exception 'not_owner'; end if;
  if p_nights not between 2 and 10 or p_reward not between 5 and 100 or p_places not between 1 and 500 or p_days not between 1 and 60 then
    raise exception 'bad_values'; end if;
  perform pg_advisory_xact_lock(hashtext('biz:venue:' || p_venue));
  if (select count(*) from public.biz_challenges where venue_id = p_venue and ended_at is null and ends_at > now()) >= 3 then
    raise exception 'too_many_running'; end if;
  avail := public._biz_balance('venue', p_venue) - public._biz_reserved('venue', p_venue);
  if avail < p_reward * p_places then raise exception 'not_enough_points'; end if;
  insert into public.biz_challenges (venue_id, nights, reward, places, ends_at)
  values (p_venue, p_nights, p_reward, p_places, now() + make_interval(days => p_days)) returning * into c;
  return public._ch_json(c);
end $$;

create or replace function public.end_challenge(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select venue_id into v from public.biz_challenges where id = p_id;
  if v is null or not public._biz_owner_ok('venue', v) then raise exception 'not_owner'; end if;
  update public.biz_challenges set ended_at = now() where id = p_id and ended_at is null and ends_at > now();
  return found;
end $$;

-- A verified visit (stamp) counts towards the bar's running challenges.
create or replace function public._challenge_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.biz_challenges; n int; nm text; owner uuid; test boolean;
begin
  select claimed_by, test_only, name into owner, test, nm from public.venues where id = new.venue_id;
  if owner = new.user_id and not coalesce(test, false) then return null; end if;
  for c in select * from public.biz_challenges where venue_id = new.venue_id and ended_at is null and ends_at > now() and starts_at <= now() loop
    perform pg_advisory_xact_lock(hashtext('ch:' || c.id));
    if exists (select 1 from public.challenge_done where challenge_id = c.id and user_id = new.user_id) then continue; end if;
    if (select count(*) from public.challenge_done where challenge_id = c.id) >= c.places then continue; end if;
    select count(distinct night) into n from public.stamps
     where user_id = new.user_id and venue_id = c.venue_id and created_at >= c.starts_at;
    if n < c.nights then continue; end if;
    insert into public.challenge_done (challenge_id, user_id) values (c.id, new.user_id);
    insert into public.biz_points (kind, target, amount, reason, ref) values ('venue', c.venue_id, -c.reward, 'spend', 'challenge:' || c.id || ':' || new.user_id);
    insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, c.reward, 'challenge', c.id::text) on conflict do nothing;
    insert into public.notifications (user_id, kind, body, venue_id) values (new.user_id, 'challenge',
      '🏁 Challenge complete at ' || coalesce(nm, 'the bar') || ': ' || c.nights || ' nights! +' || c.reward || ' points, paid for by ' || coalesce(nm, 'the bar') || '.', c.venue_id);
  end loop;
  return null;
end $$;
drop trigger if exists stamps_challenge on public.stamps;
create trigger stamps_challenge after insert on public.stamps for each row execute function public._challenge_stamp();

-- Public trophy page
create or replace function public.public_profile(p_name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with p as (select * from public.profiles where lower(username) = lower(btrim(p_name)) limit 1),
  mo as (select public._cy_month((now() at time zone 'Asia/Nicosia')::date) m)
  select case
    when not exists (select 1 from p) then jsonb_build_object('missing', true)
    when not (select on_leaderboard from p) and (select id from p) is distinct from (select auth.uid()) then jsonb_build_object('hidden', true, 'name', (select username from p))
    else jsonb_build_object(
      'name', (select username from p),
      'since', (select created_at from p),
      'earned', (select coalesce(sum(amount), 0) from public.points_ledger l, p where l.user_id = p.id and l.amount > 0),
      'frame', (select case when exists (select 1 from public.owned_items o where o.user_id = p.id and o.item = 'frame:' || p.frame) then p.frame end from p),
      'badge', (select case when exists (select 1 from public.achievements a where a.user_id = p.id and a.code = p.badge) then p.badge end from p),
      'badges', coalesce((select jsonb_agg(b) from p, unnest(p.badges) b where exists (select 1 from public.achievements a where a.user_id = p.id and a.code = b)), '[]'),
      'unlocked', coalesce((select jsonb_object_agg(a.code, a.unlocked_at) from public.achievements a, p where a.user_id = p.id), '{}'),
      'reps', (select public._achv_repeats(p.id) from p),
      'collectibles', coalesce((select jsonb_agg(c.month order by c.month desc) from public.collectibles c, p where c.user_id = p.id), '[]'),
      'regular_at', (select count(*) from (select st.venue_id from public.stamps st, p, mo where st.user_id = p.id
                       and st.night >= mo.m and st.night < (mo.m + interval '1 month')::date group by st.venue_id having count(distinct st.night) >= 3) x),
      'bars', (select count(distinct st.venue_id) from public.stamps st, p where st.user_id = p.id),
      'me', (select id from p) = (select auth.uid()))
  end;
$$;

revoke all on function public._biz_reserved(text, text) from public, anon, authenticated;
revoke all on function public._ch_json(public.biz_challenges) from public, anon, authenticated;
revoke all on function public._challenge_stamp() from public, anon, authenticated;
revoke all on function public.create_challenge(text, int, int, int, int) from public, anon;
revoke all on function public.end_challenge(uuid) from public, anon;
grant execute on function public.create_challenge(text, int, int, int, int) to authenticated;
grant execute on function public.end_challenge(uuid) to authenticated;
grant execute on function public.bar_challenges(text) to anon, authenticated;
grant execute on function public.public_profile(text) to anon, authenticated;
