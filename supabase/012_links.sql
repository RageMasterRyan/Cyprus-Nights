-- 012: links to a profile's website and social media, shown on the public profile.
-- Stored as a JSON list of https:// addresses; the app shows each as the site's name (e.g. "Facebook").

alter table public.venues add column if not exists links jsonb;
alter table public.acts add column if not exists links jsonb;

create or replace function public._links_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or (jsonb_typeof(p) = 'array' and jsonb_array_length(p) <= 10
    and not exists (select 1 from jsonb_array_elements(p) x
      where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 300 or (x #>> '{}') !~ '^https://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(/[^\s<>"'']*)?$'))
$$;
revoke all on function public._links_ok(jsonb) from public, anon, authenticated;

-- p_kind is 'venue' or 'act'. An empty list removes all links.
create or replace function public.save_profile_links(p_kind text, p_id text, p_links jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public._links_ok(p_links) then raise exception 'bad_link'; end if;
  if p_kind = 'venue' then
    if not public.owns_venue(p_id) then raise exception 'not_owner'; end if;
    update public.venues set links = case when jsonb_array_length(p_links) = 0 then null else p_links end where id = p_id;
  elsif p_kind = 'act' then
    if not public.owns_act(p_id) then raise exception 'not_owner'; end if;
    update public.acts set links = case when jsonb_array_length(p_links) = 0 then null else p_links end where id = p_id;
  else raise exception 'bad_kind'; end if;
end $$;
revoke all on function public.save_profile_links(text,text,jsonb) from public, anon;
grant execute on function public.save_profile_links(text,text,jsonb) to authenticated;
