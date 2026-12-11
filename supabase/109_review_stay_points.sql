-- 109: review points depend on how long the stay was, plus stay-length achievements.
-- Manual stays (confirmed by hand after 30 min) earn 5, as before.
-- Automatic stays earn more the longer they lasted: <60 min 6, <90 8, <120 10, <180 14, 3 h+ 20.

create or replace function public._review_stay_pts(p_mins int, p_auto boolean) returns int
language sql immutable set search_path = '' as $$
  select case when not coalesce(p_auto, false) or p_mins is null then 5
              when p_mins < 60 then 6 when p_mins < 90 then 8 when p_mins < 120 then 10
              when p_mins < 180 then 14 else 20 end $$;

create or replace function public._points_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p int;
begin
  select public._review_stay_pts(r.visit_minutes, r.visit_auto) into p from public.reviews r where r.id = new.review_id;
  perform public._give_points(new.user_id, coalesce(p, 5), 'review', new.review_id::text);
  return null;
end $$;

-- An automatic visit can end after the review was written; then the review's stay length grows.
create or replace function public._review_stay_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p int := public._review_stay_pts(new.visit_minutes, new.visit_auto); a record;
begin
  update public.points_ledger set amount = p where reason = 'review' and ref = new.id::text and amount <> p;
  update public.points_held set amount = p where reason = 'review' and ref = new.id::text and amount <> p;
  for a in select user_id from public.review_authors where review_id = new.id loop
    perform public._award(a.user_id);
  end loop;
  return null;
end $$;
revoke all on function public._review_stay_changed() from public, anon, authenticated;
drop trigger if exists reviews_stay_changed on public.reviews;
create trigger reviews_stay_changed after update of visit_minutes, visit_auto on public.reviews
  for each row when (old.visit_minutes is distinct from new.visit_minutes or old.visit_auto is distinct from new.visit_auto)
  execute function public._review_stay_changed();

-- Bring existing review points in line.
update public.points_ledger l set amount = public._review_stay_pts(r.visit_minutes, r.visit_auto)
  from public.reviews r where l.reason = 'review' and l.ref = r.id::text and l.amount <> public._review_stay_pts(r.visit_minutes, r.visit_auto);

-- Stay-length achievements (automatic stays only: hand-confirmed stays only prove 30 minutes).
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._achv_def()'::regprocedure);
  f := replace(f, $a$('trailblazer','Trailblazer'$a$, $a$('stayed_while','Stayed a While','silver',1,'life','stay90'), ('l_stay90_10','In No Rush','gold',10,'life','stay90'),
  ('settled_in','Settled In','gold',1,'life','stay180'), ('l_stay180_10','Closing Time Crew','legend',10,'life','stay180'),
  ('m_stay90_3','Long Nights','silver',3,'month','stay90'),
  ('trailblazer','Trailblazer'$a$);
  if position('stayed_while' in f) = 0 then raise exception '_achv_def edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._achv_life(uuid)'::regprocedure);
  f := replace(f, $a$  union all select 'trail',$a$, $a$  union all select 'stay90', (select count(*) from public.review_authors ra join public.reviews r on r.id = ra.review_id
              where ra.user_id = p_uid and r.visit_auto and r.visit_minutes >= 90)::int
  union all select 'stay180', (select count(*) from public.review_authors ra join public.reviews r on r.id = ra.review_id
              where ra.user_id = p_uid and r.visit_auto and r.visit_minutes >= 180)::int
  union all select 'trail',$a$);
  if position('stay180' in f) = 0 then raise exception '_achv_life edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._achv_occ(uuid)'::regprocedure);
  f := replace(f, $a$  union all select 'hats',$a$, $a$  union all select 'stay90', date_trunc('month', (r.created_at at time zone 'Asia/Nicosia'))::date, count(*)::int
    from public.review_authors ra join public.reviews r on r.id = ra.review_id
    where ra.user_id = p_uid and r.visit_auto and r.visit_minutes >= 90 group by 2
  union all select 'hats',$a$);
  if position('stay90' in f) = 0 then raise exception '_achv_occ edit did not apply'; end if;
  execute f;
end $mig$;
