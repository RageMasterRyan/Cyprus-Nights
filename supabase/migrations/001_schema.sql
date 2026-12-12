-- Cyprus Nights: core schema. RLS is on for every table.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Visitor',
  provider text,
  created_at timestamptz not null default now()
);
create table public.venues (
  id text primary key, name text not null, area text, district text not null,
  lat double precision, lng double precision, phone text, website text, bio text,
  tier text, source text, level text, hours jsonb, hours_lines text[], hours_note text,
  pic_url text, seed boolean not null default true,
  claimed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.acts (
  id text primary key, name text not null, descr text, bio text, slot text,
  home_venue text references public.venues(id), pic_url text,
  claimed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.events (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null references public.venues(id),
  act_ids text[] not null default '{}',
  title text not null check (char_length(title) between 1 and 120),
  event_date date not null,
  time_text text not null,
  source text not null default 'venue website',
  posted_by uuid references auth.users(id) on delete set null,
  series_id text, descr text, pic_url text, cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.events (venue_id, event_date);
create index on public.events using gin (act_ids);
create table public.claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('venue','act')),
  target_id text not null,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  created_at timestamptz not null default now(),
  unique (user_id, kind, target_id)
);
create table public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references auth.users(id) on delete cascade,
  from_side text not null check (from_side in ('act','bar')),
  act_id text references public.acts(id), venue_id text references public.venues(id),
  venue_name_text text, recurrence text not null check (recurrence in ('weekly','once')),
  weekday int check (weekday between 0 and 6), event_date date,
  time_text text not null, title text not null,
  status text not null default 'pending' check (status in ('pending','confirmed','declined','cancelled','unlisted')),
  created_at timestamptz not null default now()
);
-- Reviews: the public table has no author id, so anonymous reviews cannot be traced from public data.
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('venue','act')),
  target_id text not null, venue_id text references public.venues(id),
  rating numeric(2,1) not null check (rating between 1 and 5),
  aspects jsonb, body text check (char_length(body) <= 2000),
  shown_as text not null default 'anonymous' check (shown_as in ('anonymous','name')),
  author_name text, visit_date date,
  created_at timestamptz not null default now()
);
create index on public.reviews (kind, target_id);
create table public.review_authors (
  review_id uuid primary key references public.reviews(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade
);
create index on public.review_authors (user_id);
create table public.show_comments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  as_kind text not null check (as_kind in ('venue','act')), as_id text not null,
  author_name text not null, body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null, read boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, read);

alter table public.profiles enable row level security;
alter table public.venues enable row level security;
alter table public.acts enable row level security;
alter table public.events enable row level security;
alter table public.claims enable row level security;
alter table public.booking_requests enable row level security;
alter table public.reviews enable row level security;
alter table public.review_authors enable row level security;
alter table public.show_comments enable row level security;
alter table public.notifications enable row level security;

-- helpers (security definer so policies can check claims without exposing the claims table)
create or replace function public.owns_venue(v text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.venues where id = v and claimed_by = (select auth.uid())) $$;
create or replace function public.owns_act(a text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.acts where id = a and claimed_by = (select auth.uid())) $$;
revoke execute on function public.owns_venue(text), public.owns_act(text) from public, anon;
grant execute on function public.owns_venue(text), public.owns_act(text) to authenticated;

