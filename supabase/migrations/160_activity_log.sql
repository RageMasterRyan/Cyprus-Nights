-- 160: everyone's activity for admins (dev note 14, 18 Dec 2026).
-- activity_log is filled by database triggers (so nothing in the app can skip it) and by log_tap for signed-in members' button taps.
-- No client access at all (RLS on, no policies); admins read it through admin_activity_log(tab, who, before).
-- Kept for 365 days (cron 'activity-log-trim'). Message text is never stored, only that a message was sent and to whom.
create table if not exists public.activity_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid,
  kind text not null,
  target_kind text,
  target_id text,
  detail jsonb not null default '{}'::jsonb);
create index if not exists activity_log_at on public.activity_log (at desc);
create index if not exists activity_log_kind_at on public.activity_log (kind, at desc);
create index if not exists activity_log_user_at on public.activity_log (user_id, at desc);
create index if not exists activity_log_target_at on public.activity_log (target_id, at desc);
alter table public.activity_log enable row level security;
revoke all on public.activity_log from anon, authenticated;

create or replace function public._act(p_user uuid, p_kind text, p_tk text, p_tid text, p_detail jsonb default '{}'::jsonb, p_at timestamptz default now())
returns void language sql security definer set search_path to '' as $$
  insert into public.activity_log (at, user_id, kind, target_kind, target_id, detail) values (coalesce(p_at, now()), p_user, p_kind, p_tk, p_tid, coalesce(p_detail, '{}'::jsonb)) $$;
revoke execute on function public._act(uuid, text, text, text, jsonb, timestamptz) from public, anon, authenticated;

create or replace function public._act_trg() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  case TG_TABLE_NAME
  when 'visits' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'checkin', 'venue', NEW.venue_id, jsonb_build_object('auto', NEW.auto));
    elsif TG_OP = 'UPDATE' then
      if OLD.confirmed_at is null and NEW.confirmed_at is not null then
        perform public._act(NEW.user_id, 'verified', 'venue', NEW.venue_id, jsonb_build_object('auto', NEW.auto, 'minutes', floor(extract(epoch from NEW.confirmed_at - NEW.started_at) / 60)::int)); end if;
      if OLD.left_at is null and NEW.left_at is not null then
        perform public._act(NEW.user_id, 'left', 'venue', NEW.venue_id, jsonb_build_object('auto', NEW.auto, 'reason', NEW.end_reason, 'minutes', floor(extract(epoch from NEW.left_at - NEW.started_at) / 60)::int)); end if;
    end if;
  when 'follows' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'follow', NEW.kind, NEW.target_id);
    else perform public._act(OLD.user_id, 'unfollow', OLD.kind, OLD.target_id, jsonb_build_object('since', OLD.created_at)); end if;
  when 'favourites' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'favourite', NEW.kind, NEW.target_id);
    else perform public._act(OLD.user_id, 'unfavourite', OLD.kind, OLD.target_id); end if;
  when 'going' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'going', 'event', NEW.event_id::text);
    else perform public._act(OLD.user_id, 'not_going', 'event', OLD.event_id::text); end if;
  when 'my_calendar' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'calendar_add', 'event', NEW.event_id::text); end if;
  when 'friend_requests' then
    if TG_OP = 'INSERT' then perform public._act(NEW.from_id, 'friend_request', 'member', NEW.to_id::text); end if;
  when 'member_follows' then
    if TG_OP = 'INSERT' then perform public._act(NEW.follower, 'friend_added', 'member', NEW.followee::text);
    else perform public._act(OLD.follower, 'friend_removed', 'member', OLD.followee::text); end if;
  when 'friend_messages' then
    if TG_OP = 'INSERT' then perform public._act(NEW.from_id, 'message', 'member', NEW.to_id::text); end if;
  when 'review_authors' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'review', r.kind, r.target_id, jsonb_build_object('rating', r.rating, 'minutes', r.visit_minutes, 'auto', r.visit_auto))
      from public.reviews r where r.id = NEW.review_id; end if;
  when 'owned_items' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'bought', null, null, jsonb_build_object('item', NEW.item)); end if;
  when 'night_plans' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'plan_created', 'plan', NEW.id::text, jsonb_build_object('date', NEW.plan_date, 'visibility', NEW.visibility)); end if;
  when 'plan_members' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'plan_joined', 'plan', NEW.plan_id::text); end if;
  when 'reports' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'report', NEW.kind, NEW.target_id, jsonb_build_object('reason', NEW.reason)); end if;
  when 'claims' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'claim', NEW.kind, NEW.target_id); end if;
  when 'bom_votes' then
    if TG_OP = 'INSERT' then perform public._act(NEW.user_id, 'vote', 'venue', NEW.venue_id); end if;
  else null;
  end case;
  return null;
end $$;
revoke execute on function public._act_trg() from public, anon, authenticated;

