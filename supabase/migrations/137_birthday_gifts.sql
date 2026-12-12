-- 137: birthday and anniversary gifts.
--  * Members who gave their date of birth get 50 points, a notification and a "Birthday <year>" badge on their birthday
--    (29 February birthdays are celebrated on 28 February in other years).
--  * Bars and acts get 100 points, a notification to their owner and an "<N> years on Cyprus Nights" badge on the
--    anniversary of the day their owner was verified.
--  * Runs every morning at 06:13 UTC (08:13 Cyprus time in winter, 09:13 in summer). Frozen or banned accounts are skipped.
--  * Members only see their own gift rows (they would reveal a birthday); business gift rows are public.

alter table public.claims add column if not exists verified_at timestamptz;
update public.claims set verified_at = created_at where status = 'verified' and verified_at is null;
create or replace function public._claim_verified_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status is distinct from 'verified') then new.verified_at := now(); end if;
  return new;
end $$;
drop trigger if exists claims_verified_at on public.claims;
create trigger claims_verified_at before insert or update of status on public.claims for each row execute function public._claim_verified_at();

create table if not exists public.gifts (
  kind text not null check (kind in ('member','venue','act')),
  target text not null,
  occasion text not null check (occasion in ('birthday','anniversary')),
  year int not null,
  n int,
  points int not null,
  created_at timestamptz not null default now(),
  primary key (kind, target, occasion, year)
);
alter table public.gifts enable row level security;
drop policy if exists "gifts read" on public.gifts;
create policy "gifts read" on public.gifts for select using (kind <> 'member' or target = (select auth.uid())::text);
grant select on public.gifts to anon, authenticated;

alter table public.biz_points drop constraint if exists biz_points_reason_check;
alter table public.biz_points add constraint biz_points_reason_check check (reason = any (array['checkin','visit','review','going','attend','kept','follow','favourite','achievement','spend','adjust','grant','gift']));
do $c$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.biz_points_held'::regclass and conname = 'biz_points_held_reason_check') then
    alter table public.biz_points_held drop constraint biz_points_held_reason_check;
    alter table public.biz_points_held add constraint biz_points_held_reason_check check (reason = any (array['checkin','visit','review','going','attend','kept','follow','favourite','achievement','spend','adjust','grant','gift']));
  end if;
end $c$;

create or replace function public._send_gifts() returns int
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date; y int := extract(year from today)::int; r record; c record; yrs int; sent int := 0; ok boolean;
begin
  -- members' birthdays
  for r in select d.user_id, p.username from public.demographics d join public.profiles p on p.id = d.user_id
           where d.birth_date is not null and p.username is not null
             and (to_char(d.birth_date, 'MM-DD') = to_char(today, 'MM-DD')
                  or (to_char(d.birth_date, 'MM-DD') = '02-29' and to_char(today, 'MM-DD') = '02-28'
                      and not (y % 4 = 0 and (y % 100 <> 0 or y % 400 = 0))))
  loop
    if public._member_held(r.user_id) then continue; end if;
    insert into public.gifts (kind, target, occasion, year, points) values ('member', r.user_id::text, 'birthday', y, 50) on conflict do nothing;
    if not found then continue; end if;
    insert into public.points_ledger (user_id, amount, reason, ref) values (r.user_id, 50, 'gift', 'birthday:' || y);
    insert into public.notifications (user_id, kind, body) values (r.user_id, 'gift',
      '🎂 Happy birthday, ' || r.username || '! Here’s a gift of 50 points from Cyprus Nights, and your Birthday ' || y || ' badge. Have a great night!');
    perform public._award(r.user_id);
    sent := sent + 1;
  end loop;
  -- bars' and acts' Cyprus Nights anniversaries (from the first verified claim)
  for c in select distinct on (cl.kind, cl.target_id) cl.kind, cl.target_id, cl.user_id, cl.verified_at
           from public.claims cl where cl.status = 'verified' and cl.verified_at is not null and cl.kind in ('venue','act')
           order by cl.kind, cl.target_id, cl.verified_at
  loop
    yrs := y - extract(year from (c.verified_at at time zone 'Asia/Nicosia'))::int;
    if yrs < 1 then continue; end if;
    if not (to_char(c.verified_at at time zone 'Asia/Nicosia', 'MM-DD') = to_char(today, 'MM-DD')
            or (to_char(c.verified_at at time zone 'Asia/Nicosia', 'MM-DD') = '02-29' and to_char(today, 'MM-DD') = '02-28'
                and not (y % 4 = 0 and (y % 100 <> 0 or y % 400 = 0)))) then continue; end if;
    if public._biz_held(c.kind, c.target_id) then continue; end if;
    insert into public.gifts (kind, target, occasion, year, n, points) values (c.kind, c.target_id, 'anniversary', y, yrs, 100) on conflict do nothing;
    if not found then continue; end if;
    insert into public.biz_points (kind, target, amount, reason, ref, night) values (c.kind, c.target_id, 100, 'gift', 'anniversary:' || y, today) on conflict do nothing;
    insert into public.notifications (user_id, kind, body, venue_id, act_id)
    select cl.user_id, 'gift',
      '🎉 Happy anniversary! ' || coalesce((select name from public.venues where id = c.target_id and c.kind = 'venue'), (select name from public.acts where id = c.target_id and c.kind = 'act'), 'Your business')
        || ' has been on Cyprus Nights for ' || yrs || ' year' || case when yrs = 1 then '' else 's' end || '. Here’s a gift of 100 points and your ' || yrs || '-year badge.',
      case when c.kind = 'venue' then c.target_id end, case when c.kind = 'act' then c.target_id end
    from public.claims cl where cl.kind = c.kind and cl.target_id = c.target_id and cl.status = 'verified';
    sent := sent + 1;
  end loop;
  return sent;
end $$;
revoke all on function public._send_gifts() from public, anon, authenticated;

-- badges: members "bday:YYYY", bars and acts "anniv:N"
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._member_badge_ok(uuid,text)'::regprocedure);
  f := replace(f, $a$  if p_code = 'founder' then$a$, $a$  if p_code ~ '^bday:[0-9]{4}$' then
    return exists (select 1 from public.gifts g where g.kind = 'member' and g.target = p_uid::text and g.occasion = 'birthday' and g.year = substr(p_code, 6)::int);
  end if;
  if p_code = 'founder' then$a$);
  if position('bday:' in f) = 0 then raise exception '_member_badge_ok edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._biz_badge_ok(text,text,text)'::regprocedure);
  f := replace(f, $a$  if p_code ~ '^boy:[0-9]{4}$' then$a$, $a$  if p_code ~ '^anniv:[0-9]{1,3}$' then
    return exists (select 1 from public.gifts g where g.kind = p_kind and g.target = p_target and g.occasion = 'anniversary' and g.n = substr(p_code, 7)::int);
  end if;
  if p_code ~ '^boy:[0-9]{4}$' then$a$);
  if position('anniv:' in f) = 0 then raise exception '_biz_badge_ok edit did not apply'; end if;
  execute f;
end $mig$;

select cron.unschedule('daily-gifts') where exists (select 1 from cron.job where jobname = 'daily-gifts');
select cron.schedule('daily-gifts', '13 6 * * *', $c$select public._send_gifts()$c$);