-- profiles: you see and edit only your own
create policy "own profile read" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "own profile update" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- venues and acts: public read; claimed owners edit profile fields only
create policy "venues public read" on public.venues for select to anon, authenticated using (true);
create policy "venues owner update" on public.venues for update to authenticated using (claimed_by = (select auth.uid())) with check (claimed_by = (select auth.uid()));
create policy "acts public read" on public.acts for select to anon, authenticated using (true);
create policy "acts owner update" on public.acts for update to authenticated using (claimed_by = (select auth.uid())) with check (claimed_by = (select auth.uid()));
revoke update on public.venues, public.acts from anon, authenticated;
grant update (name, area, phone, bio, hours, hours_lines, hours_note, pic_url) on public.venues to authenticated;
grant update (name, descr, bio, pic_url) on public.acts to authenticated;
-- events: public read of non-cancelled; venue owner can post and edit; act owner can edit shows they are on
create policy "events public read" on public.events for select to anon, authenticated using (cancelled_at is null);
create policy "events venue owner insert" on public.events for insert to authenticated with check (
  posted_by = (select auth.uid()) and public.owns_venue(venue_id)
  and not exists (select 1 from public.acts a where a.id = any(act_ids) and a.claimed_by is not null and a.claimed_by <> (select auth.uid())));
create policy "events act owner insert at unclaimed venue" on public.events for insert to authenticated with check (
  posted_by = (select auth.uid()) and exists (select 1 from public.venues v where v.id = venue_id and v.claimed_by is null)
  and exists (select 1 from public.acts a where a.id = any(act_ids) and a.claimed_by = (select auth.uid())));
create policy "events owners update" on public.events for update to authenticated
  using (public.owns_venue(venue_id) or exists (select 1 from public.acts a where a.id = any(act_ids) and a.claimed_by = (select auth.uid())))
  with check (public.owns_venue(venue_id) or exists (select 1 from public.acts a where a.id = any(act_ids) and a.claimed_by = (select auth.uid())));
revoke update on public.events from anon, authenticated;
grant update (title, descr, pic_url, time_text, cancelled_at) on public.events to authenticated;
-- claims: you see your own; creation goes through claim_profile()
create policy "own claims read" on public.claims for select to authenticated using (user_id = (select auth.uid()));
-- booking requests: visible to the requester and to the owners on either side
create policy "requests read" on public.booking_requests for select to authenticated using (
  requested_by = (select auth.uid()) or (venue_id is not null and public.owns_venue(venue_id)) or (act_id is not null and public.owns_act(act_id)));
create policy "requests insert" on public.booking_requests for insert to authenticated with check (
  requested_by = (select auth.uid()) and ((from_side = 'act' and public.owns_act(act_id)) or (from_side = 'bar' and public.owns_venue(venue_id))));
create policy "requests counterparty update" on public.booking_requests for update to authenticated
  using ((from_side = 'act' and public.owns_venue(venue_id)) or (from_side = 'bar' and public.owns_act(act_id)) or requested_by = (select auth.uid()))
  with check ((from_side = 'act' and public.owns_venue(venue_id)) or (from_side = 'bar' and public.owns_act(act_id)) or requested_by = (select auth.uid()));
revoke update on public.booking_requests from anon, authenticated;
grant update (status) on public.booking_requests to authenticated;
-- reviews: public read, no direct writes (use submit_review / delete_my_reviews_for)
create policy "reviews public read" on public.reviews for select to anon, authenticated using (true);
-- show comments: public read; only the owner of that venue or an act on that show may post
create policy "comments public read" on public.show_comments for select to anon, authenticated using (true);
create policy "comments insert" on public.show_comments for insert to authenticated with check (
  user_id = (select auth.uid()) and (
    (as_kind = 'venue' and public.owns_venue(as_id) and exists (select 1 from public.events e where e.id = event_id and e.venue_id = as_id))
    or (as_kind = 'act' and public.owns_act(as_id) and exists (select 1 from public.events e where e.id = event_id and as_id = any(e.act_ids)))));
create policy "comments delete own" on public.show_comments for delete to authenticated using (user_id = (select auth.uid()));
-- notifications: your own
create policy "notes read" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "notes update" on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke update on public.notifications from anon, authenticated;
grant update (read) on public.notifications to authenticated;

-- new login -> profile with the provider's display name
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, provider)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name',''), nullif(new.raw_user_meta_data->>'name',''), 'Visitor'), new.raw_app_meta_data->>'provider')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
revoke execute on function public.handle_new_user() from public, anon, authenticated;
