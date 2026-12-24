-- 268: the same deal at one bar is listed once. Until now a deal from a page was only recognised by its exact link and title, so Monara's
-- Sunday carvery came in twice, from two Facebook links. Asked for by the owner on 24 Dec 2026.
--   _deal_twin(a, b)   the same offer? Same title, days that fit and times that don't disagree; or, from different links, one title inside
--                      the other ("Sunday Carvery", "Tony's Sunday Carvery") with exactly the same days and known times.
--                      "Happy hour" at 17:00 and "Happy hour" at 22:00 stay two deals.
--   from a page        the deal we have is brought up to date instead. A deal the bar posted itself wins, and the page's one stays out.
--   posted by the bar  the same deal twice is refused (same_deal); a copy that came from a page makes way for it.
--   _deals_tidy()      removes copies that are left, for instance after two places were merged. Runs after every file from Muse.
create or replace function public._deal_twin(a public.deals, b public.deals) returns boolean
language plpgsql immutable set search_path to '' as $$
declare ta text[] := array_remove(string_to_array(public._sound(a.title), ' '), ''); tb text[] := array_remove(string_to_array(public._sound(b.title), ' '), '');
  da smallint[] := coalesce(a.weekdays, '{0,1,2,3,4,5,6}'); db smallint[] := coalesce(b.weekdays, '{0,1,2,3,4,5,6}');
begin
  if a.venue_id <> b.venue_id or coalesce(a.regulars_only, false) <> coalesce(b.regulars_only, false) or cardinality(ta) = 0 or cardinality(tb) = 0 then return false; end if;
  if not daterange(a.from_date, a.to_date, '[]') && daterange(b.from_date, b.to_date, '[]') then return false; end if;
  if ta = tb then
    return (da <@ db or db <@ da) and (a.start_time is null or b.start_time is null or (a.start_time = b.start_time and a.end_time = b.end_time));
  end if;
  return a.source_url is distinct from b.source_url and least(cardinality(ta), cardinality(tb)) >= 2 and (ta <@ tb or tb <@ ta)
     and da <@ db and db <@ da and coalesce(a.start_time = b.start_time and a.end_time = b.end_time, false);
end $$;
revoke all on function public._deal_twin(public.deals, public.deals) from public, anon, authenticated;
grant execute on function public._deal_twin(public.deals, public.deals) to service_role;

-- What the bar posted itself stays; of two from pages the newest stays. An owner's deal of a few days doesn't push out a regular offer.
create or replace function public._deals_tidy(p_venue text default null) returns int
language plpgsql security definer set search_path to '' as $$
declare n int; today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  delete from public.deals d where d.source = 'listing' and d.to_date >= today and (p_venue is null or d.venue_id = p_venue)
    and exists (select 1 from public.deals k where k.venue_id = d.venue_id and k.id <> d.id and k.to_date >= today and public._deal_twin(k, d)
      and case when k.source = 'owner' then k.weekdays is not null or k.to_date - k.from_date >= 13 else (k.created_at, k.id) > (d.created_at, d.id) end);
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public._deals_tidy(text) from public, anon, authenticated;
grant execute on function public._deals_tidy(text) to service_role;

