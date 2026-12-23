-- 242: an act that was put away because it never had a show comes back by itself as soon as it has one.
-- The owner's rule (18 Dec 2026): acts that never had a show aren't listed, and discovery makes an act when it needs one.
-- 54 acts were hidden under that rule. The daily check and the Muse import both recognise their names and link the show to
-- them, but nothing un-hid them, so the show would have pointed at a page nobody can open.
-- Acts an admin took off by hand (reason 'manual') stay off.
create or replace function public._act_back_with_show() returns trigger
language plpgsql security definer set search_path to '' as $fn$
begin
  update public.acts a set hidden = false
    where a.id = any (new.act_ids) and a.hidden
      and exists (select 1 from public.removed_profiles r where r.kind = 'act' and r.target_id = a.id and r.restored_at is null and r.reason = 'auto_no_shows')
      and not exists (select 1 from public.removed_profiles r where r.kind = 'act' and r.target_id = a.id and r.restored_at is null and r.reason <> 'auto_no_shows');
  if found then
    update public.removed_profiles r set restored_at = now()
      from public.acts a where r.kind = 'act' and r.target_id = a.id and a.id = any (new.act_ids) and not a.hidden and r.restored_at is null;
  end if;
  return null;
end $fn$;
revoke all on function public._act_back_with_show() from public, anon, authenticated;
grant execute on function public._act_back_with_show() to service_role;

drop trigger if exists events_act_back on public.events;
create trigger events_act_back after insert or update of act_ids on public.events
  for each row when (cardinality(new.act_ids) > 0) execute function public._act_back_with_show();

do $do$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where username = 'CyprusNights'), 'role', 'authenticated')::text, true);
  if not public.is_admin() then raise exception 'no admin'; end if;

  -- Two places that were only put on the map because an old import tool read every Greek-only name as the same empty text
  -- and pinned four shows with no known place to them (the shows are at the right places since 236). No hours, no shows.
  perform public.admin_remove_profile('venue', 'm-cn-da81357a', 'Put on the map by mistake: shows with no known place were pinned to it. No opening hours and no shows');
  perform public.admin_remove_profile('venue', 'm-cn-4e6dcb26', 'Put on the map by mistake: a show with no known place was pinned to it. No opening hours and no shows');

  -- An address in the name. The listing sites' spelling keeps leading here.
  insert into public.listing_place_answers (place_norm, venue_id, label, decided_at)
    select public._place_norm(x), v.id, x, now() from public.venues v, unnest(array[v.name, 'Dandelion Library']) x
    where v.id = 'dandelion-library-kitiou-avenue-25-1st-f' on conflict (place_norm) do nothing;
  update public.venues set name = 'Dandelion Library (Βιβλιοθήκη Δανδελίων)', bio = 'At Kitiou Avenue 25, 1st floor.',
      source = 'public listings, corrected by the Cyprus Nights team 23 Dec 2026'
    where id = 'dandelion-library-kitiou-avenue-25-1st-f' and coalesce(bio, '') = '';
  if not found then raise exception 'dandelion library changed'; end if;

  -- Robinsons' website was the Facebook page of Carina sports bar, 640 m away. Its own page is already among its links.
  update public.venues set website = null, source = 'public listings, corrected by the Cyprus Nights team 23 Dec 2026'
    where id = 'robinsons-food-and-bar' and website = 'https://www.facebook.com/share/1BBVuHPhMK/' and claimed_by is null;
  if not found then raise exception 'robinsons changed'; end if;
end $do$;
