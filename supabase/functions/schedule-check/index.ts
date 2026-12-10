// schedule-check: once a week (database timer, Monday morning) reads the published schedules of five bars
// and adds new events straight away (the show page says the details came from the bar's website). Performer names
// are linked to act profiles, or sent to Admin -> Schedule check when unclear; shows that vanish from a website are flagged.
// Only the database can start it (the Monday timer, or an admin's Run the check now): it must send the shared secret from the database vault.
import { createClient } from "npm:@supabase/supabase-js@2";
import { meetingAssetUrl, parseMeeting, parseTribe, parseWix, parseAura } from "./parsers.js";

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

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("_push_cron_ok", { p: req.headers.get("x-cron-secret") });
  if (ok !== true) return json({ ready: true }); // not the timer: nothing is read or saved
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
  await sb.rpc("_sched_notify", { p_new: total });
  await sb.rpc("_sched_finish", { p_report: { new: total, bars: report } });
  return json({ new: total, report });
});
