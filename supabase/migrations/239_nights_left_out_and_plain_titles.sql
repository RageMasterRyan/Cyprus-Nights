-- 239: nights that aren't real stay out, and titles don't repeat their date.
--
-- 1. _listing_save remembers the nights the daily check leaves out. onradar.events fills in every day between a start and an
--    end; the new reader (supabase/functions/schedule-check/nights.js) works out which nights are real and sends the others as
--    "skip". Without that memory a left-out day would come back the morning after, when it's the only day the site still shows.
-- 2. A title that repeats the show's own date loses it ("A Thousand Hands in Paphos, 15 January 2027"): the app shows the date
--    next to every title. Only for shows that come from a website or a list, never for what an owner or an admin types.

alter table public.listing_finds drop constraint listing_finds_status_check;
alter table public.listing_finds add constraint listing_finds_status_check
  check (status in ('waiting', 'added', 'dismissed', 'duplicate', 'rejected', 'skipped'));

create or replace function public._listing_save(p_source text, p_items jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare it jsonb; d date; m record; n_new int := 0; n_rej int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
        got int; st text; k text; seen jsonb := '{}'::jsonb; mv text; ms boolean; msc real; old text;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    if d is null or d < today or d > today + 120 or coalesce(it->>'title','') = '' or coalesce(it->>'ref','') = '' then continue; end if;
    old := (select f.status from public.listing_finds f where f.source = p_source and f.ref = it->>'ref');
    if coalesce((it->>'skip')::boolean, false) then  -- a day the event isn't really on: remembered, never listed
      insert into public.listing_finds as f (source, ref, title, event_date, place, district, lat, lng, url, status, decided_at)
      values (p_source, it->>'ref', left(it->>'title', 140), d, left(it->>'place', 200), it->>'district',
              (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', 'skipped', now())
      on conflict (source, ref) do update set status = 'skipped', decided_at = now() where f.status in ('waiting', 'rejected');
      continue;
    end if;
    -- Seen before. Only a left-out day that the event's own text now names ("sure") is looked at again.
    if old is not null and not (old = 'skipped' and coalesce((it->>'sure')::boolean, false)) then continue; end if;
    k := concat_ws('|', it->>'place', it->>'lat', it->>'lng', it->>'district');
    if seen ? k then
      mv := seen->k->>'v'; ms := (seen->k->>'s')::boolean; msc := (seen->k->>'c')::real;
    else
      m := public._venue_for_listing(it->>'place', (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'district');
      mv := m.venue; ms := coalesce(m.sure, false); msc := m.score;
      seen := seen || jsonb_build_object(k, jsonb_build_object('v', mv, 's', ms, 'c', msc));
    end if;
    got := 0;
    if ms then
      got := public._sched_save(mv, jsonb_build_array(it), true, p_source);
      st := case when got > 0 then 'added' else 'duplicate' end; n_new := n_new + got;
    elsif exists (select 1 from public.listing_place_answers a where a.place_norm = public._place_norm(it->>'place') and a.venue_id is null) then
      st := 'dismissed';
    else st := 'rejected'; n_rej := n_rej + 1; end if;
    insert into public.listing_finds as f (source, ref, title, event_date, time_text, place, district, lat, lng, url, acts, venue_id, score, status, decided_at)
    values (p_source, it->>'ref', left(it->>'title', 140), d, nullif(left(coalesce(it->>'time',''), 40), ''), left(it->>'place', 200), it->>'district',
            (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', coalesce(it->'acts', '[]'), mv, msc, st, now())
    on conflict (source, ref) do update set event_date = excluded.event_date, time_text = excluded.time_text, acts = excluded.acts, venue_id = excluded.venue_id,
      score = excluded.score, status = excluded.status, decided_at = now() where f.status = 'skipped';
  end loop;
  return jsonb_build_object('new', n_new, 'rejected', n_rej);
end $function$;

-- "A Thousand Hands in Paphos, 15 January 2027" on 15 January 2027 -> "A Thousand Hands in Paphos". Only the show's own date
-- goes: another date, a range ("1–3 February") and "24/7" stay. In English or Greek.
create or replace function public._title_without_date(t text, d date)
 returns text
 language plpgsql
 immutable
 set search_path to ''
as $function$
declare
  days text[] := array['sun|κυριακή', 'mon|δευτέρα', 'tues?|τρίτη', 'wed(?:nes)?|τετάρτη', 'thu(?:rs?)?|πέμπτη', 'fri|παρασκευή', 'sat(?:ur)?|σάββατο'];
  months text[] := array['jan(?:uary)?|ιανουαρίου', 'feb(?:ruary)?|φεβρουαρίου', 'mar(?:ch)?|μαρτίου', 'apr(?:il)?|απριλίου', 'may|μαΐου', 'june?|ιουνίου',
    'july?|ιουλίου', 'aug(?:ust)?|αυγούστου', 'sept?(?:ember)?|σεπτεμβρίου', 'oct(?:ober)?|οκτωβρίου', 'nov(?:ember)?|νοεμβρίου', 'dec(?:ember)?|δεκεμβρίου'];
  wd text := '(?:' || array_to_string(days, '|') || ')(?:day)?\.?,?\s+(?:the\s+)?';
  own text := '(?:' || days[extract(dow from d)::int + 1] || ')(?:day)?\.?,?\s+(?:the\s+)?';
  mo text := '(?:' || months[extract(month from d)::int] || ')';
  dd text := '0?' || extract(day from d)::int; mm text := '0?' || extract(month from d)::int;
  th text := '(?:st|nd|rd|th|η|ης)?'; yy text := '(?:,?\s+' || to_char(d, 'YYYY') || '\y)?';
  num text := '[./-](?:' || to_char(d, 'YYYY') || '|' || to_char(d, 'YY') || ')\y';
  own_date text; r text;
begin
  if t is null or d is null then return t; end if;
  own_date := '(?:(?:' || wd || ')?(?:' || dd || th || '\s+(?:of\s+)?' || mo || '\y\.?' || yy             -- 15 January 2027
    || '|' || mo || '\.?\s+' || dd || th || '\y' || yy                                                     -- January 15, 2027
    || '|(?:' || dd || '[./-]' || mm || '|' || mm || '[./-]' || dd || ')' || num || ')'                    -- 15.01.27
    || '|' || own || dd || '(?:st|nd|rd|th|[./]' || mm || ')\y)';                                          -- Friday 15th, Friday 15/1
  -- Not when it's part of a list or a range ("24, 25 & 26 December", "31 December – 2 January"), nor after "from", "until" …
  own_date := '(?<!\d(?:st|nd|rd|th)?\s*(?:[–—&+,/.-]|\yand|\yto|\yuntil)\s*)(?<!\y(?:from|until|till|since|to|before|after|by|through|of|the|for|in|από|έως|ως|μέχρι)\s+)\y'
    || own_date || '(?!\s*(?:[–—&+/-]|and\y|to\y|until\y)\s*(?:' || wd || ')?\d)';
  r := regexp_replace(t, '\s*\(\s*' || own_date || '\s*\)', '', 'gi');
  r := regexp_replace(r, '\(\s*' || own_date || '\s*[,;:·–—-]\s*', '(', 'gi');
  -- In the middle of a phrase ("Room 12 December nights") it stays: it has to stand on its own, at one side at least.
  r := regexp_replace(r, '(?:^\s*|\s*[,;:|·•–—-]\s*|\s+(?:on|στις)\s+)' || own_date, '', 'gi');
  r := regexp_replace(r, '\s+' || own_date || '(?=\s*(?:$|[),;:|·•–—-]))', '', 'gi');
  if r = t then return t; end if;
  r := regexp_replace(r, '\s{2,}', ' ', 'g');
  r := regexp_replace(r, '^[\s,;:|·•–—-]+|[\s,;:|·•–—-]+$', '', 'g');
  return case when r ~ '[[:alpha:]]{3}' then r else t end;
end $function$;

create or replace function public._clean_texts()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if tg_table_name = 'events' then
    new.title := coalesce(left(public._plain_line(new.title), 120), new.title);
    if new.posted_by is null and auth.uid() is null then new.title := public._title_without_date(new.title, new.event_date); end if;
    new.descr := public._plain_text(new.descr);
  elsif tg_table_name = 'deals' then
    new.title := coalesce(public._plain_line(new.title), new.title);
    new.details := public._plain_text(new.details);
  else
    new.name := coalesce(public._plain_line(new.name), new.name);
    new.bio := public._plain_text(new.bio);
  end if;
  return new;
end $function$;

revoke all on function public._title_without_date(text, date) from public, anon, authenticated;
grant execute on function public._title_without_date(text, date) to service_role;

-- Checks itself: if one of these is wrong, nothing of this migration stays.
do $$
declare bad text; r jsonb;
begin
  select string_agg(t || ' => ' || coalesce(public._title_without_date(t, d), 'null'), E'\n') into bad from (values
    ('A Thousand Hands in Paphos, 15 January 2027', date '2027-01-15', 'A Thousand Hands in Paphos'),
    ('The Only Tallest Trees on Earth in Limassol, 23 January 2027 — in Russian', '2027-01-23', 'The Only Tallest Trees on Earth in Limassol — in Russian'),
    ('Tribute concert «Στα υπόγεια είναι η θέα», Strovolos, 24 January', '2027-01-24', 'Tribute concert «Στα υπόγεια είναι η θέα», Strovolos'),
    ('BORDELLO BAR - Jingle & Mingle - Thursday 24th - Early Xmas Eve Party', '2026-12-24', 'BORDELLO BAR - Jingle & Mingle - Early Xmas Eve Party'),
    ('MR GREEK - DJ Paris Skordakis -Sunday 27th December', '2026-12-27', 'MR GREEK - DJ Paris Skordakis'),
    ('HOVIG LIVE - Bordello Bar - Τετάρτη 23 Δεκεμβρίου', '2026-12-23', 'HOVIG LIVE - Bordello Bar'),
    ('Police cadets graduation ceremony, 29/12/26', '2026-12-29', 'Police cadets graduation ceremony'),
    ('Rewind Event - Thursday 31.12', '2026-12-31', 'Rewind Event'), ('31 December: NYE Party', '2026-12-31', 'NYE Party'),
    ('Christmas Party on 24 December', '2026-12-24', 'Christmas Party'), ('NYE Party (Thursday 31 December 2026)', '2026-12-31', 'NYE Party'),
    ('Party (31 December, 21:00)', '2026-12-31', 'Party (21:00)'), ('December 31st, 2026 | Gala night', '2026-12-31', 'Gala night'),
    ('Celebration, 24 December, at the square', '2026-12-24', 'Celebration, at the square'), ('Quiz on Sunday 27th', '2026-12-27', 'Quiz'),
    -- These stay as they are.
    ('Quiz on Sunday 27th', '2026-12-26', 'Quiz on Sunday 27th'), ('Musical in Limassol, 1–3 February 2027', '2027-02-01', 'Musical in Limassol, 1–3 February 2027'),
    ('Musical in Limassol, 1–3 February 2027', '2027-02-03', 'Musical in Limassol, 1–3 February 2027'), ('Fair, 31 December - 2 January', '2026-12-31', 'Fair, 31 December - 2 January'),
    ('Shows 24, 25 & 26 December', '2026-12-26', 'Shows 24, 25 & 26 December'), ('Fridays from 18 December', '2026-12-18', 'Fridays from 18 December'),
    ('Room 12 December nights', '2026-12-12', 'Room 12 December nights'), ('Open 24/7 party', '2026-07-24', 'Open 24/7 party'), ('31 December', '2026-12-31', '31 December'),
    ('Happy hour 1/2 price', '2027-02-01', 'Happy hour 1/2 price'), ('Top 40 May Day Party', '2027-05-01', 'Top 40 May Day Party')) x(t, d, want)
  where public._title_without_date(t, d) is distinct from want;
  if bad is not null then raise exception 'titles: %', bad; end if;
  begin -- the three kinds of items the reader sends, undone again at the end
    r := '{"ref":"check-239","title":"Check 239 party","time":"22:00","place":"Mason Bar","district":"Limassol"}'::jsonb || jsonb_build_object('date', (now() + interval '100 days')::date);
    perform public._listing_save('check-239', jsonb_build_array(r || '{"skip":true}'));
    if (select f.status from public.listing_finds f where f.source = 'check-239') is distinct from 'skipped' then raise exception 'a left-out night isn''t remembered'; end if;
    perform public._listing_save('check-239', jsonb_build_array(r));
    if (select f.status from public.listing_finds f where f.source = 'check-239') is distinct from 'skipped' then raise exception 'a left-out night came back'; end if;
    perform public._listing_save('check-239', jsonb_build_array(r || '{"sure":true}'));
    if (select f.status from public.listing_finds f where f.source = 'check-239') is distinct from 'added'
      or not exists (select 1 from public.events e where e.venue_id = 'mason-bar' and e.title = 'Check 239 party') then raise exception 'a night the text names stayed out'; end if;
    raise exception 'all good';
  exception when others then if sqlerrm <> 'all good' then raise; end if;
  end;
end $$;
