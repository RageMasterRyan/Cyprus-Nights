-- 231 (22 Dec 2026): the texts visitors read on place, act and show pages.
-- Imported texts had the two letters \n where a new line should be, broken characters, "fancy" letters and notes that were
-- meant for us. They are put right once here, and a trigger keeps every later text clean whoever writes it (Muse's imports,
-- the daily show check, owners, Admin). Also: names and titles without Latin letters are no longer all "the same name".

-- ----- 1. Clean text -----
-- Bold, script and boxed letters (𝗕𝗼𝗹𝗱, 𝓼𝓬𝓻𝓲𝓹𝓽, 🄲) as ordinary ones: screen readers can't read them and searches don't find them.
create or replace function public._plain_letters(t text) returns text
 language sql immutable parallel safe set search_path to '' as $$
  select case when t ~ '[\U0001D400-\U0001D7FF\uFF01-\uFF5E\U0001F130-\U0001F149]' then
    (select string_agg(case when ascii(c) between 119808 and 120831 or ascii(c) between 65281 and 65374 or ascii(c) between 127280 and 127305
                            then normalize(c, NFKC) else c end, '' order by n)
       from regexp_split_to_table(t, '') with ordinality x(c, n))
    else t end
$$;

-- A text with real line breaks, without broken or invisible characters. Null when nothing readable is left.
create or replace function public._plain_text(t text) returns text
 language plpgsql immutable parallel safe set search_path to '' as $$
declare x text := public._plain_letters(t);
begin
  if x is null then return null; end if;
  x := replace(replace(replace(replace(x, '\r\n', E'\n'), '\n', E'\n'), '\r', E'\n'), '\t', ' ');  -- typed out as letters
  x := regexp_replace(x, '\\+\s*$', '');                                                          -- what's left of a cut "\n"
  x := translate(replace(x, E'\r\n', E'\n'), E'\r\t' || U&'\00A0', E'\n' || '  ');
  x := regexp_replace(x, U&'[\200B\2060\FEFF]', '', 'g');
  if x ~ U&'\FFFD\\s*$' then   -- cut off in the middle of a letter: end at the last whole word
    x := regexp_replace(x, U&'\\s*[^\\s\FFFD]*[[:alpha:]]\FFFD+\\s*$', '…');
    x := regexp_replace(x, U&'([[:alpha:]])\\s+\FFFD+\\s*$', '\1…');
    x := regexp_replace(x, U&'\\s*\FFFD+\\s*$', '');
  end if;
  x := regexp_replace(x, U&'\FFFD+', ' ', 'g');
  x := regexp_replace(regexp_replace(x, ' {2,}', ' ', 'g'), ' *\n *', E'\n', 'g');
  x := regexp_replace(x, '\n{3,}', E'\n\n', 'g');
  return nullif(nullif(btrim(x, E' \n'), ''), '…');
end $$;

-- The same on one line, for titles.
create or replace function public._plain_line(t text) returns text
 language sql immutable parallel safe set search_path to '' as $$
  select regexp_replace(public._plain_text(t), '\s*\n\s*', ' · ', 'g')
$$;

create or replace function public._clean_texts() returns trigger
 language plpgsql set search_path to '' as $$
begin
  if tg_table_name = 'events' then
    new.title := coalesce(left(public._plain_line(new.title), 120), new.title);
    new.descr := public._plain_text(new.descr);
  elsif tg_table_name = 'deals' then
    new.title := coalesce(public._plain_line(new.title), new.title);
    new.details := public._plain_text(new.details);
  else
    new.name := coalesce(public._plain_line(new.name), new.name);
    new.bio := public._plain_text(new.bio);
  end if;
  return new;
end $$;
revoke all on function public._plain_letters(text) from public, anon, authenticated;
revoke all on function public._plain_text(text) from public, anon, authenticated;
revoke all on function public._plain_line(text) from public, anon, authenticated;
revoke all on function public._clean_texts() from public, anon, authenticated;

drop trigger if exists a_clean_texts on public.venues;
drop trigger if exists a_clean_texts on public.acts;
drop trigger if exists a_clean_texts on public.taxis;
drop trigger if exists a_clean_texts on public.events;
drop trigger if exists a_clean_texts on public.deals;
create trigger a_clean_texts before insert or update of name, bio on public.venues for each row execute function public._clean_texts();
create trigger a_clean_texts before insert or update of name, bio on public.acts for each row execute function public._clean_texts();
create trigger a_clean_texts before insert or update of name, bio on public.taxis for each row execute function public._clean_texts();
create trigger a_clean_texts before insert or update of title, descr on public.events for each row execute function public._clean_texts();
create trigger a_clean_texts before insert or update of title, details on public.deals for each row execute function public._clean_texts();

