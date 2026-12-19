-- 193: One person counts once in a rating.
-- If someone reviews the same bar or act on several visits, their reviews are averaged first and that
-- average counts as one review in the overall rating (and in "needs at least 3 reviews").
-- Each review gets a `rater` tag: a salted hash of (person, kind, place). It is the same for one
-- person's reviews of one place and different for every other place, so it can't be used to follow
-- someone around the app, and the salt is private so it can't be worked back to an account.

create table if not exists public._rater_salt (salt text not null);
alter table public._rater_salt enable row level security; -- no policies
revoke all on public._rater_salt from public, anon, authenticated;
insert into public._rater_salt (salt) select md5(random()::text || clock_timestamp()::text || random()::text) where not exists (select 1 from public._rater_salt);

alter table public.reviews add column if not exists rater text;

create or replace function public._rater_of(p_user uuid, p_kind text, p_target text) returns text
language sql stable security definer set search_path = '' as $$
  select left(md5((select salt from public._rater_salt limit 1) || ':' || p_user::text || ':' || p_kind || ':' || p_target), 16)
$$;
revoke all on function public._rater_of(uuid, text, text) from public, anon, authenticated;

create or replace function public._review_rater() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.reviews r set rater = public._rater_of(new.user_id, r.kind, r.target_id) where r.id = new.review_id;
  return new;
end $$;
drop trigger if exists review_authors_rater on public.review_authors;
create trigger review_authors_rater after insert or update of user_id on public.review_authors for each row execute function public._review_rater();

update public.reviews r set rater = public._rater_of(a.user_id, r.kind, r.target_id) from public.review_authors a where a.review_id = r.id and r.rater is distinct from public._rater_of(a.user_id, r.kind, r.target_id);

-- rater_avg(rater, rating): average of each person's own average. Callers pass coalesce(rater, id::text),
-- so a review with no rater counts on its own.
create or replace function public._rater_avg_step(st jsonb, p_rater text, p_rating numeric) returns jsonb
language sql immutable as $$
  select case when p_rating is null or p_rater is null then st else
    jsonb_set(st, array[p_rater], jsonb_build_array(coalesce((st -> p_rater ->> 0)::numeric, 0) + p_rating, coalesce((st -> p_rater ->> 1)::numeric, 0) + 1)) end
$$;
create or replace function public._rater_avg_final(st jsonb) returns numeric
language sql immutable as $$
  select avg((v ->> 0)::numeric / (v ->> 1)::numeric) from jsonb_each(st) e(k, v)
$$;
drop aggregate if exists public.rater_avg(text, numeric);
create aggregate public.rater_avg(text, numeric) (sfunc = public._rater_avg_step, stype = jsonb, finalfunc = public._rater_avg_final, initcond = '{}');

-- use it everywhere a review rating is averaged, and count people, not reviews, for "at least 3"
do $$ declare src text; begin
  src := pg_get_functiondef('public._lb_scores_raw(text,text,date,date)'::regprocedure);
  src := replace(src, 'round(avg(r.rating), 2) from public.reviews r where p_metric = ''rating''', 'round(public.rater_avg(coalesce(r.rater, r.id::text), r.rating), 2) from public.reviews r where p_metric = ''rating''');
  src := replace(src, '(r.created_at at time zone ''Asia/Nicosia'')::date < p_to group by 1 having count(*) >= 3', '(r.created_at at time zone ''Asia/Nicosia'')::date < p_to group by 1 having count(distinct coalesce(r.rater, r.id::text)) >= 3');
  execute src;

  src := pg_get_functiondef('public.owner_insights_plus(text,text,integer)'::regprocedure);
  src := replace(src, 'round(avg(rating), 1) av, count(*) n', 'round(public.rater_avg(coalesce(rater, id::text), rating), 1) av, count(distinct coalesce(rater, id::text)) n');
  src := replace(src, '(select avg(r.rating) from public.reviews r', '(select public.rater_avg(coalesce(r.rater, r.id::text), r.rating) from public.reviews r');
  src := replace(src, '(select round(avg(r.rating), 2) from public.reviews r', '(select round(public.rater_avg(coalesce(r.rater, r.id::text), r.rating), 2) from public.reviews r');
  src := replace(src, '(select round(avg(r.rating), 1) from public.reviews r', '(select round(public.rater_avg(coalesce(r.rater, r.id::text), r.rating), 1) from public.reviews r');
  execute src;

  src := pg_get_functiondef('public.report_card(text,text,date)'::regprocedure);
  src := replace(src, '(select round(avg(rating), 2) from public.reviews', '(select round(public.rater_avg(coalesce(rater, id::text), rating), 2) from public.reviews');
  execute src;
end $$;
