-- 108: Big points shop. Tiered name colours and frames (one catalogue, members and businesses), taglines with a
-- word filter, level badges and collectibles in badge slots, Bar of the Month / Year badges for bars, new prices.
alter table public.profiles add column if not exists tagline text;
alter table public.biz_flair add column if not exists frame text, add column if not exists style text, add column if not exists tagline text;
create or replace function public._style_catalog() returns table(item text, price int) language sql immutable set search_path = '' as $$ values ('name:stone',15), ('name:wood',15), ('name:clay',20), ('name:bronze',30), ('name:copper',30), ('name:sunset',50), ('name:neon',50), ('name:candy',50), ('name:silver',60), ('name:gold',100), ('name:pearl',150), ('name:platinum',200), ('name:amethyst',250), ('name:sapphire',350), ('name:emerald',350), ('name:ruby',400), ('name:glow',450), ('name:ocean',500), ('name:ember',550), ('name:fire',800), ('name:ice',800), ('name:leaves',800), ('name:lightning',1000), ('name:sparkle',1300), ('name:diamond',1800), ('name:aurora',2200), ('name:galaxy',2700), ('name:arcane',3200), ('name:phoenix',3800), ('name:celestial',4500), ('name:dragon',5500), ('name:infinity',7000), ('frame:stone',20), ('frame:wood',20), ('frame:clay',25), ('frame:bronze',40), ('frame:copper',40), ('frame:sunset',60), ('frame:neon',60), ('frame:candy',60), ('frame:silver',75), ('frame:gold',125), ('frame:pearl',190), ('frame:platinum',250), ('frame:amethyst',310), ('frame:sapphire',440), ('frame:emerald',440), ('frame:ruby',500), ('frame:legend',560), ('frame:ocean',625), ('frame:ember',690), ('frame:fire',1000), ('frame:ice',1000), ('frame:leaves',1000), ('frame:lightning',1250), ('frame:sparkle',1625), ('frame:diamond',2250), ('frame:aurora',2750), ('frame:galaxy',3375), ('frame:arcane',4000), ('frame:phoenix',4750), ('frame:celestial',5625), ('frame:dragon',6875), ('frame:infinity',8750) $$;

create or replace function public._shop_price(p_item text) returns integer language sql immutable set search_path = '' as $$
  select coalesce((select price from public._style_catalog() c where c.item = p_item), case p_item
    when 'slot:2' then 60 when 'slot:3' then 150 when 'slot:4' then 400 when 'slot:5' then 900
    when 'freeze' then 20 when 'tagline' then 300
    when 'theme:beach' then 25 when 'theme:xmas' then 25 when 'theme:birthday' then 25 when 'theme:neon' then 25
    when 'pin' then 40 when 'cover:aegean' then 100 when 'cover:sunset' then 100 when 'cover:midnight' then 100 when 'cover:gold' then 250
    when 'photos:1' then 250 when 'photos:4' then 1000 when 'video' then 2500
    when 'founder' then 150
    else (select price from public._member_banners() where item = p_item) end)
$$;

create or replace function public._tagline_problem(p_text text) returns text language plpgsql immutable set search_path = '' as $$
declare t text := btrim(coalesce(p_text, '')); n text; sq text;
begin
  if t = '' then return null; end if;
  if length(t) < 2 then return 'too_short'; end if;
  if length(t) > 60 then return 'too_long'; end if;
  if t ~ '[\r\n\t]' or t ~ '[[:cntrl:]]' then return 'one_line'; end if;
  n := translate(lower(t), '013457@$!|', 'oieastasii');
  sq := regexp_replace(n, '[^a-z]', '', 'g');
  if n ~ '(https?|www\.|\.(com|net|org|cy|io|co|uk|me|app|ly)\M|@[a-z0-9_]{2,})' then return 'no_links'; end if;
  if sq ~ '(fuck|fuk|fck|shit|cunt|nigg|niga|fagg|whore|slut|bitch|pussy|porn|wank|twat|motherf|dickhead|cocksuck|asshole|arsehole|bollock|bellend|jizz|paedo|pedophil|retard|hitler|nazi)' then return 'not_allowed'; end if;
  if n ~ '\m(rape|raping|rapist|dick|cock|fag|fags|bastard|nonce|pedo|kys|spic|chink|kike|tranny|coon|wog|paki|gook|cum|tits|arse|ass|piss|prick|knob|skank|hoe|hoes|slag|sex|nude|nudes|kill yourself|die)\M' then return 'not_allowed'; end if;
  if lower(t) ~ '(admin|moderator|official|cyprus ?nights (staff|team))' then return 'not_allowed'; end if;
  return null;
