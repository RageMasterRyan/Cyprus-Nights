-- 211: updated_at only moves when a row really changes. Daily jobs (showing rules, Muse, schedule check) re-save
-- rows with coalesce()/upserts that often change nothing; without this every phone would re-download them daily.
-- Compared as jsonb without the generated columns: in a BEFORE trigger the generated columns (venues.name_core,
-- name_core_full) are still null in NEW, so a plain "new is not distinct from old" always saw a change.
create or replace function public._catalog_touch() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'updated_at' - 'name_core' - 'name_core_full') = (to_jsonb(old) - 'updated_at' - 'name_core' - 'name_core_full') then
      new.updated_at := old.updated_at; return new;
    end if;
  end if;
  new.updated_at := now(); return new;
end $$;
