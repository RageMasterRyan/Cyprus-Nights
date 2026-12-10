-- 084: Owner stats: when check-ins and verified stays happen (day of week, hour, Cyprus time), deal codes given out and used,
-- and owners' favourite stats (kept per owner account).
alter table public.profiles add column if not exists fav_stats text[] not null default '{}';

create or replace function public.set_fav_stats(p_keys text[]) returns text[]
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); k text[];
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select coalesce(array_agg(distinct x), '{}') into k from unnest(coalesce(p_keys, '{}')) x where x ~ '^[a-z_]{2,30}$';
  if cardinality(k) > 30 then raise exception 'bad_request'; end if;
  update public.profiles set fav_stats = k where id = uid;
  return k;
end $$;
revoke all on function public.set_fav_stats(text[]) from public, anon;
grant execute on function public.set_fav_stats(text[]) to authenticated;

create or replace function public.my_fav_stats() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce((select fav_stats from public.profiles where id = (select auth.uid())), '{}');
$$;
revoke all on function public.my_fav_stats() from public, anon;
grant execute on function public.my_fav_stats() to authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.owner_stats'::regproc);
  f := replace(f, $a$      'stays_prev',    (select count(*) from public.biz_points where kind = p_kind and target = p_target and reason = case when p_kind = 'venue' then 'visit' else 'attend' end and night >= p0 and night < s0));$a$,
$a$      'stays_prev',    (select count(*) from public.biz_points where kind = p_kind and target = p_target and reason = case when p_kind = 'venue' then 'visit' else 'attend' end and night >= p0 and night < s0),
      'ci_hours',    (select coalesce(jsonb_object_agg(h, t), '{}'::jsonb) from (select to_char(created_at at time zone 'Asia/Nicosia', 'HH24') h, count(*) t
                        from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin' and night >= s0 group by 1) x),
      'ci_weekdays', (select coalesce(jsonb_object_agg(w, t), '{}'::jsonb) from (select extract(isodow from night)::int w, count(*) t
                        from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin' and night >= s0 group by 1) x),
      'st_hours',    (select coalesce(jsonb_object_agg(h, t), '{}'::jsonb) from (select to_char(created_at at time zone 'Asia/Nicosia', 'HH24') h, count(*) t
                        from public.biz_points where kind = p_kind and target = p_target and reason = case when p_kind = 'venue' then 'visit' else 'attend' end and night >= s0 group by 1) x),
      'st_weekdays', (select coalesce(jsonb_object_agg(w, t), '{}'::jsonb) from (select extract(isodow from night)::int w, count(*) t
                        from public.biz_points where kind = p_kind and target = p_target and reason = case when p_kind = 'venue' then 'visit' else 'attend' end and night >= s0 group by 1) x));
  end if;

  if p_kind = 'venue' then
    res := res || jsonb_build_object(
      'deal_codes',     (select count(*) from public.perk_codes c join public.deals dl on dl.id = c.deal_id where dl.venue_id = p_target and (c.created_at at time zone 'Asia/Nicosia')::date >= s0),
      'deal_used',      (select count(*) from public.perk_codes c join public.deals dl on dl.id = c.deal_id where dl.venue_id = p_target and (c.redeemed_at at time zone 'Asia/Nicosia')::date >= s0),
      'deal_used_prev', (select count(*) from public.perk_codes c join public.deals dl on dl.id = c.deal_id where dl.venue_id = p_target and (c.redeemed_at at time zone 'Asia/Nicosia')::date >= p0 and (c.redeemed_at at time zone 'Asia/Nicosia')::date < s0),
      'deal_list',      (select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'regulars', x.regulars_only, 'given', x.given, 'used', x.used) order by x.used desc, x.given desc), '[]'::jsonb) from (
                          select dl.title, dl.regulars_only, count(c.*) given, count(c.redeemed_at) used from public.deals dl join public.perk_codes c on c.deal_id = dl.id
                          where dl.venue_id = p_target and ((c.created_at at time zone 'Asia/Nicosia')::date >= s0 or (c.redeemed_at at time zone 'Asia/Nicosia')::date >= s0)
                          group by dl.id, dl.title, dl.regulars_only limit 20) x));$a$);
  if position('ci_hours' in f) = 0 or position('deal_list' in f) = 0 then raise exception 'owner_stats edit did not apply'; end if;
  execute f;
end $mig$;