end $$;

create or replace function public._level_badge_ok(n int) returns boolean language sql immutable set search_path = '' as $$
  select n = any (array[3,5,8,10,12,15,20,25,30,40,50,75,100]) $$;

create or replace function public._member_badge_ok(p_uid uuid, p_code text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if p_code is null then return false; end if;
  if p_code ~ '^lvl:[0-9]{1,3}$' then
    return public._level_badge_ok(substr(p_code, 5)::int) and public._member_level(
      (select coalesce(sum(amount), 0)::int from public.points_ledger where user_id = p_uid and (amount > 0 or reason = 'adjust'))) >= substr(p_code, 5)::int;
  end if;
  if p_code ~ '^col:[0-9]{4}-[0-9]{2}-[0-9]{2}\|[a-z_]+$' then
    return exists (select 1 from public.collectibles c where c.user_id = p_uid and c.month = split_part(substr(p_code, 5), '|', 1)::date and c.scope = split_part(substr(p_code, 5), '|', 2));
  end if;
  if p_code = 'founder' then return exists (select 1 from public.owned_items where user_id = p_uid and item = 'founder'); end if;
  return exists (select 1 from public.achievements a where a.user_id = p_uid and a.code = p_code);
end $$;
revoke all on function public._member_badge_ok(uuid, text) from public, anon, authenticated;

create or replace function public._biz_badge_ok(p_kind text, p_target text, p_code text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if p_code is null then return false; end if;
  if p_code ~ '^lvl:[0-9]{1,3}$' then
    return public._level_badge_ok(substr(p_code, 5)::int) and public._biz_level(public._biz_total(p_kind, p_target), p_kind) >= substr(p_code, 5)::int;
  end if;
  if p_code ~ '^bom:[0-9]{4}-[0-9]{2}$' then
    return p_kind = 'venue' and exists (select 1 from public.bom_winners w where w.venue_id = p_target and to_char(w.month, 'YYYY-MM') = substr(p_code, 5));
  end if;
  if p_code ~ '^boy:[0-9]{4}$' then
    return p_kind = 'venue' and exists (select 1 from public.boy_winners w where w.venue_id = p_target and w.year = substr(p_code, 5)::int);
  end if;
  return exists (select 1 from public.biz_achievements a where a.kind = p_kind and a.target = p_target and a.code = p_code);
end $$;
revoke all on function public._biz_badge_ok(text, text, text) from public, anon, authenticated;

-- Profile checks: extra badge slots can hold achievements, level badges, collectibles; taglines need the unlock and pass the filter
create or replace function public._check_flair() returns trigger language plpgsql security definer set search_path = '' as $$
declare b text; slots int;
begin
  if new.frame is not null and new.frame is distinct from old.frame
     and not exists (select 1 from public.owned_items where user_id = new.id and item = 'frame:' || new.frame) then
    raise exception 'frame_not_owned';
  end if;
  if new.badges is distinct from old.badges then
    slots := (select count(*) from public.owned_items where user_id = new.id and item in ('slot:2','slot:3','slot:4','slot:5'));
    if coalesce(array_length(new.badges, 1), 0) > slots then raise exception 'not_enough_slots'; end if;
    foreach b in array coalesce(new.badges, '{}') loop
      if not public._member_badge_ok(new.id, b) then raise exception 'badge_not_unlocked'; end if;
    end loop;
  end if;
  if new.tagline is distinct from old.tagline and new.tagline is not null then
    if not exists (select 1 from public.owned_items where user_id = new.id and item = 'tagline') then raise exception 'tagline_not_owned'; end if;
    if public._tagline_problem(new.tagline) is not null then raise exception '%', public._tagline_problem(new.tagline); end if;
  end if;
  return new;
end $$;

create or replace function public.set_tagline(p_text text) returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t text := nullif(regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g'), ''); prob text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from public.owned_items where user_id = uid and item = 'tagline') then raise exception 'tagline_not_owned'; end if;
  prob := public._tagline_problem(t); if prob is not null then raise exception '%', prob; end if;
  update public.profiles set tagline = t where id = uid;
  return t;
end $$;

-- Everyone's taglines, by display name (shown under names on leaderboards, plans, reviews and trophy pages)
create or replace function public.taglines() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.username, p.tagline), '{}') from public.profiles p
  where p.username is not null and p.tagline is not null and exists (select 1 from public.owned_items o where o.user_id = p.id and o.item = 'tagline')
$$;

create or replace function public.buy_item(p_item text) returns text language plpgsql security definer set search_path = '' as $$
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
  if p_item in ('slot:3','slot:4','slot:5') and not exists (select 1 from public.owned_items where user_id = uid and item = 'slot:' || (substr(p_item, 6)::int - 1)) then raise exception 'needs_previous_slot'; end if;
  if p_item = 'photos:4' and not exists (select 1 from public.owned_items where user_id = uid and item = 'photos:1') then raise exception 'needs_photos_1'; end if;
  if p_item = 'video' then raise exception 'not_available'; end if;
  if p_item = 'founder' and not coalesce((select on_ from public.app_flags where key = 'beta'), false) then raise exception 'no_longer_available'; end if;
  select needs_ach into need from public._member_banners() where item = p_item;
  if need is not null and not exists (select 1 from public.achievements where user_id = uid and code = need) then raise exception 'needs_achievement'; end if;
  if p_item = 'cover:gold' and public._member_level((select coalesce(sum(amount), 0)::int from public.points_ledger where user_id = uid and (amount > 0 or reason = 'adjust'))) < 10 then raise exception 'needs_level_10'; end if;
  perform public._spend(uid, price, p_item);
  insert into public.owned_items (user_id, item) values (uid, p_item);
  if p_item like 'name:%' then update public.profiles set name_style = substr(p_item, 6) where id = uid; end if;
  if p_item like 'cover:%' then update public.profiles set cover = substr(p_item, 7) where id = uid; end if;
  if p_item like 'frame:%' then update public.profiles set frame = substr(p_item, 7) where id = uid; end if;
  if p_item like 'ban:%' then update public.profiles set banner = substr(p_item, 5) where id = uid; end if;
  return 'ok';
end $$;

-- Business shop: everything members can buy for their name is also on sale to bars and acts, at 10 times the price
create or replace function public._biz_shop() returns table(kind text, item text, price integer, needs_ach text, needs_item text)
language sql immutable set search_path = '' as $$
  select * from (values
  ('venue','slot:2',300,null::text,null::text), ('venue','slot:3',600,null,'slot:2'), ('venue','slot:4',1000,null,'slot:3'), ('venue','slot:5',2500,null,'slot:4'),
  ('act','slot:2',300,null,null), ('act','slot:3',600,null,'slot:2'), ('act','slot:4',1000,null,'slot:3'), ('act','slot:5',2500,null,'slot:4'),
  ('venue','tagline',3000,null,null), ('act','tagline',3000,null,null),
  ('venue','ban:flames',150,'v_busy10',null), ('venue','ban:party',300,'v_busy25',null), ('venue','ban:rammed',600,'v_busy50',null),
  ('venue','ban:hundred',200,'v_ci100',null), ('venue','ban:classic',800,'v_ci1000',null), ('venue','ban:talked',150,'v_rev10',null),
  ('venue','ban:fans',150,'v_fol25',null), ('venue','ban:bom',500,'v_bom',null), ('venue','ban:hall',1500,'v_bom10',null),
  ('act','ban:flames',150,'a_busy10',null), ('act','ban:party',300,'a_busy25',null), ('act','ban:rammed',600,'a_busy50',null),
  ('act','ban:spot',150,'a_show10',null), ('act','ban:head',600,'a_show50',null), ('act','ban:week',200,'am_going25',null),
  ('act','ban:tour',800,'a_month250',null), ('act','ban:crowd',300,'a_att50',null), ('act','ban:famous',1500,'a_att500',null),
  ('act','ban:talked',150,'a_rev10',null), ('act','ban:fans',150,'a_fol25',null)) v(kind, item, price, needs_ach, needs_item)
  union all
  select 'venue', 'dslot:' || n, 50 * (n - 4), null, case when n > 6 then 'dslot:' || (n - 1) end from generate_series(6, 20) n
  union all
  select k, c.item, c.price * 10, null, null from public._style_catalog() c, (values ('venue'), ('act')) kk(k)
$$;

create or replace function public.biz_buy(p_kind text, p_target text, p_item text) returns integer language plpgsql security definer set search_path = '' as $$
declare it record; bal int;
begin
  if not public._biz_owner_ok(p_kind, p_target) then raise exception 'not_owner'; end if;
  select * into it from public._biz_shop() s where s.kind = p_kind and s.item = p_item;
  if not found then raise exception 'unknown_item'; end if;
  perform pg_advisory_xact_lock(hashtext('biz:' || p_kind || ':' || p_target));
  if exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = p_item) then raise exception 'already_owned'; end if;
  if it.needs_item is not null and not exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = it.needs_item) then raise exception 'needs_previous_slot'; end if;
  if it.needs_ach is not null and not exists (select 1 from public.biz_achievements where kind = p_kind and target = p_target and code = it.needs_ach) then raise exception 'needs_achievement'; end if;
  bal := public._biz_balance(p_kind, p_target) - public._biz_reserved(p_kind, p_target);
  if bal < it.price then raise exception 'not_enough_points'; end if;
  insert into public.biz_points (kind, target, amount, reason, ref) values (p_kind, p_target, -it.price, 'spend', p_item || ':' || extract(epoch from clock_timestamp())::bigint);
  insert into public.biz_owned (kind, target, item) values (p_kind, p_target, p_item);
  if p_item like 'ban:%' then
    insert into public.biz_flair (kind, target, banner) values (p_kind, p_target, substr(p_item, 5)) on conflict (kind, target) do update set banner = excluded.banner;
  elsif p_item like 'frame:%' then
    insert into public.biz_flair (kind, target, frame) values (p_kind, p_target, substr(p_item, 7)) on conflict (kind, target) do update set frame = excluded.frame;
  elsif p_item like 'name:%' then
    insert into public.biz_flair (kind, target, style) values (p_kind, p_target, substr(p_item, 6)) on conflict (kind, target) do update set style = excluded.style;
  end if;
  return bal - it.price;
