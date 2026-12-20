// schedule-check: every morning (database timer) reads the published schedules of five bars, official league fixture lists
// (sources.js) and public event listings
// and adds new events straight away (the show page says the details came from the bar's website). Performer names
// are linked to act profiles, or sent to Admin -> Schedule check when unclear; shows that vanish from a website are flagged.
// Admins can also add calendar feeds (.ics or WordPress events) for other bars: {mode:"test"} reads one feed and shows a preview,
// and every switched-on feed is read with the five bars. {mode:"sites"} checks that every bar's website still loads.
// Only the database can start it (the Monday timer, or an admin's Run the check now): it must send the shared secret from the database vault.
import { createClient } from "npm:@supabase/supabase-js@2";
import { meetingAssetUrl, parseMeeting, parseTribe, parseWix, parseAura, parseIcs } from "./parsers.js";
import { parsePL, parseUefa, parseSpfl, spflClubs, parseCfa, cfaFixturesLink, parseOnradar, ldEvents, infoCyLinks } from "./sources.js";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (compatible; CyprusNightsScheduleCheck/1.0)" };
const get = async (url: string) => {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.text();
};

const SOURCES: { venue: string; name: string; read: () => Promise<any[]> }[] = [
  { venue: "meeting", name: "The Meeting Bar", read: async () => {
      const home = "https://themeetingbar.com/";
      const asset = meetingAssetUrl(await get(home), home);
      if (!asset) throw new Error("schedule file not found on the home page");
      return parseMeeting(await get(asset), home);
    } },
  { venue: "v330", name: "Du Soleil", read: async () =>
      parseTribe(JSON.parse(await get("https://bardusoleil.com/wp-json/tribe/events/v1/events?per_page=50")), "https://bardusoleil.com/") },
  { venue: "v201", name: "Moondog's", read: async () =>
      parseTribe(JSON.parse(await get("https://moondogs.com.cy/wp-json/tribe/events/v1/events?per_page=50")), "https://moondogs.com.cy/") },
  { venue: "v329", name: "Bor Dello", read: async () => {
      const u = "https://www.breezegroup.com.cy/bordello";
      return parseWix(await get(u), u);
    } },
  { venue: "v1784", name: "Aura Cocktail & Hookah Lounge", read: async () => {
      const u = "https://aura-hookah.com/events/";
      return parseAura(await get(u), u);
    } },
];

