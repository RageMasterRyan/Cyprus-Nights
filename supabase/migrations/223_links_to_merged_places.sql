-- 223: links and QR codes keep working after a merge.
-- When two listings are merged one of them is deleted, so a shared link, a notification or a printed check-in poster for it
-- just opened the map without a word. The app now asks where it went: find_moved() gives the kept listing, or the name of one
-- that was taken off. Night plans that had the merged place as a stop follow it too.
create table if not exists public.moved_profiles (
  kind text not null check (kind in ('venue', 'act', 'taxi')),
  old_id text not null,
  new_id text not null,
  name text not null default '',           -- what it was called
  at timestamptz not null default now(),
  primary key (kind, old_id)
);
alter table public.moved_profiles enable row level security; -- no policies: only the functions below read or write it
revoke all on public.moved_profiles from anon, authenticated;
create index if not exists moved_profiles_new on public.moved_profiles (kind, new_id);

create or replace function public._moved(p_kind text, p_keep text, p_drop text, p_name text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  update public.moved_profiles set new_id = p_keep where kind = p_kind and new_id = p_drop; -- merged twice: straight to the last one
  insert into public.moved_profiles (kind, old_id, new_id, name) values (p_kind, p_drop, p_keep, coalesce(p_name, ''))
    on conflict (kind, old_id) do update set new_id = excluded.new_id, name = excluded.name, at = now();
  delete from public.moved_profiles where kind = p_kind and old_id = p_keep;
  if p_kind = 'venue' then
    update public.night_plans p set stops = (select jsonb_agg(case when x->>'bar' = p_drop then jsonb_set(x, '{bar}', to_jsonb(p_keep)) else x end order by n)
                                               from jsonb_array_elements(p.stops) with ordinality t(x, n))
     where p.stops @> jsonb_build_array(jsonb_build_object('bar', p_drop));
  end if;
end $$;
revoke all on function public._moved(text, text, text, text) from public, anon, authenticated;

create or replace function public.find_moved(p_kind text, p_id text) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(
    (select jsonb_build_object('to', m.new_id, 'name', m.name) from public.moved_profiles m where m.kind = p_kind and m.old_id = p_id),
    (select jsonb_build_object('name', r.name) from public.removed_profiles r
      where r.kind = p_kind and r.target_id = p_id and r.restored_at is null order by r.removed_at desc limit 1),
    '{}'::jsonb)
$$;
revoke all on function public.find_moved(text, text) from public;
grant execute on function public.find_moved(text, text) to anon, authenticated;

do $$
declare d text; r record; a text := 'dname || '' merged into '' || kname);'; n int;
begin
  d := pg_get_functiondef('public.admin_merge(text,text,text)'::regprocedure);
  if position(a in d) = 0 then raise exception 'admin_merge changed shape'; end if;
  if position('public._moved(' in d) = 0 then execute replace(d, a, a || E'\n  perform public._moved(p_kind, p_keep, p_drop, dname);'); end if;
  -- the merges so far, oldest first so that chains end at the listing that's still there
  for r in select args->>'p_kind' k, args->>'p_keep' keep, args->>'p_drop' drp, split_part(label, ' merged into ', 1) nm
             from public.admin_log where action = 'admin_merge' and undone_at is null order by at, id loop
    perform public._moved(r.k, r.keep, r.drp, r.nm);
  end loop;
  if exists (select 1 from public.taxis where id = 'tx-w1350883449') and not exists (select 1 from public.taxis where id = 'tx-m-jack-and-sons-transport-services') then
    perform public._moved('taxi', 'tx-w1350883449', 'tx-m-jack-and-sons-transport-services', 'Jack & Sons Transport Services');
  end if;
  select count(*) into n from public.moved_profiles m
   where (m.kind = 'venue' and not exists (select 1 from public.venues v where v.id = m.new_id)) or (m.kind = 'act' and not exists (select 1 from public.acts x where x.id = m.new_id))
      or (m.kind = 'taxi' and not exists (select 1 from public.taxis t where t.id = m.new_id)) or exists (select 1 from public.venues v where v.id = m.old_id and m.kind = 'venue');
  if n > 0 then raise exception '% merged listings lead nowhere', n; end if;
end $$;
