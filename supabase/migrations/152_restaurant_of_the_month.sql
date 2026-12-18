-- 152: Restaurant of the Month and of the Year for restaurants and cafés, voted separately from Bar of the Month (tavernas count as bars), 3 votes per district on each (17 Dec 2026).
-- Applied as migration 'restaurant_of_the_month'. Saved afterwards from the database's migration history; the text below is exactly what ran.
create or replace function public._bom_board(p_venue text) returns text language sql stable security definer set search_path to '' as $$
  select case when (select kind from public.venues where id = p_venue) in ('restaurant','cafe') then 'food' else 'bar' end $$;
revoke execute on function public._bom_board(text) from public, anon;

create or replace function public.vote_bar(p_venue text) returns integer language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); mo date := public._bom_month(); used int; dist text; bd text;
begin
  perform public._beta_check();
  if uid is null then raise exception 'sign_in_required'; end if;
  select district into dist from public.venues where id = p_venue and not test_only;
  if not found or dist is null then raise exception 'unknown_bar'; end if;
  if public.owns_venue(p_venue) then raise exception 'own_bar'; end if;
  if not exists (select 1 from public.stamps where user_id = uid and venue_id = p_venue and night >= mo and night < (mo + interval '1 month')::date) then raise exception 'not_visited'; end if;
  perform 1 from public.profiles where id = uid for update;
  bd := public._bom_board(p_venue);
  used := (select count(*) from public.bom_votes where user_id = uid and month = mo and district = dist and not boost and public._bom_board(venue_id) = bd);
  if used >= 3 then raise exception 'no_votes_left'; end if;
  insert into public.bom_votes (user_id, venue_id, month, district, weight, boost, cost)
    values (uid, p_venue, mo, dist, public._vote_weight(uid), false, 0);
  return 3 - used - 1;
end $function$;

create or replace function public.bom_standings() returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'month', public._bom_month(),
    'top', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', n, 'd', district, 'b', bd) order by bd, district, n desc, venue_id) from (
              select venue_id, district, bd, round(sum(weight), 1) n, row_number() over (partition by bd, district order by sum(weight) desc, venue_id) rn
                from (select *, public._bom_board(venue_id) bd from public.bom_votes where month = public._bom_month() and not held) q
                where not public._biz_held('venue', venue_id) group by venue_id, district, bd) x where rn <= 10), '[]'),
    'winners', coalesce((select jsonb_agg(jsonb_build_object('m', month, 'v', venue_id, 'n', votes, 'd', district, 'b', public._bom_board(venue_id)) order by month desc, district, venue_id)
              from public.bom_winners), '[]'),
    'year', extract(year from public._bom_month())::int,
    'year_top', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', n, 'd', district, 'b', bd) order by bd, district, n desc, venue_id) from (
              select venue_id, district, bd, round(sum(weight), 1) n, row_number() over (partition by bd, district order by sum(weight) desc, venue_id) rn
                from (select *, public._bom_board(venue_id) bd from public.bom_votes where extract(year from month) = extract(year from public._bom_month()) and district is not null and not held) q
                where not public._biz_held('venue', venue_id) group by venue_id, district, bd) x where rn <= 5), '[]'),
    'year_winners', coalesce((select jsonb_agg(jsonb_build_object('y', year, 'v', venue_id, 'n', votes, 'd', district, 'b', public._bom_board(venue_id)) order by year desc, district, venue_id)
              from public.boy_winners), '[]'))
$function$;

