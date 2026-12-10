// schedule-check: once a week (database timer, Monday morning) reads the published schedules of five bars
// and adds new events straight away (the show page says the details came from the bar's website). Performer names
// are linked to act profiles, or sent to Admin -> Schedule check when unclear; shows that vanish from a website are flagged.
// Admins can also add calendar feeds (.ics or WordPress events) for other bars: {mode:"test"} reads one feed and shows a preview,
// and every switched-on feed is read with the five bars. {mode:"sites"} checks that every bar's website still loads.
// Only the database can start it (the Monday timer, or an admin's Run the check now): it must send the shared secret from the database vault.
import { createClient } from "npm:@supabase/supabase-js@2";
import { meetingAssetUrl, parseMeeting, parseTribe, parseWix, parseAura, parseIcs } from "./parsers.js";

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
  await sb.rpc("_sched_finish", { p_report: { new: total, bars: report } });
  return json({ new: total, report });
});
