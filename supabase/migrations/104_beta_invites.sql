-- 104: Beta invite codes. While "invite needed" is on, new accounts must enter a code before they can check in,
-- review, vote or claim a business. Existing accounts and admins are let in automatically.
create table if not exists public.app_flags (key text primary key, on_ boolean not null default false, updated_at timestamptz not null default now());
alter table public.app_flags enable row level security;
revoke all on public.app_flags from public, anon, authenticated;
insert into public.app_flags (key, on_) values ('beta_invite', true) on conflict (key) do nothing;

create table if not exists public.beta_codes (
  code text primary key,
  label text,
  max_uses int not null default 1 check (max_uses between 1 and 500),
  uses int not null default 0,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.beta_codes enable row level security;
revoke all on public.beta_codes from public, anon, authenticated;

alter table public.profiles add column if not exists beta_code text, add column if not exists beta_ok boolean not null default false, add column if not exists beta_at timestamptz;
update public.profiles set beta_ok = true where not beta_ok;  -- everyone who already has an account is in

create or replace function public._beta_ok(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce((select on_ from public.app_flags where key = 'beta_invite'), false)
      or exists (select 1 from public.admins where user_id = p_uid)
      or coalesce((select beta_ok from public.profiles where id = p_uid), false)
$$;
revoke all on function public._beta_ok(uuid) from public, anon, authenticated;
create or replace function public._beta_check() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public._beta_ok(auth.uid()) then raise exception 'beta_code_required'; end if;
end $$;
revoke all on function public._beta_check() from public, anon;
grant execute on function public._beta_check() to authenticated;

create or replace function public.beta_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  return jsonb_build_object('required', coalesce((select on_ from public.app_flags where key = 'beta_invite'), false),
    'ok', uid is not null and public._beta_ok(uid));
end $$;
revoke all on function public.beta_status() from public;
grant execute on function public.beta_status() to anon, authenticated;

create table if not exists public.beta_tries (user_id uuid not null references auth.users(id) on delete cascade, at timestamptz not null default now());
create index if not exists beta_tries_user on public.beta_tries(user_id, at);
alter table public.beta_tries enable row level security;
revoke all on public.beta_tries from public, anon, authenticated;

create or replace function public.redeem_beta_code(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); hit text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if public._beta_ok(uid) then return 'ok'; end if;
  -- slow down guessing: at most 10 tries an hour per account
  if (select count(*) from public.beta_tries where user_id = uid and at > now() - interval '1 hour') >= 10 then return 'too_many_tries'; end if;
  insert into public.beta_tries (user_id) values (uid);
  update public.beta_codes set uses = uses + 1
    where regexp_replace(code, '[^A-Z0-9]', '', 'g') = c and active and uses < max_uses
    returning code into hit;
  if hit is null then
    if exists (select 1 from public.beta_codes where regexp_replace(code, '[^A-Z0-9]', '', 'g') = c and active) then return 'code_used_up'; end if;
    return 'bad_code';
  end if;
  update public.profiles set beta_ok = true, beta_code = hit, beta_at = now() where id = uid;
  return 'ok';
end $$;

revoke all on function public.redeem_beta_code(text) from public, anon;
grant execute on function public.redeem_beta_code(text) to authenticated;

-- Admin tools
create or replace function public.admin_beta() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'required', coalesce((select on_ from public.app_flags where key = 'beta_invite'), false),
    'members', (select count(*) from public.profiles where beta_code is not null),
    'codes', coalesce((select jsonb_agg(jsonb_build_object('code', b.code, 'label', b.label, 'max', b.max_uses, 'uses', b.uses, 'active', b.active, 'at', b.created_at,
        'who', coalesce((select jsonb_agg(coalesce(p.username, 'not named yet') order by p.beta_at) from public.profiles p where p.beta_code = b.code), '[]'))
      order by b.active desc, b.created_at desc) from public.beta_codes b), '[]'));
end $$;
create or replace function public.admin_beta_make(p_label text, p_max int) returns text
language plpgsql security definer set search_path = '' as $$
declare c text; abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int; tries int := 0;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_max is null or p_max < 1 or p_max > 500 then raise exception 'bad_max'; end if;
  loop
    c := 'NIGHT-';
    for i in 1..5 loop c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from public.beta_codes where code = c);
    tries := tries + 1; if tries > 20 then raise exception 'try_again'; end if;
  end loop;
  insert into public.beta_codes (code, label, max_uses, created_by) values (c, nullif(left(trim(coalesce(p_label, '')), 60), ''), p_max, auth.uid());
  perform public._admin_log('admin_beta_make', jsonb_build_object('label', p_label, 'max', p_max), c);
  return c;
end $$;
create or replace function public.admin_beta_set(p_code text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.beta_codes set active = p_active where code = p_code;
  if not found then raise exception 'unknown_code'; end if;
  perform public._admin_log('admin_beta_set', jsonb_build_object('code', p_code, 'active', p_active), p_code);
end $$;
create or replace function public.admin_beta_required(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  insert into public.app_flags (key, on_, updated_at) values ('beta_invite', p_on, now()) on conflict (key) do update set on_ = excluded.on_, updated_at = now();
  perform public._admin_log('admin_beta_required', jsonb_build_object('on', p_on), case when p_on then 'invite needed' else 'open to everyone' end);
end $$;
revoke all on function public.admin_beta(), public.admin_beta_make(text,int), public.admin_beta_set(text,boolean), public.admin_beta_required(boolean) from public, anon;
grant execute on function public.admin_beta(), public.admin_beta_make(text,int), public.admin_beta_set(text,boolean), public.admin_beta_required(boolean) to authenticated;

-- The server refuses check-ins, reviews, votes and business claims until the code is entered
do $mig$
declare f text; fn text;
begin
  foreach fn in array array['public.start_visit(text,double precision,double precision,double precision,boolean,text)',
                            'public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text)', 'public.vote_bar(text)', 'public.claim_profile(text,text)'] loop
    f := pg_get_functiondef(fn::regprocedure);
    if position('_beta_check' in f) = 0 then
      f := regexp_replace(f, E'\nbegin\n', E'\nbegin\n  perform public._beta_check();\n');
      if position('_beta_check' in f) = 0 then raise exception 'beta guard did not apply to %', fn; end if;
      execute f;
    end if;
  end loop;
end $mig$;
