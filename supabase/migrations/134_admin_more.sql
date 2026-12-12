-- 134: settings admins can change without an upload (feature switches, prices, achievement points, texts),
-- messages to one district, undo for simple admin actions, and spreadsheet downloads.
create table if not exists public.app_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, value) values ('features', '{}'), ('prices', '{}'), ('biz_prices', '{}'), ('achv_points', '{}'), ('texts', '{}') on conflict do nothing;

create or replace function public._setting(p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select value from public.app_settings where key = p_key), '{}'::jsonb) $$;
revoke all on function public._setting(text) from public, anon, authenticated;
create or replace function public._feature_on(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((public._setting('features')->>p_name)::boolean, true) $$;
revoke all on function public._feature_on(text) from public, anon, authenticated;

-- Everyone may read the settings (nothing secret in them)
create or replace function public.app_settings_public() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.app_settings $$;
grant execute on function public.app_settings_public() to anon, authenticated;

create or replace function public.admin_set_setting(p_key text, p_value jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare before jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_key not in ('features','prices','biz_prices','achv_points','texts') or jsonb_typeof(p_value) <> 'object' then raise exception 'bad_setting'; end if;
  before := public._setting(p_key);
  perform public._admin_log('admin_set_setting', jsonb_build_object('p_key', p_key, 'p_value', p_value, 'before', before),
    'Changed ' || case p_key when 'features' then 'feature switches' when 'prices' then 'member shop prices' when 'biz_prices' then 'business shop prices' when 'achv_points' then 'achievement points' else 'app texts' end);
  insert into public.app_settings (key, value, updated_at) values (p_key, p_value, now()) on conflict (key) do update set value = excluded.value, updated_at = now();
  return p_value;
end $$;
revoke all on function public.admin_set_setting(text, jsonb) from public, anon;
grant execute on function public.admin_set_setting(text, jsonb) to authenticated;

-- Prices and achievement points: an admin override wins over the built-in value
create or replace function public._shop_price(p_item text) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((public._setting('prices')->>p_item)::int, (select price from public._style_catalog() c where c.item = p_item), case p_item
    when 'slot:2' then 60 when 'slot:3' then 150 when 'slot:4' then 400 when 'slot:5' then 900
    when 'freeze' then 20 when 'tagline' then 300
    when 'theme:beach' then 25 when 'theme:xmas' then 25 when 'theme:birthday' then 25 when 'theme:neon' then 25
    when 'pin' then 40 when 'cover:aegean' then 100 when 'cover:sunset' then 100 when 'cover:midnight' then 100 when 'cover:gold' then 250
    when 'photos:1' then 250 when 'photos:4' then 1000 when 'video' then 2500
    when 'founder' then 150
    else (select price from public._member_banners() where item = p_item) end) $$;
create or replace function public._achv_points(p_code text) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((public._setting('achv_points')->>p_code)::int, (select case when period = 'life' then case tier when 'bronze' then 25 when 'silver' then 60 when 'gold' then 125 when 'legend' then 250 end
                               else case tier when 'bronze' then 10 when 'silver' then 25 when 'gold' then 50 when 'legend' then 100 end end
                   from public._achv_def() where code = p_code), 0) $$;

-- Feature switches are enforced here too, not only hidden in the app; business prices can be overridden
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.send_friend_message(text,text)'::regprocedure);
  f := replace(f, $a$if uid is null then raise exception 'sign_in_required'; end if;$a$, $a$if uid is null then raise exception 'sign_in_required'; end if;
  if not public._feature_on('messages') then raise exception 'feature_off'; end if;$a$);
  if position('feature_off' in f) = 0 then raise exception 'send_friend_message edit failed'; end if; execute f;
  f := pg_get_functiondef('public.buy_item(text)'::regprocedure);
  f := replace(f, $a$if price is null then raise exception 'unknown_item'; end if;$a$, $a$if price is null then raise exception 'unknown_item'; end if;
  if not public._feature_on('shop') then raise exception 'feature_off'; end if;$a$);
  if position('feature_off' in f) = 0 then raise exception 'buy_item edit failed'; end if; execute f;
  f := pg_get_functiondef('public.biz_buy(text,text,text)'::regprocedure);
  f := replace(f, $a$if not found then raise exception 'unknown_item'; end if;$a$, $a$if not found then raise exception 'unknown_item'; end if;
  if not public._feature_on('shop') then raise exception 'feature_off'; end if;
  it.price := coalesce((public._setting('biz_prices')->>(p_kind || ':' || p_item))::int, it.price);$a$);
  if position('feature_off' in f) = 0 then raise exception 'biz_buy edit failed'; end if; execute f;
end $mig$;

-- Messages: one district's members (checked in there in the last 90 days, or marked it as a favourite district),
-- or the owners of bars in one district. "Every owner" now uses verified claims.
create or replace function public.admin_send_message(p_audience text, p_username text, p_body text) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); b text := btrim(coalesce(p_body, '')); target uuid; n int; dist text := btrim(coalesce(p_username, ''));
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  perform public._admin_log('admin_send_message', jsonb_build_object('p_audience', p_audience, 'p_username', p_username, 'p_body', p_body));
  if length(b) < 3 or length(b) > 500 then raise exception 'bad_message'; end if;
  if p_audience = 'member' then
    select id into target from public.profiles where lower(username) = lower(dist);
    if target is null then raise exception 'no_such_member'; end if;
    insert into public.notifications (user_id, body, kind) values (target, b, 'admin_message');
    n := 1;
  elsif p_audience = 'all' then
    insert into public.notifications (user_id, body, kind) select p.id, b, 'admin_message' from public.profiles p;
    get diagnostics n = row_count;
  elsif p_audience = 'owners' then
    insert into public.notifications (user_id, body, kind)
    select distinct user_id, b, 'admin_message' from public.claims where status = 'verified';
    get diagnostics n = row_count;
  elsif p_audience = 'district' then
    if not exists (select 1 from public.venues where district = dist) then raise exception 'no_such_district'; end if;
    insert into public.notifications (user_id, body, kind)
    select distinct u, b, 'admin_message' from (
      select t.user_id u from public.visits t join public.venues v on v.id = t.venue_id where v.district = dist and t.started_at > now() - interval '90 days'
      union select id from public.profiles where dist = any(coalesce(like_districts, '{}'))) x where u is not null;
    get diagnostics n = row_count;
  elsif p_audience = 'owners_district' then
    if not exists (select 1 from public.venues where district = dist) then raise exception 'no_such_district'; end if;
    insert into public.notifications (user_id, body, kind)
    select distinct c.user_id, b, 'admin_message' from public.claims c join public.venues v on v.id = c.target_id
    where c.status = 'verified' and c.kind = 'venue' and v.district = dist and not v.test_only;
    get diagnostics n = row_count;
  else raise exception 'bad_request'; end if;
  insert into public.admin_messages (sent_by, audience, target_name, body, recipients)
  values (uid, p_audience, case when p_audience in ('member','district','owners_district') then dist end, b, n);
  return n;
end $$;

-- Undo a recent admin action where that is safe: points changes, hiding, freezing, settings and banners
alter table public.admin_log add column if not exists undone_at timestamptz;
create or replace function public.admin_undo(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare l public.admin_log; a jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into l from public.admin_log where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if l.undone_at is not null then raise exception 'already_undone'; end if;
  if l.at < now() - interval '7 days' then raise exception 'too_old'; end if;
  a := l.args;
  if l.action = 'admin_adjust_points' then
    perform public.admin_adjust_points((a->>'p_user')::uuid, -(a->>'p_amount')::int, 'Correction: undoing an earlier change', false);
  elsif l.action = 'admin_biz_points' then
    perform public.admin_biz_points(a->>'p_kind', a->>'p_target', -(a->>'p_amount')::int, 'Correction: undoing an earlier change', false);
  elsif l.action = 'admin_biz_hide' then
    perform public.admin_biz_hide(a->>'p_kind', a->>'p_target', not (a->>'p_hide')::boolean);
  elsif l.action = 'admin_freeze' then
    perform public.admin_hold(a->>'p_kind', a->>'p_target', 'unfreeze');
  elsif l.action = 'admin_set_setting' then
    perform public.admin_set_setting(a->>'p_key', a->'before');
  else raise exception 'cant_undo'; end if;
  update public.admin_log set undone_at = now() where id = p_id;
  perform public._admin_log('admin_undo', jsonb_build_object('p_id', p_id), 'Undid: ' || coalesce(l.label, l.action));
  return l.action;
end $$;
revoke all on function public.admin_undo(bigint) from public, anon;
grant execute on function public.admin_undo(bigint) to authenticated;

-- Spreadsheet downloads (the app turns these rows into a CSV file)
create or replace function public.admin_export(p_what text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_what = 'members' then return coalesce((select jsonb_agg(x order by x.joined) from (
      select p.username as display_name, p.created_at::date as joined, p.beta_code, (select coalesce(sum(amount), 0) from public.points_ledger l where l.user_id = p.id and l.amount > 0) as points_earned,
        (select count(*) from public.visits v where v.user_id = p.id) as checkins, (select count(*) from public.visits v where v.user_id = p.id and v.confirmed_at is not null) as verified_stays,
        (select count(*) from public.review_authors ra where ra.user_id = p.id) as reviews,
        (select status from public.account_holds h where h.kind = 'member' and h.target = p.id::text) as hold
      from public.profiles p) x), '[]'::jsonb);
  elsif p_what = 'bars' then return coalesce((select jsonb_agg(x order by x.district, x.name) from (
      select v.id, v.name, v.district, v.area, v.phone, v.website, v.hidden, v.test_only as test,
        (select string_agg(pr.username, ', ') from public.claims c join public.profiles pr on pr.id = c.user_id where c.kind = 'venue' and c.target_id = v.id and c.status = 'verified') as owner,
        (select count(*) from public.follows f where f.kind = 'venue' and f.target_id = v.id) as followers,
        (select count(*) from public.reviews r where r.kind = 'venue' and r.target_id = v.id) as reviews,
        (select count(*) from public.visits t where t.venue_id = v.id) as checkins
      from public.venues v) x), '[]'::jsonb);
  elsif p_what = 'acts' then return coalesce((select jsonb_agg(x order by x.name) from (
      select a.id, a.name, a.hidden, a.test_only as test,
        (select string_agg(pr.username, ', ') from public.claims c join public.profiles pr on pr.id = c.user_id where c.kind = 'act' and c.target_id = a.id and c.status = 'verified') as owner,
        (select count(*) from public.follows f where f.kind = 'act' and f.target_id = a.id) as followers,
        (select count(*) from public.reviews r where r.kind = 'act' and r.target_id = a.id) as reviews,
        (select count(*) from public.events e where a.id = any(e.act_ids) and e.event_date >= current_date) as shows_ahead
      from public.acts a) x), '[]'::jsonb);
  elsif p_what = 'reports' then return coalesce((select jsonb_agg(x order by x.sent desc) from (
      select r.created_at as sent, pr.username as sent_by, r.kind, r.target_id, r.reason, r.status, r.details, r.resolved_at
      from public.reports r left join public.profiles pr on pr.id = r.user_id) x), '[]'::jsonb);
  else raise exception 'bad_request'; end if;
end $$;
revoke all on function public.admin_export(text) from public, anon;
grant execute on function public.admin_export(text) to authenticated;

alter table public.admin_messages drop constraint if exists admin_messages_audience_check;
alter table public.admin_messages add constraint admin_messages_audience_check check (audience in ('member','all','owners','district','owners_district'));

-- The activity log shows whether an action was undone
do $mig$ declare f text; begin
f := pg_get_functiondef('public.admin_activity(bigint)'::regprocedure);
f := replace(f, $a$'label', l.label, 'args', l.args)$a$, $a$'label', l.label, 'args', l.args - 'before', 'undone', l.undone_at)$a$);
if position('undone' in f) = 0 then raise exception 'edit failed'; end if; execute f; end $mig$;

-- Every shop item with its built-in price, for the admin price editor
create or replace function public.admin_price_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'member', coalesce((select jsonb_agg(jsonb_build_object('item', item, 'price', price) order by price, item) from (
      select item, price from public._style_catalog()
      union all select item, price from public._member_banners()
      union all select * from (values ('slot:2',60),('slot:3',150),('slot:4',400),('slot:5',900),('freeze',20),('tagline',300),('theme:beach',25),('theme:xmas',25),('theme:birthday',25),('theme:neon',25),
        ('pin',40),('cover:aegean',100),('cover:sunset',100),('cover:midnight',100),('cover:gold',250),('photos:1',250),('photos:4',1000),('video',2500),('founder',150)) v(item, price)) x), '[]'::jsonb),
    'business', coalesce((select jsonb_agg(jsonb_build_object('item', kind || ':' || item, 'price', price) order by kind, price, item) from public._biz_shop()), '[]'::jsonb));
end $$;
revoke all on function public.admin_price_list() from public, anon;
grant execute on function public.admin_price_list() to authenticated;
