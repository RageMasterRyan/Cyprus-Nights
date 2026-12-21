-- 206: sports showings (events with a fixture_id) no longer count as events for bars' achievements, leaderboards
-- and report cards (owner, 21 Dec 2026: "places showing all sports are getting achievements for events too quick
-- and easy, it should be a separate category altogether"). Showings already have their own sports achievements
-- (_match_biz_life / _match_biz_occ: showings, match_fans, loyal_fans, match_crowd), which are unchanged.
-- Each function is patched by exact text replacement of its current definition; the block fails if the text moved.
do $$
declare r record; d text;
begin
  for r in select * from (values
    ('public._biz_occ(text,text)', 'where e.cancelled_at is null and e.event_date < t.today', 'where e.cancelled_at is null and e.fixture_id is null and e.event_date < t.today'),
    ('public._biz_life(text,text)', 'where e.cancelled_at is null and e.event_date < (now()', 'where e.cancelled_at is null and e.fixture_id is null and e.event_date < (now()'),
    ('public._biz_on_going()', 'from public.events where id = new.event_id;', 'from public.events where id = new.event_id and fixture_id is null;'),
    ('public._award_show_attend(uuid)', 'event_date = n and cancelled_at is null loop', 'event_date = n and cancelled_at is null and fixture_id is null loop'),
    ('public._lb_scores_raw(text,text,date,date)', 'p_metric = ''events'' and p_kind = ''venue'' and e.cancelled_at is null', 'p_metric = ''events'' and p_kind = ''venue'' and e.cancelled_at is null and e.fixture_id is null'),
    ('public.report_card(text,text,date)', 'from public.events e where e.cancelled_at is null and e.event_date >= m0', 'from public.events e where e.cancelled_at is null and e.fixture_id is null and e.event_date >= m0')
  ) t(f, a, b) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if position(r.a in d) = 0 then raise exception '% changed shape', r.f; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $$;
