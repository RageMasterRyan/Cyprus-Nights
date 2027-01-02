// schedule-check: every morning (database timer) reads the published schedules of five bars, official league fixture lists
// and public event listings (sources.js, listings.js), and adds new events straight away (the show page links to where the
// details came from). {mode:"later"}, in the afternoon, is a lighter second look: three in ten one-night listings first appear
// on the day itself. It reads the bars again, no fixtures, and on the big listings only the events that are new since the morning.
// Performer names are linked to act profiles, or sent to Admin -> Schedule check when unclear; shows that vanish from a website are flagged.
// Admins can also add calendar feeds (.ics or WordPress events) for other bars: {mode:"test"} reads one feed and shows a preview,
// and every switched-on feed is read with the five bars. {mode:"sites"} checks that bars' websites still load.
// Only the database can start it (the daily timer, or an admin's Run the check now): it must send the shared secret from the database vault.
//
// TIME: the free plan stops a function after 150 seconds, so every website has a time limit (budget.js) and anything
// not read today is read first tomorrow. If a run is cut off anyway, the database finishes it: see _sched_rescue (migration 217).
import { createClient } from "npm:@supabase/supabase-js@2";
import { meetingAssetUrl, parseMeeting, parseTribe, parseWix, parseAura, parseIcs } from "./parsers.js";
import { runClock, reader, pool, SITE_MS } from "./budget.js";
import { parsePL, parseUefa, parseSpfl, spflClubs, parseCfa, cfaFixturesLink, onradarEvents, onradarItems, townsAt, ldEvents, infoCyLinks, placedOnly } from "./sources.js";
import { limaUrls, limaEvent, letsgoUrls, letsgoEvent, cysoEvents } from "./listings.js";
import { unsure, realNights, eventText } from "./nights.js";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (compatible; CyprusNightsScheduleCheck/1.0)" };
type Get = (url: string, headers?: Record<string, string>) => Promise<string>;
const getUntil = (until: number): Get => { const g = reader(fetch, until); return (url, headers) => g(url, { ...UA, ...headers }); };

const SOURCES: { venue: string; name: string; read: (get: Get) => Promise<any[]> }[] = [
  { venue: "meeting", name: "The Meeting Bar", read: async (get) => {
      const home = "https://themeetingbar.com/";
      const asset = meetingAssetUrl(await get(home), home);
      if (!asset) throw new Error("schedule file not found on the home page");
      return parseMeeting(await get(asset), home);
    } },
  { venue: "v330", name: "Du Soleil", read: async (get) =>
      parseTribe(JSON.parse(await get("https://bardusoleil.com/wp-json/tribe/events/v1/events?per_page=50")), "https://bardusoleil.com/") },
  { venue: "v201", name: "Moondog's", read: async (get) =>
      parseTribe(JSON.parse(await get("https://moondogs.com.cy/wp-json/tribe/events/v1/events?per_page=50")), "https://moondogs.com.cy/") },
  { venue: "v329", name: "Bor Dello", read: async (get) => {
      const u = "https://www.breezegroup.com.cy/bordello";
      return parseWix(await get(u), u);
    } },
  { venue: "v1784", name: "Aura Cocktail & Hookah Lounge", read: async (get) => {
      const u = "https://aura-hookah.com/events/";
      return parseAura(await get(u), u);
    } },
];

