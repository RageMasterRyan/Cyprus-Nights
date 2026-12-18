-- 188: the Hotels map tab is gone (owner, 18 Dec 2026: "only has very few markers and only marks the ones with bars,
-- merge that into bars"). Every hotel becomes a bar tagged 'hotel_bar', which the app shows as "🏨 Hotel bar".
-- A trigger keeps it that way for anything added later (Muse import, admin "add a new place" with kind hotel).
create or replace function public._hotel_is_bar() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.kind = 'hotel' then
    new.kind := 'bar';
    if not ('hotel_bar' = any(coalesce(new.tags, '{}'))) then new.tags := array_append(coalesce(new.tags, '{}'::text[]), 'hotel_bar'); end if;
  end if;
  return new;
end $$;
drop trigger if exists venues_hotel_is_bar on public.venues;
create trigger venues_hotel_is_bar before insert or update of kind on public.venues for each row execute function public._hotel_is_bar();

update public.venues set kind = 'hotel' where kind = 'hotel'; -- fires the trigger for the 11 existing hotels

do $m$ declare d text; begin
  -- Resort Life now counts hotel bars
  d := pg_get_functiondef('public._achv_life(uuid)'::regprocedure);
  d := replace(d, 'from s where kind = ''hotel'')', 'from s where venue_id in (select id from public.venues where ''hotel_bar'' = any(coalesce(tags, ''{}''))))');
  execute d;
  -- Muse import must not turn a hotel bar back into another kind
  d := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure);
  d := replace(d, 'kind = case when kind = ''hotel'' then kind', 'kind = case when ''hotel_bar'' = any(coalesce(tags, ''{}'')) then kind');
  execute d;
end $m$;
