-- 024: Night planner. A person's saved plans for a night out: a date, stops (bar, optional show, arrival time) and a taxi home.
-- Private to the person who made them; written only through save_plan / delete_plan, which check everything.
create table if not exists public.night_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  plan_date date not null,
  stops jsonb not null default '[]'::jsonb,
  taxi_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists night_plans_user_idx on public.night_plans (user_id, plan_date);
alter table public.night_plans enable row level security;
drop policy if exists "read own plans" on public.night_plans;
create policy "read own plans" on public.night_plans for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.night_plans from anon, authenticated;

-- Creates (p_id null) or updates one of your plans. Stops: [{"bar":"v26","ev":"<uuid>|null","time":"21:30"}], up to 10.
create or replace function public.save_plan(p_id uuid, p_name text, p_date date, p_stops jsonb, p_taxi text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); clean jsonb := '[]'::jsonb; s jsonb; nm text := btrim(coalesce(p_name, '')); pid uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if nm = '' or length(nm) > 80 then raise exception 'bad_name'; end if;
  if p_date is null or p_date < current_date - 400 or p_date > current_date + 400 then raise exception 'bad_date'; end if;
  if p_stops is null or jsonb_typeof(p_stops) <> 'array' or jsonb_array_length(p_stops) > 10 then raise exception 'bad_stops'; end if;
  for s in select value from jsonb_array_elements(p_stops) loop
    if jsonb_typeof(s) <> 'object' or not exists (select 1 from public.venues where id = s->>'bar') then raise exception 'bad_stops'; end if;
    if coalesce(s->>'time', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'bad_stops'; end if;
    if s ? 'ev' and s->>'ev' is not null and s->>'ev' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'bad_stops'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('bar', s->>'bar', 'ev', s->>'ev', 'time', s->>'time'));
  end loop;
  if p_taxi is not null and not exists (select 1 from public.taxis where id = p_taxi) then raise exception 'bad_taxi'; end if;
  if p_id is null then
    if (select count(*) from public.night_plans where user_id = uid) >= 100 then raise exception 'too_many'; end if;
    insert into public.night_plans (user_id, name, plan_date, stops, taxi_id) values (uid, nm, p_date, clean, p_taxi) returning id into pid;
  else
    update public.night_plans set name = nm, plan_date = p_date, stops = clean, taxi_id = p_taxi, updated_at = now()
    where id = p_id and user_id = uid returning id into pid;
    if pid is null then raise exception 'not_found'; end if;
  end if;
  return pid;
end $$;
revoke all on function public.save_plan(uuid,text,date,jsonb,text) from public, anon;
grant execute on function public.save_plan(uuid,text,date,jsonb,text) to authenticated;

create or replace function public.delete_plan(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  delete from public.night_plans where id = p_id and user_id = uid;
  return found;
end $$;
revoke all on function public.delete_plan(uuid) from public, anon;
grant execute on function public.delete_plan(uuid) to authenticated;
