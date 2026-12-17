// add-venue: a signed-in person adds a public place they picked from OpenStreetMap.
// We look the place up on OpenStreetMap ourselves, so its name, position and type
// (bar, restaurant, kiosk...) can't be faked by the browser. Every suggestion waits for an admin
// review (Admin → Suggested bars), where missing details are filled in before it goes on the map.
// Places that aren't on OpenStreetMap can be added with a dropped pin.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const DISTRICTS: [RegExp, string][] = [
  [/paphos|pafos|páfos/i, "Paphos"],
  [/limassol|lemesos/i, "Limassol"],
  [/larnaca|larnaka/i, "Larnaca"],
  [/nicosia|lefkosia|lefkoşa/i, "Nicosia"],
  [/famagusta|ammochostos|gazimağusa|ayia napa|agia napa|protaras|paralimni/i, "Ayia Napa"],
];
const DAILY_LIMIT = 20;
const norm = (s: string) => s.toLowerCase().replace(/^the\s+/, "").replace(/[^\p{L}\p{N}]+/gu, "");

const UA = { "User-Agent": "CyprusNights/1.0 (+https://cyprusnights.com/)" };
const PIN_KINDS = new Set(["bar", "pub", "nightclub", "restaurant", "cafe", "other"]);
const districtOf = (a: any) => {
  const t = [a.state_district, a.county, a.state, a.city, a.town, a.municipality].filter(Boolean).join(" ");
  return (DISTRICTS.find(([re]) => re.test(t)) ?? [null, null])[1];
};
const addressOf = (a: any) => {
  const street = [a.house_number, a.road].filter(Boolean).join(" ");
  const locality = a.suburb || a.neighbourhood || a.quarter || a.village || a.town || a.city || "";
  return [street, locality].filter(Boolean).join(", ").slice(0, 160) || null;
};
async function overLimit(db: any, uid: string) {
  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await db.from("venue_submissions").select("id", { count: "exact", head: true }).eq("submitted_by", uid).gte("created_at", since);
  return (count ?? 0) >= DAILY_LIMIT;
}
const sameName = (a: string, b: string) => { const p = norm(a), n = norm(b); return p === n || (p.length > 3 && n.length > 3 && (p.includes(n) || n.includes(p))); };
const nearBox = (q: any, lat: number, lng: number) => q.gte("lat", lat - 0.0006).lte("lat", lat + 0.0006).gte("lng", lng - 0.0007).lte("lng", lng + 0.0007);

// Details the person typed in themselves (dev note 4). Only used where OpenStreetMap has nothing,
// and listed in user_filled so the admin knows to double-check them.
const URL_RE = /^https?:\/\/\S+\.\S+$/i;
function cleanExtra(x: any) {
  x = x && typeof x === "object" ? x : {};
  const t = (v: any, n: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, n);
  const website = t(x.website, 300), phone = t(x.phone, 40), hours = t(x.hours, 200), bio = String(x.bio ?? "").trim().slice(0, 1000);
  const links = (Array.isArray(x.links) ? x.links : []).map((u: any) => t(u, 300)).filter((u: string) => URL_RE.test(u)).slice(0, 4);
  return {
    website: URL_RE.test(website) ? website : "", phone: /^[+\d][\d\s()-]{5,}$/.test(phone) ? phone : "",
    hours, bio, links,
  };
}
function mergeExtra(row: any, extra: any) {
  const filled: string[] = [];
  if (!row.website && extra.website) { row.website = extra.website; filled.push("website"); }
  if (!row.phone && extra.phone) { row.phone = extra.phone; filled.push("phone"); }
  if (!row.hours_text && extra.hours) { row.hours_text = extra.hours; filled.push("hours"); }
  if (!row.bio && extra.bio) { row.bio = extra.bio; filled.push("bio"); }
  const have = new Set((row.links ?? []).map((u: string) => u.toLowerCase()));
  const add = extra.links.filter((u: string) => !have.has(u.toLowerCase()));
  if (add.length) { row.links = [...(row.links ?? []), ...add].slice(0, 6); filled.push("links"); }
  row.user_filled = filled;
  return row;
}

