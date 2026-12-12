-- 090: Animated frames and name colours, the Beta Founder limited collectible, and the Hall of Fame.
-- Prices: frames fire/ice/leaves 400, lightning 500, sparkle (sparkling gold) 750, aurora 1000, diamond 1500, arcane 3000;
-- name colours fire/ice/leaves 300, lightning 400, sparkle 600, aurora 800, diamond 1200, arcane 2500; founder 1000.
create or replace function public._shop_price(p_item text) returns integer
language sql immutable set search_path = '' as $$
  select case p_item
    when 'frame:gold' then 25 when 'frame:sunset' then 25 when 'frame:neon' then 25 when 'frame:legend' then 60
    when 'frame:fire' then 400 when 'frame:ice' then 400 when 'frame:leaves' then 400 when 'frame:lightning' then 500
    when 'frame:sparkle' then 750 when 'frame:aurora' then 1000 when 'frame:diamond' then 1500 when 'frame:arcane' then 3000
    when 'slot:2' then 30 when 'slot:3' then 50
    when 'freeze' then 15
    when 'name:gold' then 60 when 'name:sunset' then 80 when 'name:neon' then 100 when 'name:glow' then 150
    when 'name:fire' then 300 when 'name:ice' then 300 when 'name:leaves' then 300 when 'name:lightning' then 400
    when 'name:sparkle' then 600 when 'name:aurora' then 800 when 'name:diamond' then 1200 when 'name:arcane' then 2500
    when 'theme:beach' then 30 when 'theme:xmas' then 30 when 'theme:birthday' then 30 when 'theme:neon' then 30
    when 'pin' then 50 when 'cover:aegean' then 80 when 'cover:sunset' then 80 when 'cover:midnight' then 80 when 'cover:gold' then 80
    when 'photos:1' then 250 when 'photos:4' then 1000 when 'video' then 2500
    when 'founder' then 1000
    else (select price from public._member_banners() where item = p_item) end
$$;

-- Switches the app can read (for now only 'beta': while it's on, the Beta Founder collectible can be bought)
create table if not exists public.app_flags (key text primary key, on_ boolean not null default false, changed_at timestamptz not null default now());
alter table public.app_flags enable row level security;
drop policy if exists "app flags public read" on public.app_flags;
create policy "app flags public read" on public.app_flags for select using (true);
grant select on public.app_flags to anon, authenticated;
insert into public.app_flags (key, on_) values ('beta', true) on conflict (key) do nothing;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.buy_item(text)'::regprocedure);
  f := replace(f, $a$  if p_item = 'video' then raise exception 'not_available'; end if;$a$, $a$  if p_item = 'video' then raise exception 'not_available'; end if;
  if p_item = 'founder' and not coalesce((select on_ from public.app_flags where key = 'beta'), false) then raise exception 'no_longer_available'; end if;$a$);
  if position('no_longer_available' in f) = 0 then raise exception 'buy_item edit did not apply'; end if;
  execute f;
end $mig$;

-- Display names of Beta Founders, for the badge next to their name
create or replace function public.beta_founders() returns setof text
language sql stable security definer set search_path = '' as $$
  select p.username from public.owned_items o join public.profiles p on p.id = o.user_id where o.item = 'founder' and p.username is not null
$$;
grant execute on function public.beta_founders() to anon, authenticated;

-- Hall of Fame: members who finished first on the island-wide points leaderboard in 3 or more different months,
-- most recently active first. Members hidden from the leaderboard are left out. Never shows where anyone went.
create or replace function public.hall_of_fame() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', h.username, 'wins', h.wins, 'last_win', h.last_win, 'last_checkin', h.last_checkin,
      'frame', h.frame, 'style', h.style) order by h.last_checkin desc nulls last, h.wins desc), '[]')
  from (
    select p.username, count(distinct a.month)::int wins, max(a.month) last_win,
      (select max(v.started_at) from public.visits v where v.user_id = p.id) last_checkin,
      case when exists (select 1 from public.owned_items o where o.user_id = p.id and o.item = 'frame:' || p.frame) then p.frame end frame,
      public._member_style(p.id) style
    from public.lb_awards a join public.profiles p on p.id::text = a.target
    where a.kind = 'member' and a.code = 'm1' and p.username is not null and p.on_leaderboard
    group by p.id, p.username, p.frame having count(distinct a.month) >= 3) h
$$;
grant execute on function public.hall_of_fame() to anon, authenticated;
