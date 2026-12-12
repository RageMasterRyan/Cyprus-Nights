-- 028: Test mode for the test profiles (test_only). Normally people aren't notified about their own actions, and a show
-- between a bar and an act owned by the same account publishes straight away. For the test bar and act these
-- self-exceptions are lifted, so the owner can see every notification and confirmation step with one account.
-- Real profiles are unchanged. Done by editing the live function definitions, with a check that each edit applied.
create or replace function public._test_act(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce((select test_only from public.acts where id = p_id), false) $$;
revoke all on function public._test_act(text) from public;
grant execute on function public._test_act(text) to anon, authenticated;

do $mig$
declare
  edits text[][] := array[
    ['_notify_followers()', 'where f.user_id is distinct from (select auth.uid()) and f.user_id is distinct from g.posted_by',
                            'where ((f.user_id is distinct from (select auth.uid()) and f.user_id is distinct from g.posted_by) or public._test_venue(g.venue_id) or exists (select 1 from unnest(g.act_ids) x where public._test_act(x)))'],
    ['post_deal(text,text,text,date,date,text,text)', 'told := exists (', 'told := not public._test_venue(p_venue) and exists ('],
    ['post_deal(text,text,text,date,date,text,text)', 'and f.user_id <> uid;', 'and (f.user_id <> uid or public._test_venue(p_venue));'],
    ['owner_post_show(text,text,text,text,text,integer,date)', 'if a_owner is not null and a_owner <> uid then',
                            'if a_owner is not null and (a_owner <> uid or public._test_venue(p_venue) or public._test_act(p_act)) then'],
    ['act_post_show(text,text,text,text,text,text,integer,date)', 'v_owner is null or v_owner = uid',
                            'v_owner is null or (v_owner = uid and not (public._test_venue(p_venue) or public._test_act(p_act)))'],
    ['cancel_shows(uuid[],text)', 'a.claimed_by <> uid;', '(a.claimed_by <> uid or a.test_only or public._test_venue(e.venue_id));'],
    ['cancel_shows(uuid[],text)', 'v.claimed_by <> uid;', '(v.claimed_by <> uid or v.test_only);'],
    ['set_follow(text,text,boolean)', 'owner <> uid then',
                            '(owner <> uid or (case when p_kind = ''venue'' then public._test_venue(p_target) else public._test_act(p_target) end)) then']
  ];
  i int; fn text; def text; nd text;
begin
  for i in 1 .. array_length(edits, 1) loop
    fn := 'public.' || edits[i][1];
    def := pg_get_functiondef(fn::regprocedure);
    if position(edits[i][3] in def) > 0 then continue; end if; -- already applied
    nd := replace(def, edits[i][2], edits[i][3]);
    if nd = def then raise exception 'edit % did not match in %', i, fn; end if;
    execute nd;
  end loop;
end $mig$;
