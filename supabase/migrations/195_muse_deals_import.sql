-- 195: Muse's Deals tab goes in with the rest of the workbook.
-- admin_add_listing_deal keeps its admin check; the work itself moves to _listing_deal_upsert so the
-- Muse import (run by the owner through Claude, not from the app) can use the same rules:
-- a source link is required, a deal the owner/admin removed is never re-added from the same link,
-- the same venue + link + title updates in place, and each check keeps it for 90 more days.

create or replace function public._listing_deal_upsert(p_venue text, p_title text, p_details text, p_weekdays smallint[], p_start text, p_end text,
  p_source_url text, p_source_label text, p_from date default null, p_to date default null, out deal_id uuid, out outcome text)
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date; t text := btrim(coalesce(p_title, '')); days smallint[];
begin
  if not exists (select 1 from public.venues where id = p_venue) then raise exception 'unknown_venue'; end if;
  if length(t) < 3 or length(t) > 80 then raise exception 'bad_title'; end if;
  if coalesce(p_source_url, '') !~ '^https?://' then raise exception 'source_required'; end if;
  if (p_start is null) <> (p_end is null) or (p_start is not null and (p_start !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_end !~ '^([01]\d|2[0-3]):[0-5]\d$')) then raise exception 'bad_times'; end if;
  if exists (select 1 from public.deal_source_blocks b where b.venue_id = p_venue and b.source_url = p_source_url and b.title = lower(t)) then outcome := 'blocked'; return; end if;
  select case when count(*) in (0, 7) then null else array_agg(distinct x order by x) end into days from unnest(coalesce(p_weekdays, '{}'::smallint[])) x where x between 0 and 6;
  select id into deal_id from public.deals where venue_id = p_venue and source = 'listing' and source_url = p_source_url and lower(btrim(title)) = lower(t);
  if deal_id is not null then
    update public.deals set details = left(btrim(coalesce(p_details, '')), 300), weekdays = days, start_time = p_start, end_time = p_end,
      from_date = coalesce(p_from, from_date), to_date = coalesce(p_to, greatest(to_date, today + 90)), source_label = p_source_label where id = deal_id;
    outcome := 'updated'; return;
  end if;
  insert into public.deals (venue_id, title, details, from_date, to_date, start_time, end_time, created_by, regulars_only, weekdays, source, source_url, source_label)
  values (p_venue, t, left(btrim(coalesce(p_details, '')), 300), coalesce(p_from, today), coalesce(p_to, coalesce(p_from, today) + 90), p_start, p_end,
          (select auth.uid()), false, days, 'listing', p_source_url, nullif(btrim(coalesce(p_source_label, '')), ''))
  returning id into deal_id;
  outcome := 'added';
end $$;
revoke all on function public._listing_deal_upsert(text, text, text, smallint[], text, text, text, text, date, date) from public, anon, authenticated;

create or replace function public.admin_add_listing_deal(p_venue text, p_title text, p_details text, p_weekdays smallint[], p_start text, p_end text,
  p_source_url text, p_source_label text, p_from date default null, p_to date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return (select x.deal_id from public._listing_deal_upsert(p_venue, p_title, p_details, p_weekdays, p_start, p_end, p_source_url, p_source_label, p_from, p_to) x);
end $$;

-- The workbook's deals: find the bar by Muse ID, else by name + district (only when the match is sure).
-- Anything that can't be placed or breaks a rule is listed back, word for word, for Muse to fix.
create or replace function public._muse_deals_upsert(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; vid text; m record; res record; c jsonb := jsonb_build_object('deals_added', 0, 'deals_updated', 0, 'deals_blocked', 0); bad jsonb := '[]'::jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    vid := null;
    if r->>'bar_id' is not null then select id into vid from public.venues where muse_id = r->>'bar_id' or id = r->>'bar_id' limit 1; end if;
    if vid is null and r->>'bar_name' is not null then
      select * into m from public._venue_for_listing(r->>'bar_name', null, null, r->>'district');
      if m.sure then vid := m.venue; end if;
    end if;
    if vid is null then bad := bad || jsonb_build_object('row', r, 'why', 'bar not found'); continue; end if;
    begin
      select * into res from public._listing_deal_upsert(vid, r->>'title', r->>'details',
        (select array_agg(x::smallint) from jsonb_array_elements_text(r->'days') x), nullif(r->>'start', ''), nullif(r->>'end', ''),
        r->>'source_url', r->>'source_label', null, nullif(r->>'checked', '')::date + 90);
      c := jsonb_set(c, array['deals_' || res.outcome], to_jsonb((c->>('deals_' || res.outcome))::int + 1));
    exception when others then bad := bad || jsonb_build_object('row', r, 'why', sqlerrm);
    end;
  end loop;
  return c || jsonb_build_object('deals_not_added', bad);
end $$;
revoke all on function public._muse_deals_upsert(jsonb) from public, anon, authenticated;

do $$ declare src text; begin
  src := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure);
  src := replace(src, 'c := c || public._fixtures_upsert(p->''fixtures''); return c;', 'c := c || public._fixtures_upsert(p->''fixtures'') || public._muse_deals_upsert(p->''deals''); return c;');
  if position('_muse_deals_upsert' in src) = 0 then raise exception 'muse upsert text not found'; end if;
  execute src;
end $$;
