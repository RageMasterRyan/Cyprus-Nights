-- 170: each show keeps a direct link to where its details came from (events.source_url), so the show page can offer a
-- "source" link instead of a bare web address. The links were already recorded in schedule_finds (admin-only); this copies
-- them onto the show and keeps them in step: whenever a find is saved or moved to another show (merges), the show gets its
-- link if it has none.

alter table public.events add column if not exists source_url text;
alter table public.events drop constraint if exists events_source_url_ok;
alter table public.events add constraint events_source_url_ok check (source_url is null or (source_url ~ '^https?://\S+$' and length(source_url) <= 600));

update public.events e set source_url = f.source_url
  from (select distinct on (event_id) event_id, source_url from public.schedule_finds
         where event_id is not null and source_url ~ '^https?://\S+$' and length(source_url) <= 600
         order by event_id, decided_at desc nulls last) f
 where f.event_id = e.id and e.source_url is null;

create or replace function public._find_link_to_show() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_id is not null and new.source_url ~ '^https?://\S+$' and length(new.source_url) <= 600 then
    update public.events set source_url = new.source_url where id = new.event_id and source_url is null;
  end if;
  return new;
end $$;
revoke all on function public._find_link_to_show() from public, anon, authenticated;

drop trigger if exists schedule_finds_link_show on public.schedule_finds;
create trigger schedule_finds_link_show after insert or update of event_id, source_url on public.schedule_finds
  for each row execute function public._find_link_to_show();
