// fb-import: "Import my Facebook events".
// connect (signed-in owner): the browser sends the Facebook key it got with pages_show_list +
//   pages_read_engagement. We check it belongs to the Facebook account connected to this person,
//   swap it for a long-lived key (needs FB_APP_ID and FB_APP_SECRET), find the bar's official page
//   among the Pages they manage, and keep that page's key in Supabase Vault. Then we import once.
// run (weekly timer, or "Check now"): read each connected page's upcoming Events (they become shows,
//   marked "from the bar's Facebook page") and its recent posts that look like a show (they wait for
//   an admin in Schedule check).
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const GRAPH = "https://graph.facebook.com";
const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const get = (u: string) => fetch(u).then((r) => r.json()).catch(() => null);

function fbKeys(u: string): string[] {
  const out = new Set<string>();
  try {
    const x = new URL(u.startsWith("http") ? u : "https://" + u);
    if (!/(^|\.)(facebook\.com|fb\.com|fb\.me)$/i.test(x.hostname)) return [];
    const id = x.searchParams.get("id"); if (id && /^\d+$/.test(id)) out.add(id);
    const parts = x.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (!parts.length) return [...out];
    const skip = new Set(["pages", "pg", "people", "p", "profile.php", "groups", "events", "watch", "share"]);
    for (const p of parts) { const m = p.match(/(\d{6,})$/); if (m) out.add(m[1]); }
    if (!skip.has(parts[0].toLowerCase())) out.add(parts[0].toLowerCase());
  } catch { /* not a link */ }
  return [...out];
}

// "2026-12-20T21:30:00+0200" -> {date:"2026-12-20", time:"9:30pm"} (Facebook gives the page's local time)
function when(s: string) {
  const m = /^(\d{4}-\d\d-\d\d)(?:T(\d\d):(\d\d))?/.exec(s || "");
  if (!m) return null;
  if (!m[2]) return { date: m[1], time: "" };
  const h = +m[2], mi = +m[3], h12 = ((h + 11) % 12) + 1;
  return { date: m[1], time: `${h12}${mi ? ":" + String(mi).padStart(2, "0") : ""}${h < 12 ? "am" : "pm"}` };
}
const SHOWISH = /\b(live|tonight|band|dj|karaoke|quiz|open mic|music|show|perform|acoustic|tribute|party|bingo|comedy|drag|this (mon|tues|wednes|thurs|fri|satur|sun)day|\d{1,2}(:\d\d)?\s?(pm|am))\b/i;

async function runOne(p: { venue: string; page: string; name: string; token: string }) {
  let added = 0, posts = 0, err: string | null = null;
  try {
    const ev = await get(`${GRAPH}/${p.page}/events?time_filter=upcoming&fields=id,name,description,start_time,is_canceled&limit=50&access_token=${encodeURIComponent(p.token)}`);
    if (!ev || ev.error) throw new Error("events: " + (ev?.error?.message || "no answer"));
    const items = (ev.data || []).filter((e: any) => !e.is_canceled && e.name && e.start_time).map((e: any) => {
      const w = when(e.start_time)!;
      return { date: w?.date, time: w?.time, title: e.name, descr: e.description || "", url: `https://www.facebook.com/events/${e.id}` };
    }).filter((x: any) => x.date);
    const { data: n, error } = await db.rpc("_fb_events_save", { p_venue: p.venue, p_items: items });
    if (error) throw new Error(error.message);
    added = n || 0;
    const since = Math.floor(Date.now() / 1000) - 14 * 86400;
    const po = await get(`${GRAPH}/${p.page}/posts?fields=id,message,created_time,permalink_url&since=${since}&limit=25&access_token=${encodeURIComponent(p.token)}`);
    if (po && !po.error) {
      const keep = (po.data || []).filter((x: any) => x.message && SHOWISH.test(x.message))
        .map((x: any) => ({ id: x.id, message: x.message, url: x.permalink_url || "", at: x.created_time }));
      const { data: m } = await db.rpc("_fb_posts_save", { p_venue: p.venue, p_posts: keep });
      posts = m || 0;
    } else if (po?.error) err = "posts: " + po.error.message;
  } catch (e) { err = String((e as Error).message || e); }
  await db.rpc("_fb_import_ran", { p_venue: p.venue, p_new: added, p_posts: posts, p_error: err });
  return { added, posts, error: err };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = await req.json().catch(() => ({}));

  // The timer or "Check now" (both come from the database with the shared secret)
  const cron = req.headers.get("x-cron-secret");
  if (cron) {
    const { data: ok } = await db.rpc("_push_cron_ok", { p: cron });
    if (ok !== true) return json({ error: "not_allowed" }, 401);
    const { data: list } = await db.rpc("_fb_import_list", { p_venue: body.venue || null });
    const out: Record<string, unknown> = {};
    for (const p of list || []) out[p.name] = await runOne(p);
    return json({ ok: true, report: out });
  }

  // Connecting a page (signed-in owner)
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "sign_in_required" }, 401);
  const venue = String(body?.venue ?? ""), token = String(body?.token ?? "");
  if (body?.action !== "connect" || !venue || !token) return json({ error: "bad_request" }, 400);
  const appId = Deno.env.get("FB_APP_ID"), appSecret = Deno.env.get("FB_APP_SECRET");
  if (!appId || !appSecret) return json({ error: "not_set_up" });

  const { data: urls } = await db.rpc("_fb_urls", { p_kind: "venue", p_target: venue });
  const want = new Set<string>(); (urls || []).forEach((u: string) => fbKeys(u).forEach((k) => want.add(k)));
  if (!want.size) return json({ error: "no_fb_page" });

  const me = await get(`${GRAPH}/me?fields=id&access_token=${encodeURIComponent(token)}`);
  if (!me?.id) return json({ error: "fb_token" });
  const { data: mine } = await db.rpc("_has_fb_identity", { p_user: user.id, p_fb: String(me.id) });
  if (!mine) return json({ error: "not_your_facebook" });

  // A long-lived key, so the page keys we get from it don't expire after an hour
  const ll = await get(`${GRAPH}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(token)}`);
  if (!ll?.access_token) return json({ error: "fb_token" });

  const pages: any[] = [];
  let next: string | null = `${GRAPH}/me/accounts?fields=id,name,username,link,access_token,tasks&limit=100&access_token=${encodeURIComponent(ll.access_token)}`;
  for (let i = 0; next && i < 5; i++) {
    const r: any = await get(next);
    if (!r || r.error) return json({ error: r?.error?.code === 10 || r?.error?.code === 200 ? "no_permission" : "fb_failed" });
    pages.push(...(r.data || [])); next = r.paging?.next || null;
  }
  const hit = pages.find((p) => [p.id, (p.username || "").toLowerCase(), ...(p.link ? fbKeys(p.link) : [])].some((k) => k && want.has(k)));
  if (!hit) return json({ error: "no_match", pages: pages.map((p) => p.name).slice(0, 10) });
  if (!hit.access_token) return json({ error: "no_permission" });

  const { error: sErr } = await db.rpc("_fb_import_save", { p_user: user.id, p_venue: venue, p_page_id: String(hit.id), p_page_name: hit.name, p_page_url: hit.link || "", p_token: hit.access_token });
  if (sErr) return json({ error: (sErr.message || "server").trim() });
  const first = await runOne({ venue, page: String(hit.id), name: hit.name, token: hit.access_token });
  return json({ ok: true, page: hit.name, ...first });
});
