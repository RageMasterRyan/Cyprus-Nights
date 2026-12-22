-- 219 (22 Dec 2026): opening hours were a day out for about 1,500 places.
--
-- venues.hours holds the week as 7 days and the app has always read it SUNDAY first ([Sun, Mon, … Sat]); so do the hours editor
-- and _visit_close_at. Muse's import tools and _open_at (197) used MONDAY first. So "Open now", the lights on the map, Find my
-- night and plans used the wrong day at most places Muse found, while the written hours on each page (hours_lines) were right.
--
-- From now on there is one order everywhere: Sunday first. This migration
--   1. can read the written hours and compare them with the stored week (_hours_order);
--   2. turns the week round for places whose written hours prove it was stored Monday first (nothing is guessed);
--   3. does the same by itself if a week is ever sent Monday first again (trigger hours_sunday_first);
--   4. makes _open_at read Sunday first;
--   5. adds a line to the daily health check when a place's stored week and written hours don't agree.

-- '6pm' -> 1080, '12:30am' -> 30, 'noon' -> 720, 'midnight' -> 0 (minutes after midnight, always under a day)
create or replace function public._clock_min(p text) returns int
language plpgsql immutable set search_path to '' as $$
declare t text := lower(btrim(replace(coalesce(p, ''), '.', ':'))); m text[]; h int;
begin
  if t in ('noon', 'midday') then return 720; elsif t = 'midnight' then return 0; end if;
  m := regexp_match(t, '^(\d{1,2})(?::(\d\d))?\s*(am|pm)?$');
  if m is null then return null; end if;
  h := m[1]::int;
  if m[3] = 'pm' and h < 12 then h := h + 12; elsif m[3] = 'am' and h = 12 then h := 0; end if;
  return (h * 60 + coalesce(m[2], '0')::int) % 1440;
end $$;

-- The written hours ("Mon–Fri 6pm–2am", "Sat closed", "Daily noon–3pm, 6pm–11pm") as 7 short texts, Sunday first:
-- '1080-120', '-' for closed, '720-900,1080-1380' for split hours. Null when any day is missing or can't be read.
create or replace function public._week_written(p_lines text[]) returns text[]
language plpgsql immutable set search_path to '' as $$
declare names text[] := array['sun','mon','tue','wed','thu','fri','sat']; week text[] := array_fill(null::text, array[7]);
  ln text; m text[]; part text; r text[]; ds int[]; a int; z int; i int; v text; seg text; q text[]; o int; c int;
begin
  if coalesce(array_length(p_lines, 1), 0) = 0 then return null; end if;
  foreach ln in array p_lines loop
    ln := replace(replace(btrim(ln), '—', '–'), ' - ', '–');
    m := regexp_match(ln, '^(daily|every day|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*(?:\s*[–,&-]\s*(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)*):?\s+(.+)$', 'i');
    if m is null then return null; end if;
    if lower(m[1]) in ('daily', 'every day') then ds := array[1,2,3,4,5,6,7];
    else
      ds := '{}';
      foreach part in array regexp_split_to_array(lower(m[1]), '\s*[,&]\s*') loop
        r := regexp_split_to_array(part, '\s*[–-]\s*');
        a := array_position(names, left(r[1], 3)); z := array_position(names, left(r[array_length(r, 1)], 3));
        if a is null or z is null then return null; end if;
        i := a; loop ds := ds || i; exit when i = z; i := i % 7 + 1; end loop;
      end loop;
    end if;
    if m[2] ~* '^closed$' then v := '-';
    elsif m[2] ~* '^(open )?24 ?(h|hrs|hours)$' then v := '0-0';
    else
      v := null;
      foreach seg in array regexp_split_to_array(m[2], '\s*,\s*') loop
        q := regexp_split_to_array(seg, '\s*[–-]\s*');
        if array_length(q, 1) <> 2 then return null; end if;
        o := public._clock_min(q[1]); c := public._clock_min(q[2]);
        if o is null or c is null then return null; end if;
        v := concat_ws(',', v, o || '-' || c);
      end loop;
    end if;
    foreach i in array ds loop week[i] := v; end loop;
  end loop;
  return case when array_position(week, null) is null then week end;
end $$;

-- The stored week in the same short form, in the order it is stored. Null when it isn't 7 readable days.
create or replace function public._week_stored(p jsonb) returns text[]
language plpgsql immutable set search_path to '' as $$
declare week text[] := '{}'; t text := p::text; i int;
begin
  -- 7 days, each null, [] , [open, close] or [[open, close], …]
  if t is null or t !~ '^\[(null|\[\]|\[\d+, \d+\]|\[\[\d+, \d+\](, \[\d+, \d+\])*\])(, (null|\[\]|\[\d+, \d+\]|\[\[\d+, \d+\](, \[\d+, \d+\])*\])){6}\]$' then return null; end if;
  for i in 0..6 loop
    week := week || coalesce((select string_agg((m[1]::int % 1440) || '-' || (m[2]::int % 1440), ',') from regexp_matches((p->i)::text, '(\d+), (\d+)', 'g') m), '-');
  end loop;
  return week;
