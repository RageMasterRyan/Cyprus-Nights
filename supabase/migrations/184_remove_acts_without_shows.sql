-- 18 Dec 2026: acts that never had a show (and nobody claimed) are removed the normal way:
-- hidden, and listed in Admin -> Removed with the reason 'auto_no_shows', so any can be put back.
-- Acts are now created by the show checks and by approved suggestions when they are needed.
alter table public.removed_profiles drop constraint if exists removed_profiles_reason_check;
alter table public.removed_profiles add constraint removed_profiles_reason_check check (reason in ('manual','auto_no_hours','auto_no_shows'));
with gone as (
  update public.acts a set hidden = true
  where not coalesce(a.test_only, false) and not coalesce(a.hidden, false) and a.claimed_by is null
    and not exists (select 1 from public.events e where a.id = any(e.act_ids))
  returning a.id, a.name)
insert into public.removed_profiles (kind, target_id, name, reason, note)
select 'act', id, name, 'auto_no_shows', 'Never had a show (removed in the 18 Dec 2026 tidy-up)' from gone;
