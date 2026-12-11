-- 086: Perks for Regulars are now ongoing benefits (like "10% off drinks"), separate from deals.
-- Deals stay one-time codes, for everyone or for Regulars only. Perks have no codes: a Regular shows their live Regular pass.
create table if not exists public.regular_perks (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null references public.venues(id) on delete cascade,
  title text not null check (length(title) between 3 and 60),
  details text not null default '' check (length(details) <= 200),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists regular_perks_venue on public.regular_perks(venue_id);
alter table public.regular_perks enable row level security;
drop policy if exists "regular perks are public" on public.regular_perks;
create policy "regular perks are public" on public.regular_perks for select using (true);

create or replace function public.save_regular_perk(p_venue text, p_id uuid, p_title text, p_details text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t text := btrim(coalesce(p_title, '')); dt text := left(btrim(coalesce(p_details, '')), 200); rid uuid; vname text;
        mo date := date_trunc('month', now() at time zone 'Asia/Nicosia')::date;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  if length(t) < 3 or length(t) > 60 then raise exception 'bad_title'; end if;
  if p_id is not null then
    update public.regular_perks set title = t, details = dt, updated_at = now() where id = p_id and venue_id = p_venue returning id into rid;
    if rid is null then raise exception 'not_found'; end if;
    return rid;
  end if;
  if (select count(*) from public.regular_perks where venue_id = p_venue) >= 5 then raise exception 'too_many'; end if;
  insert into public.regular_perks (venue_id, title, details, created_by) values (p_venue, t, dt, uid) returning id into rid;
  select name into vname from public.venues where id = p_venue;
  insert into public.notifications (user_id, body, kind, venue_id)
  select distinct r.user_id, left('👑 New perk for Regulars at ' || vname || ': ' || t || '. Show your Regular pass to the staff.', 400), 'regular_perk', p_venue
  from (select user_id from public._regulars(p_venue, mo) union select user_id from public._regulars(p_venue, (mo - interval '1 month')::date)) r
  where r.user_id <> uid or public._test_venue(p_venue);
  return rid;
end $$;
revoke all on function public.save_regular_perk(text,uuid,text,text) from public, anon;
grant execute on function public.save_regular_perk(text,uuid,text,text) to authenticated;

create or replace function public.delete_regular_perk(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select venue_id into v from public.regular_perks where id = p_id;
  if v is null then raise exception 'not_found'; end if;
  if not public.can_manage_venue(v) then raise exception 'not_owner'; end if;
  delete from public.regular_perks where id = p_id;
end $$;
revoke all on function public.delete_regular_perk(uuid) from public, anon;
grant execute on function public.delete_regular_perk(uuid) to authenticated;

-- bar_perks also returns the ongoing perks, and the Regular's display name and since-when for the live pass
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.bar_perks(text)'::regprocedure);
  f := replace(f, $a$    'regular', reg, 'owner', own,$a$, $a$    'regular', reg, 'owner', own,
    'name', case when reg then public._pub_name(uid) end,
    'ongoing', coalesce((select jsonb_agg(jsonb_build_object('id', rp.id, 'title', rp.title, 'details', rp.details) order by rp.created_at) from public.regular_perks rp where rp.venue_id = p_venue), '[]'),$a$);
  if position('ongoing' in f) = 0 then raise exception 'bar_perks edit did not apply'; end if;
  execute f;
end $mig$;
