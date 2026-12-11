-- 098: Usernames only. We no longer copy a name from Google, Facebook or X into profiles,
-- real names already copied are cleared, and reviews always show the member's username (no anonymous reviews).
alter table public.profiles alter column display_name drop not null;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, provider)
  values (new.id, null, new.raw_app_meta_data->>'provider')
  on conflict (id) do nothing;
  return new;
end $$;

update public.profiles set display_name = null where display_name is not null;

do $mig$
declare f text; fn text;
begin
  -- reviews: always the username, never anonymous
  f := pg_get_functiondef('public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text)'::regprocedure);
  f := replace(f, $a$if p_shown_as = 'name' then select username into nm from public.profiles where id = uid; if nm is null then raise exception 'username_required'; end if; end if;$a$,
                  $a$select username into nm from public.profiles where id = uid; if nm is null then raise exception 'username_required'; end if;$a$);
  f := replace(f, $a$case when p_shown_as = 'name' then 'name' else 'anonymous' end,$a$, $a$'name',$a$);
  f := regexp_replace(f, $a$case when p_shown_as = 'name' then regexp_replace\(trim\(coalesce\(nm,'Visitor'\)\),.*?end,$a$, 'nm,');
  if position('''anonymous''' in f) > 0 or position('username_required' in f) = 0 or position('Visitor' in f) > 0 then raise exception 'submit_visit_review edit did not apply'; end if;
  execute f;
  -- admin screens: show the username instead of a sign-in name
  foreach fn in array array['public.admin_pending_submissions()','public.admin_pending_acts()','public.admin_pending_claims()','public.admin_pending_disputes()','public.admin_reports()','public.admin_flags()','public.admin_activity(bigint)'] loop
    f := pg_get_functiondef(fn::regprocedure);
    f := replace(f, $a$coalesce(p.display_name, 'Visitor')$a$, $a$coalesce(p.username, 'No display name yet')$a$);
    f := replace(f, $a$coalesce(pd.display_name, 'Visitor')$a$, $a$coalesce(pd.username, 'No display name yet')$a$);
    f := replace(f, $a$coalesce(po.display_name, 'Visitor')$a$, $a$coalesce(po.username, 'No display name yet')$a$);
    f := replace(f, $a$coalesce(p.display_name, 'Someone')$a$, $a$coalesce(p.username, 'A member with no display name yet')$a$);
    f := replace(f, $a$coalesce(p.username, p.display_name, $a$, $a$coalesce(p.username, $a$);
    if position('display_name' in f) > 0 then raise exception '% still uses display_name', fn; end if;
    execute f;
  end loop;
end $mig$;