// Official fixture lists. Each returns fixtures; the database matches them to Muse's rows so nothing is listed twice.
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const FIXTURES: { name: string; source: string; read: (get: Get) => Promise<any[]> }[] = [
  { name: "Premier League", source: "the Premier League’s official fixture list", read: async (get) =>
      parsePL(JSON.parse(await get("https://footballapi.pulselive.com/football/fixtures?comps=1&page=0&pageSize=80&sort=asc&statuses=U,L&altIds=true",
        { Origin: "https://www.premierleague.com" }))) },
  { name: "Scottish Premiership", source: "the SPFL’s official fixture list", read: async (get) => {
      const clubs = spflClubs(await get("https://spfl.co.uk/league/premiership/table").catch(() => ""));
      const out: any[] = [];
      await pool(clubs, 3, async (c: string) => { try { out.push(...parseSpfl(await get(`https://spfl.co.uk/clubs/${c}/fixtures`))); } catch { /* one club page failing is fine */ } });
      const seen = new Set(); return out.filter(x => !seen.has(x.ref) && seen.add(x.ref));
    } },
  { name: "Cyprus First Division", source: "the Cyprus FA’s official fixture list", read: async (get) =>
      // The fixtures page for the current season is linked from the competition page (the number changes each season).
      parseCfa(await get(`https://www.cfa.com.cy/Gr/fixtures/${cfaFixturesLink(await get("https://www.cfa.com.cy/Gr/competitions/68124755")) || "68153713"}`), "Cyprus First Division") },
  { name: "Cyprus Cup", source: "the Cyprus FA’s official fixture list", read: async (get) =>
      parseCfa(await get(`https://www.cfa.com.cy/Gr/fixtures/${cfaFixturesLink(await get("https://www.cfa.com.cy/Gr/competitions/68536042")) || "68536100"}`), "Cyprus Cup") },
  ...[[1, "Champions League"], [14, "Europa League"], [2019, "Conference League"]].map(([id, nm]) => ({
    name: `UEFA ${nm}`, source: "UEFA’s official fixture list", read: async (get: Get) => {
      const season = new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() + 1 : new Date().getUTCFullYear();
      return parseUefa(JSON.parse(await get(`https://match.uefa.com/v5/matches?competitionId=${id}&seasonYear=${season}&limit=50&offset=0&order=ASC&fromDate=${today()}&toDate=${inDays(120)}`)));
    } })),
];