end $$;

-- 'ok' (Sunday first, agrees with the written hours) · 'monday' (stored Monday first: a day out) · 'differs' · null (can't tell)
create or replace function public._hours_order(p_hours jsonb, p_lines text[]) returns text
language plpgsql immutable set search_path to '' as $$
declare s text[] := public._week_stored(p_hours); w text[];
begin
  if s is null then return null; end if;
  w := public._week_written(p_lines);
  return case when w is null then null when s = w then 'ok' when s = w[2:7] || w[1:1] then 'monday' else 'differs' end;
end $$;

create or replace function public._hours_sunday_first() returns trigger
language plpgsql set search_path to '' as $$
declare h jsonb := new.hours;
begin
  -- Only when the written hours prove the week was sent Monday first; anything else is saved as it came
  if public._hours_order(h, new.hours_lines) = 'monday' then
    new.hours := jsonb_build_array(h->6, h->0, h->1, h->2, h->3, h->4, h->5);
  end if;
  return new;
end $$;
drop trigger if exists hours_sunday_first on public.venues;
create trigger hours_sunday_first before insert or update of hours, hours_lines on public.venues for each row execute function public._hours_sunday_first();
drop trigger if exists hours_sunday_first on public.taxis;
create trigger hours_sunday_first before insert or update of hours, hours_lines on public.taxis for each row execute function public._hours_sunday_first();

revoke all on function public._clock_min(text), public._week_written(text[]), public._week_stored(jsonb), public._hours_order(jsonb, text[]), public._hours_sunday_first() from public, anon;
grant execute on function public._clock_min(text), public._week_written(text[]), public._week_stored(jsonb), public._hours_order(jsonb, text[]), public._hours_sunday_first() to authenticated, service_role;

-- Turn the wrong ones round. The hours themselves didn't change, so "hours changed" dates stay as they are;
-- updated_at does move, so phones fetch the corrected week.
alter table public.venues disable trigger venue_hours_touch;
update public.venues v set hours = jsonb_build_array(v.hours->6, v.hours->0, v.hours->1, v.hours->2, v.hours->3, v.hours->4, v.hours->5)
where public._hours_order(v.hours, v.hours_lines) = 'monday';
alter table public.venues enable trigger venue_hours_touch;

create or replace function public._open_at(p_hours jsonb, p_at timestamptz) returns boolean
language plpgsql immutable set search_path to '' as $$
declare t timestamp := p_at at time zone 'Asia/Nicosia'; m int; d int; y int; sp jsonb; x jsonb;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then return true; end if;
  m := extract(hour from t)::int * 60 + extract(minute from t)::int;
  d := extract(dow from t)::int; y := (d + 6) % 7;  -- the week is stored Sunday first, like dow
  sp := p_hours -> d;
  if sp is not null and jsonb_typeof(sp) = 'array' then
    for x in select * from jsonb_array_elements(case when jsonb_typeof(sp -> 0) = 'array' then sp else jsonb_build_array(sp) end) loop
      if m >= (x->>0)::int and m < (x->>1)::int then return true; end if;
    end loop;
  end if;
  sp := p_hours -> y;
  if sp is not null and jsonb_typeof(sp) = 'array' then
    for x in select * from jsonb_array_elements(case when jsonb_typeof(sp -> 0) = 'array' then sp else jsonb_build_array(sp) end) loop
      if (x->>1)::int > 1440 and m + 1440 < (x->>1)::int then return true; end if;
    end loop;
  end if;
  return false;
end $$;

do $mig$
declare d text := pg_get_functiondef('public._health_check(boolean)'::regprocedure);
  a text := $a$  select count(*) into n from public.muse_runs where status ~* 'fail|error'$a$;
begin
  if position('_hours_order' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_health_check changed shape'; end if;
  execute replace(d, a, $n$  select count(*), string_agg(v.name, ', ' order by v.name) into n, t from public.venues v where not coalesce(v.hidden, false) and public._hours_order(v.hours, v.hours_lines) in ('monday', 'differs');
  if n > 0 then items := items || jsonb_build_object('key', 'hours_differ', 'level', 'warning', 'tab', null,
    'title', n || case when n = 1 then ' place has' else ' places have' end || ' opening hours that don’t add up', 'detail', '“Open now” and the hours written on the page don’t agree at: ' || left(t, 300) || '. Open the place, tap Edit profile, check the hours and save.'); end if;

$n$ || a);
end $mig$;
