-- 072: Bar of the Year. Every Bar of the Month vote (its level weight) also counts towards that year's Bar of the Year
-- in its district. Winners are crowned on 1 January (Cyprus time) for the year before.
-- Achievements: "Bar of the Year" (repeatable, once per year won) and "Triple Crown" (lifetime, won 3 times).
create table if not exists public.boy_winners (
  year int not null,
  venue_id text not null references public.venues(id) on delete cascade,
  votes int not null,
  district text not null,
  primary key (year, district, venue_id)
);
alter table public.boy_winners enable row level security;
drop policy if exists "boy winners public read" on public.boy_winners;
create policy "boy winners public read" on public.boy_winners for select to anon, authenticated using (true);
create index if not exists boy_winners_venue on public.boy_winners (venue_id);

-- Winning updates the bar's achievements and level, like Bar of the Month
drop trigger if exists boy_biz_award on public.boy_winners;
create trigger boy_biz_award after insert on public.boy_winners for each row execute function public._biz_on_bom();

create or replace function public._crown_bar_of_year() returns integer
language plpgsql security definer set search_path = '' as $$
declare ly int := extract(year from (now() at time zone 'Asia/Nicosia'))::int - 1; r record; dist text; nm text; crowned int := 0;
begin
  if to_char(now() at time zone 'Asia/Nicosia', 'MM-DD') <> '01-01' or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 9 then return 0; end if;
  if exists (select 1 from public.boy_winners where year = ly) then return 0; end if;
  insert into public.boy_winners (year, venue_id, votes, district)
    select ly, venue_id, n, district from (
      select venue_id, district, round(sum(weight))::int n, rank() over (partition by district order by sum(weight) desc) rk
        from public.bom_votes where extract(year from month) = ly and district is not null and not held and not public._biz_held('venue', venue_id)
        group by venue_id, district) x where rk = 1;
  for r in select w.venue_id, w.district, v.name, v.claimed_by from public.boy_winners w join public.venues v on v.id = w.venue_id where w.year = ly loop
    crowned := crowned + 1;
    if r.claimed_by is not null then
      insert into public.notifications (user_id, kind, venue_id, body) values (r.claimed_by, 'bar_of_month', r.venue_id,
        '👑 ' || r.name || ' is Cyprus Nights Bar of the Year ' || ly || ' in ' || r.district || ', from every Bar of the Month vote cast there all year. It now shows on your page.');
    end if;
  end loop;
  for dist in select distinct district from public.boy_winners where year = ly loop
    select string_agg(v.name, ' and ' order by v.name) into nm from public.boy_winners w join public.venues v on v.id = w.venue_id where w.year = ly and w.district = dist;
    insert into public.notifications (user_id, kind, venue_id, body)
      select distinct on (b.user_id) b.user_id, 'bar_of_month', (select venue_id from public.boy_winners where year = ly and district = dist order by venue_id limit 1),
             '👑 ' || nm || ' is Bar of the Year ' || ly || ' in ' || dist || ', counting every Bar of the Month vote from the year. Thanks for voting!'
      from public.bom_votes b where extract(year from b.month) = ly and b.district = dist and not b.held
        and not exists (select 1 from public.venues v where v.claimed_by = b.user_id and v.id in (select venue_id from public.boy_winners where year = ly and district = dist));
  end loop;
  return crowned;
end $$;
revoke all on function public._crown_bar_of_year() from public, anon, authenticated;

select cron.unschedule('bar-of-year') where exists (select 1 from cron.job where jobname = 'bar-of-year');
select cron.schedule('bar-of-year', '22 * 1 1 *', 'select public._crown_bar_of_year()');

-- Standings: this year's race per district, and past winners
create or replace function public.bom_standings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'month', public._bom_month(),
    'top', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', n, 'd', district) order by district, n desc, venue_id) from (
              select venue_id, district, round(sum(weight), 1) n, row_number() over (partition by district order by sum(weight) desc, venue_id) rn
                from public.bom_votes where month = public._bom_month() and not held and not public._biz_held('venue', venue_id) group by venue_id, district) x where rn <= 10), '[]'),
    'winners', coalesce((select jsonb_agg(jsonb_build_object('m', month, 'v', venue_id, 'n', votes, 'd', district) order by month desc, district, venue_id)
              from public.bom_winners), '[]'),
    'year', extract(year from public._bom_month())::int,
    'year_top', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', n, 'd', district) order by district, n desc, venue_id) from (
              select venue_id, district, round(sum(weight), 1) n, row_number() over (partition by district order by sum(weight) desc, venue_id) rn
                from public.bom_votes where extract(year from month) = extract(year from public._bom_month()) and district is not null and not held and not public._biz_held('venue', venue_id)
                group by venue_id, district) x where rn <= 5), '[]'),
    'year_winners', coalesce((select jsonb_agg(jsonb_build_object('y', year, 'v', venue_id, 'n', votes, 'd', district) order by year desc, district, venue_id)
              from public.boy_winners), '[]'))
$$;

-- Achievements: add the occurrence and lifetime counts, and the two definitions
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._biz_occ(text,text)'::regprocedure);
  f := replace(f, $a$  union all select 'bom', month, 1 from public.bom_winners where p_kind = 'venue' and venue_id = p_target$a$,
    $a$  union all select 'bom', month, 1 from public.bom_winners where p_kind = 'venue' and venue_id = p_target
  union all select 'boy', make_date(year, 1, 1), 1 from public.boy_winners where p_kind = 'venue' and venue_id = p_target$a$);
  if position('boy_winners' in f) = 0 then raise exception '_biz_occ edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._biz_life(text,text)'::regprocedure);
  f := replace(f, $a$  union all select 'bom', count(*)::int from public.bom_winners where p_kind = 'venue' and venue_id = p_target$a$,
    $a$  union all select 'bom', count(*)::int from public.bom_winners where p_kind = 'venue' and venue_id = p_target
  union all select 'boy', count(*)::int from public.boy_winners where p_kind = 'venue' and venue_id = p_target$a$);
  if position('boy_winners' in f) = 0 then raise exception '_biz_life edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  f := replace(f, $a$('venue','v_bom','Bar of the Month','gold',1,'month','bom'),$a$,
    $a$('venue','v_bom','Bar of the Month','gold',1,'month','bom'), ('venue','v_boy','Bar of the Year','legend',1,'year','boy'),$a$);
  f := replace(f, $a$('venue','v_bom25','Island Royalty','legend',25,'life','bom'),$a$,
    $a$('venue','v_bom25','Island Royalty','legend',25,'life','bom'), ('venue','v_boy3','Triple Crown','legend',3,'life','boy'),$a$);
  if position('v_boy3' in f) = 0 or position('''v_boy''' in f) = 0 then raise exception '_biz_achv_def edit did not apply'; end if;
  execute f;
end $mig$;