// Public event listings. Shows at a place the app is sure about go straight in; the rest are kept as turned down and looked at
// again later (_listing_retry in the database).
// Left out on purpose: cypruseventsmap.com (its robots.txt turns away all automated readers), eventshub.cy,
// soldoutticketbox.com and kind.events (they refuse automated visits), and thepearcyprus.com, eventor.com.cy and fienta.com
// (their terms ask not to copy their listings). Muse finds those shows on the venues' own pages (docs/discovery/source-split.md).
// The slow ones have their own time limit (ms) and are read last. onradar.events: about 100 pages, for the events whose dates
// in its list can't be trusted (nights.js).
// fresh: the afternoon check, which only wants what's new. done: the event pages that were read (see readPages).
type Look = { get: Get; stop: () => boolean; note: (t: string) => void; done: string[]; fresh: boolean };
type Listing = { name: string; source: string; ms?: number; read: (x: Look) => Promise<any[]> };
// Runs of over a month are markets and exhibitions, which stay in one place.
const several = (e: any) => e.end && e.end > e.date && Date.parse(e.end) - Date.parse(e.date) < 32 * 864e5;
// Sites with one page per event. Pages never read before come first (up to `most` a day), then the ones read longest ago
// (_pages_order), to make up `again` pages: they can have new dates by now. The afternoon check only reads the never-read ones.
const readPages = async (links: string[], most: number, again: number, parse: (html: string, url: string) => any[], { get, stop, note, done, fresh }: Look) => {
  const [unread, order] = await Promise.all([sb.rpc("_pages_new", { p_urls: links }), sb.rpc("_pages_order", { p_urls: links })]);
  const never: string[] = unread.data || links, all: string[] = order.data || links, left = never.length - most;
  const list = never.slice(0, most), out: any[] = [], odd: string[] = [];
  if (!fresh && list.length < again) list.push(...all.filter((u) => !list.includes(u)).slice(0, again - list.length));
  let failed = 0;
  await pool(list, 4, async (u: string) => {
    let html: string;
    try { html = await get(u); } catch { failed++; return; } // slow or broken: it goes to the front of the next check's queue
    try { const items = parse(html, u); items.forEach((x) => { x.page = u; }); out.push(...items); done.push(u); } catch { odd.push(u); }
  }, stop);
  const read = done.length + odd.length;
  // One strange page is that page's problem; when most are strange, the site has changed: said as an error, so App health sees it.
  if (odd.length > 3 && odd.length > done.length) throw new Error("its event pages look different now, so they can't be read");
  done.push(...odd);
  if (failed > 3 && !read) throw new Error("its event pages didn't load");
  if (read < list.length) note(`${read} of ${list.length} pages read, the rest next time`);
  if (left > 0) note(`${left} more new events to read in the next checks`);
  return out;
};
const LISTINGS: Listing[] = [
  { name: "onradar.events", source: "the onradar.events listing", ms: 40000, read: async ({ get, stop, note, fresh }) => {
      let all = onradarEvents(JSON.parse(await get(`https://onradar.events/api/events?from=${today()}&to=${inDays(45)}`)));
      if (fresh) { // events with no night seen before
        const refs = (e: any): string[] => e.nights.map((n: any) => `onradar:${e.id}:${n.date}`);
        const { data } = await sb.rpc("_listing_new", { p_source: "the onradar.events listing", p_refs: all.flatMap(refs) });
        const unseen = new Set(data || []);
        all = all.filter(e => refs(e).every(r => unseen.has(r)));
      }
      const check = all.filter(e => townsAt(e.place).length < 2 && unsure(e, today())), out: any[] = all.filter(e => !check.includes(e)).flatMap(e => onradarItems(e));
      let read = 0, blank = 0;
      await pool(check, 4, async (e: any) => {
        try {
          const text = eventText(await get(e.url)), n = realNights(e, text);
          out.push(...onradarItems(e, n.on, n.off)); read++; if (!text) blank++;
        } catch { /* next time: without its text the nights would be a guess */ }
      }, stop);
      if (read < check.length) note(`${check.length - read} of ${check.length} events left for the next check: their pages didn't load`);
      if (read > 9 && blank > read / 2) note("its event pages look different now, so the dates in their texts aren't read");
      return out;
    } },
  { name: "Cyprus.bz", source: "the Cyprus.bz events listing", read: async ({ get, stop, note }) => {
      // The front page gives an event that runs over several days one place. Its own page says if the nights are at different
      // places (a tour), so those pages are read too. A page that doesn't load is left for the next check: a wrong place would stay.
      const all = ldEvents(await get("https://www.cyprus.bz/"), "https://www.cyprus.bz/"), runs = all.filter(several), out: any[] = all.filter(e => !several(e));
      let read = 0;
      await pool(runs, 4, async (e: any) => {
        try { const nights = ldEvents(await get(e.url), e.url).filter(x => x.tour); out.push(...(nights.length ? nights : [e])); read++; } catch { /* next time */ }
      }, stop);
      if (read < runs.length) note(`${runs.length - read} of ${runs.length} longer events left for the next check: their pages didn't load`);
      return out;
    } },
  { name: "Minthis Resort", source: "Minthis Resort’s events page", read: async ({ get }) =>
      ldEvents(await get("https://www.minthisresort.com/events-agenda/"), "https://www.minthisresort.com/events-agenda/")
        .map(e => ({ ...e, place: e.place && /minthis/i.test(e.place) ? e.place : `Minthis Resort${e.place ? ", " + e.place : ""}` })) },
  { name: "Cyprus Symphony Orchestra", source: "the Cyprus Symphony Orchestra’s own website", read: async ({ get }) => cysoEvents(await get("https://www.cyso.org.cy/")) },
  { name: "info.cy", source: "the info.cy events listing", ms: 50000, read: async (x) =>
      readPages(infoCyLinks(await x.get("https://info.cy/events")).slice(0, 80), 80, 80, ldEvents, x) },
  { name: "Lima Events", source: "the Lima Events listing", ms: 25000, read: async (x) =>
      readPages(limaUrls(await x.get("https://lima.events/en")), 110, 40, limaEvent, x) },
  { name: "LetsGo Cyprus", source: "the LetsGo Cyprus events listing", ms: 25000, read: async (x) =>
      readPages(letsgoUrls(await x.get("https://events.letsgo.cy/sitemap.xml"), today(), inDays(119)), 110, 40, letsgoEvent, x) },
];

