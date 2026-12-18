-- Speed check-up (19 Dec 2026): index every link to another table that had no index,
-- so merging or removing a bar, act or member doesn't have to read whole tables.
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname, string_agg(quote_ident(a.attname), ', ' order by k.ord) as cols
    from pg_constraint c
    cross join lateral unnest(c.conkey) with ordinality k(attnum, ord)
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
                      and (i.indkey::int2[])[0:array_length(c.conkey,1)-1] = c.conkey)
    group by c.conrelid, c.conname
  loop
    execute format('create index if not exists %I on %s (%s)', left(r.conname, 55) || '_ix', r.tbl, r.cols);
  end loop;
end $$;
