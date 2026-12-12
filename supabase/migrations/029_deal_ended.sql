-- 029: Ending a deal early tells the bar's followers, so nobody turns up for a deal that's gone.
-- Only for a deal that is running or still to come (a deal that already finished ends quietly).
-- The original "new deal" notifications are removed with the deal (the foreign key cascades).
create or replace function public.end_deal(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); d public.deals; vname text; today date := (now() at time zone 'Asia/Nicosia')::date; test boolean;
begin
  select * into d from public.deals where id = p_id;
  if not found then return false; end if;
  if not public.can_manage_venue(d.venue_id) then raise exception 'not_owner'; end if;
  delete from public.deals where id = p_id;
  if d.to_date >= today then
    select name into vname from public.venues where id = d.venue_id;
    test := public._test_venue(d.venue_id);
    insert into public.notifications (user_id, body, kind, venue_id)
    select f.user_id, left(vname || ': the deal “' || d.title || '” ' ||
             case when d.from_date > today then 'has been cancelled and won’t go ahead.' else 'has ended early and isn’t on any more.' end, 400),
           'deal_ended', d.venue_id
    from public.follows f where f.kind = 'venue' and f.target_id = d.venue_id and (f.user_id <> uid or test);
  end if;
  return true;
end $$;
revoke all on function public.end_deal(uuid) from public, anon;
grant execute on function public.end_deal(uuid) to authenticated;

-- Push title and link for the new notification
do $mig$
declare def text;
begin
  def := pg_get_functiondef('public._push_title(text)'::regprocedure);
  if position('deal_ended' in def) = 0 then
    execute replace(def, $$when 'new_report' then 'New problem report'$$, $$when 'new_report' then 'New problem report'
    when 'deal_ended' then 'Deal ended'$$);
  end if;
  def := pg_get_functiondef('public._queue_push()'::regprocedure);
  if position('deal_ended' in def) = 0 then
    execute replace(def, $$n.kind in ('going_cancelled','new_deal')$$, $$n.kind in ('going_cancelled','new_deal','deal_ended')$$);
  end if;
  if position('deal_ended' in pg_get_functiondef('public._push_title(text)'::regprocedure)) = 0
     or position('deal_ended' in pg_get_functiondef('public._queue_push()'::regprocedure)) = 0 then raise exception 'push edits did not apply'; end if;
end $mig$;
