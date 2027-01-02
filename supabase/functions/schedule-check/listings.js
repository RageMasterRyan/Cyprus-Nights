// Two public event listings that are read page by page: lima.events and events.letsgo.cy (added December 2026).
// Both allow automated readers in robots.txt and have no terms against it. (thepearcyprus.com and eventor.com.cy list more, but
// their terms ask not to copy their listings, so they're left out until the owner has their permission.)
// Each has one page with all its events. An event's own page is read when it's new, and again when every other page has had its
// turn (readPages in index.ts). Only plain facts are kept: the name, date, start time, place and map pin, with a link to the
// page. Their descriptions are only used to find the real nights.
// Everything here takes text that was already downloaded, so it can be tested without the network (tests/unit.mjs).
import { cyWhen, nightOf, TOWNS } from "./sources.js";
import { realNights, datesIn, townsIn } from "./nights.js";

const DAY_MS = 864e5, plus = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY_MS).toISOString().slice(0, 10);
const days = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / DAY_MS);
const text = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#0?39;|&apos;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&").replace(/[^\S\n]+/g, " ").trim();
const plain = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// A dinner counts when there's something on, a children's afternoon doesn't.
const LIVELY = /\b(?:live|music|dj|party|gala|band|singers?|jazz|karaoke|quiz|dance|dancing|new year'?s eve|nye)\b/i;
const townOnly = (name) => name.split(/\s*(?:[,/&]|\band\b)\s*/i).every((x) => /^(?:other areas|cyprus|)$/i.test(x) || TOWNS[plain(x)]);

// Which nights is an event really on? One date: unless the text puts that date somewhere else. From one day to another: the text
// usually says which. When it doesn't, a run of more than 4 days only counts on its first night, the one date the site gives.
function nightsOf(ev, first, last, time, about) {
  const n = Math.min(days(first, last), 90);
  if (n < 1) return realNights({ ...ev, given: true, nights: [{ date: first, time }] }, about).on;
  const all = Array.from({ length: n + 1 }, (_, i) => ({ date: plus(first, i), time })), e = { ...ev, nights: all };
  const on = realNights(e, about).on;
  if (on.length || n < 5) return on;
  const { said, every } = datesIn(about, first);
  return said.length || every.size ? [] : all.slice(0, 1);
}

// Does the text give this start time? "20:30", "20.30", "8:30 pm", "8pm"
function saysTime(about, time) {
  const h = +time.slice(0, 2), m = time.slice(3), t = about.toLowerCase(), h12 = h % 12 || 12, half = h < 12 ? "a" : "p";
  return new RegExp(`(?<![\\d:.])0?${h}[:.]${m}(?!\\s*[ap]\\.?m)(?!\\d)`).test(t) || new RegExp(`(?<![\\d:.])0?${h12}${m === "00" ? "(?:[:.]00)?" : "[:.]" + m}\\s*${half}\\.?m`).test(t);
}
// "08:30" for a play at half past eight in the evening, "10:00" for a DJ night: a concert, party or play doesn't start before 11 in
// the morning unless the text says so ("8:30" alone doesn't: that's the evening). When the text can't settle it, the start isn't known.
// After midnight on 1 January it can only be a New Year's Eve party.
function realStart(time, cats, about, date) {
  if (!time || time >= "11:00" || !cats.some((c) => c === "music" || c === "night" || c === "stage") || (date.endsWith("-01-01") && time < "05:00")) return time;
  const day = time >= "05:00" && time < "10:00", says = saysTime(about, time), pm = String(+time.slice(0, 2) + 12) + time.slice(2);
  if (says && (!day || new RegExp(`${+time.slice(0, 2)}(?:[:.]\\d\\d)?\\s*a\\.?m|\\b(?:morning|breakfast|sunrise|dawn)\\b`, "i").test(about))) return time;
  return time >= "05:00" && (saysTime(about, pm) || says) ? pm : "";
}
// The start in the text, for a night the site gives no time for: "Time: 21:00", "starts at 20:30". Only when there's one.
function startIn(about) {
  const t = new Set([...about.matchAll(/\b(?:start(?:s|ing)?(?:\s+(?:time|at|from))?|begins?(?:\s+at)?|time)\s*:?\s*(\d{1,2})(?:[:.](\d\d))?\s*(am|pm)?\b/gi)]
    .filter((m) => (m[2] || m[3]) && +m[1] < 24 && !(+m[2] > 59)).map((m) => String(m[3] ? (+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0) : +m[1]).padStart(2, "0") + ":" + (m[2] || "00")));
  return t.size === 1 && [...t][0] >= "11:00" ? [...t][0] : "";
}
// Does a text name this place? One word that belongs to it is enough: "Savino Live, Larnaca" names Savino Rock Bar.
const COMMON = new Set(("theatre theater theatro municipal music restaurant street hall live venue village square centre center hotel club park cyprus house stage tavern "
  + "cafe lounge garden beach avenue main street rooftop kitchen coffee").split(" "));
const words = (t) => plain(t).split(/[^\p{L}\d]+/u).filter((w) => w.length > 3 && !COMMON.has(w) && !TOWNS[w]);
const named = (place, t) => { const has = words(t); return words(place).some((w) => has.some((x) => x === w || (w.length > 4 && x.startsWith(w.slice(0, 5))))); };

/* ---------- lima.events ---------- */
// Its front page links to every coming event: their addresses, in the page's order.
export function limaUrls(html) {
  return [...new Set([...String(html).matchAll(/href="\/en\/events\/(\d+)"/g)].map((m) => m[1]))].map((id) => `https://lima.events/en/events/${id}`);
}
const LIMA_CATS = { concert: "music", party: "night", dj: "night", standup: "stage", theatre: "stage", festival: "fest", dance: "night", karaoke: "night", quiz: "social" };
const LIMA_NOT = new Set(["kids", "education", "business", "yoga", "hiking", "workshop"]);
const LIMA_TOWN = { 1: "Limassol", 2: "Nicosia", 3: "Larnaca", 4: "Paphos", 5: "Famagusta" }; // its city_id
const VENUE_LINE = /(?:^|\n)[^\p{L}\d\n]*(?:venue|location|place|where)\s*:\s*([^\n(•]{3,80})/iu;
// The place as the text gives it: "Venue: Rock City Bar, Nicosia", a line "Brewfellas, Nicosia", or "Cinderella at Rialto Theatre".
function venueIn(title, about) {
  const line = about.split("\n").map((l) => l.match(/^[^\p{L}\d]*([^,|:]{3,60})(?:,[^,|:]{2,60})?,\s*([^,|:]{4,14}?)\s*$/u)).find((m) => m && TOWNS[plain(m[2]).trim()] && !townOnly(m[1]));
  return text((about.match(VENUE_LINE) || [])[1]) || (line ? text(line[1]) : "") || text((title.match(/\s(?:at|@)\s+([^–—|:]{4,50}?)(?:\s+in\s.*)?$/i) || [])[1]);
}
// Two pins less than half a kilometre apart
const nextDoor = (p, q) => [p, q].every((x) => typeof x.latitude === "number" && typeof x.longitude === "number") && Math.hypot((p.latitude - q.latitude) * 111, (p.longitude - q.longitude) * 91) < 0.5;
export function limaEvent(html) {
  const page = [...String(html).matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => { try { return JSON.parse(m[1]); } catch { return ""; } }).join("");
  const e = jsonAt(page, /"event":(?=\{"id":\d+,)/);
  if (!e || !Array.isArray(e.schedules)) throw new Error("the event page looks different now");
  const tags = (e.tags || []).map((t) => t.slug), about = text(longText(e.description, page)), title = text(e.title), all = title + "\n" + about;
  const cats = [...new Set(tags.map((t) => LIMA_CATS[t]).filter(Boolean))];
  if (tags.includes("food-and-drinks") && LIVELY.test(all)) cats.push("social");
  if (!cats.length || tags.some((t) => LIMA_NOT.has(t)) || /\byouth\b|\bmembers\b/i.test(title) || e.is_active === false) return [];
  const url = `https://lima.events/en/events/${e.id}`, venue = venueIn(title, about), only = startIn(about), out = [];
  const times = e.schedules.filter((x) => x && x.start_date && x.place).map((s) => {
    const a = cyWhen(s.start_date), b = cyWhen(s.end_date), time = a && (realStart(a.time, cats, about, a.date) || only), name = text(s.place.name), town = townOnly(name);
    // Only "Limassol", with a pin in the middle of town, while the text says which bar it is.
    return a && { s: town ? { ...s, place: { address: name } } : s, a, b, time, town, name: !town ? name : venue && !townOnly(venue) ? venue : "", said: time && saysTime(about, time) ? 0 : 1 };
  }).filter((x) => x && x.name);
  // It puts the same party from several websites together, sometimes with another party's place: "DUSTY XMAS" was on at 7seas too.
  // With more than one place, a night only counts when the text names its place, or its town and no other place there. When the text
  // names none of them, it's the place most of its nights are at.
  const places = [...new Set(times.map((x) => x.name))], inText = new Set(places.filter((n) => named(n, all))), towns = townsIn(all);
  const main = places.find((n) => times.filter((x) => x.name === n).length * 2 > times.length);
  const right = (x) => places.length < 2 || inText.has(x.name) || (inText.size ? towns.has(LIMA_TOWN[x.s.city_id]) && !times.some((y) => y.s.city_id === x.s.city_id && inText.has(y.name)) : x.name === main);
  for (const name of places) {
    // Times that are in the text go first, so "20:30" in the text wins from another website's "20:00".
    const mine = times.filter((x) => x.name === name && right(x)).sort((x, y) => x.a.date.localeCompare(y.a.date) || x.said - y.said || x.time.localeCompare(y.time));
    if (!mine.length) continue;
    const p = mine[0].s.place, addr = text(p.address), town = [...townsIn(addr + " " + name)][0] || LIMA_TOWN[mine[0].s.city_id] || "";
    // Only an address, while the text says which bar it is.
    const known = /(?:^|\s)\d+\p{L}?(?=[\s,]|$)/u.test(name) && venue && !named(name, all) ? `${venue}, ${name}` : name;
    const place = addr && !addr.includes(name) && !name.includes(addr) ? `${known}, ${addr}` : known.length >= addr.length ? known : addr;
    // "MARGARIS at Ravens Music Hall" on the night that's at Koursaros
    const cut = places.length > 1 && title.match(/^(.{4,}?)\s+(?:at|@)\s+(.{3,})$/i), base = {
      title: cut && !named(name, cut[2]) && places.some((o) => named(o, cut[2])) ? cut[1] : title, cats, place, district: "", lat: p.latitude ?? null, lng: p.longitude ?? null, url };
    const on = realNights({ ...base, district: town, given: true, nights: mine.filter((x) => !x.b || x.b.date <= x.a.date).map((x) => ({ date: x.a.date, time: x.time })) }, about).on, dates = new Set(on.map((n) => n.date));
    // A play on tour: the night the site puts somewhere else isn't one of the long run here (a café on the same square isn't somewhere else).
    for (const x of times) if (x.name !== name && right(x) && !(x.b && x.b.date > x.a.date) && !nextDoor(x.s.place, p)) dates.add(x.a.date);
    for (const x of mine) if (x.b && x.b.date > x.a.date) on.push(...nightsOf({ ...base, district: town }, x.a.date, x.b.date, x.time, about).filter((n) => !dates.has(n.date)));
    for (const { date, time: t } of on) {
      const n = { date, time: realStart(t, cats, about, date) };
      // Twice on one day: a matinee and an evening show are two, "doors 20:30" and "21:00" are one.
      const same = out.filter((x) => x.day === n.date);
      if (same.some((x) => !x.time || !n.time || Math.abs(mins(x.time) - mins(n.time)) < 90)) continue;
      out.push({ ref: `lima:${e.id}:${n.date}${same.length ? ":" + n.time : ""}`, ...base, date: nightOf(n.date, n.time), time: n.time, day: n.date });
    }
  }
  return out.map(({ day, ...x }) => x);
}
// A long description is kept apart from its event, which only has "$32". Further on the page: 32:T65b,<text of 0x65b bytes>
function longText(s, page) {
  const id = String(s ?? "").match(/^\$([0-9a-f]+)$/), m = id && page.match(new RegExp(`(?:^|[^0-9a-f])${id[1]}:T([0-9a-f]+),`));
  if (!id) return s;
  if (!m) return "";
  const from = m.index + m[0].length, size = parseInt(m[1], 16);
  return new TextDecoder().decode(new TextEncoder().encode(page.slice(from, from + size)).slice(0, size));
}
const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
// The JSON object that starts where `at` matches.
function jsonAt(s, at) {
  const m = s.match(at);
  if (!m) return null;
  const from = m.index + m[0].length;
  for (let i = from, depth = 0, str = false; i < s.length; i++) {
    const c = s[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === "{") depth++;
    else if (c === "}" && !--depth) { try { return JSON.parse(s.slice(from, i + 1)); } catch { return null; } }
  }
  return null;
}

/* ---------- events.letsgo.cy ---------- */
// Its sitemap lists every event page, and each address ends with the event's date: .../creative-evening-2026-12-27-107
export function letsgoUrls(xml, from, to) {
  const seen = new Map();
  for (const m of String(xml).matchAll(/<loc>(https:\/\/events\.letsgo\.cy\/en\/event\/[^<\s]+-(\d{4}-\d\d-\d\d)-\d+)<\/loc>/g)) if (m[2] >= from && m[2] <= to) seen.set(m[1], m[2]);
  return [...seen].sort((a, b) => a[1].localeCompare(b[1])).map((x) => x[0]);
}
const LETSGO_CATS = { concerts: "music", parties: "night", theatre: "stage", standup: "stage", festivals: "fest", food: "social" };
export function letsgoEvent(html, pageUrl) {
  const s = String(html);
  let e = null;
  for (const m of s.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { e = [].concat(JSON.parse(m[1])).find((x) => x && /Event$/.test(String(x["@type"])) && x.name && x.startDate) || e; } catch { /* try the next block */ }
  }
  const crumbs = (s.match(/class="crumbs"[\s\S]*?<\/nav>/) || [""])[0], cat = (crumbs.match(/\/en\/[a-z-]+\/([a-z-]+)"/) || [])[1];
  if (!e || !cat) throw new Error("the event page looks different now");
  const title = text(e.name), about = text(e.description), kind = LETSGO_CATS[cat];
  if (!kind || (cat === "food" && !LIVELY.test(title + " " + about)) || /Cancelled|Postponed/i.test(String(e.eventStatus || ""))) return [];
  const a = cyWhen(e.startDate), b = cyWhen(e.endDate), time = a && (realStart(a.time, [kind], about, a.date) || startIn(about)), loc = [].concat(e.location || [])[0] || {}, addr = loc.address || {}, geo = loc.geo || {};
  const name = text(loc.name), street = text(addr.streetAddress), town = text(addr.addressLocality);
  if (!a || !name || townOnly(name)) return [];
  const id = (pageUrl.match(/-(\d+)$/) || [])[1];
  // "from 22:00 to 04:00 the next day" is one night, "21:00 to 10:00" too
  const last = b && days(a.date, b.date) === 1 && b.time && (b.time <= "08:00" || (b.time < a.time && b.time <= "14:00")) ? a.date : b ? b.date : a.date;
  const base = { title, cats: [kind], place: street && street !== name ? `${name}, ${street}` : name, district: /^other/i.test(town) ? "" : town.replace(/\s*&.*$/, ""),
    lat: geo.latitude != null ? +geo.latitude : null, lng: geo.longitude != null ? +geo.longitude : null, url: pageUrl };
  return nightsOf(base, a.date, last, time, about).map((n) => ({ ref: `letsgo:${id}:${n.date}`, ...base, time: realStart(n.time, [kind], about, n.date), day: n.date })).map(({ day, ...x }) => ({ ...x, date: nightOf(day, x.time) }));
}

/* ---------- acts' own websites ---------- */
// Few acts have a website, and most of those give their dates in a poster (Muse reads those) or not at all. The Cyprus Symphony
// Orchestra writes its coming concerts out on its front page (added January 2027; its only terms are about buying tickets):
//   <article> title and link, then "Pafos: 14 January 2027" and "Markideio Municipal Theatre, 20:00", a pair of lines for each town.
const MONTHS = "january february march april may june july august september october november december".split(" ");
const SMALL = new Set("a an and at by for from in of on the to van von with works".split(" "));
// "LUDWIG VAN BEETHOVEN" -> "Ludwig van Beethoven"
const calm = (t) => t.split(" ").map((w, i) => !/^\p{Lu}[\p{Lu}ß’'-]+$/u.test(w) || /^[IVX]+$/.test(w) ? w
  : i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()).join(" ");
const CYSO_PLACE = [[/lyc?k?ourgos/i, "Georghios Lykourgos Municipal Theatre"]]; // what it calls a theatre -> its name on the map
export function cysoEvents(html) {
  if (!/Current Concerts/i.test(html)) throw new Error("the concerts page looks different now");
  const out = [];
  for (const [, a] of String(html).matchAll(/<article\b([\s\S]*?)<\/article>/g)) {
    const head = a.match(/<h2[^>]*>\s*<a href="(https:\/\/www\.cyso\.org\.cy\/\?p=(\d+))"[^>]*>([\s\S]*?)<\/a>/), body = a.match(/class="entry-content">([\s\S]*?)<\/div>/);
    if (!head || !body) continue;
    const lines = text(body[1].replace(/<br\s*\/?>|<\/p>/g, "\n")).split("\n").map((l) => l.trim()).filter(Boolean);
    lines.forEach((l, i) => {
      const m = l.match(/^([^:\d]{3,20}):\s*(\d{1,2})(?:\s*(?:-|–|&|and)\s*(\d{1,2}))?\s+(\p{L}+),?\s+(\d{4})$/u), at = (lines[i + 1] || "").match(/^(.{4,90}?),\s*(\d{1,2})[:.](\d\d)$/);
      const town = m && TOWNS[plain(m[1]).trim()], month = m ? MONTHS.indexOf(m[4].toLowerCase()) + 1 : 0;
      if (!town || !month || !at) return; // a concert abroad, or a line that isn't a date
      const place = (CYSO_PLACE.find(([re]) => re.test(at[1])) || [0, at[1]])[1];
      for (const d of m[3] ? [m[2], m[3]] : [m[2]]) {
        const date = `${m[5]}-${String(month).padStart(2, "0")}-${d.padStart(2, "0")}`;
        out.push({ ref: `cyso:${head[2]}:${date}`, title: `Cyprus Symphony Orchestra: ${calm(text(head[3]))}`, date, time: `${at[2].padStart(2, "0")}:${at[3]}`, place, district: town, url: head[1], acts: ["Cyprus Symphony Orchestra"] });
      }
    });
  }
  return out;
}
