-- 115: ticketed-event venues (concert halls, festival sites, theatres): kind = 'event_venue'.
-- They need a location (for directions); opening hours are optional. The app shows them only with their events,
-- never in bar lists, open-now lights or night plans. The research team will find them first.
alter table public.venues add column if not exists kind text not null default 'bar';
alter table public.venues drop constraint if exists venues_kind_check;
alter table public.venues add constraint venues_kind_check check (kind in ('bar', 'event_venue'));