end $$;

-- Wear or take off a bought frame / name colour, and set the tagline, for a bar or act
create or replace function public.biz_set_look(p_kind text, p_target text, p_what text, p_val text) returns void language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_val, '')), ''); prob text;
begin
  if not public._biz_owner_ok(p_kind, p_target) then raise exception 'not_owner'; end if;
  if p_what = 'frame' then
    if v is not null and not exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = 'frame:' || v) then raise exception 'not_owned'; end if;
    insert into public.biz_flair (kind, target, frame) values (p_kind, p_target, v) on conflict (kind, target) do update set frame = excluded.frame;
  elsif p_what = 'style' then
    if v is not null and not exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = 'name:' || v) then raise exception 'not_owned'; end if;
    insert into public.biz_flair (kind, target, style) values (p_kind, p_target, v) on conflict (kind, target) do update set style = excluded.style;
  elsif p_what = 'tagline' then
    v := nullif(regexp_replace(coalesce(v, ''), '\s+', ' ', 'g'), '');
    if not exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = 'tagline') then raise exception 'tagline_not_owned'; end if;
    prob := public._tagline_problem(v); if prob is not null then raise exception '%', prob; end if;
    insert into public.biz_flair (kind, target, tagline) values (p_kind, p_target, v) on conflict (kind, target) do update set tagline = excluded.tagline;
  else raise exception 'bad_request'; end if;
