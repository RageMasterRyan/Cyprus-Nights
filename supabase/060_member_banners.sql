-- 060: Achievement banners for visitors, bought with points like frames. Each needs its achievement unlocked first.
-- A banner shows on the person's trophy page, the leaderboard and their named reviews, only while they own it.
alter table public.profiles add column if not exists banner text;
grant update (banner) on public.profiles to authenticated;

create or replace function public._member_banners()
 returns table(item text, price integer, needs_ach text)
 language sql immutable set search_path to '' as $$
  values ('ban:owl',30,'night_owl'), ('ban:triple',50,'triple'), ('ban:marathon',80,'marathon'), ('ban:party',80,'m_visits20'),
         ('ban:explorer',50,'m_new8'), ('ban:xmas',50,'xmas'), ('ban:countdown',80,'countdown'), ('ban:trail',50,'trailblazer'),
         ('ban:critic',50,'critic'), ('ban:voice',80,'voice'), ('ban:superfan',80,'superfan'), ('ban:season',80,'weekend_12'),
         ('ban:legend',80,'legend'), ('ban:island',120,'island'), ('ban:dream',120,'l_visits500') $$;

create or replace function public._shop_price(p_item text)
 returns integer language sql immutable set search_path to '' as $function$
  select case p_item
    when 'frame:gold' then 25 when 'frame:sunset' then 25 when 'frame:neon' then 25 when 'frame:legend' then 60
    when 'slot:2' then 30 when 'slot:3' then 50
    when 'freeze' then 15 else (select price from public._member_banners() where item = p_item) end
$function$;

create or replace function public.buy_item(p_item text)
 returns text language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); price int := public._shop_price(p_item); need text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if price is null then raise exception 'unknown_item'; end if;
  if p_item = 'freeze' then
    if (select count(*) from public.streak_freezes where user_id = uid and used_week is null) >= 2 then raise exception 'freeze_limit'; end if;
    perform public._spend(uid, price, 'freeze');
    insert into public.streak_freezes (user_id) values (uid);
    return 'ok';
  end if;
  if exists (select 1 from public.owned_items where user_id = uid and item = p_item) then raise exception 'already_owned'; end if;
  if p_item = 'slot:3' and not exists (select 1 from public.owned_items where user_id = uid and item = 'slot:2') then raise exception 'needs_slot_2'; end if;
  select needs_ach into need from public._member_banners() where item = p_item;
  if need is not null and not exists (select 1 from public.achievements where user_id = uid and code = need) then raise exception 'needs_achievement'; end if;
  perform public._spend(uid, price, p_item);
  insert into public.owned_items (user_id, item) values (uid, p_item);
  if p_item like 'frame:%' then update public.profiles set frame = substr(p_item, 7) where id = uid; end if;
  if p_item like 'ban:%' then update public.profiles set banner = substr(p_item, 5) where id = uid; end if;
  return 'ok';
end $function$;

-- The banner a person shows, only if they own it
create or replace function public._member_banner(p_uid uuid) returns text
 language sql stable security definer set search_path to '' as $$
  select p.banner from public.profiles p where p.id = p_uid and p.banner is not null
     and exists (select 1 from public.owned_items o where o.user_id = p_uid and o.item = 'ban:' || p.banner) $$;
revoke all on function public._member_banner(uuid) from public, anon, authenticated;

drop function if exists public.review_flair();
create function public.review_flair()
 returns table(review_id uuid, badge text, badges text[], frame text, earned integer, reps jsonb, regular boolean, name text, banner text)
 language sql stable security definer set search_path to '' as $function$
  select r.id,
         case when exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = p.badge) then p.badge end,
         coalesce((select array_agg(b) from unnest(p.badges) b where exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = b)), '{}'),
         case when exists (select 1 from public.owned_items o where o.user_id = ra.user_id and o.item = 'frame:' || p.frame) then p.frame end,
         coalesce((select sum(amount) from public.points_ledger l where l.user_id = ra.user_id and (l.amount > 0 or l.reason = 'adjust')), 0)::int,
         public._achv_repeats(ra.user_id),
         r.kind = 'venue' and r.visit_date is not null and exists (
           select 1 from public._regulars(r.target_id, public._cy_month(r.visit_date)) g where g.user_id = ra.user_id),
         p.username,
         public._member_banner(ra.user_id)
  from public.reviews r
  join public.review_authors ra on ra.review_id = r.id
  join public.profiles p on p.id = ra.user_id
  where r.shown_as = 'name' and p.username is not null;
$function$;
grant execute on function public.review_flair() to anon, authenticated;

do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.public_profile(text)'::regprocedure);
  d := replace(d, $a$      'frame', (select case$a$, $a$      'banner', (select public._member_banner(p.id) from p),
      'frame', (select case$a$);
  if position('_member_banner' in d) = 0 then raise exception 'profile edit'; end if;
  execute d;
  d := pg_get_functiondef('public.leaderboard(text)'::regprocedure);
  d := replace(d, $a$                         'reps', public._achv_repeats(r.user_id),$a$, $a$                         'reps', public._achv_repeats(r.user_id), 'banner', public._member_banner(r.user_id),$a$);
  if position('_member_banner' in d) = 0 then raise exception 'leaderboard edit'; end if;
  execute d;
  d := pg_get_functiondef('public.friends_board(text)'::regprocedure);
  d := replace(d, $a$'frame', x.frame, 'badge', x.badge,$a$, $a$'frame', x.frame, 'badge', x.badge, 'banner', public._member_banner(x.id),$a$);
  if position('_member_banner' in d) = 0 then raise exception 'friends edit'; end if;
  execute d;
  d := pg_get_functiondef('public.my_passport()'::regprocedure);
  d := replace(d, $a$    'frame', (select frame from public.profiles where id = uid),$a$, $a$    'frame', (select frame from public.profiles where id = uid),
    'banner', (select banner from public.profiles where id = uid),$a$);
  if position('''banner''' in d) = 0 then raise exception 'passport edit'; end if;
  execute d;
end $mig$;