do $$ declare t text; ops text;
begin
  foreach t in array array['visits','follows','favourites','going','my_calendar','friend_requests','member_follows','friend_messages','review_authors','owned_items','night_plans','plan_members','reports','claims','bom_votes'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    ops := case t when 'visits' then 'insert or update' when 'follows' then 'insert or delete' when 'favourites' then 'insert or delete'
                  when 'going' then 'insert or delete' when 'member_follows' then 'insert or delete' else 'insert' end;
    execute format('drop trigger if exists act_log on public.%I', t);
    execute format('create trigger act_log after %s on public.%I for each row execute function public._act_trg()', ops, t);
  end loop;
end $$;

-- Button taps on a bar's, act's or taxi's page: still counted for the owner without names, and now also logged per member for admins
do $$ declare f text := pg_get_functiondef('public.log_tap(text,text,text)'::regprocedure); g text;
begin
  if f like '%activity%' or f like '%_act(%' then return; end if;
  g := replace(f, $a$  perform public._bump_stat(p_kind, p_target, 'tap:' || p_action);$a$,
    $a$  perform public._bump_stat(p_kind, p_target, 'tap:' || p_action);
  if (select auth.uid()) is not null then perform public._act((select auth.uid()), 'tap', p_kind, p_target, jsonb_build_object('action', p_action)); end if;$a$);
  if g = f then raise exception 'log_tap edit did not apply'; end if; execute g;
end $$;

-- What already happened, so the log isn't empty on day one (unfollows and taps from before today can't be known)
insert into public.activity_log (at, user_id, kind, target_kind, target_id, detail)
select * from (
  select started_at, user_id, 'checkin', 'venue', venue_id, jsonb_build_object('auto', auto) from public.visits
  union all select confirmed_at, user_id, 'verified', 'venue', venue_id, jsonb_build_object('auto', auto, 'minutes', floor(extract(epoch from confirmed_at - started_at) / 60)::int) from public.visits where confirmed_at is not null
  union all select left_at, user_id, 'left', 'venue', venue_id, jsonb_build_object('auto', auto, 'reason', end_reason, 'minutes', floor(extract(epoch from left_at - started_at) / 60)::int) from public.visits where left_at is not null
  union all select created_at, user_id, 'follow', kind, target_id, '{}'::jsonb from public.follows
  union all select created_at, user_id, 'favourite', kind, target_id, '{}'::jsonb from public.favourites
  union all select created_at, user_id, 'going', 'event', event_id::text, '{}'::jsonb from public.going
  union all select created_at, user_id, 'calendar_add', 'event', event_id::text, '{}'::jsonb from public.my_calendar
  union all select created_at, from_id, 'friend_request', 'member', to_id::text, '{}'::jsonb from public.friend_requests
  union all select created_at, follower, 'friend_added', 'member', followee::text, '{}'::jsonb from public.member_follows
  union all select created_at, from_id, 'message', 'member', to_id::text, '{}'::jsonb from public.friend_messages
  union all select r.created_at, ra.user_id, 'review', r.kind, r.target_id, jsonb_build_object('rating', r.rating, 'minutes', r.visit_minutes, 'auto', r.visit_auto) from public.review_authors ra join public.reviews r on r.id = ra.review_id
  union all select bought_at, user_id, 'bought', null, null, jsonb_build_object('item', item) from public.owned_items
  union all select created_at, user_id, 'plan_created', 'plan', id::text, jsonb_build_object('date', plan_date, 'visibility', visibility) from public.night_plans
  union all select created_at, user_id, 'report', kind, target_id, jsonb_build_object('reason', reason) from public.reports where user_id is not null
  union all select created_at, user_id, 'claim', kind, target_id, '{}'::jsonb from public.claims
) x(at, user_id, kind, tk, tid, detail)
where not exists (select 1 from public.activity_log limit 1);

-- Admins read it: tab = all / checkins / stays / follows / friends / reviews / going / shop / taps / reports;
-- who = part of a member's display name or of a place's name (optional); before = id to page back from
create or replace function public.admin_activity_log(p_tab text default 'all', p_who text default null, p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare kinds text[]; w text := nullif(btrim(coalesce(p_who, '')), '');
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  kinds := case p_tab
    when 'checkins' then array['checkin'] when 'stays' then array['verified','left']
    when 'follows' then array['follow','unfollow','favourite','unfavourite'] when 'friends' then array['friend_request','friend_added','friend_removed','message']
    when 'reviews' then array['review'] when 'going' then array['going','not_going','calendar_add','plan_created','plan_joined']
    when 'shop' then array['bought','vote'] when 'taps' then array['tap'] when 'reports' then array['report','claim'] else null end;
  return jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from public.activity_log where at > now() - interval '24 hours' group by kind) c),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'kind', l.kind, 'who', coalesce(p.username, p.display_name, 'Someone'), 'tk', l.target_kind, 'tid', l.target_id,
        'place', case l.target_kind when 'venue' then v.name when 'act' then a.name when 'taxi' then tx.name
                  when 'event' then coalesce(e.title, 'a show') || coalesce(' at ' || ev.name, '') when 'member' then pm.username end,
        'detail', l.detail) order by l.id desc)
      from (select * from public.activity_log al
            where (kinds is null or al.kind = any(kinds)) and (p_before is null or al.id < p_before)
              and (w is null or al.user_id in (select id from public.profiles where username ilike '%' || w || '%')
                   or al.target_id in (select id from public.venues where name ilike '%' || w || '%' union all select id from public.acts where name ilike '%' || w || '%'))
            order by al.id desc limit 100) l
      left join public.profiles p on p.id = l.user_id
      left join public.venues v on l.target_kind = 'venue' and v.id = l.target_id
      left join public.acts a on l.target_kind = 'act' and a.id = l.target_id
      left join public.taxis tx on l.target_kind = 'taxi' and tx.id = l.target_id
      left join public.events e on l.target_kind = 'event' and e.id::text = l.target_id
      left join public.venues ev on ev.id = e.venue_id
      left join public.profiles pm on l.target_kind = 'member' and pm.id::text = l.target_id), '[]'::jsonb));
end $$;
revoke execute on function public.admin_activity_log(text, text, bigint) from public, anon;
grant execute on function public.admin_activity_log(text, text, bigint) to authenticated;

select cron.unschedule('activity-log-trim') where exists (select 1 from cron.job where jobname = 'activity-log-trim');
select cron.schedule('activity-log-trim', '41 4 * * *', $c$delete from public.activity_log where at < now() - interval '365 days'$c$);
