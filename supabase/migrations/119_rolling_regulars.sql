-- 119: Regulars are rolling, not per calendar month.
-- You become a Regular after checking in on 3 different nights at a bar, each within 30 days of the one before,
-- and you stay one while you check in there at least once every 30 days.
create or replace function public._regular_on(p_venue text, p_uid uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  with n as (select distinct night from public.stamps where user_id = p_uid and venue_id = p_venue and night <= p_day),
  g as (select night, case when night - lag(night) over (order by night) <= 30 then 0 else 1 end brk from n),
  r as (select night, sum(brk) over (order by night) grp from g)
  select p_uid is not null and coalesce((select count(*) >= 3 and p_day - max(night) <= 30 from r where grp = (select max(grp) from r)), false)
$$;

create or replace function public._regulars_now(p_venue text) returns table(user_id uuid, nights integer, last_night date)
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'Asia/Nicosia')::date d),
  n as (select distinct st.user_id, st.night from public.stamps st, today where st.venue_id = p_venue and st.night > today.d - 400),
  g as (select user_id, night, case when night - lag(night) over (partition by user_id order by night) <= 30 then 0 else 1 end brk from n),
  r as (select user_id, night, sum(brk) over (partition by user_id order by night) grp from g),
  lastrun as (select user_id, grp, count(*)::int c, max(night) m from r group by user_id, grp)
  select l.user_id, l.c, l.m from lastrun l, today
  where l.grp = (select max(grp) from r where r.user_id = l.user_id) and l.c >= 3 and today.d - l.m <= 30
$$;
revoke all on function public._regular_on(text, uuid, date) from public, anon, authenticated;
revoke all on function public._regulars_now(text) from public, anon, authenticated;

-- Regulars during a month: anyone who earned the monthly Regular points there (kept for monthly business goals)
create or replace function public._regulars(p_venue text, p_month date) returns table(user_id uuid, nights integer)
language sql stable security definer set search_path = '' as $$
  select l.user_id, 3 from public.points_ledger l where l.reason = 'regular' and l.ref = p_venue || ':' || p_month::text
$$;

create or replace function public._is_regular(p_venue text, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._regular_on(p_venue, p_uid, (now() at time zone 'Asia/Nicosia')::date)
$$;

-- On each check-in: if you're a Regular, +10 points once a calendar month for keeping it up
create or replace function public._regular_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mo date := public._cy_month(new.night); nm text; was boolean;
begin
  if not public._regular_on(new.venue_id, new.user_id, new.night) then return null; end if;
  insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, 10, 'regular', new.venue_id || ':' || mo)
    on conflict do nothing;
  if found then
    select name into nm from public.venues where id = new.venue_id;
    was := public._regular_on(new.venue_id, new.user_id, (select max(night) from public.stamps where user_id = new.user_id and venue_id = new.venue_id and night < new.night));
    insert into public.notifications (user_id, kind, body, venue_id) values (new.user_id, 'mission',
      case when was then '👑 Still a Regular at ' || coalesce(nm, 'this bar') || '. +10 points for keeping it up this month. Check in at least once every 30 days to stay a Regular.'
           else '👑 You’re a Regular at ' || coalesce(nm, 'this bar') || '! +10 points, a Regular mark on your named reviews of it, and any Regulars’ perks. Check in at least once every 30 days to stay one.' end, new.venue_id);
    perform public._biz_award('venue', new.venue_id, public._biz_level(public._biz_total('venue', new.venue_id), 'venue'));
  end if;
  return null;
end $$;

create or replace function public.bar_regulars(p_venue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with cur as (select * from public._regulars_now(p_venue)),
  mine as (select distinct night from public.stamps where user_id = (select auth.uid()) and venue_id = p_venue),
  g as (select night, case when night - lag(night) over (order by night) <= 30 then 0 else 1 end brk from mine),
  r as (select night, sum(brk) over (order by night) grp from g),
  run as (select count(*)::int c, max(night) m from r where grp = (select max(grp) from r))
  select jsonb_build_object(
    'count', (select count(*) from cur),
    'names', coalesce((select jsonb_agg(p.username order by c.nights desc, p.username) from cur c join public.profiles p on p.id = c.user_id
                        where p.show_regular and p.username is not null), '[]'),
    'me', exists (select 1 from cur where user_id = (select auth.uid())),
    'my_nights', (select case when (now() at time zone 'Asia/Nicosia')::date - m <= 30 then c else 0 end from run),
    'my_last', (select m from run),
    'my_until', (select case when c >= 3 then m + 30 end from run));
$$;

do $mig$
declare f text; fn text; old text := $o$from (select user_id from public._regulars(p_venue, mo) union select user_id from public._regulars(p_venue, (mo - interval '1 month')::date)) r$o$;
begin
  foreach fn in array array['public.post_deal(text,text,text,date,date,text,text,boolean)', 'public.thanks_info(text)', 'public.save_regular_perk(text,uuid,text,text)', 'public.thank_regulars(text,integer,text)'] loop
    f := pg_get_functiondef(fn::regprocedure);
    if position(old in f) = 0 then raise exception 'regulars text not found in %', fn; end if;
    f := replace(f, old, $n$from (select user_id from public._regulars_now(p_venue)) r$n$);
    execute f;
  end loop;

  f := pg_get_functiondef('public.review_flair()'::regprocedure);
  old := $o$exists (
           select 1 from public._regulars(r.target_id, public._cy_month(r.visit_date)) g where g.user_id = ra.user_id)$o$;
  if position(old in f) = 0 then raise exception 'review_flair text not found'; end if;
  f := replace(f, old, $n$public._regular_on(r.target_id, ra.user_id, r.visit_date)$n$);
  execute f;

  f := pg_get_functiondef('public.public_profile(text)'::regprocedure);
  old := $o$(select count(*) from (select st.venue_id from public.stamps st, p, mo where st.user_id = p.id
                       and st.night >= mo.m and st.night < (mo.m + interval '1 month')::date group by st.venue_id having count(distinct st.night) >= 3) x)$o$;
  if position(old in f) = 0 then raise exception 'public_profile text not found'; end if;
  f := replace(f, old, $n$(select count(*) from (select distinct st.venue_id from public.stamps st, p where st.user_id = p.id
                       and st.night > (now() at time zone 'Asia/Nicosia')::date - 31) x, p where public._regular_on(x.venue_id, p.id, (now() at time zone 'Asia/Nicosia')::date))$n$);
  execute f;
end $mig$;
