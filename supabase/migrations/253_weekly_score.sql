-- 253: the weekly score in Admin → Schedule check: how many of the shows on other sites do we have, and which sources send copies?
--   It's counted when the page is opened, from what the checks keep anyway (listing_finds, dup_checks), so nothing new is stored.
--   * A listing counts for the week its night is in (Monday to Sunday). "Have" = it was added, or we had the show already.
--     Not counted: what doesn't belong in the app (matches, touring exhibitions, places that were answered with a no).
--   * A copy counts for the source of the show that was joined into another one, and a question for the week it came up.
--     Before migration 249 the app didn't note the source of a copy it joined by itself: those are counted as no_source.
create or replace function public.admin_discovery_score(p_weeks integer default 8) returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare w0 date := date_trunc('week', public.cy_today())::date; d0 date; res jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  d0 := w0 - 7 * (least(greatest(coalesce(p_weeks, 8), 1), 26) - 1);
  with f as (
    select date_trunc('week', x.event_date)::date wk, public._src_group(x.source) site, x.status from public.listing_finds x
     where x.event_date >= d0 and x.event_date < w0 + 7 and x.status in ('added', 'duplicate', 'rejected')
       and not (x.status = 'rejected' and public._listing_skip(x.title, x.place))),
  s as (select wk, site, count(*)::int listed, (count(*) filter (where status <> 'rejected'))::int have from f group by wk, site),
  w as (select wk, sum(listed)::int listed, sum(have)::int have,
               jsonb_agg(jsonb_build_object('site', site, 'listed', listed, 'have', have) order by listed desc, site) sites from s group by wk),
  d as (select case when c.kept_id = c.b_id then c.src_a else c.src_b end src, c.status in ('merged', 'auto_merged') joined, c.status = 'auto_merged' itself,
               c.status = 'pending' or c.decided_by is not null asked, date_trunc('week', (c.found_at at time zone 'Asia/Nicosia')::date)::date wk
          from public.dup_checks c where c.kind in ('show', 'overlap') and c.found_at >= d0 and c.status in ('merged', 'auto_merged', 'not_dup', 'pending')),
  dw as (select wk, (count(*) filter (where itself))::int joined, (count(*) filter (where asked))::int asked from d group by wk),
  c as (select public._src_group(src) site, count(*)::int copies from d where joined and src is not null group by 1),
  -- every show a source gave us in that time, the joined ones included
  g as (select public._src_group(e.source) site, count(*)::int shows from public.events e where e.created_at >= d0 and e.fixture_id is null and e.source is not null group by 1)
  select jsonb_build_object('week', w0,
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', wk, 'listed', coalesce(w.listed, 0), 'have', coalesce(w.have, 0), 'sites', coalesce(w.sites, '[]'::jsonb),
                         'joined', coalesce(dw.joined, 0), 'asked', coalesce(dw.asked, 0)) order by wk desc) from w full join dw using (wk)), '[]'::jsonb),
    'copies', coalesce((select jsonb_agg(jsonb_build_object('site', c.site, 'copies', c.copies, 'shows', c.copies + coalesce(g.shows, 0)) order by c.copies desc, c.site)
                          from c left join g using (site)), '[]'::jsonb),
    'no_source', (select count(*) from d where joined and src is null)) into res;
  return res;
end $f$;
revoke all on function public.admin_discovery_score(integer) from public, anon;
grant execute on function public.admin_discovery_score(integer) to authenticated, service_role;
