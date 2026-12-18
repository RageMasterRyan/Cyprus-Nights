-- Dev note 23: "Find my night". Remembers a signed-in member's answers and picks
-- so after a few uses the app can offer "Find a night for you" in one tap.
-- find_hist = {uses:int, ans:{step:{value:count}}, picks:{venue_id:count}}
alter table public.profiles add column if not exists find_hist jsonb not null default '{}'::jsonb;

-- Called when a member picks a result. Counts the answers they used and the place they picked.
-- Security definer so the client never writes the column directly; only the caller's own row changes.
create or replace function public.record_find(p_answers jsonb, p_pick text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); h jsonb; k text; v text; vals jsonb; n int;
begin
  if uid is null then return null; end if;
  if jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 2000 or length(coalesce(p_pick,'')) > 80 then
    raise exception 'bad input';
  end if;
  select coalesce(find_hist, '{}'::jsonb) into h from profiles where id = uid;
  h := jsonb_set(h, '{uses}', to_jsonb(coalesce((h->>'uses')::int, 0) + 1));
  if h->'ans' is null then h := jsonb_set(h, '{ans}', '{}'::jsonb); end if;
  for k, vals in select * from jsonb_each(p_answers) loop
    if k not in ('dist','when','time','food','what','extras','kind') then continue; end if;
    if h->'ans'->k is null then h := jsonb_set(h, array['ans',k], '{}'::jsonb); end if;
    for v in select x from jsonb_array_elements_text(case when jsonb_typeof(vals)='array' then vals else jsonb_build_array(vals) end) x limit 12 loop
      n := coalesce((h->'ans'->k->>v)::int, 0) + 1;
      h := jsonb_set(h, array['ans',k,v], to_jsonb(n));
    end loop;
  end loop;
  if p_pick is not null and p_pick <> '' then
    if h->'picks' is null then h := jsonb_set(h, '{picks}', '{}'::jsonb); end if;
    h := jsonb_set(h, array['picks',p_pick], to_jsonb(coalesce((h->'picks'->>p_pick)::int, 0) + 1));
  end if;
  update profiles set find_hist = h where id = uid;
  return h;
end $$;
revoke all on function public.record_find(jsonb, text) from public, anon;
grant execute on function public.record_find(jsonb, text) to authenticated;

-- "Start fresh" (and admin reset) also forgets Find my night answers. Applied by patching the live
-- _fresh_start(uuid) in place: its profile update gains  find_hist = '{}'::jsonb
do $$ declare d text := pg_get_functiondef('public._fresh_start(uuid)'::regprocedure); n text;
begin n := replace(d, 'tagline = null, pinned_review = null where id = p_uid;', 'tagline = null, pinned_review = null, find_hist = ''{}''::jsonb where id = p_uid;');
if n <> d then execute n; end if; end $$;