// Official fixture lists. Each returns fixtures; the database matches them to Muse's rows so nothing is listed twice.
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const pool = async <T,>(items: T[], n: number, fn: (x: T) => Promise<void>) => {
  const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift() as T); }));
};
const FIXTURES: { name: string; source: string; read: () => Promise<any[]> }[] = [
  { name: "Premier League", source: "the Premier League’s official fixture list", read: async () => {
      const r = await fetch("https://footballapi.pulselive.com/football/fixtures?comps=1&page=0&pageSize=80&sort=asc&statuses=U,L&altIds=true",
        { headers: { ...UA, Origin: "https://www.premierleague.com" }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`premierleague answered ${r.status}`);
      return parsePL(await r.json());
    } },
  { name: "Scottish Premiership", source: "the SPFL’s official fixture list", read: async () => {
      const clubs = spflClubs(await get("https://spfl.co.uk/league/premiership/table").catch(() => ""));
      const out: any[] = [];
      await pool(clubs, 3, async (c) => { try { out.push(...parseSpfl(await get(`https://spfl.co.uk/clubs/${c}/fixtures`))); } catch { /* one club page failing is fine */ } });
      const seen = new Set(); return out.filter(x => !seen.has(x.ref) && seen.add(x.ref));
    } },
  { name: "Cyprus First Division", source: "the Cyprus FA’s official fixture list", read: async () =>
      // The fixtures page for the current season is linked from the competition page (the number changes each season).
      parseCfa(await get(`https://www.cfa.com.cy/Gr/fixtures/${cfaFixturesLink(await get("https://www.cfa.com.cy/Gr/competitions/68124755")) || "68153713"}`), "Cyprus First Division") },
  { name: "Cyprus Cup", source: "the Cyprus FA’s official fixture list", read: async () =>
      parseCfa(await get(`https://www.cfa.com.cy/Gr/fixtures/${cfaFixturesLink(await get("https://www.cfa.com.cy/Gr/competitions/68536042")) || "68536100"}`), "Cyprus Cup") },
  ...[[1, "Champions League"], [14, "Europa League"], [2019, "Conference League"]].map(([id, nm]) => ({
    name: `UEFA ${nm}`, source: "UEFA’s official fixture list", read: async () => {
      const season = new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() + 1 : new Date().getUTCFullYear();
      return parseUefa(JSON.parse(await get(`https://match.uefa.com/v5/matches?competitionId=${id}&seasonYear=${season}&limit=50&offset=0&order=ASC&fromDate=${today()}&toDate=${inDays(120)}`)));
    } })),
];

// Public event listings. Shows at a bar the app is sure about go straight on; likely matches wait in Admin.
// Left out on purpose: cypruseventsmap.com (its robots.txt turns away all automated readers), eventshub.cy,
// soldoutticketbox.com and kind.events (they refuse automated visits). Muse keeps covering those.
const LISTINGS: { name: string; source: string; read: () => Promise<any[]> }[] = [
  { name: "onradar.events", source: "the onradar.events listing", read: async () =>
      parseOnradar(JSON.parse(await get(`https://onradar.events/api/events?from=${today()}&to=${inDays(45)}`))) },
  { name: "info.cy", source: "the info.cy events listing", read: async () => {
      const links = infoCyLinks(await get("https://info.cy/events")).slice(0, 80), out: any[] = [];
      await pool(links, 4, async (u) => { try { out.push(...ldEvents(await get(u), u)); } catch { /* skip a page that fails */ } });
      return out;
    } },
  { name: "Cyprus.bz", source: "the Cyprus.bz events listing", read: async () => ldEvents(await get("https://www.cyprus.bz/"), "https://www.cyprus.bz/") },
  { name: "Minthis Resort", source: "Minthis Resort’s events page", read: async () =>
      ldEvents(await get("https://www.minthisresort.com/events-agenda/"), "https://www.minthisresort.com/events-agenda/")
        .map(e => ({ ...e, place: e.place && /minthis/i.test(e.place) ? e.place : `Minthis Resort${e.place ? ", " + e.place : ""}` })) },
];

const readFeed = async (f: { url: string; kind: string }) =>
  f.kind === "tribe" ? parseTribe(JSON.parse(await get(f.url)), f.url.replace(/\/wp-json\/.*$/, "/")) : parseIcs(await get(f.url), f.url);

async function checkSites() {
  const { data: list } = await sb.rpc("_site_list");
  const rows: unknown[] = [];
  const queue = [...(list || [])];
  const one = async (s: { venue: string; url: string }) => {
    try {
      const r = await fetch(s.url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(15000) });
      await r.body?.cancel();
      // 401/403/429 usually mean the site is up but turns away automated visits.
      rows.push({ venue: s.venue, url: s.url, ok: r.ok || [401, 403, 429].includes(r.status), status: r.status, error: r.ok ? null : `answered ${r.status}` });
    } catch (e) {
      rows.push({ venue: s.venue, url: s.url, ok: false, status: null, error: String((e as Error).message || e).slice(0, 200) });
    }
  };
  await Promise.all(Array.from({ length: 12 }, async () => { while (queue.length) await one(queue.shift()); }));
  await sb.rpc("_site_save", { p_rows: rows });
  return rows.length;
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("_push_cron_ok", { p: req.headers.get("x-cron-secret") });
  if (ok !== true) return json({ ready: true }); // not the timer: nothing is read or saved
  const body = await req.json().catch(() => ({}));
  if (body.mode === "sites") return json({ checked: await checkSites() });
  if (body.mode === "test") {
    const { data: f } = await sb.rpc("_feed_get", { p_id: body.feed });
    if (!f) return json({ error: "no such feed" });
    try {
      const items = await readFeed(f);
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
  const report: Record<string, unknown> = {};
  let total = 0;
  for (const s of SOURCES) {
    try {
      const items = await s.read();
      const { data, error } = await sb.rpc("_sched_save", { p_venue: s.venue, p_items: items });
      if (error) throw new Error(error.message);
      total += data || 0;
      report[s.name] = { read: items.length, new: data || 0 };
    } catch (e) {
      report[s.name] = { error: String((e as Error).message || e) };
    }
  }
  for (const f of FIXTURES) {
    try {
      const items = await f.read();
      const { data, error } = await sb.rpc("_fixtures_feed", { p_source: f.source, p: items });
      if (error) throw new Error(error.message);
      report[f.name + " (fixtures)"] = { read: items.length, new: (data && data.new) || 0, moved: (data && data.moved) || 0, fixtures: true };
    } catch (e) {
      report[f.name + " (fixtures)"] = { error: String((e as Error).message || e).slice(0, 300), fixtures: true };
    }
  }
  for (const l of LISTINGS) {
    try {
      const items = await l.read();
      // Batches of 60: matching a new listing to a bar takes ~50 ms and the database stops any call after 8 s.
      // One big call for onradar's ~900 listings was undone every day; each batch now saves on its own.
      let nNew = 0, nRej = 0, failed = "";
      for (let i = 0; i < items.length; i += 60) {
        const { data, error } = await sb.rpc("_listing_save", { p_source: l.source, p_items: items.slice(i, i + 60) });
        if (error) { failed = error.message; continue; }
        nNew += (data && data.new) || 0; nRej += (data && data.rejected) || 0;
      }
      total += nNew;
      report[l.name + " (listing)"] = { read: items.length, new: nNew, rejected: nRej, listing: true, ...(failed ? { error: failed.slice(0, 300) } : {}) };
    } catch (e) {
      report[l.name + " (listing)"] = { error: String((e as Error).message || e).slice(0, 300), listing: true };
    }
  }
  const { data: feeds } = await sb.rpc("_feed_list");
  for (const f of feeds || []) {
    try {
      const items = await readFeed(f);
      const { data, error } = await sb.rpc("_sched_save", { p_venue: f.venue, p_items: items });
      if (error) throw new Error(error.message);
      total += data || 0;
      report[f.name + " (calendar feed)"] = { read: items.length, new: data || 0 };
      await sb.rpc("_feed_ran", { p_id: f.id, p_new: data || 0, p_error: null });
    } catch (e) {
      const msg = String((e as Error).message || e).slice(0, 300);
      report[f.name + " (calendar feed)"] = { error: msg };
      await sb.rpc("_feed_ran", { p_id: f.id, p_new: 0, p_error: msg });
    }
  }
  await sb.rpc("_sched_notify", { p_new: total });
  // Last step: look for the same show listed twice at a bar on the same night. Clear copies are merged
  // (their "going" lists and points move to the copy that is kept); possible copies wait in Admin.
  let dups: unknown = null;
  try {
    const { data, error } = await sb.rpc("_dup_scan_shows");
    dups = error ? { error: error.message } : data;
  } catch (e) { dups = { error: String((e as Error).message || e).slice(0, 300) }; }
  await sb.rpc("_sched_finish", { p_report: { new: total, bars: report, duplicates: dups } });
  return json({ new: total, report });
});