create or replace function public._crown_bar_of_month() returns integer language plpgsql security definer set search_path to '' as $function$
declare lm date := (public._bom_month() - interval '1 month')::date; r record; g record; nm text; crowned int := 0; lbl text;
begin
  if extract(day from (now() at time zone 'Asia/Nicosia')) <> 1 or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 9 then return 0; end if;
  if exists (select 1 from public.bom_winners where month = lm) then return 0; end if;
  insert into public.bom_winners (month, venue_id, votes, district)
    select lm, venue_id, n, district from (
      select venue_id, district, round(sum(weight))::int n, rank() over (partition by public._bom_board(venue_id), district order by sum(weight) desc) rk
        from public.bom_votes where month = lm and district is not null and not held and not public._biz_held('venue', venue_id) group by venue_id, district) x where rk = 1;
  for r in select w.venue_id, w.district, v.name, v.claimed_by, public._bom_board(w.venue_id) bd from public.bom_winners w join public.venues v on v.id = w.venue_id where w.month = lm loop
    crowned := crowned + 1;
    lbl := case when r.bd = 'food' then 'Restaurant of the Month' else 'Bar of the Month' end;
    if r.claimed_by is not null then
      insert into public.notifications (user_id, kind, venue_id, body) values (r.claimed_by, 'bar_of_month', r.venue_id,
        '🏆 ' || r.name || ' is Cyprus Nights ' || lbl || ' in ' || r.district || ' for ' || to_char(lm, 'FMMonth YYYY') || ', voted by people who go there. It now shows on your page.');
    end if;
  end loop;
  for g in select distinct district, public._bom_board(venue_id) bd from public.bom_winners where month = lm loop
    lbl := case when g.bd = 'food' then 'Restaurant of the Month' else 'Bar of the Month' end;
    select string_agg(v.name, ' and ' order by v.name) into nm from public.bom_winners w join public.venues v on v.id = w.venue_id where w.month = lm and w.district = g.district and public._bom_board(w.venue_id) = g.bd;
    insert into public.notifications (user_id, kind, venue_id, body)
      select distinct on (b.user_id) b.user_id, 'bar_of_month', (select venue_id from public.bom_winners where month = lm and district = g.district and public._bom_board(venue_id) = g.bd order by venue_id limit 1),
             '🏆 The votes are in: ' || nm || ' is ' || lbl || ' in ' || g.district || ' for ' || to_char(lm, 'FMMonth YYYY') || '. Thanks for voting! Your votes reset for the new month.'
      from public.bom_votes b where b.month = lm and b.district = g.district and public._bom_board(b.venue_id) = g.bd
        and not exists (select 1 from public.venues v where v.claimed_by = b.user_id and v.id in (select venue_id from public.bom_winners where month = lm and district = g.district));
  end loop;
  return crowned;
end $function$;

create or replace function public._crown_bar_of_year() returns integer language plpgsql security definer set search_path to '' as $function$
declare ly int := extract(year from (now() at time zone 'Asia/Nicosia'))::int - 1; r record; g record; nm text; crowned int := 0; lbl text;
begin
  if to_char(now() at time zone 'Asia/Nicosia', 'MM-DD') <> '01-01' or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 9 then return 0; end if;
  if exists (select 1 from public.boy_winners where year = ly) then return 0; end if;
  insert into public.boy_winners (year, venue_id, votes, district)
    select ly, venue_id, n, district from (
      select venue_id, district, round(sum(weight))::int n, rank() over (partition by public._bom_board(venue_id), district order by sum(weight) desc) rk
        from public.bom_votes where extract(year from month) = ly and district is not null and not held and not public._biz_held('venue', venue_id)
        group by venue_id, district) x where rk = 1;
  for r in select w.venue_id, w.district, v.name, v.claimed_by, public._bom_board(w.venue_id) bd from public.boy_winners w join public.venues v on v.id = w.venue_id where w.year = ly loop
    crowned := crowned + 1;
    lbl := case when r.bd = 'food' then 'Restaurant of the Year' else 'Bar of the Year' end;
    if r.claimed_by is not null then
      insert into public.notifications (user_id, kind, venue_id, body) values (r.claimed_by, 'bar_of_month', r.venue_id,
        '👑 ' || r.name || ' is Cyprus Nights ' || lbl || ' ' || ly || ' in ' || r.district || ', from every monthly vote cast there all year. It now shows on your page.');
    end if;
  end loop;
  for g in select distinct district, public._bom_board(venue_id) bd from public.boy_winners where year = ly loop
    lbl := case when g.bd = 'food' then 'Restaurant of the Year' else 'Bar of the Year' end;
    select string_agg(v.name, ' and ' order by v.name) into nm from public.boy_winners w join public.venues v on v.id = w.venue_id where w.year = ly and w.district = g.district and public._bom_board(w.venue_id) = g.bd;
    insert into public.notifications (user_id, kind, venue_id, body)
      select distinct on (b.user_id) b.user_id, 'bar_of_month', (select venue_id from public.boy_winners where year = ly and district = g.district and public._bom_board(venue_id) = g.bd order by venue_id limit 1),
             '👑 ' || nm || ' is ' || lbl || ' ' || ly || ' in ' || g.district || ', counting every monthly vote from the year. Thanks for voting!'
      from public.bom_votes b where extract(year from b.month) = ly and b.district = g.district and not b.held and public._bom_board(b.venue_id) = g.bd
        and not exists (select 1 from public.venues v where v.claimed_by = b.user_id and v.id in (select venue_id from public.boy_winners where year = ly and district = g.district));
  end loop;
  return crowned;
end $function$;
select public.bom_standings() is not null;