const readFeed = async (f: { url: string; kind: string }, get: Get) =>
  f.kind === "tribe" ? parseTribe(JSON.parse(await get(f.url)), f.url.replace(/\/wp-json\/.*$/, "/")) : parseIcs(await get(f.url), f.url);

// Do bars' websites still load? There are over 1,300, too many for one run, so each run starts with the ones checked
// longest ago (_site_list is in that order), saves as it goes, and stops in time.
async function checkSites() {
  const clock = runClock(120000);
  const { data: list } = await sb.rpc("_site_list");
  let rows: unknown[] = [], checked = 0;
  const save = async () => { const r = rows; rows = []; if (r.length) { const { error } = await sb.rpc("_site_save", { p_rows: r }); if (!error) checked += r.length; } };
  const left = await pool(list || [], 24, async (x: unknown) => {
    const site = x as { venue: string; url: string };
    try {
      const r = await fetch(site.url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(12000) });
      await r.body?.cancel();
      // 401/403/429 usually mean the site is up but turns away automated visits.
      const ok = r.ok || [401, 403, 429].includes(r.status);
      rows.push({ venue: site.venue, url: site.url, ok, status: r.status, error: r.ok ? null : `answered ${r.status}` });
    } catch (e) {
      rows.push({ venue: site.venue, url: site.url, ok: false, status: null, error: String((e as Error).message || e).slice(0, 200) });
    }
    if (rows.length >= 60) await save();
  }, clock.out);
  await save();
  return { checked, left };
}

