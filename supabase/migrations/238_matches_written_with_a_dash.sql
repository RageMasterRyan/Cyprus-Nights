-- 238 (22 Dec 2026): three matches that sat in Events are in Sports now.
-- Two came from Moondog's own website, which writes "Bayern Munich – Olympiacos" (the link to a match only looked for "vs"),
-- and one was Monara's Boxing Day football.

create or replace function public._event_link_fixture() returns trigger language plpgsql security definer set search_path to '' as $function$
declare t text;
begin
  if new.fixture_id is null and cardinality(coalesce(new.act_ids, '{}')) = 0 then
    if new.title ~* '^\s*(showing|live|watch)\y|\mvs?\.?\M' then
      new.fixture_id := public._fixture_for(new.venue_id, new.event_date, new.title);
    elsif new.title ~ '^[^–—]{3,60}\s[–—-]\s[^–—]{3,60}$' then
      -- "Bayern Munich – Olympiacos". Plenty of parties have a dash in their name too, so both teams have to be there.
      t := regexp_replace(new.title, '\s[–—-]\s', ' vs ');
      new.fixture_id := public._fixture_for(new.venue_id, new.event_date, t);
      if new.fixture_id is not null and not exists (select 1 from public.fixtures f where f.id = new.fixture_id and extensions.similarity(lower(t), lower(f.title)) >= 0.7) then
        new.fixture_id := null;
      end if;
    end if;
  end if;
  return new;
end $function$;

do $$
declare n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where username = 'CyprusNights'), 'role', 'authenticated')::text, true);
  perform public._admin_log('listing_tidy', '{}'::jsonb, 'Moved three matches from Events to Sports');
  -- It started at 21:00 Cyprus time (20:00 in Munich), not 22:00
  update public.fixtures set kickoff = '2026-12-22 19:00:00+00' where title = 'Bayern Munich vs Olympiacos' and kickoff = '2026-12-22 20:00:00+00';
  update public.events set title = title where venue_id = 'v201' and title in ('Bayern Munich – Olympiacos', 'Dubai Basketball – Panathinaikos') and event_date between '2026-12-22' and '2026-12-23';
  update public.events set fixture_id = (select id from public.fixtures where title = 'Aston Villa vs Leeds United' and kickoff = '2026-12-26 12:30:00+00')
    where venue_id = 'monara' and event_date = '2026-12-26' and title like 'Showing: Premier League Boxing Day fixtures%';
  select count(*) into n from public.events where fixture_id is not null and (
    (venue_id = 'v201' and title in ('Bayern Munich – Olympiacos', 'Dubai Basketball – Panathinaikos')) or (venue_id = 'monara' and title like 'Showing: Premier League Boxing Day fixtures%'));
  if n <> 3 then raise exception 'expected 3 matches, linked %', n; end if;
end $$;