// A place that isn't on OpenStreetMap, placed by dropping a pin. These always wait for review.
async function addPin(db: any, uid: string, pin: any, extra: any) {
  const name = String(pin.name ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  const kind = String(pin.kind ?? "");
  const lat = Number(pin.lat), lng = Number(pin.lng);
  const site = String(pin.website ?? "").trim();
  if (name.length < 2) return json({ error: "bad_name" }, 400);
  if (!PIN_KINDS.has(kind)) return json({ error: "bad_kind" }, 400);
  if (!(lat >= 34.4 && lat <= 35.8 && lng >= 32.1 && lng <= 34.7)) return json({ error: "outside_cyprus" }, 400);
  if (site && !/^https?:\/\/\S+\.\S+$/i.test(site)) return json({ error: "bad_website" }, 400);
  if (await overLimit(db, uid)) return json({ error: "too_many" }, 429);

  const { data: near } = await nearBox(db.from("venues").select("id,name"), lat, lng);
  const twin = (near ?? []).find((v: any) => sameName(v.name, name));
  if (twin) return json({ status: "exists", venue_id: twin.id, name: twin.name });
  const { data: mineNear } = await nearBox(db.from("venue_submissions").select("name,status").eq("submitted_by", uid).is("osm_ref", null), lat, lng);
  if ((mineNear ?? []).some((v: any) => sameName(v.name, name) && v.status === "pending")) return json({ status: "already", name });

  // Best effort: the address and district for the pin, from OpenStreetMap
  let address = null, district = null;
  try {
    const q = new URL("https://nominatim.openstreetmap.org/reverse");
    q.search = new URLSearchParams({ lat: String(lat), lon: String(lng), format: "jsonv2", zoom: "18", addressdetails: "1", "accept-language": "en" }).toString();
    const r = await fetch(q, { headers: UA });
    if (r.ok) {
      const j = await r.json(), a = j.address ?? {};
      if (a.country_code && a.country_code.toLowerCase() !== "cy") return json({ error: "outside_cyprus" }, 400);
      address = addressOf(a); district = districtOf(a);
    }
  } catch (_e) { /* the pin is still saved; the address can be filled in at review */ }

  const row = mergeExtra({ submitted_by: uid, osm_ref: null, name, category: "pin=" + kind, address, district, lat, lng, website: null, links: [] }, extra);
  if (site) { row.website = site; row.user_filled = [...new Set([...row.user_filled, "website"])]; }
  const { error } = await db.from("venue_submissions").insert(row);
  if (error) { console.error("pin save failed", error.message); return json({ error: "save_failed" }, 500); }
  return json({ status: "pending", name, category: "pin=" + kind, pinned: true });
}

// Look a place up on OpenStreetMap. Nominatim first (it adds the address and area);
// if it doesn't answer, read the place straight from the OpenStreetMap API instead.
async function lookupPlace(ref: string): Promise<any | null | "unavailable"> {
  try {
    const q = new URL("https://nominatim.openstreetmap.org/lookup");
    q.search = new URLSearchParams({ osm_ids: ref, format: "jsonv2", addressdetails: "1", extratags: "1", namedetails: "1", "accept-language": "en" }).toString();
    const r = await fetch(q, { headers: UA });
    if (r.ok) {
      const p = (await r.json())[0];
      if (p) return { name: String(p.namedetails?.["name:en"] || p.name || p.namedetails?.name || ""), lat: +p.lat, lng: +p.lon,
        category: `${p.category}=${p.type}`, address: p.address ?? {}, tags: p.extratags ?? {} };
    } else console.error("nominatim lookup", ref, r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.error("nominatim lookup failed", ref, String(e)); }
  try {
    const kind = ({ N: "node", W: "way", R: "relation" } as any)[ref[0]], id = ref.slice(1);
    if (kind === "relation") return "unavailable";
    const r = await fetch(`https://api.openstreetmap.org/api/0.6/${kind}/${id}${kind === "way" ? "/full" : ""}.json`, { headers: UA });
    if (r.status === 404 || r.status === 410) return null;
    if (!r.ok) { console.error("osm api", ref, r.status, (await r.text()).slice(0, 200)); return "unavailable"; }
    const els = (await r.json()).elements ?? [];
    const el = els.find((e: any) => e.type === kind && String(e.id) === id);
    if (!el) return null;
    let lat = el.lat, lng = el.lon;
    if (kind === "way") { const ns = els.filter((e: any) => e.type === "node"); lat = ns.reduce((s: number, n: any) => s + n.lat, 0) / ns.length; lng = ns.reduce((s: number, n: any) => s + n.lon, 0) / ns.length; }
    const tg = el.tags ?? {};
    const key = ["amenity", "shop", "tourism", "leisure"].find((k) => tg[k]) ?? "place";
    return { name: String(tg["name:en"] || tg.name || ""), lat: +lat, lng: +lng, category: `${key}=${tg[key] ?? "unknown"}`,
      address: { road: tg["addr:street"], house_number: tg["addr:housenumber"], city: tg["addr:city"], country_code: "cy" }, tags: tg };
  } catch (e) { console.error("osm api failed", ref, String(e)); return "unavailable"; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "bad_method" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "sign_in_required" }, 401);
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  let body: { osm_ref?: string; pin?: any; extra?: any } = {};
  try { body = await req.json(); } catch { /* handled below */ }
  const extra = cleanExtra(body.extra);
  if (body.pin) return addPin(db, user.id, body.pin, extra);
  const ref = String(body.osm_ref ?? "").toUpperCase();
  if (!/^[NWR]\d{1,15}$/.test(ref)) return json({ error: "bad_place" }, 400);

  // Already added by this person?
  const { data: mine } = await db.from("venue_submissions").select("status,venue_id,name")
    .eq("submitted_by", user.id).eq("osm_ref", ref).maybeSingle();
  if (mine) return json({ status: mine.status === "approved" ? "exists" : mine.status === "rejected" ? "rejected" : "already", venue_id: mine.venue_id, name: mine.name });

  // Already on the map?
  const { data: known } = await db.from("venues").select("id,name").eq("osm_ref", ref).maybeSingle();
  if (known) return json({ status: "exists", venue_id: known.id, name: known.name });

  if (await overLimit(db, user.id)) return json({ error: "too_many" }, 429);

  const place = await lookupPlace(ref);
  if (place === "unavailable") return json({ error: "osm_unavailable" }, 502);
  if (!place) return json({ error: "not_found" }, 404);
  const a = place.address, x = place.tags;
  if (a.country_code && String(a.country_code).toLowerCase() !== "cy") return json({ error: "outside_cyprus" }, 400);
  const name = place.name.trim().slice(0, 120);
  if (!name) return json({ error: "no_name" }, 400);
  const lat = place.lat, lng = place.lng;
  if (!(lat >= 34.4 && lat <= 35.8 && lng >= 32.1 && lng <= 34.7)) return json({ error: "outside_cyprus" }, 400);
  const category = place.category;
  const district = districtOf(a), address = addressOf(a);
  const site = String(x.website || x["contact:website"] || "");
  const website = /^https?:\/\/\S+$/i.test(site) ? site.slice(0, 300) : null;
  const hours = x.opening_hours ? String(x.opening_hours).slice(0, 120) : null;
  const phone = String(x.phone || x["contact:phone"] || "").slice(0, 40) || null;
  const links = ["contact:facebook", "facebook", "contact:instagram", "instagram"].map((k) => String(x[k] || "")).filter((u) => /^https?:\/\/\S+$/i.test(u)).slice(0, 4);

  // A venue with the same name within about 60 m is the same place under another listing
  const { data: near } = await nearBox(db.from("venues").select("id,name"), lat, lng);
  const twin = (near ?? []).find((v: any) => sameName(v.name, name));
  if (twin) return json({ status: "exists", venue_id: twin.id, name: twin.name });

  const { error } = await db.from("venue_submissions").insert(mergeExtra({
    submitted_by: user.id, osm_ref: ref, name, category, address, district, lat, lng, website, hours_text: hours, phone, links,
  }, extra));
  if (error) { console.error("save failed", error.message); return json({ error: "save_failed" }, 500); }
  return json({ status: "pending", name, category });
});
