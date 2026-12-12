-- 132: development notes for admins (tags, status, urgency, optional link to a bar, act or member)
create table if not exists public.dev_notes (
  id bigint generated always as identity primary key,
  body text not null check (length(body) between 1 and 2000),
  tag text not null default 'other' check (tag in ('fix','change','add','remove','idea','question','other')),
  status text not null default 'todo' check (status in ('todo','doing','done')),
  urgency smallint not null default 2 check (urgency between 1 and 3),
  link_kind text check (link_kind in ('venue','act','member')),
  link_id text,
  link_label text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.dev_notes enable row level security;
-- Only admins, and only through the functions below
revoke all on public.dev_notes from anon, authenticated;

create or replace function public.admin_dev_notes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'tag', n.tag, 'status', n.status, 'urgency', n.urgency,
      'link_kind', n.link_kind, 'link_id', n.link_id, 'link_label', n.link_label, 'by', p.username, 'at', n.created_at, 'upd', n.updated_at)
    order by (n.status = 'done'), n.urgency desc, n.created_at desc)
    from public.dev_notes n left join public.profiles p on p.id = n.created_by), '[]'::jsonb);
end $$;

create or replace function public.admin_dev_note_save(p_id bigint, p_body text, p_tag text, p_status text, p_urgency int,
  p_link_kind text default null, p_link_id text default null, p_link_label text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r bigint; b text := trim(coalesce(p_body, ''));
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if length(b) < 1 or length(b) > 2000 then raise exception 'bad_body'; end if;
  if p_link_kind is not null and p_link_kind not in ('venue','act','member') then raise exception 'bad_link'; end if;
  if p_id is null then
    insert into public.dev_notes (body, tag, status, urgency, link_kind, link_id, link_label)
      values (b, coalesce(p_tag, 'other'), coalesce(p_status, 'todo'), coalesce(p_urgency, 2), p_link_kind, nullif(p_link_id, ''), nullif(p_link_label, '')) returning id into r;
  else
    update public.dev_notes set body = b, tag = coalesce(p_tag, tag), status = coalesce(p_status, status), urgency = coalesce(p_urgency, urgency),
      link_kind = p_link_kind, link_id = nullif(p_link_id, ''), link_label = nullif(p_link_label, ''), updated_at = now() where id = p_id returning id into r;
    if r is null then raise exception 'not_found'; end if;
  end if;
  return r;
end $$;

create or replace function public.admin_dev_note_status(p_id bigint, p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.dev_notes set status = p_status, updated_at = now() where id = p_id;
  return found;
end $$;

create or replace function public.admin_dev_note_delete(p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  delete from public.dev_notes where id = p_id;
  return found;
end $$;

revoke all on function public.admin_dev_notes() from public, anon;
revoke all on function public.admin_dev_note_save(bigint, text, text, text, int, text, text, text) from public, anon;
revoke all on function public.admin_dev_note_status(bigint, text) from public, anon;
revoke all on function public.admin_dev_note_delete(bigint) from public, anon;
grant execute on function public.admin_dev_notes() to authenticated;
grant execute on function public.admin_dev_note_save(bigint, text, text, text, int, text, text, text) to authenticated;
grant execute on function public.admin_dev_note_status(bigint, text) to authenticated;
grant execute on function public.admin_dev_note_delete(bigint) to authenticated;
