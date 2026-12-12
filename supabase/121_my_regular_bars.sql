-- 121: which bars am I a Regular at right now (used to theme notification pop-ups with Regular confetti)
create or replace function public.my_regular_bars() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct s.venue_id), '{}')
  from public.stamps s
  where s.user_id = (select auth.uid()) and s.night >= current_date - 30
    and public._regular_on(s.venue_id, s.user_id, current_date);
$$;
revoke all on function public.my_regular_bars() from public, anon;
grant execute on function public.my_regular_bars() to authenticated;
