-- 222: the small hours belong to the night before.
-- Cyprus Nights counts a night until 6am: stamps and points already work that way, and so does the app's "today".
-- Deals, shows and plans were still compared with the calendar date, so a "Friday 22:00–02:00" deal couldn't be
-- claimed or used after midnight, and once it was past midnight an owner couldn't post, change, update or call off
-- anything for the night still going on.

-- The night we're in: until 6am it's still the evening before (the app's TODAY)
create or replace function public.cy_night(p_at timestamptz default now()) returns date
language sql stable set search_path to '' as $$
  select ((p_at at time zone 'Asia/Nicosia') - interval '6 hours')::date
$$;

-- The day a deal is running for at that moment, or null when it isn't on. Until 6am, or until the deal's own end when it runs
-- past midnight, the night before counts first. As before, the hours themselves are the bar's call: only the day is checked.
create or replace function public._deal_day(d public.deals, p_at timestamptz default now()) returns date
language sql stable set search_path to '' as $$
  select case
    when public._deal_on(d, c.day - 1) and c.hm < greatest('06:00', case when d.end_time < d.start_time then d.end_time else '06:00' end) then c.day - 1
    when public._deal_on(d, c.day) then c.day end
  from (select (p_at at time zone 'Asia/Nicosia')::date as day, to_char(p_at at time zone 'Asia/Nicosia', 'HH24:MI') as hm) c
$$;
revoke all on function public._deal_day(public.deals, timestamptz) from public, anon, authenticated;

create or replace function public.claim_perk(p_deal uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); d public.deals; c text; old record; day date; today date := public.cy_today(); i int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into d from public.deals where id = p_deal;
  if not found or d.source <> 'owner' then raise exception 'no_perk'; end if;
  if d.from_date > today then raise exception 'not_started'; end if;
  day := public._deal_day(d);
  if day is null then
    if d.to_date < today then raise exception 'no_perk'; else raise exception 'not_today'; end if;
  end if;
  if d.regulars_only and not public._is_regular(d.venue_id, uid) then raise exception 'not_regular'; end if;
  select code, redeemed_at into old from public.perk_codes where deal_id = p_deal and user_id = uid;
  -- A weekly deal gives a fresh code each night it's on, and the small hours are still the same night
  if found and not (d.weekdays is not null and old.redeemed_at is not null
                    and coalesce(public._deal_day(d, old.redeemed_at), public.cy_night(old.redeemed_at)) < day) then return old.code; end if;
  loop
    c := '';
    for i in 1..6 loop c := c || substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1); end loop;
    begin
      insert into public.perk_codes (deal_id, user_id, code) values (p_deal, uid, c)
        on conflict (deal_id, user_id) do update set code = excluded.code, created_at = now(), redeemed_at = null;
      return c;
    exception when unique_violation then null;
    end;
  end loop;
end $$;

-- The other rules that compared with the calendar date. Each function is changed in place; it stops if one has changed shape.
do $$
declare r record; d text; cal text := '(now() at time zone ''Asia/Nicosia'')::date';
begin
  for r in select * from (values
    ('redeem_perk(text,text)',  'if pc.to_date < today then raise exception ''perk_ended''; end if;', ''),
    ('redeem_perk(text,text)',  'if not public._deal_on(dd, today) then raise exception ''not_today''; end if;',
                                'if public._deal_day(dd) is null then if pc.to_date < today then raise exception ''perk_ended''; else raise exception ''not_today''; end if; end if;'),
    ('post_deal(text,text,text,date,date,text,text,boolean,smallint[])', 'today date := ' || cal, 'today date := public.cy_night()'),
    ('end_deal(uuid)',          'today date := ' || cal, 'today date := public.cy_night()'),
    ('add_closure(text,text,date,date,text)', 'today date := ' || cal, 'today date := public.cy_night()'),
    ('highlight_event(uuid)',   'today date := ' || cal, 'today date := public.cy_night()'),
    ('bar_perks(text)',         'today date := ' || cal, 'today date := public.cy_night()'),
    ('open_plans()',            'p.plan_date >= ' || cal, 'p.plan_date >= public.cy_night()'),
    ('post_show_update(uuid,text)', 'e.event_date < public.cy_today()', 'e.event_date < public.cy_night()'),
    ('_check_show(text,text,text,integer,date)', 'p_date < public.cy_today()', 'p_date < public.cy_night()')
  ) x(f, a, b) loop
    d := pg_get_functiondef(('public.' || r.f)::regprocedure);
    if position(r.a in d) = 0 then raise exception '% changed shape: %', r.f, r.a; end if;
    execute replace(d, r.a, r.b);
  end loop;
  -- every mention of today in these is about shows that are still to come
  for r in select p.oid from pg_proc p where pronamespace = 'public'::regnamespace and proname in ('edit_shows', 'cancel_shows', 'respond_booking') loop
    d := pg_get_functiondef(r.oid);
    if position('public.cy_today()' in d) = 0 then raise exception '% changed shape', r.oid::regprocedure; end if;
    execute replace(d, 'public.cy_today()', 'public.cy_night()');
  end loop;
end $$;
