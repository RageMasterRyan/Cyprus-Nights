-- 218 (22 Dec 2026): two safety fixes found in the full review of the app.
--
-- (A) Review scores. submit_visit_review and edit_my_review saved the six scores (atmosphere, service, drinks, price,
--     cleanliness, music) exactly as they were sent, and the app printed them as they were. A changed copy of the app
--     could have saved web code there instead of numbers, and it would have run on the phone of everyone reading that
--     review. Nobody did: the scores of every review were checked first and are plain numbers.
--     Now: only those six names with a number from 1 to 5 are accepted (the table refuses anything else too), the app
--     prints numbers only, and the page's security policy (build.sh) stops any script that isn't the app's own.
-- (B) Account settings. A member could write to every column of their own row in profiles, including ones only the app
--     should set (whether their beta code was accepted, whether an admin has muted their reports, when they joined).
--     Now a member can only write the settings the app itself lets them change; everything else goes through functions
--     that check first (set_username, set_tagline, redeem_beta_code and so on).
-- (C) Name colours, covers and banners are checked against what was bought, as frames already were. Before, they were only
--     hidden on some pages. The tagline's word check also ran only when a frame or badge changed at the same time.

create or replace function public._scores_ok(p jsonb) returns boolean
language sql immutable set search_path to '' as $$
  select p is null or case when jsonb_typeof(p) <> 'object' then false else not exists (
    select 1 from jsonb_each(p) e
    where e.key not in ('atmosphere', 'service', 'drinks', 'price', 'clean', 'music')
       or case when jsonb_typeof(e.value) = 'number' then (e.value #>> '{}')::numeric not between 1 and 5 else true end) end;
$$;
revoke all on function public._scores_ok(jsonb) from public, anon, authenticated;
grant execute on function public._scores_ok(jsonb) to service_role;
alter table public.reviews drop constraint if exists reviews_aspects_ok;
alter table public.reviews add constraint reviews_aspects_ok check (public._scores_ok(aspects));

do $mig$
declare d text; a text := $a$if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'bad_rating'; end if;$a$; f regprocedure;
begin
  foreach f in array array['public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text)'::regprocedure, 'public.edit_my_review(uuid,numeric,jsonb,text)'::regprocedure] loop
    d := pg_get_functiondef(f);
    if position('_scores_ok' in d) > 0 then continue; end if;
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '% changed shape', f; end if;
    execute replace(d, a, a || E'\n  if not public._scores_ok(p_aspects) then raise exception ''bad_rating''; end if;');
  end loop;
end $mig$;

-- (B) Only what the app lets a member change directly
revoke insert, update on public.profiles from anon, authenticated;
grant update (prefs, needs, dislikes, refuses, like_districts, dislike_districts, on_leaderboard,
              badge, badges, frame, name_style, banner, cover) on public.profiles to authenticated;

-- (C) Bought items
create or replace function public._check_flair() returns trigger
language plpgsql security definer set search_path to '' as $$
declare b text; slots int;
begin
  if new.frame is not null and new.frame is distinct from old.frame
     and not exists (select 1 from public.owned_items where user_id = new.id and item = 'frame:' || new.frame) then
    raise exception 'frame_not_owned';
  end if;
  if new.name_style is not null and new.name_style is distinct from old.name_style
     and not exists (select 1 from public.owned_items where user_id = new.id and item = 'name:' || new.name_style) then
    raise exception 'style_not_owned';
  end if;
  if new.banner is not null and new.banner is distinct from old.banner
     and not exists (select 1 from public.owned_items where user_id = new.id and item = 'ban:' || new.banner) then
    raise exception 'banner_not_owned';
  end if;
  if new.cover is not null and new.cover is distinct from old.cover
     and not exists (select 1 from public.owned_items where user_id = new.id and item = 'cover:' || new.cover) then
    raise exception 'cover_not_owned';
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
drop trigger if exists profiles_flair on public.profiles;
create trigger profiles_flair before update of frame, badges, name_style, banner, cover, tagline on public.profiles
  for each row execute function public._check_flair();
