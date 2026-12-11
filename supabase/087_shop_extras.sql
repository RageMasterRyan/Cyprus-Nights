-- 087: More things to spend points on.
-- Businesses: highlight an event, extra deal slots (6th to 20th, each dearer), thank-you points to Regulars.
-- Members: name styles, plan themes, mission choice, pin a review, passport covers. (The streak freeze already existed.)

alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check check (reason = any (array['visit','new_bar','review','report','achievement','spend','mission','first_review','regular','collection','challenge','adjust','starter','gift']));

-- ===== Businesses =====
create or replace function public._biz_shop() returns table(kind text, item text, price integer, needs_ach text, needs_item text)
language sql immutable set search_path = '' as $$
  select * from (values
  ('venue','slot:2',300,null::text,null::text), ('venue','slot:3',600,null,'slot:2'), ('venue','slot:4',1000,null,'slot:3'),
  ('act','slot:2',300,null,null), ('act','slot:3',600,null,'slot:2'), ('act','slot:4',1000,null,'slot:3'),
  ('venue','ban:flames',150,'v_busy10',null), ('venue','ban:party',300,'v_busy25',null), ('venue','ban:rammed',600,'v_busy50',null),
  ('venue','ban:hundred',200,'v_ci100',null), ('venue','ban:classic',800,'v_ci1000',null), ('venue','ban:talked',150,'v_rev10',null),
  ('venue','ban:fans',150,'v_fol25',null), ('venue','ban:bom',500,'v_bom',null), ('venue','ban:hall',1500,'v_bom10',null),
  ('act','ban:flames',150,'a_busy10',null), ('act','ban:party',300,'a_busy25',null), ('act','ban:rammed',600,'a_busy50',null),
  ('act','ban:spot',150,'a_show10',null), ('act','ban:head',600,'a_show50',null), ('act','ban:week',200,'am_going25',null),
  ('act','ban:tour',800,'a_month250',null), ('act','ban:crowd',300,'a_att50',null), ('act','ban:famous',1500,'a_att500',null),
  ('act','ban:talked',150,'a_rev10',null), ('act','ban:fans',150,'a_fol25',null)) v(kind, item, price, needs_ach, needs_item)
  union all
  select 'venue', 'dslot:' || n, 50 * (n - 4), null, case when n > 6 then 'dslot:' || (n - 1) end from generate_series(6, 20) n
$$;

create or replace function public._deal_limit(p_venue text) returns integer
language sql stable security definer set search_path = '' as $$
  select 5 + (select count(*)::int from public.biz_owned where kind = 'venue' and target = p_venue and item like 'dslot:%')
$$;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.post_deal(text,text,text,date,date,text,text,boolean)'::regprocedure);
  f := replace(f, $a$and to_date >= today) >= 5 then raise exception 'too_many'; end if;$a$, $a$and to_date >= today) >= public._deal_limit(p_venue) then raise exception 'too_many'; end if;$a$);
  if position('_deal_limit' in f) = 0 then raise exception 'post_deal edit did not apply'; end if;
  execute f;
end $mig$;

create table if not exists public.event_highlights (
  event_id uuid primary key references public.events(id) on delete cascade,
  kind text not null check (kind in ('venue','act')),
  target text not null,
  bought_at timestamptz not null default now()
);
alter table public.event_highlights enable row level security;
drop policy if exists "highlights are public" on public.event_highlights;
create policy "highlights are public" on public.event_highlights for select using (true);

