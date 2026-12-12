-- 018: Bar owners recommend taxi firms. No public taxi ratings: a taxi shows how many bars recommend it.
-- A recommendation belongs to a bar and only counts while the person who made it still owns that bar,
-- so a claim removed after a dispute stops its recommendations counting.

create table if not exists public.taxi_recs (
  venue_id text not null references public.venues(id) on delete cascade,
  taxi_id text not null references public.taxis(id) on delete cascade,
  recommended_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (venue_id, taxi_id)
);
create index if not exists taxi_recs_taxi on public.taxi_recs (taxi_id);
alter table public.taxi_recs enable row level security; -- no policies: read through taxi_recommendations(), write through set_taxi_rec()
revoke all on public.taxi_recs from anon, authenticated;

-- Public: which bars recommend which taxis (never who clicked)
create or replace function public.taxi_recommendations()
returns table (venue_id text, taxi_id text)
language sql stable security definer set search_path = '' as $$
  select r.venue_id, r.taxi_id from public.taxi_recs r join public.venues v on v.id = r.venue_id and v.claimed_by = r.recommended_by
$$;
revoke all on function public.taxi_recommendations() from public;
grant execute on function public.taxi_recommendations() to anon, authenticated;

-- A bar's verified owner recommends (p_on = true) or stops recommending a taxi firm
create or replace function public.set_taxi_rec(p_venue text, p_taxi text, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); vowner uuid; vname text; towner uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select claimed_by, name into vowner, vname from public.venues where id = p_venue;
  if vowner is null or vowner <> uid then raise exception 'not_owner'; end if;
  if not p_on then
    delete from public.taxi_recs where venue_id = p_venue and taxi_id = p_taxi;
    return false;
  end if;
  select claimed_by into towner from public.taxis where id = p_taxi;
  if not found then raise exception 'unknown_taxi'; end if;
  if towner = uid then raise exception 'own_taxi'; end if;
  if (select count(*) from public.taxi_recs where venue_id = p_venue) >= 30 then raise exception 'too_many'; end if;
  if exists (select 1 from public.taxi_recs where venue_id = p_venue and taxi_id = p_taxi and recommended_by = uid) then return true; end if;
  insert into public.taxi_recs (venue_id, taxi_id, recommended_by) values (p_venue, p_taxi, uid)
    on conflict (venue_id, taxi_id) do update set recommended_by = excluded.recommended_by, created_at = now();
  -- Tell the taxi firm's owner, once until they've read it
  if towner is not null and not exists (select 1 from public.notifications where user_id = towner and kind = 'taxi_recommended' and venue_id = p_venue and read = false) then
    insert into public.notifications (user_id, body, kind, venue_id)
    values (towner, vname || ' now recommends your taxi firm to its customers.', 'taxi_recommended', p_venue);
  end if;
  return true;
end $$;
revoke all on function public.set_taxi_rec(text,text,boolean) from public, anon;
grant execute on function public.set_taxi_rec(text,text,boolean) to authenticated;