end $$;
revoke all on function public.biz_set_look(text, text, text, text), public.set_tagline(text) from public, anon;
grant execute on function public.biz_set_look(text, text, text, text), public.set_tagline(text) to authenticated;
grant execute on function public.taglines() to anon, authenticated;

create or replace function public.biz_flair_all() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.kind || ':' || x.target, jsonb_build_object('p', x.pts, 'f', to_jsonb(public._biz_featured(x.kind, x.target)), 'r', public._biz_repeats(x.kind, x.target),
    'b', (select fl.banner from public.biz_flair fl where fl.kind = x.kind and fl.target = x.target and exists (select 1 from public.biz_owned o where o.kind = x.kind and o.target = x.target and o.item = 'ban:' || fl.banner)),
    'fr', (select fl.frame from public.biz_flair fl where fl.kind = x.kind and fl.target = x.target and exists (select 1 from public.biz_owned o where o.kind = x.kind and o.target = x.target and o.item = 'frame:' || fl.frame)),
    'st', (select fl.style from public.biz_flair fl where fl.kind = x.kind and fl.target = x.target and exists (select 1 from public.biz_owned o where o.kind = x.kind and o.target = x.target and o.item = 'name:' || fl.style)),
    'tl', (select fl.tagline from public.biz_flair fl where fl.kind = x.kind and fl.target = x.target and exists (select 1 from public.biz_owned o where o.kind = x.kind and o.target = x.target and o.item = 'tagline')))), '{}')
  from (select k.kind, k.target, coalesce((select sum(amount) filter (where amount > 0) from public.biz_points bp where bp.kind = k.kind and bp.target = k.target), 0)::int pts
        from (select kind, target from public.biz_points union select kind, target from public.biz_flair) k) x
