-- Merging duplicate places (found merging the three Neos listings, 18 Dec 2026):
-- 1) A merged-away place's Muse ID is remembered in venue_aliases, so the next Muse import updates the
--    kept place instead of re-creating the duplicate.
-- 2) Shows on the merged-away place that the kept place already has (same date, similar title) are
--    deleted instead of being moved across as duplicates.
create table if not exists public.venue_aliases(
  muse_id text primary key,
  venue_id text not null references public.venues(id) on delete cascade,
  created_at timestamptz not null default now());
alter table public.venue_aliases enable row level security; -- no policies: only definer functions use it
revoke all on public.venue_aliases from anon, authenticated;

create or replace function public._merge_prep(p_keep text, p_drop text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into venue_aliases(muse_id, venue_id) select muse_id, p_keep from venues where id = p_drop and muse_id is not null
    on conflict (muse_id) do update set venue_id = excluded.venue_id;
  update venue_aliases set venue_id = p_keep where venue_id = p_drop;
  delete from events d where d.venue_id = p_drop and exists (select 1 from events k where k.venue_id = p_keep
    and k.event_date = d.event_date and extensions.similarity(lower(k.title), lower(d.title)) >= 0.6);
end $$;
revoke all on function public._merge_prep(text, text) from public, anon, authenticated;

-- admin_merge calls _merge_prep before moving anything (patched in place; see the live function)
do $$ declare d text := pg_get_functiondef('public.admin_merge(text,text,text)'::regprocedure); n text;
begin
  n := replace(d, 'kname := k.name; dname := d.name;', 'kname := k.name; dname := d.name; if p_kind = ''venue'' then perform public._merge_prep(p_keep, p_drop); end if;');
  if n = d and position('_merge_prep' in d) = 0 then raise exception 'admin_merge edit did not apply'; end if;
  if n <> d then execute n; end if;
end $$;

-- The Muse import also looks a place up by alias (venues, and shows at places with no pin)
do $$ declare d text := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure); n text;
begin
  n := replace(d, E'select * into ex from venues where muse_id = r->>''muse_id'';\n    if not found then',
    E'select * into ex from venues where muse_id = r->>''muse_id'';\n    if not found then select v.* into ex from venue_aliases a join venues v on v.id = a.venue_id where a.muse_id = r->>''muse_id''; end if;\n    if not found then');
  n := replace(n, 'if vid is null and r->>''venue'' like ''NOPIN-%'' then select id into vid from venues where muse_id = r->>''venue''; end if;',
    'if vid is null and r->>''venue'' like ''NOPIN-%'' then select id into vid from venues where muse_id = r->>''venue''; end if; if vid is null then select venue_id into vid from venue_aliases where muse_id = r->>''venue''; end if;');
  if position('venue_aliases' in d) = 0 and (length(n) - length(replace(n, 'venue_aliases', ''))) / length('venue_aliases') < 2 then raise exception '_muse_upsert edit did not apply'; end if;
  if n <> d then execute n; end if;
end $$;
