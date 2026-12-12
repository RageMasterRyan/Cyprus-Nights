-- 017: Follower counts on profiles, and a notification to the profile's owner when someone follows.
-- Names of followers are never shown: owners see only how many people follow them.

-- Public follower counts (only numbers, never who)
create or replace function public.follower_counts()
returns table (kind text, target_id text, n bigint)
language sql stable security definer set search_path = '' as $$
  select f.kind, f.target_id, count(*) from public.follows f group by f.kind, f.target_id
$$;
revoke all on function public.follower_counts() from public;
grant execute on function public.follower_counts() to anon, authenticated;

-- Follow / unfollow, now telling the owner about a new follower.
-- Several follows before the owner reads the notification update one notification
-- ("3 new followers") instead of sending one each, so follow/unfollow taps can't spam them.
create or replace function public.set_follow(p_kind text, p_target text, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); added int; owner uuid; pname text; total bigint; nid uuid; since timestamptz; fresh bigint;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if not p_on then
    delete from public.follows where user_id = uid and kind = p_kind and target_id = p_target;
    return false;
  end if;
  if p_kind = 'venue' then select claimed_by, name into owner, pname from public.venues where id = p_target;
  else select claimed_by, name into owner, pname from public.acts where id = p_target; end if;
  if not found then raise exception 'unknown_profile'; end if;
  if (select count(*) from public.follows where user_id = uid) >= 500 then raise exception 'too_many'; end if;
  insert into public.follows (user_id, kind, target_id) values (uid, p_kind, p_target) on conflict do nothing;
  get diagnostics added = row_count;
  if added = 1 and owner is not null and owner <> uid then
    select count(*) into total from public.follows where kind = p_kind and target_id = p_target;
    select id, created_at into nid, since from public.notifications
      where user_id = owner and kind = 'new_follower' and read = false
        and (case when p_kind = 'venue' then venue_id = p_target and act_id is null else act_id = p_target end)
      order by created_at limit 1;
    if nid is null then
      insert into public.notifications (user_id, body, kind, venue_id, act_id)
      values (owner, pname || ' has a new follower (' || total || case when total = 1 then ' follower' else ' followers' end || ' in total).',
              'new_follower', case when p_kind = 'venue' then p_target end, case when p_kind = 'act' then p_target end);
    else
      select count(*) into fresh from public.follows where kind = p_kind and target_id = p_target and created_at >= since;
      update public.notifications
        set body = pname || ' has ' || case when fresh <= 1 then 'a new follower' else fresh || ' new followers' end
                   || ' (' || total || case when total = 1 then ' follower' else ' followers' end || ' in total).'
        where id = nid;
    end if;
  end if;
  return true;
end $$;
revoke all on function public.set_follow(text,text,boolean) from public, anon;
grant execute on function public.set_follow(text,text,boolean) to authenticated;