Deno.serve(async (req) => {
  const started = Date.now();
  const { data: ok } = await sb.rpc("_push_cron_ok", { p: req.headers.get("x-cron-secret") });
  if (ok !== true) return json({ ready: true }); // not the timer: nothing is read or saved
  const body = await req.json().catch(() => ({}));
  if (body.mode === "sites") return json(await checkSites());
  if (body.mode === "test") {
    const { data: f } = await sb.rpc("_feed_get", { p_id: body.feed });
    if (!f) return json({ error: "no such feed" });
    try {
      const items = await readFeed(f, getUntil(Date.now() + SITE_MS));
      const today = new Date().toISOString().slice(0, 10);
      const next = items.filter((x: { date: string }) => x.date >= today).sort((a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date));
      await sb.rpc("_feed_tested", { p_id: f.id, p_ok: true, p_error: next.length ? null : "The feed was read, but it has no upcoming events right now.",
        p_preview: { count: next.length, items: next.slice(0, 8) } });
      return json({ ok: true, count: next.length });
    } catch (e) {
      await sb.rpc("_feed_tested", { p_id: f.id, p_ok: false, p_error: String((e as Error).message || e).slice(0, 300), p_preview: null });
      return json({ ok: false });
    }
  }
  // Reading order: the bars' own calendars, then listings and fixtures, and the slowest listings last.
  const report: Record<string, unknown> = {}, clock = runClock(), fresh = body.mode === "later";
  let total = 0;
  const msg = (e: unknown) => String((e as Error)?.message || e).slice(0, 300);
  const bar = async (name: string, venue: string, read: (get: Get) => Promise<any[]>) => {
    const items = await read(getUntil(clock.until(SITE_MS)));
    const { data, error } = await sb.rpc("_sched_save", { p_venue: venue, p_items: items });
    if (error) throw new Error(error.message);
    total += data || 0;
    report[name] = { read: items.length, new: data || 0 };
    return data || 0;
  };
  for (const s of SOURCES) {
    try { await bar(s.name, s.venue, s.read); } catch (e) { report[s.name] = { error: msg(e) }; }
  }
  const { data: feeds } = await sb.rpc("_feed_list");
  for (const f of feeds || []) {
    const name = f.name + " (calendar feed)";
    try {
      const n = await bar(name, f.venue, (get) => readFeed(f, get));
      await sb.rpc("_feed_ran", { p_id: f.id, p_new: n, p_error: null });
    } catch (e) {
      report[name] = { error: msg(e) };
      await sb.rpc("_feed_ran", { p_id: f.id, p_new: 0, p_error: msg(e) });
    }
  }
  const listing = async (l: Listing) => {
    const name = l.name + " (listing)";
    try {
      const until = clock.until(l.ms || SITE_MS), notes: string[] = [], done: string[] = [], lost = new Set<string>(), note = (t: string) => { notes.push(t); };
      const items = placedOnly(await l.read({ get: getUntil(until), stop: () => Date.now() >= until, note, done, fresh }), note);
      // Batches of 60: matching a new listing to a bar takes ~50 ms and the database stops any call after 8 s.
      // One big call for onradar's ~900 listings was undone every day; each batch now saves on its own.
      let nNew = 0, nRej = 0, failed = "";
      for (let i = 0; i < items.length; i += 60) {
        const batch = items.slice(i, i + 60), left = (list: any[]) => list.forEach((x) => lost.add(x.page));
        if (clock.out()) { notes.push(`${items.length - i} left for the next check`); left(items.slice(i)); break; }
        const { data, error } = await sb.rpc("_listing_save", { p_source: l.source, p_items: batch });
        if (error) { failed = error.message; left(batch); continue; }
        nNew += (data && data.new) || 0; nRej += (data && data.rejected) || 0;
      }
      // A page only counts as read when its shows are saved. Otherwise it's first in line next time.
      const saved = done.filter((u) => !lost.has(u));
      if (saved.length) await sb.rpc("_pages_read", { p_urls: saved });
      total += nNew;
      report[name] = { read: items.length, new: nNew, rejected: nRej, listing: true, ...(notes.length ? { note: notes.join("; ") } : {}), ...(failed ? { error: failed.slice(0, 300) } : {}) };
    } catch (e) {
      report[name] = { error: msg(e), listing: true };
    }
  };
  const slow = LISTINGS.filter(l => l.ms), quick = LISTINGS.filter(l => !l.ms);
  for (const l of quick) await listing(l);
  for (const f of fresh ? [] : FIXTURES) {
    const name = f.name + " (fixtures)";
    try {
      const items = await f.read(getUntil(clock.until(SITE_MS)));
      const { data, error } = await sb.rpc("_fixtures_feed", { p_source: f.source, p: items });
      if (error) throw new Error(error.message);
      report[name] = { read: items.length, new: (data && data.new) || 0, moved: (data && data.moved) || 0, fixtures: true };
    } catch (e) {
      report[name] = { error: msg(e), fixtures: true };
    }
  }
  for (const l of slow) await listing(l);

  // The steps that must always run. Look for the same show listed twice at a bar on the same night: clear copies are merged
  // (their "going" lists and points move to the copy that is kept) and possible copies wait in Admin.
  let dups: unknown = null;
  try {
    const { data, error } = await sb.rpc("_dup_scan_shows");
    dups = error ? { error: error.message } : data;
  } catch (e) { dups = { error: msg(e) }; }
  await sb.rpc("_sched_notify", { p_new: total });
  await sb.rpc("_sched_finish", { p_report: { new: total, ...(fresh ? { mode: "later" } : {}), bars: report, duplicates: dups, seconds: Math.round((Date.now() - started) / 1000) } });
  return json({ new: total, report });
});
