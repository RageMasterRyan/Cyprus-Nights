-- 145: Repeatable Muse import (17 Dec 2026): new place kinds, a Muse ID on venues, acts, taxis and events, and admin_muse_import(), safe to rerun with a newer workbook.
-- Applied as migration 'muse_repeatable_import'. Saved afterwards from the database's migration history; the text below is exactly what ran.
alter table public.venues drop constraint venues_kind_check;
alter table public.venues add constraint venues_kind_check check (kind = any (array['bar','taverna','restaurant','cafe','event_venue']));
alter table public.venues add column if not exists muse_id text unique;
alter table public.acts add column if not exists muse_id text unique;
alter table public.taxis add column if not exists muse_id text unique;
alter table public.events add column if not exists muse_id text unique;

create or replace function public._muse_slug(p_name text, p_mid text, p_tbl text) returns text language plpgsql as $$
declare b text := left(trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')), 40); i text; n int := 2;
begin
  if length(b) < 3 then b := 'm-' || lower(p_mid); end if;
  i := case p_tbl when 'acts' then 'act-' || b when 'taxis' then 'tx-m-' || b else b end;
  while (p_tbl='venues' and exists(select 1 from public.venues where id=i)) or (p_tbl='acts' and exists(select 1 from public.acts where id=i))
     or (p_tbl='taxis' and exists(select 1 from public.taxis where id=i)) loop
    i := case p_tbl when 'acts' then 'act-' when 'taxis' then 'tx-m-' else '' end || b || '-' || n; n := n + 1;
  end loop;
  return i;
end $$;

-- Reads the JSON made by tools/muse_import.py. Safe to run again with a newer workbook:
-- rows are found by Muse ID; owner-claimed listings and listings that did not come from Muse
-- only ever get empty fields filled in.
create or replace function public._muse_upsert(p jsonb) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb; vid text; ex record; c jsonb := '{}'::jsonb; nm text; aid text; vrow record; src text;
  bump text;
begin
  for r in select * from jsonb_array_elements(coalesce(p->'venues','[]')) loop
    src := 'Muse discovery list (checked ' || coalesce(nullif(r->>'checked',''), to_char(now(),'YYYY-MM-DD')) || ')';
    select * into ex from venues where muse_id = r->>'muse_id';
    if not found then
      select * into ex from venues v where v.muse_id is null
        and (regexp_replace(lower(v.name),'[^a-z0-9]','','g') = regexp_replace(lower(r->>'name'),'[^a-z0-9]','','g') or similarity(lower(v.name), lower(r->>'name')) >= 0.7)
        and abs(v.lat - (r->>'lat')::float) < 0.004 and abs(v.lng - (r->>'lng')::float) < 0.005
        order by similarity(lower(v.name), lower(r->>'name')) desc limit 1;
      if found then update venues set muse_id = r->>'muse_id' where id = ex.id; end if;
    end if;
    if ex.id is not null and found is not distinct from true or ex.id is not null then
      if ex.claimed_by is null and ex.source like 'Muse discovery list%' then
        update venues set name = r->>'name', area = coalesce(r->>'area', area), district = r->>'district', lat = (r->>'lat')::float, lng = (r->>'lng')::float,
          phone = coalesce(r->>'phone', phone), website = coalesce(r->>'website', website), bio = coalesce(r->>'bio', bio),
          kind = case when kind = 'event_venue' or r->>'kind' <> 'event_venue' then r->>'kind' else kind end,
          hours = case when r->'hours' <> 'null'::jsonb then r->'hours' else hours end,
          hours_lines = case when r->'hours' <> 'null'::jsonb then array(select jsonb_array_elements_text(r->'hours_lines')) else hours_lines end,
          level = case when r->'hours' <> 'null'::jsonb then 'Opening hours published' else level end,
          hours_note = case when r->'hours' <> 'null'::jsonb and hours_note like 'Closed for the winter%' and not (r->>'winter')::bool then null else hours_note end,
          links = case when jsonb_array_length(r->'links') > 0 then r->'links' else links end,
          tags = case when jsonb_array_length(r->'tags') > 0 then array(select jsonb_array_elements_text(r->'tags')) else tags end,
          source = src
        where id = ex.id;
        bump := 'venues_updated';
      else
        update venues set website = coalesce(website, r->>'website'), phone = coalesce(phone, r->>'phone'), bio = coalesce(bio, r->>'bio'),
          links = case when coalesce(jsonb_array_length(links),0) = 0 then r->'links' else links end,
          tags = case when coalesce(cardinality(tags),0) = 0 then array(select jsonb_array_elements_text(r->'tags')) else tags end,
          hours = case when hours is null and claimed_by is null and r->'hours' <> 'null'::jsonb then r->'hours' else hours end,
          hours_lines = case when hours is null and claimed_by is null and r->'hours' <> 'null'::jsonb then array(select jsonb_array_elements_text(r->'hours_lines')) else hours_lines end
        where id = ex.id;
        bump := 'venues_filled';
      end if;
      vid := ex.id;
    else
      vid := _muse_slug(r->>'name', r->>'muse_id', 'venues');
      insert into venues (id, name, area, district, lat, lng, phone, website, bio, tier, source, level, hours, hours_lines, links, tags, seed, kind, muse_id, hours_note)
      values (vid, r->>'name', coalesce(r->>'area', r->>'district'), r->>'district', (r->>'lat')::float, (r->>'lng')::float, r->>'phone', r->>'website', r->>'bio', '2', src,
        case when r->'hours' <> 'null'::jsonb then 'Opening hours published' else 'Opening hours not published' end,
        case when r->'hours' <> 'null'::jsonb then r->'hours' else null end,
        array(select jsonb_array_elements_text(r->'hours_lines')), r->'links', array(select jsonb_array_elements_text(r->'tags')), true, r->>'kind', r->>'muse_id',
        case when (r->>'winter')::bool and r->'hours' = 'null'::jsonb then 'Closed for the winter. Summer hours will be added when it reopens.' end);
      bump := 'venues_added';
    end if;
    c := jsonb_set(c, array[bump], to_jsonb(coalesce((c->>bump)::int,0) + 1));
    if (r->>'winter')::bool and not exists (select 1 from closures where kind='venue' and target=vid and to_date >= current_date) then
      insert into closures (kind, target, from_date, to_date, note) values ('venue', vid, current_date, '2027-03-31', 'Closed for the winter (Muse discovery list).');
    end if;
    if r->>'feed' is not null and not exists (select 1 from sched_feeds where venue_id = vid) then
      insert into sched_feeds (venue_id, url, kind, enabled) values (vid, r->>'feed', case when r->>'feed' ~* '\.ics' then 'ics' else 'tribe' end, false);
    end if;
    ex := null;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p->'acts','[]')) loop
    select id into aid from acts where muse_id = r->>'muse_id';
    if aid is null then
      select id into aid from acts where muse_id is null and regexp_replace(lower(name),'[^a-z0-9]','','g') = regexp_replace(lower(r->>'name'),'[^a-z0-9]','','g') limit 1;
      if aid is not null then update acts set muse_id = r->>'muse_id' where id = aid; end if;
    end if;
    if aid is null then
      insert into acts (id, name, descr, bio, links, muse_id) values (_muse_slug(r->>'name', r->>'muse_id', 'acts'), r->>'name', coalesce(r->>'descr','Live act'), r->>'bio', r->'links', r->>'muse_id');
      c := jsonb_set(c, '{acts_added}', to_jsonb(coalesce((c->>'acts_added')::int,0) + 1));
    else
      update acts set links = case when coalesce(jsonb_array_length(links),0) = 0 then r->'links' else links end, bio = coalesce(bio, r->>'bio') where id = aid;
    end if;
    aid := null;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p->'taxis','[]')) loop
    select id into aid from taxis where muse_id = r->>'muse_id';
    if aid is null then
      select id into aid from taxis where muse_id is null and (regexp_replace(lower(name),'[^a-z0-9]','','g') = regexp_replace(lower(r->>'name'),'[^a-z0-9]','','g')
        or regexp_replace(phone,'[^0-9]','','g') = regexp_replace(r->>'phone','[^0-9]','','g')) limit 1;
      if aid is not null then update taxis set muse_id = r->>'muse_id' where id = aid; end if;
    end if;
    if aid is null then
      insert into taxis (id, name, area, district, lat, lng, phone, website, bio, links, source, muse_id)
      values (_muse_slug(r->>'name', r->>'muse_id', 'taxis'), r->>'name', coalesce(r->>'area', r->>'district'), r->>'district', (r->>'lat')::float, (r->>'lng')::float, r->>'phone', r->>'website', r->>'bio', r->'links', 'Muse discovery list', r->>'muse_id');
      c := jsonb_set(c, '{taxis_added}', to_jsonb(coalesce((c->>'taxis_added')::int,0) + 1));
    end if;
    aid := null;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p->'events','[]')) loop
    vid := null;
    select id into vid from venues where muse_id = r->>'venue' and r->>'venue' is not null;
    if vid is null and coalesce(r->>'venue_name','') <> '' then
      select id into vid from venues where (r->>'district' is null or district = r->>'district') and not hidden and not test_only
        and similarity(lower(name), lower(r->>'venue_name')) >= 0.6 order by similarity(lower(name), lower(r->>'venue_name')) desc limit 1;
    end if;
    if vid is null then c := jsonb_set(c, '{events_no_place}', to_jsonb(coalesce((c->>'events_no_place')::int,0) + 1)); continue; end if;
    select id into aid from acts where muse_id = r->>'act' and r->>'act' is not null;
    select * into ex from events where muse_id = r->>'muse_id';
    if found then
      if ex.cancelled_at is null and ex.source like 'a public listing%' then
        update events set venue_id = vid, title = r->>'title', event_date = (r->>'date')::date, time_text = r->>'time', descr = r->>'descr' where id = ex.id;
      end if;
      c := jsonb_set(c, '{events_kept}', to_jsonb(coalesce((c->>'events_kept')::int,0) + 1));
    else
      select * into ex from events e where e.venue_id = vid and e.event_date = (r->>'date')::date and e.muse_id is null
        and similarity(lower(e.title), lower(r->>'title')) >= 0.4 limit 1;
      if found then
        update events set muse_id = r->>'muse_id' where id = ex.id;
        c := jsonb_set(c, '{events_matched}', to_jsonb(coalesce((c->>'events_matched')::int,0) + 1));
      else
        insert into events (venue_id, act_ids, title, event_date, time_text, source, descr, muse_id)
        values (vid, case when aid is not null then array[aid] else '{}' end, r->>'title', (r->>'date')::date, r->>'time', 'a public listing (' || (r->>'source') || ')', r->>'descr', r->>'muse_id');
        insert into schedule_finds (venue_id, event_date, title, time_text, source_url, status, decided_at, event_id)
        values (vid, (r->>'date')::date, r->>'title', r->>'time', r->>'source_url', 'added', now(), (select id from events where muse_id = r->>'muse_id'));
        c := jsonb_set(c, '{events_added}', to_jsonb(coalesce((c->>'events_added')::int,0) + 1));
      end if;
    end if;
    aid := null; ex := null;
  end loop;
  return c;
end $$;
revoke all on function public._muse_upsert(jsonb) from public, anon, authenticated;
revoke all on function public._muse_slug(text,text,text) from public, anon, authenticated;

create or replace function public.admin_muse_import(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  res := public._muse_upsert(p);
  insert into public.admin_log (admin_id, action, label, args) values (auth.uid(), 'muse_import', 'Muse workbook import', res);
  return res;
end $$;
revoke all on function public.admin_muse_import(jsonb) from public, anon;
grant execute on function public.admin_muse_import(jsonb) to authenticated;
