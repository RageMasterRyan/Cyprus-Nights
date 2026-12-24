-- 267: new kinds of cosmetics in the members' points shop.
--
-- The owner wants the shop split by kind of item instead of by price, with more things to spend points on under Cosmetics:
--   mark:…  the theme of the "You" marker on the map, and pic:… the picture inside it (only the member sees them)
--   boom:…  what the confetti looks like when something good happens (only the member sees it)
--   ink:…   the look of the stamps in their journey (also seen by people who may see their journey)
-- Each comes in every theme that names and frames have, at the price of the name colour (taken from _style_catalog(), so they stay in step).
-- What's in use is kept on the purchase itself (owned_items.worn), so nothing can be used that isn't owned, and a points reset, a fresh start or
-- a ban clears it together with the purchase. worn may be null: purchases put back from an old ban don't have it.
alter table public.owned_items add column if not exists worn boolean default false;

create or replace function public._look_items() returns table(item text, price int) language sql immutable set search_path to '' as $$
  select k || substr(c.item, 5), c.price from public._style_catalog() c, unnest(array['mark', 'boom', 'ink']) k where c.item like 'name:%'
  union all values ('pic:cocktail', 40), ('pic:disco', 40), ('pic:guitar', 40), ('pic:cat', 60), ('pic:rocket', 60), ('pic:ufo', 120), ('pic:crown', 250),
         ('boom:hearts', 60), ('boom:snow', 60), ('boom:notes', 60), ('boom:coins', 120), ('boom:fireworks', 250) $$;

create or replace function public._wear_look(p_uid uuid, p_item text) returns void language sql security definer set search_path to '' as $$
  update public.owned_items set worn = (item = p_item) where user_id = p_uid and split_part(item, ':', 1) = split_part(p_item, ':', 1)
     and worn is distinct from (item = p_item) $$;

-- Use a look (p_on) or go back to the normal one
create or replace function public.set_look(p_item text, p_on boolean default true) returns void language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from public._look_items() where item = p_item) then raise exception 'unknown_item'; end if;
  if not exists (select 1 from public.owned_items where user_id = uid and item = p_item) then raise exception 'look_not_owned'; end if;
  if coalesce(p_on, true) then perform public._wear_look(uid, p_item);
  else update public.owned_items set worn = false where user_id = uid and item = p_item; end if;
end $$;

revoke all on function public._look_items(), public._wear_look(uuid, text), public.set_look(text, boolean) from public, anon, authenticated;
grant execute on function public._look_items(), public._wear_look(uuid, text) to service_role;
grant execute on function public.set_look(text, boolean) to authenticated, service_role;

do $$
declare d text; r record;
begin
  for r in select * from (values
    ('public._shop_price(text)', 'else (select price from public._member_banners() where item = p_item) end',
      'else coalesce((select price from public._member_banners() where item = p_item), (select l.price from public._look_items() l where l.item = p_item)) end'),
    ('public.admin_price_list()', 'union all select item, price from public._member_banners()',
      'union all select item, price from public._member_banners()' || chr(10) || '      union all select l.item, l.price from public._look_items() l'),
    ('public.buy_item(text)', '  if p_item like ''name:%'' then update',
      '  if exists (select 1 from public._look_items() l where l.item = p_item) then perform public._wear_look(uid, p_item); end if;' || chr(10) || '  if p_item like ''name:%'' then update'),
    ('public.my_passport()', '    ''owned'', coalesce(',
      '    ''looks'', coalesce((select jsonb_agg(item) from public.owned_items where user_id = uid and worn), ''[]''),' || chr(10) || '    ''owned'', coalesce('),
    ('public.public_profile(text)', '      ''banner'', (select public._member_banner(p.id) from p),',
      '      ''ink'', (select substr(o.item, 5) from public.owned_items o, p where o.user_id = p.id and o.worn and o.item like ''ink:%'' limit 1),' || chr(10) || '      ''banner'', (select public._member_banner(p.id) from p),')
    ) x(f, a, b)
  loop
    d := pg_get_functiondef(r.f::regprocedure);
    if position('_look_items' in d) > 0 or position('''looks''' in d) > 0 or position('''ink''' in d) > 0 then continue; end if;
    if (length(d) - length(replace(d, r.a, ''))) <> length(r.a) then raise exception '% changed shape', r.f; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $$;
