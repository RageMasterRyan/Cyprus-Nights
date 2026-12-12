-- 014: admins can use the owner tools on every bar and act profile.
--
-- can_manage_venue / can_manage_act = the verified owner, or an admin.
-- They replace owns_venue / owns_act in the owner-tool functions only. owns_* keep their meaning
-- (real ownership) for reviews and for show comments, so an admin is never shown as the owner.
-- Shows an admin publishes on a profile they don't own are marked source = 'admin'.

create or replace function public.can_manage_venue(v text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_venue(v) or (public.is_admin() and exists (select 1 from public.venues where id = v)) $$;
create or replace function public.can_manage_act(a text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_act(a) or (public.is_admin() and exists (select 1 from public.acts where id = a)) $$;
revoke all on function public.can_manage_venue(text) from public, anon;
revoke all on function public.can_manage_act(text) from public, anon;
grant execute on function public.can_manage_venue(text) to authenticated;
grant execute on function public.can_manage_act(text) to authenticated;

-- Rewrite the owner-tool functions in place: owns_* -> can_manage_*, and the act checks that
-- compared claimed_by with the caller directly.
do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('save_venue_profile','save_act_profile','save_profile_links',
             'owner_post_show','act_post_show','respond_booking','may_upload_pic','cancel_shows')
  loop
    def := pg_get_functiondef(f.oid);
    def := replace(def, 'public.owns_venue(', 'public.can_manage_venue(');
    def := replace(def, 'public.owns_act(', 'public.can_manage_act(');
    def := replace(def, 'a.claimed_by = uid', 'public.can_manage_act(a.id)');
    execute def;
  end loop;
end $$;

create or replace function public._may_manage_show(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events ev where ev.id = p_event and ev.cancelled_at is null and (public.can_manage_venue(ev.venue_id)
    or exists (select 1 from public.acts a where a.id = any(ev.act_ids) and public.can_manage_act(a.id))))
$$;

create or replace function public._publish(p_venue text, p_acts text[], p_title text, p_time text, p_source text,
  p_by uuid, p_series text, p_recurrence text, p_weekday int, p_date date)
returns jsonb language plpgsql set search_path = '' as $$
declare n_add int; n_rm int := 0; t date := public.cy_today(); src text := p_source;
begin
  -- an admin posting on a profile they don't own is not "the owner" or "the act"
  if (src = 'owner' and not public.owns_venue(p_venue)) or (src = 'act' and not public.owns_act(p_acts[1])) then src := 'admin'; end if;
  insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by, series_id)
  select p_venue, coalesce(p_acts, '{}'), btrim(p_title), d, btrim(p_time), src, p_by, p_series
  from (
    select p_date as d where p_recurrence = 'once'
    union all
    select g::date from generate_series(t, t + 55, interval '1 day') g
    where p_recurrence = 'weekly' and extract(dow from g)::int = p_weekday
  ) x;
  get diagnostics n_add = row_count;
  if p_recurrence = 'weekly' then
    update public.events set cancelled_at = now()
    where venue_id = p_venue and posted_by is null and cancelled_at is null and event_date >= t
      and extract(dow from event_date)::int = p_weekday
      and time_text ~* 'regular weekly slot|every |Mon, Wed and Fri';
    get diagnostics n_rm = row_count;
  end if;
  return jsonb_build_object('added', n_add, 'removed', n_rm);
end $$;
revoke all on function public._publish(text,text[],text,text,text,uuid,text,text,int,date) from public, anon, authenticated;

-- Admins see every booking request, so the Requests tab works on any profile.
drop policy if exists "requests read" on public.booking_requests;
create policy "requests read" on public.booking_requests for select to authenticated using (
  requested_by = (select auth.uid()) or (venue_id is not null and public.owns_venue(venue_id))
  or (act_id is not null and public.owns_act(act_id)) or public.is_admin());
