-- 202: make the daily check's listing step fit the database's 8-second limit.
-- onradar.events sends ~900 listings; matching each new one to a bar (_venue_for_listing) takes ~50 ms, so more
-- than ~160 new listings in one call hit the limit, the whole call was undone, and the next day failed the same way
-- (failing every day from 19 Dec 2026). Two fixes: the edge function now sends listings in batches of 60 (each batch
-- saves on its own), and this version matches each distinct place once per call instead of once per show.
create or replace function public._listing_save(p_source text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare it jsonb; d date; m record; n_new int := 0; n_rej int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
        got int; st text; k text; seen jsonb := '{}'::jsonb; mv text; ms boolean; msc real;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    if d is null or d < today or d > today + 120 or coalesce(it->>'title','') = '' or coalesce(it->>'ref','') = '' then continue; end if;
    if exists (select 1 from public.listing_finds where source = p_source and ref = it->>'ref') then continue; end if;
    k := concat_ws('|', it->>'place', it->>'lat', it->>'lng', it->>'district');
    if seen ? k then
      mv := seen->k->>'v'; ms := (seen->k->>'s')::boolean; msc := (seen->k->>'c')::real;
    else
      m := public._venue_for_listing(it->>'place', (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'district');
      mv := m.venue; ms := coalesce(m.sure, false); msc := m.score;
      seen := seen || jsonb_build_object(k, jsonb_build_object('v', mv, 's', ms, 'c', msc));
    end if;
    got := 0;
    if ms then
      got := public._sched_save(mv, jsonb_build_array(it), true, p_source);
      st := case when got > 0 then 'added' else 'duplicate' end; n_new := n_new + got;
    elsif exists (select 1 from public.listing_place_answers a where a.place_norm = public._place_norm(it->>'place') and a.venue_id is null) then
      st := 'dismissed';
    else st := 'rejected'; n_rej := n_rej + 1; end if;
    insert into public.listing_finds (source, ref, title, event_date, time_text, place, district, lat, lng, url, acts, venue_id, score, status, decided_at)
    values (p_source, it->>'ref', left(it->>'title', 140), d, nullif(left(coalesce(it->>'time',''), 40), ''), left(it->>'place', 200), it->>'district',
            (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', coalesce(it->'acts', '[]'), mv, msc, st, now())
    on conflict do nothing;
  end loop;
  return jsonb_build_object('new', n_new, 'rejected', n_rej);
end $function$;