$$;

-- Username changes after the first are now expensive, so names stay stable
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.set_username(text)'::regprocedure);
  f := replace(f, 'cost := 5;', 'cost := 500;');
  if position('cost := 500;' in f) = 0 then raise exception 'set_username edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.public_profile(text)'::regprocedure);
  f := replace(f, 'where exists (select 1 from public.achievements a where a.user_id = p.id and a.code = b)), ''[]'')', 'where public._member_badge_ok(p.id, b)), ''[]'')');
  f := replace(f, '''since'',', '''tagline'', (select case when exists (select 1 from public.owned_items o where o.user_id = p.id and o.item = ''tagline'') then p.tagline end from p), ''since'',');
  if position('_member_badge_ok' in f) = 0 or position('''tagline''' in f) = 0 then raise exception 'public_profile edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.review_flair()'::regprocedure);
  f := replace(f, 'where exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = b)), ''{}'')', 'where public._member_badge_ok(ra.user_id, b)), ''{}'')');
  if position('_member_badge_ok' in f) = 0 then raise exception 'review_flair edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._biz_featured(text,text)'::regprocedure);
  f := replace(f, 'exists (select 1 from public.biz_achievements a where a.kind = p_kind and a.target = p_target and a.code = x)', 'public._biz_badge_ok(p_kind, p_target, x)');
  if position('_biz_badge_ok' in f) = 0 then raise exception '_biz_featured edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.biz_set_flair(text,text,text[],text)'::regprocedure);
  f := replace(f, 'where not exists (select 1 from public.biz_achievements a where a.kind = p_kind and a.target = p_target and a.code = x)', 'where not public._biz_badge_ok(p_kind, p_target, x)');
  if position('_biz_badge_ok' in f) = 0 then raise exception 'biz_set_flair edit did not apply'; end if;
  execute f;
end $mig$;

-- Final word filter (catches f*ck, fuuuck, n1gga and similar, without blocking words like "Night owl")
create or replace function public._tagline_problem(p_text text) returns text language plpgsql immutable set search_path = '' as $$
declare t text := btrim(coalesce(p_text, '')); n text; sq text; sq1 text;
begin
  if t = '' then return null; end if;
  if length(t) < 2 then return 'too_short'; end if;
  if length(t) > 60 then return 'too_long'; end if;
  if t ~ '[\r\n\t]' or t ~ '[[:cntrl:]]' then return 'one_line'; end if;
  n := translate(lower(t), '013457@$!|', 'oieastasii');
  sq := regexp_replace(n, '[^a-z]', '', 'g');
  sq1 := regexp_replace(sq, '(.)\1+', '\1', 'g');
  if n ~ '(https?|www\.|\.(com|net|org|cy|io|co|uk|me|app|ly)\M|@[a-z0-9_]{2,})' then return 'no_links'; end if;
  if n ~ '(f[^a-z ]+c?k|f[^a-z ]+k|sh[^a-z ]+t|c[^a-z ]+nt|b[^a-z ]+tch|wh[^a-z ]+re|n[^a-z ]+gg)' then return 'not_allowed'; end if;
  if sq ~ '(fuck|fuk|fck|shit|cunt|nigg|niga|fagg|whore|slut|bitch|pussy|porn|wank|twat|motherf|dickhead|cocksuck|asshole|arsehole|bollock|bellend|jizz|paedo|pedophil|retard|hitler|nazi)'
     or sq1 ~ '(fuck|fuk|fck|shit|cunt|niger|niga|faget|whore|slut|bitch|pusy|porn|wank|twat|motherf|dickhead|cocksuck|ashole|arsehole|bolock|belend|jiz|paedo|pedophil|retard|hitler|nazi)' then return 'not_allowed'; end if;
  if n ~ '\m(rape|raping|rapist|dick|cock|fag|fags|bastard|nonce|pedo|kys|spic|chink|kike|tranny|coon|wog|paki|gook|cum|tits|arse|ass|piss|prick|knob|skank|hoe|hoes|slag|sex|nude|nudes|kill yourself|die)\M' then return 'not_allowed'; end if;
  if lower(t) ~ '(admin|moderator|official|cyprus ?nights (staff|team))' then return 'not_allowed'; end if;
  return null;
end $$;
