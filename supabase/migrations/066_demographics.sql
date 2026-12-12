-- 066 (applied as migration "demographics"): private "About you" answers, used only for group totals in owners' stats.
create table if not exists public.demographics (
  user_id uuid primary key references auth.users(id) on delete cascade,
  age_band text not null check (age_band in ('18-24','25-34','35-44','45-54','55-64','65+','na')),
  gender text not null check (gender in ('woman','man','nonbinary','self','na')),
  lives text not null check (lives in ('Famagusta','Larnaca','Limassol','Nicosia','Paphos','visitor','na')),
  from_country text check (from_country in ('uk','greece','russia','ukraine','israel','germany','poland','scandinavia','other_eu','other','na')),
  updated_at timestamptz not null default now(),
  check (lives = 'visitor' or from_country is null)
);
alter table public.demographics enable row level security; -- no policies: only through the functions below
revoke all on public.demographics from anon, authenticated;

create or replace function public.my_demographics() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(d) - 'user_id' from public.demographics d where d.user_id = (select auth.uid()) $$;
revoke all on function public.my_demographics() from public, anon;
grant execute on function public.my_demographics() to authenticated;

create or replace function public.set_demographics(p_age text, p_gender text, p_lives text, p_from text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  insert into public.demographics (user_id, age_band, gender, lives, from_country, updated_at)
  values (uid, p_age, p_gender, p_lives, case when p_lives = 'visitor' then coalesce(p_from, 'na') end, now())
  on conflict (user_id) do update set age_band = excluded.age_band, gender = excluded.gender, lives = excluded.lives,
    from_country = excluded.from_country, updated_at = now();
  return true;
end $$;
revoke all on function public.set_demographics(text,text,text,text) from public, anon;
grant execute on function public.set_demographics(text,text,text,text) to authenticated;

-- Totals only: nothing under 5 answers; answers given by fewer than 3 people fold into "few"
create or replace function public._demo_counts(p_users uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare total int; answered int; res jsonb := '{}'::jsonb; dim text;
begin
  total := coalesce(array_length(p_users, 1), 0);
  select count(*) into answered from public.demographics d where d.user_id = any(p_users);
  if answered < 5 then return jsonb_build_object('people', total, 'answered', answered, 'hidden', true); end if;
  foreach dim in array array['age_band','gender','lives','from_country'] loop
    res := res || jsonb_build_object(dim, (
      select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
        select case when n < 3 then 'few' else v end k, sum(n)::int n from (
          select v, count(*) n from (
            select case dim when 'age_band' then d.age_band when 'gender' then d.gender when 'lives' then d.lives else d.from_country end v
            from public.demographics d where d.user_id = any(p_users)) a
          where v is not null group by v) b
        group by 1) c));
  end loop;
  return jsonb_build_object('people', total, 'answered', answered, 'hidden', false) || res;
end $$;
revoke all on function public._demo_counts(uuid[]) from public, anon, authenticated;

-- Owner only. Venue: verified visitors in the period and followers. Act: verified visits on show nights, going, followers.
create or replace function public.audience_stats(p_kind text, p_target text, p_days int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s0 date := public.cy_today() - p_days + 1; own uuid; visitors uuid[]; going uuid[]; fols uuid[];
begin
  if not (case p_kind when 'venue' then public.can_manage_venue(p_target) when 'act' then public.can_manage_act(p_target) else false end) then raise exception 'not_owner'; end if;
  if p_days not in (7, 30, 90) then raise exception 'bad_request'; end if;
  if p_kind = 'venue' then
    select claimed_by into own from public.venues where id = p_target;
    select array_agg(distinct st.user_id) into visitors from public.stamps st where st.venue_id = p_target and st.night >= s0 and st.user_id is distinct from own;
  else
    select claimed_by into own from public.acts where id = p_target;
    select array_agg(distinct st.user_id) into visitors from public.stamps st join public.events e
      on e.venue_id = st.venue_id and e.event_date = st.night and p_target = any(e.act_ids) and e.cancelled_at is null
      where st.night >= s0 and st.user_id is distinct from own;
    select array_agg(distinct g.user_id) into going from public.going g join public.events e on e.id = g.event_id
      where p_target = any(e.act_ids) and e.event_date >= s0 and g.user_id is distinct from own;
  end if;
  select array_agg(f.user_id) into fols from public.follows f where f.kind = p_kind and f.target_id = p_target and f.user_id is distinct from own;
  return jsonb_build_object('visitors', public._demo_counts(coalesce(visitors, '{}')), 'followers', public._demo_counts(coalesce(fols, '{}')))
    || case when p_kind = 'act' then jsonb_build_object('going', public._demo_counts(coalesce(going, '{}'))) else '{}'::jsonb end;
end $$;
revoke all on function public.audience_stats(text,text,int) from public, anon;
grant execute on function public.audience_stats(text,text,int) to authenticated;