do $mig$
declare d text; a text;
begin
  d := pg_get_functiondef('public._listing_deal_upsert(text,text,text,smallint[],text,text,text,text,date,date)'::regprocedure);
  if d !~ '_deal_twin' then
    a := 'b.venue_id = p_venue and b.source_url = p_source_url and b.title = lower(t))';
    if position(a in d) = 0 then raise exception '_listing_deal_upsert changed shape (1)'; end if;
    d := replace(d, a, 'b.venue_id = p_venue and b.title = lower(t) and (b.source_url = p_source_url or b.at > now() - interval ''180 days''))');
    a := 'days smallint[];';
    if position(a in d) = 0 then raise exception '_listing_deal_upsert changed shape (2)'; end if;
    d := replace(d, a, 'days smallint[]; nw public.deals; tw public.deals;');
    a := '  insert into public.deals (';
    if position(a in d) = 0 then raise exception '_listing_deal_upsert changed shape (3)'; end if;
    d := replace(d, a, $new$  -- the same offer from another link, or posted by the bar itself
  nw.venue_id := p_venue; nw.title := t; nw.weekdays := days; nw.start_time := p_start; nw.end_time := p_end; nw.source_url := p_source_url; nw.regulars_only := false;
  nw.from_date := coalesce(p_from, today); nw.to_date := greatest(coalesce(p_to, nw.from_date + 90), nw.from_date);
  select * into tw from public.deals x where x.venue_id = p_venue and x.to_date >= today and public._deal_twin(x, nw)
    and (x.source <> 'owner' or x.weekdays is not null or x.to_date - x.from_date >= 13) order by (x.source = 'owner') desc, x.created_at desc limit 1;
  if tw.id is not null and tw.source = 'owner' then outcome := 'blocked'; return; end if;
  if tw.id is not null then
    deal_id := tw.id; outcome := 'updated';
    update public.deals set details = coalesce(nullif(left(btrim(coalesce(p_details, '')), 300), ''), details), weekdays = days, start_time = coalesce(p_start, start_time), end_time = coalesce(p_end, end_time),
      to_date = coalesce(p_to, greatest(to_date, today + 90)), source_url = p_source_url, source_label = coalesce(nullif(btrim(coalesce(p_source_label, '')), ''), source_label) where id = tw.id;
    return;
  end if;
  insert into public.deals ($new$);
    execute d;
  end if;

  d := pg_get_functiondef('public.post_deal(text,text,text,date,date,text,text,boolean,smallint[])'::regprocedure);
  if d !~ '_deal_twin' then
    a := 'days smallint[]; span int;';
    if position(a in d) = 0 then raise exception 'post_deal changed shape (1)'; end if;
    d := replace(d, a, 'days smallint[]; span int; nw public.deals;');
    a := '  insert into public.deals (';
    if position(a in d) = 0 then raise exception 'post_deal changed shape (2)'; end if;
    d := replace(d, a, $new$  nw.venue_id := p_venue; nw.title := t; nw.weekdays := days; nw.start_time := p_start; nw.end_time := p_end; nw.regulars_only := coalesce(p_regulars, false); nw.from_date := p_from; nw.to_date := p_to;
  if exists (select 1 from public.deals x where x.venue_id = p_venue and x.source = 'owner' and x.to_date >= today and public._deal_twin(x, nw)) then raise exception 'same_deal'; end if;
  insert into public.deals ($new$);
    a := '  select name into vname from public.venues where id = p_venue;';
    if position(a in d) = 0 then raise exception 'post_deal changed shape (3)'; end if;
    d := replace(d, a, '  perform public._deals_tidy(p_venue);' || E'\n' || a);
    execute d;
  end if;

  d := pg_get_functiondef('public._muse_deals_upsert(jsonb)'::regprocedure);
  if d !~ '_deals_tidy' then
    a := '  return c || jsonb_build_object(''deals_not_added'', bad);';
    if position(a in d) = 0 then raise exception '_muse_deals_upsert changed shape'; end if;
    execute replace(d, a, '  perform public._deals_tidy();' || E'\n' || a);
  end if;
end $mig$;

-- Details are optional, but a deal without them couldn't be saved: the tidying of texts (migration 231) made them null, which the table refuses
do $mig$
declare d text := pg_get_functiondef('public._clean_texts()'::regprocedure); a text := 'new.details := public._plain_text(new.details);';
begin
  if position('coalesce(public._plain_text(new.details)' in d) = 0 then
    if position(a in d) = 0 then raise exception '_clean_texts changed shape'; end if;
    execute replace(d, a, 'new.details := coalesce(public._plain_text(new.details), '''');');
  end if;
end $mig$;

select public._deals_tidy();
