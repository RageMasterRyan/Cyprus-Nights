-- 083: Every deal a bar posts works by one-time code, not only Regulars' perks.
-- Anyone signed in can get one code per deal; the bar checks it once. Regulars-only deals still need Regular status.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.claim_perk(uuid)'::regprocedure);
  f := replace(f, $a$if not found or not d.regulars_only or d.to_date < today then raise exception 'no_perk'; end if;$a$,
                  $a$if not found or d.to_date < today then raise exception 'no_perk'; end if;$a$);
  f := replace(f, $a$if not public._is_regular(d.venue_id, uid) then raise exception 'not_regular'; end if;$a$,
                  $a$if d.regulars_only and not public._is_regular(d.venue_id, uid) then raise exception 'not_regular'; end if;$a$);
  if position('d.regulars_only and not' in f) = 0 then raise exception 'claim_perk edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.redeem_perk(text,text)'::regprocedure);
  f := replace(f, $a$select x.deal_id, x.user_id, x.redeemed_at, d.title, d.to_date,$a$, $a$select x.deal_id, x.user_id, x.redeemed_at, d.title, d.to_date, d.regulars_only,$a$);
  f := replace(f, $a$coalesce(p.username, 'A Regular') nm$a$, $a$coalesce(p.username, 'A Cyprus Nights member') nm$a$);
  f := replace(f, $a$'👑 Your Regulars perk "' || pc.title$a$, $a$case when pc.regulars_only then '👑 Your Regulars perk "' else '🍹 Your deal "' end || pc.title$a$);
  if position('Your deal' in f) = 0 then raise exception 'redeem_perk edit did not apply'; end if;
  execute f;
end $mig$;

create or replace function public.bar_perks(p_venue text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); own boolean := public.can_manage_venue(p_venue); reg boolean := public._is_regular(p_venue, uid);
        today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  return jsonb_build_object(
    'regular', reg, 'owner', own,
    'count', (select count(*) from public.deals d where d.venue_id = p_venue and d.regulars_only and d.to_date >= today),
    'deals', case when reg or own then coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'details', d.details, 'from', d.from_date, 'to', d.to_date, 'start', d.start_time, 'end', d.end_time,
        'code', pc.code, 'used', pc.redeemed_at,
        'claimed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id) end,
        'redeemed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id and x.redeemed_at is not null) end) order by d.from_date)
      from public.deals d left join public.perk_codes pc on pc.deal_id = d.id and pc.user_id = uid
      where d.venue_id = p_venue and d.regulars_only and d.to_date >= today), '[]') else '[]' end,
    'open', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'code', pc.code, 'used', pc.redeemed_at,
        'claimed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id) end,
        'redeemed', case when own then (select count(*) from public.perk_codes x where x.deal_id = d.id and x.redeemed_at is not null) end))
      from public.deals d left join public.perk_codes pc on pc.deal_id = d.id and pc.user_id = uid
      where d.venue_id = p_venue and not d.regulars_only and d.to_date >= today), '[]'));
end $$;