create or replace function public.highlight_event(p_event uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare e public.events; k text; t text; bal int; today date := (now() at time zone 'Asia/Nicosia')::date; price int := 100;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  select * into e from public.events where id = p_event;
  if not found or e.cancelled_at is not null or e.event_date < today then raise exception 'not_upcoming'; end if;
  if public._biz_owner_ok('venue', e.venue_id) then k := 'venue'; t := e.venue_id;
  else select 'act', a into k, t from unnest(coalesce(e.act_ids, '{}')) a where public._biz_owner_ok('act', a) limit 1; end if;
  if k is null then raise exception 'not_owner'; end if;
  perform pg_advisory_xact_lock(hashtext('biz:' || k || ':' || t));
  if exists (select 1 from public.event_highlights where event_id = p_event) then raise exception 'already_owned'; end if;
  if (select count(*) from public.event_highlights h join public.events x on x.id = h.event_id where h.kind = k and h.target = t and x.event_date >= today) >= 3 then raise exception 'too_many'; end if;
  bal := public._biz_balance(k, t) - public._biz_reserved(k, t);
  if bal < price then raise exception 'not_enough_points'; end if;
  insert into public.biz_points (kind, target, amount, reason, ref) values (k, t, -price, 'spend', 'highlight:' || p_event);
  insert into public.event_highlights (event_id, kind, target) values (p_event, k, t);
  return bal - price;
end $$;
revoke all on function public.highlight_event(uuid) from public, anon;
grant execute on function public.highlight_event(uuid) to authenticated;

create or replace function public.thank_regulars(p_venue text, p_each integer, p_msg text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); mo date := date_trunc('month', now() at time zone 'Asia/Nicosia')::date; n int; bal int; cost int;
        tid text := 'thanks:' || p_venue || ':' || extract(epoch from clock_timestamp())::bigint; vname text; msg text := left(btrim(coalesce(p_msg, '')), 140);
begin
  if not public._biz_owner_ok('venue', p_venue) then raise exception 'not_owner'; end if;
  if p_each not in (5, 10, 25) then raise exception 'bad_request'; end if;
  perform pg_advisory_xact_lock(hashtext('biz:venue:' || p_venue));
  if exists (select 1 from public.biz_points where kind = 'venue' and target = p_venue and reason = 'spend' and ref like 'thanks:%' and created_at > now() - interval '7 days') then raise exception 'too_soon'; end if;
  create temp table if not exists _thx (user_id uuid primary key) on commit drop;
  delete from _thx;
  insert into _thx select distinct r.user_id from (select user_id from public._regulars(p_venue, mo) union select user_id from public._regulars(p_venue, (mo - interval '1 month')::date)) r
    where r.user_id <> uid and r.user_id is not null;
  select count(*) into n from _thx;
  if n = 0 then raise exception 'no_regulars'; end if;
  cost := n * p_each;
  bal := public._biz_balance('venue', p_venue) - public._biz_reserved('venue', p_venue);
  if bal < cost then raise exception 'not_enough_points'; end if;
  select name into vname from public.venues where id = p_venue;
  insert into public.biz_points (kind, target, amount, reason, ref) values ('venue', p_venue, -cost, 'spend', tid);
  insert into public.points_ledger (user_id, amount, reason, ref) select user_id, p_each, 'gift', tid from _thx;
  insert into public.notifications (user_id, kind, body, venue_id)
  select user_id, 'regular_thanks', left('🎁 ' || vname || ' says thanks to its Regulars: +' || p_each || ' points for you.' || case when msg <> '' then ' “' || msg || '”' else '' end, 400), p_venue from _thx;
  return jsonb_build_object('people', n, 'cost', cost, 'left', bal - cost);
end $$;
revoke all on function public.thank_regulars(text,integer,text) from public, anon;
grant execute on function public.thank_regulars(text,integer,text) to authenticated;

-- How many Regulars a thank-you would reach, and when the next one is allowed
create or replace function public.thanks_info(p_venue text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare mo date := date_trunc('month', now() at time zone 'Asia/Nicosia')::date; last timestamptz;
begin
  if not public._biz_owner_ok('venue', p_venue) then raise exception 'not_owner'; end if;
  select max(created_at) into last from public.biz_points where kind = 'venue' and target = p_venue and reason = 'spend' and ref like 'thanks:%';
  return jsonb_build_object('regulars', (select count(distinct r.user_id) from (select user_id from public._regulars(p_venue, mo) union select user_id from public._regulars(p_venue, (mo - interval '1 month')::date)) r where r.user_id <> (select auth.uid())),
    'last', last, 'next', case when last > now() - interval '7 days' then last + interval '7 days' end,
    'slots', public._deal_limit(p_venue));
end $$;
revoke all on function public.thanks_info(text) from public, anon;
grant execute on function public.thanks_info(text) to authenticated;

-- ===== Members =====
alter table public.profiles add column if not exists name_style text, add column if not exists cover text, add column if not exists pinned_review uuid;
grant update (name_style, cover) on public.profiles to authenticated;
alter table public.night_plans add column if not exists theme text;
alter table public.missions add column if not exists options text[];

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._shop_price(text)'::regprocedure);
  f := replace(f, $a$when 'freeze' then 15$a$, $a$when 'freeze' then 15
    when 'name:gold' then 60 when 'name:sunset' then 80 when 'name:neon' then 100 when 'name:glow' then 150
    when 'theme:beach' then 30 when 'theme:xmas' then 30 when 'theme:birthday' then 30 when 'theme:neon' then 30
    when 'pin' then 50 when 'cover:aegean' then 80 when 'cover:sunset' then 80 when 'cover:midnight' then 80 when 'cover:gold' then 80$a$);
  if position('cover:gold' in f) = 0 then raise exception '_shop_price edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.buy_item(text)'::regprocedure);
  f := replace(f, $a$  perform public._spend(uid, price, p_item);
  insert into public.owned_items (user_id, item) values (uid, p_item);$a$, $a$  if p_item = 'cover:gold' and public._member_level((select coalesce(sum(amount), 0)::int from public.points_ledger where user_id = uid and (amount > 0 or reason = 'adjust'))) < 10 then raise exception 'needs_level_10'; end if;
  perform public._spend(uid, price, p_item);
  insert into public.owned_items (user_id, item) values (uid, p_item);
  if p_item like 'name:%' then update public.profiles set name_style = substr(p_item, 6) where id = uid; end if;
  if p_item like 'cover:%' then update public.profiles set cover = substr(p_item, 7) where id = uid; end if;$a$);
  if position('needs_level_10' in f) = 0 then raise exception 'buy_item edit did not apply'; end if;
  execute f;
end $mig$;

create or replace function public._member_style(p_uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.name_style from public.profiles p where p.id = p_uid and p.name_style is not null
     and exists (select 1 from public.owned_items o where o.user_id = p_uid and o.item = 'name:' || p.name_style)
$$;
create or replace function public._member_cover(p_uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.cover from public.profiles p where p.id = p_uid and p.cover is not null
     and exists (select 1 from public.owned_items o where o.user_id = p_uid and o.item = 'cover:' || p.cover)
$$;
create or replace function public._member_pinned(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', r.kind, 'target', r.target_id, 'venue', r.venue_id, 'rating', r.rating, 'body', left(coalesce(r.body, ''), 400), 'date', r.visit_date)
  from public.profiles p join public.reviews r on r.id = p.pinned_review join public.review_authors ra on ra.review_id = r.id and ra.user_id = p_uid
  where p.id = p_uid and r.shown_as = 'name' and exists (select 1 from public.owned_items o where o.user_id = p_uid and o.item = 'pin')
$$;

create or replace function public.review_name_styles() returns table(review_id uuid, style text)
language sql stable security definer set search_path = '' as $$
  select r.id, public._member_style(ra.user_id) from public.reviews r join public.review_authors ra on ra.review_id = r.id
  where r.shown_as = 'name' and public._member_style(ra.user_id) is not null
$$;
grant execute on function public.review_name_styles() to anon, authenticated;

create or replace function public.set_pinned_review(p_review uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_review is not null then
    if not exists (select 1 from public.owned_items where user_id = uid and item = 'pin') then raise exception 'needs_pin'; end if;
    if not exists (select 1 from public.reviews r join public.review_authors ra on ra.review_id = r.id where r.id = p_review and ra.user_id = uid and r.shown_as = 'name') then raise exception 'not_yours'; end if;
  end if;
  update public.profiles set pinned_review = p_review where id = uid;
end $$;
revoke all on function public.set_pinned_review(uuid) from public, anon;
grant execute on function public.set_pinned_review(uuid) to authenticated;

-- My named reviews, to choose one to pin
create or replace function public.my_named_reviews() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'target', r.target_id, 'rating', r.rating, 'body', left(coalesce(r.body,''), 120), 'date', r.visit_date) order by r.created_at desc), '[]')
  from public.reviews r join public.review_authors ra on ra.review_id = r.id where ra.user_id = (select auth.uid()) and r.shown_as = 'name'
$$;
revoke all on function public.my_named_reviews() from public, anon;
grant execute on function public.my_named_reviews() to authenticated;

create or replace function public.set_plan_theme(p_id uuid, p_theme text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from public.night_plans where id = p_id and user_id = uid) then raise exception 'not_found'; end if;
  if p_theme is not null and not exists (select 1 from public.owned_items where user_id = uid and item = 'theme:' || p_theme) then raise exception 'needs_theme'; end if;
  update public.night_plans set theme = p_theme where id = p_id;
end $$;
revoke all on function public.set_plan_theme(uuid,text) from public, anon;
grant execute on function public.set_plan_theme(uuid,text) to authenticated;

-- Mission choice: pay 15 points to see 3 bars, then pick one
create or replace function public.mission_choices() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); wk date := public._cy_week(); m public.missions; likes text[]; dislikes text[]; refs text[]; opts text[];
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform 1 from public.profiles where id = uid for update;
  select * into m from public.missions where user_id = uid and week = wk for update;
  if not found then raise exception 'no_mission'; end if;
  if m.visited_at is not null then raise exception 'already_visited'; end if;
  select coalesce(like_districts,'{}'), coalesce(dislike_districts,'{}'), coalesce(refuses,'{}') into likes, dislikes, refs from public.profiles where id = uid;
  select array_agg(id) into opts from (select x.id from public.venues x
   where not x.test_only and coalesce(x.website,'') <> '' and x.claimed_by is distinct from uid and x.id <> m.venue_id
     and not (x.district = any(dislikes)) and (cardinality(likes) = 0 or x.district = any(likes)) and not (coalesce(x.tags,'{}') && refs)
   order by (exists (select 1 from public.stamps st where st.user_id = uid and st.venue_id = x.id)), random() limit 3) c;
  if coalesce(cardinality(opts), 0) = 0 then raise exception 'nothing_else'; end if;
  perform public._spend(uid, 15, 'mission_pick:' || wk);
  update public.missions set options = opts where user_id = uid and week = wk returning * into m;
  return public._mission_json(m);
end $$;
revoke all on function public.mission_choices() from public, anon;
grant execute on function public.mission_choices() to authenticated;

create or replace function public.choose_mission(p_venue text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); wk date := public._cy_week(); m public.missions;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into m from public.missions where user_id = uid and week = wk for update;
  if not found then raise exception 'no_mission'; end if;
  if m.visited_at is not null then raise exception 'already_visited'; end if;
  if not (p_venue = any(coalesce(m.options, '{}'))) then raise exception 'not_an_option'; end if;
  update public.missions set venue_id = p_venue, options = null, swapped = true where user_id = uid and week = wk returning * into m;
  return public._mission_json(m);
end $$;
revoke all on function public.choose_mission(text) from public, anon;
grant execute on function public.choose_mission(text) to authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._mission_json(public.missions)'::regprocedure);
  f := replace(f, $a$'bonus_visit', 15,$a$, $a$'bonus_visit', 15, 'options', to_jsonb(m.options), 'pick_cost', 15,$a$);
  if position('pick_cost' in f) = 0 then raise exception '_mission_json edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.leaderboard(text)'::regprocedure);
  f := replace(f, $a$'frame', case when exists (select 1 from public.owned_items o where o.user_id = r.user_id and o.item = 'frame:' || r.frame) then r.frame end,$a$,
                  $a$'frame', case when exists (select 1 from public.owned_items o where o.user_id = r.user_id and o.item = 'frame:' || r.frame) then r.frame end, 'style', public._member_style(r.user_id),$a$);
  if position('_member_style' in f) = 0 then raise exception 'leaderboard edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.friends_board(text)'::regprocedure);
  f := replace(f, $a$'name', x.username, 'frame', x.frame,$a$, $a$'name', x.username, 'frame', x.frame, 'style', public._member_style(x.id),$a$);
  if position('_member_style' in f) = 0 then raise exception 'friends_board edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.public_profile(text)'::regprocedure);
  f := replace(f, $a$      'banner', (select public._member_banner(p.id) from p),$a$, $a$      'banner', (select public._member_banner(p.id) from p),
      'style', (select public._member_style(p.id) from p), 'cover', (select public._member_cover(p.id) from p), 'pinned', (select public._member_pinned(p.id) from p),$a$);
  if position('_member_pinned' in f) = 0 then raise exception 'public_profile edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.my_passport()'::regprocedure);
  f := replace(f, $a$    'frame', (select frame from public.profiles where id = uid),$a$, $a$    'frame', (select frame from public.profiles where id = uid),
    'style', (select name_style from public.profiles where id = uid), 'cover', (select cover from public.profiles where id = uid), 'pinned_review', (select pinned_review from public.profiles where id = uid),$a$);
  if position('pinned_review' in f) = 0 then raise exception 'my_passport edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.get_shared_plan'::regproc);
  f := replace(f, $a$return jsonb_build_object('id', p.id, 'name', p.name, 'date', p.plan_date, 'stops', p.stops, 'taxi', p.taxi_id,$a$,
                  $a$return jsonb_build_object('id', p.id, 'name', p.name, 'date', p.plan_date, 'stops', p.stops, 'taxi', p.taxi_id, 'theme', p.theme,$a$);
  if position('''theme''' in f) = 0 then raise exception 'get_shared_plan edit did not apply'; end if;
  execute f;
end $mig$;

-- Phone notifications for thank-yous (applied as regular_thanks_push): _queue_push links 'regular_thanks' to the bar,
-- and _push_title gives it the title "A thank-you from your bar".
