-- 227: verified owners change their pages only through the app's own functions
-- Saving a profile, posting, changing or cancelling a show, answering a booking and commenting all go through functions
-- (save_venue_profile, save_act_profile, owner_post_show, cancel_shows, respond_booking, post_show_comment…). They check what
-- is sent (lengths, links, hours, rude words, who has to agree) and tell the right people. The database also still let owners
-- write some of those columns straight into the tables, left over from the first version of the app, which skipped every one of
-- those checks. The app hasn't used that for a long time, so it's closed.
--
-- The rule from now on: reading a table needs a row policy; WRITING to one straight from the app needs a line in the short list
-- below (and a row policy). Everything else goes through a function. New tables start closed too (default privileges).
-- The old row policies stay as a second lock behind this one; without the permission they let nobody in.

revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;

-- The only things the app writes straight into a table, always the member's own rows (row policies check that)
grant update (prefs, needs, dislikes, refuses, like_districts, dislike_districts, badge, badges, on_leaderboard, frame, banner, name_style, cover)
  on public.profiles to authenticated;                              -- tastes and looks (triggers check they own the look)
grant update (read) on public.notifications to authenticated;       -- marking a notification as read
grant insert (user_id, team), delete on public.fan_teams to authenticated; -- following a team
grant delete on public.show_comments to authenticated;              -- taking back their own comment

-- Taxi hours get the same check as every other place's hours: 7 days, each closed or [open, close] pairs of whole minutes.
-- One wrongly shaped list used to be enough to stop the map from drawing for everybody.
alter table public.taxis add constraint taxis_hours_ok check (hours is null or public._week_stored(hours) is not null);

-- Following teams: 200 is far more than anyone needs, and stops the table being filled by a script
create or replace function public._fan_team_log() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if (select count(*) from public.fan_teams where user_id = new.user_id) > 200 then raise exception 'too_many_teams'; end if;
  perform public._act(new.user_id, 'fan_team', 'team', new.team, '{}'::jsonb); return null;
end $$;

-- A match added by a bar owner: its names are plain text, so "<" and ">" are left out (the app also prints them safely)
do $do$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'owner_add_fixture';
  if position('translate(' in d) = 0 then
    d := replace(d, $a$declare fid uuid; t text := coalesce(nullif(trim(p_title), ''), trim(p_home) || ' vs ' || trim(p_away));
begin$a$, $b$declare fid uuid; t text;
begin
  p_competition := translate(p_competition, '<>', ''); p_home := translate(p_home, '<>', ''); p_away := translate(p_away, '<>', '');
  t := coalesce(nullif(trim(translate(p_title, '<>', '')), ''), trim(p_home) || ' vs ' || trim(p_away));$b$);
    if position('translate(' in d) = 0 then raise exception 'owner_add_fixture changed shape'; end if;
    execute d;
  end if;
end $do$;