-- ----- 2. Names and titles in Greek or Russian -----
-- These two threw away every letter that isn't a-z, so "Γουνί" and "Βασιλικόν" were both '' and counted as the same name, and a
-- show with a Greek title on a bar's own website was skipped. A name that is mostly in another alphabet now keeps its letters.
create or replace function public._sched_norm(t text) returns text
 language plpgsql immutable set search_path to '' as $$
declare x text := lower(coalesce(t, '')); a text; b text;
begin
  if x ~ '[\U0001D400-\U0001D7FF\uFF01-\uFF5E\U0001F130-\U0001F149]' then x := lower(public._plain_letters(x)); end if;
  a := regexp_replace(x, '[^a-z0-9]', '', 'g');
  if length(a) >= 6 then return a; end if;
  b := translate(regexp_replace(x, '[^[:alnum:]]', '', 'g'), 'άέήίόύώϊϋΐΰς', 'αεηιουωιυιυσ');
  return case when length(a) * 2 >= length(b) then a else b end;
end $$;
create or replace function public._show_key(t text) returns text
 language sql immutable set search_path to '' as $$ select public._sched_norm(t) $$;

do $$
declare d text; o text;
begin
  -- two titles with no letters at all (only emoji) are not "the same title"
  d := pg_get_functiondef('public._dup_show_pair(uuid,uuid)'::regprocedure); o := d;
  d := replace(d, 'certain := (na = nb) or', 'certain := (na <> '''' and na = nb) or');
  if d = o then raise exception '_dup_show_pair changed shape'; end if;
  execute d;

  -- Muse's import: the same name test as everywhere else, never "both empty"; keep our own labels on a place; plainer closure note
  d := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure); o := d;
  d := replace(d, $x$(regexp_replace(lower(v.name),'[^a-z0-9]','','g') = regexp_replace(lower(r->>'name'),'[^a-z0-9]','','g') or similarity$x$,
                  $x$(nullif(_sched_norm(v.name), '') = _sched_norm(r->>'name') or similarity$x$);
  if d = o then raise exception '_muse_upsert: place name test changed shape'; end if; o := d;
  d := replace(d, $x$where muse_id is null and regexp_replace(lower(name),'[^a-z0-9]','','g') = regexp_replace(lower(r->>'name'),'[^a-z0-9]','','g') limit 1;$x$,
                  $x$where muse_id is null and nullif(_sched_norm(name), '') = _sched_norm(r->>'name') limit 1;$x$);
  if d = o then raise exception '_muse_upsert: act name test changed shape'; end if; o := d;
  d := replace(d, $x$(regexp_replace(lower(name),'[^a-z0-9]','','g') = regexp_replace(lower(r->>'name'),'[^a-z0-9]','','g')$x$,
                  $x$(nullif(_sched_norm(name), '') = _sched_norm(r->>'name')$x$);
  if d = o then raise exception '_muse_upsert: taxi name test changed shape'; end if; o := d;
  d := replace(d, $x$or regexp_replace(phone,'[^0-9]','','g') = regexp_replace(r->>'phone','[^0-9]','','g'))$x$,
                  $x$or nullif(regexp_replace(phone,'[^0-9]','','g'), '') = regexp_replace(r->>'phone','[^0-9]','','g'))$x$);
  if d = o then raise exception '_muse_upsert: taxi phone test changed shape'; end if; o := d;
  d := replace(d, $x$case when 'hotel_bar' = any(tags) then array['hotel_bar'] else '{}'::text[] end$x$,
                  $x$array(select x from unnest(coalesce(tags, '{}')) x where x in ('hotel_bar', 'winery'))$x$);
  if d = o then raise exception '_muse_upsert: tags changed shape'; end if; o := d;
  d := replace(d, 'Closed for the winter (Muse discovery list).', 'Closed for the winter.');
  if d = o then raise exception '_muse_upsert: closure note changed shape'; end if; o := d;
  -- a show we moved to the right place by hand stays there
  d := replace(d, $x$if ex.cancelled_at is null and ex.source like 'a public listing%' then$x$,
                  $x$if ex.cancelled_at is null and ex.source like 'a public listing%' and ex.source not like '%corrected by the Cyprus Nights team%' then$x$);
  if d = o then raise exception '_muse_upsert: shows changed shape'; end if;
  execute d;
end $$;

-- ----- 3. The texts as they are now -----
-- Texts cut off at 600 letters end at a whole word with "…"; a lone full stop at the start or end goes.
update public.venues v set bio = y.b
  from public.venues o
  cross join lateral (select public._plain_text(o.bio) p) x
  cross join lateral (select regexp_replace(regexp_replace(case when char_length(o.bio) = 600 and x.p !~ '[.!?…»”")]$'
                               then regexp_replace(x.p, '\s+\S*$', '') || '…' else x.p end, '^\.\s+', ''), '\n\.$', '') b) y
 where v.id = o.id and v.claimed_by is null and v.bio is not null and y.b is distinct from v.bio;
update public.events set title = title, descr = descr
 where title is distinct from coalesce(left(public._plain_line(title), 120), title) or descr is distinct from public._plain_text(descr);

-- Names and details that came in odd
update public.venues v set name = t.n from (values
    ('m-cnv-33898c37', 'Napa View'), ('kafenest', 'Kafenest Πλακόστρωτο'), ('old-town-bar', 'Πλαγίως Old Town Bar')
  ) t(id, n) where v.id = t.id and v.claimed_by is null;
update public.venues set area = btrim(area) where area <> btrim(area);
update public.venues set phone = '+357 99 637320' where id = 'the-bakers-arms' and phone = '+35799637320;+35799277899';
update public.venues set bio = 'The best souvlaki in the town!' where id = 'aristos-kiki-kebab-house' and claimed_by is null;

-- Descriptions with notes that were meant for us
update public.venues v set bio = t.b from (values
    ('oneills', 'Live football and rugby on big screens, and live music on Saturdays at 8pm, according to a local directory.'),
    ('the-rose-pub-cyprus', 'Live music on Fridays and Saturdays at 8pm, plus live sport on big screens, according to a local directory.'),
    ('pitstop', 'Family-run pub since 1991 with live sport, bingo, karaoke and tribute acts. A local directory lists bingo on Mondays at 8pm and live music Tuesday to Sunday at 9:30pm.'),
    ('monara', 'Live music, big-screen sports, wood-fired pizza and the widest 0% alcohol selection in Paphos. Room for up to 200 guests. Entertainment every night.'),
    ('the-local-chloraka', 'Family-run pub in the centre of Chloraka, with quiz nights, bingo, live entertainment and Sunday roasts.')
  ) t(id, b) where v.id = t.id and v.claimed_by is null;
update public.venues set source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026' where id = 'the-rose-pub-cyprus' and claimed_by is null;
update public.venues set hours_note = null where id = 'meeting' and hours_note like 'From the pages that update weekly%';

-- Where a listing's details come from (shown at the end of its page)
update public.venues v set source = t.s from (values
    ('oneills', 'the yamasguide.com directory, read 6 Dec 2026'),
    ('sapphire', 'sapphirerestobar.com, read 6 Dec 2026'),
    ('jail-pub-peyia', 'OpenStreetMap, its Facebook page, Cyprus Perks and Mindtrip, read 12 Dec 2026'),
    ('julies-kissonerga', 'OpenStreetMap, its Facebook and Instagram pages and Cyprus Perks, read 12 Dec 2026'),
    ('rubys-chloraka', 'the owner’s listing, Visit Cyprus and its Facebook page, read 12 Dec 2026'),
    ('veterans-bar-peyia', 'its Facebook page, Google, Restaurant Guru and Top Rated, read 12 Dec 2026'),
    ('sugar-peyia', 'its Facebook page, Google, Restaurant Guru and Evendo, read 12 Dec 2026'),
    ('berlin-meets-coralbay', 'own website, read 12 Dec 2026')
  ) t(id, s) where v.id = t.id and v.claimed_by is null;
update public.events set source = 'a public listing (Monara weekly schedule)' where id = '1e5ee877-3573-49c6-97b3-a2e9f0a41df0';

-- Deals and closures
update public.deals set details = 'Happy Hour food and drink specials. Ask the bar for items and prices.' where id = '746e2e98-e4c3-4ff7-8512-840c5bc11c73' and source = 'listing';
update public.deals set details = 'Curry Sunday from 12:00, every week. Ask for the price.' where id = '5417d3ef-17bf-4068-8238-4473bd889057' and source = 'listing';
update public.deals set details = 'Every Sunday, seatings 13:30 & 15:00, buffet until 17:00. Adults €21.95, vegetarian €18.95, children under 7 €12.' where id = 'e5a93d0a-91ad-4b88-a2e7-f12e3d93a23b' and source = 'listing';
update public.closures set note = 'Closed for the winter.' where note = 'Closed for the winter (Muse discovery list).';
update public.closures set note = regexp_replace(note, ' \(Muse health check, [^)]*\)', '') where note like '%(Muse health check, %';
update public.closures set note = regexp_replace(note, '\d{4}-\d{2}-\d{2}$', '') || to_char(substring(note from '\d{4}-\d{2}-\d{2}$')::date, 'FMDD FMMonth YYYY')
 where note ~ ', reopening \d{4}-\d{2}-\d{2}$';
