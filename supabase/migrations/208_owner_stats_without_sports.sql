-- 208: owners' stats count events only; sports showings (fixture_id) are left out of event going/calendar counts,
-- event lists and show-night figures (owner, 21 Dec 2026, following 206). Sports have their own owner Sports area.
-- Patched by exact text replacement (every occurrence); fails if a pattern is missing.
do $$
declare r record; d text;
begin
  for r in select * from (values
    ('public.owner_stats(text,text,integer)', 'join public.events e on e.id = g.event_id', 'join public.events e on e.id = g.event_id and e.fixture_id is null'),
    ('public.owner_stats(text,text,integer)', 'join public.events e on e.id = c.event_id', 'join public.events e on e.id = c.event_id and e.fixture_id is null'),
    ('public.owner_stats(text,text,integer)', 'from (select * from public.events e where e.cancelled_at is null', 'from (select * from public.events e where e.cancelled_at is null and e.fixture_id is null'),
    ('public.owner_detail(text,text,text,integer)', 'join public.events e on e.id = g.event_id', 'join public.events e on e.id = g.event_id and e.fixture_id is null'),
    ('public.owner_detail(text,text,text,integer)', 'join public.events e on e.id = c.event_id', 'join public.events e on e.id = c.event_id and e.fixture_id is null'),
    ('public.owner_detail(text,text,text,integer)', 'where e.venue_id = p_id and e.event_date = c.night and e.cancelled_at is null', 'where e.venue_id = p_id and e.event_date = c.night and e.cancelled_at is null and e.fixture_id is null'),
    ('public.owner_detail(text,text,text,integer)', 'where e.cancelled_at is null and e.event_date >= v_s0 and e.event_date <= v_today + 30', 'where e.cancelled_at is null and e.fixture_id is null and e.event_date >= v_s0 and e.event_date <= v_today + 30'),
    ('public.owner_insights_plus(text,text,integer)', 'join public.events e on e.id = g.event_id', 'join public.events e on e.id = g.event_id and e.fixture_id is null'),
    ('public.owner_insights_plus(text,text,integer)', 'from public.events where venue_id = p_id and cancelled_at is null', 'from public.events where venue_id = p_id and cancelled_at is null and fixture_id is null'),
    ('public.owner_insights_plus(text,text,integer)', 'from public.events e where e.venue_id = b.id and e.cancelled_at is null', 'from public.events e where e.venue_id = b.id and e.cancelled_at is null and e.fixture_id is null'),
    ('public.owner_insights_plus(text,text,integer)', 'from public.events e where e.venue_id = p_id and e.cancelled_at is null', 'from public.events e where e.venue_id = p_id and e.cancelled_at is null and e.fixture_id is null'),
    ('public.audience_stats(text,text,integer)', 'join public.events e on e.id = g.event_id', 'join public.events e on e.id = g.event_id and e.fixture_id is null')
  ) t(f, a, b) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if position(r.a in d) = 0 then raise exception '% changed shape (%)', r.f, r.a; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $$;
