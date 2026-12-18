-- Split opening hours: a day in venues.hours / taxis.hours can now be
--   null                      closed
--   [o, c]                    one opening (old format, still valid)
--   [[o, c], [o2, c2], ...]   up to 3 openings, e.g. lunch and evening
-- Minutes from that day's midnight; c may go past 1440 (after midnight).
-- Ranges must be in order and must not overlap.

create or replace function public._day_ranges(d jsonb) returns jsonb
language sql immutable set search_path to '' as $$
  select case
    when d is null or jsonb_typeof(d) <> 'array' or jsonb_array_length(d) = 0 then '[]'::jsonb
    when jsonb_typeof(d->0) = 'array' then d
    else jsonb_build_array(d) end;
$$;

create or replace function public._day_ok(d jsonb) returns boolean
language plpgsql immutable set search_path to '' as $$
declare r jsonb; prev int := -1; o int; c int; n int;
begin
  if d is null or jsonb_typeof(d) = 'null' then return true; end if;
  if jsonb_typeof(d) <> 'array' then return false; end if;
  n := jsonb_array_length(public._day_ranges(d));
  if n < 1 or n > 3 then return false; end if;
  for r in select x from jsonb_array_elements(public._day_ranges(d)) x loop
    if jsonb_typeof(r) <> 'array' or jsonb_array_length(r) <> 2
       or jsonb_typeof(r->0) <> 'number' or jsonb_typeof(r->1) <> 'number' then return false; end if;
    o := (r->>0)::int; c := (r->>1)::int;
    if o < 0 or o > 1440 or c < 1 or c > 2880 or c <= o or o < prev then return false; end if;
    prev := c;
  end loop;
  return true;
end $$;

create or replace function public._hours_ok(h jsonb) returns boolean
language sql immutable set search_path to '' as $$
  select h is not null and jsonb_typeof(h) = 'array' and jsonb_array_length(h) = 7
    and exists (select 1 from jsonb_array_elements(h) d where jsonb_typeof(d) = 'array')
    and not exists (select 1 from jsonb_array_elements(h) d where not public._day_ok(d));
$$;

create or replace function public._visit_close_at(p_venue text, p_start timestamptz) returns timestamptz
language plpgsql stable set search_path to '' as $$
declare loc timestamp := p_start at time zone 'Asia/Nicosia'; h jsonb; d date; pr jsonb; o timestamp; c timestamp;
begin
  select hours into h from public.venues where id = p_venue;
  if h is not null and jsonb_typeof(h) = 'array' then
    foreach d in array array[loc::date - 1, loc::date] loop
      for pr in select x from jsonb_array_elements(public._day_ranges(h -> extract(dow from d)::int)) x loop
        if jsonb_typeof(pr) = 'array' and jsonb_array_length(pr) >= 2 then
          o := d + make_interval(mins => (pr->>0)::int); c := d + make_interval(mins => (pr->>1)::int);
          if c <= o then c := c + interval '1 day'; end if;
          if loc >= o - interval '1 hour' and loc < c then return least(c at time zone 'Asia/Nicosia', p_start + interval '12 hours'); end if;
        end if;
      end loop;
    end loop;
  end if;
  return p_start + interval '6 hours';
end $$;

-- Owner save functions: swap the one-range check for _day_ok.
do $m$
declare f text; src text; nsrc text;
begin
  foreach f in array array['public.save_venue_profile(text,text,text,text,text,boolean,jsonb,text[],text,text,text)', 'public.save_taxi_profile(text,text,text,text,text,boolean,jsonb,text[],text,text)'] loop
    src := pg_get_functiondef(f::regprocedure);
    nsrc := regexp_replace(src, 'if\s+jsonb_typeof\(x\)\s*<>\s*''array''\s+or\s+jsonb_array_length\(x\)\s*<>\s*2.*?then\s+raise\s+exception\s+''bad_hours'';\s*end\s+if;', 'if not public._day_ok(x) then raise exception ''bad_hours''; end if;');
    if nsrc = src then raise exception 'hours check not found in %', f; end if;
    execute nsrc;
  end loop;
end $m$;
