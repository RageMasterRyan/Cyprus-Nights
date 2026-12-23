// Pure functions that turn each bar's published schedule into [{date, title, time, url, acts}].
// Kept free of Deno APIs so they can be tested with Node. A start between midnight and 6am goes on the night before (nightOf).
import { nightOf } from "./sources.js";

const CY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Nicosia", year: "numeric", month: "2-digit", day: "2-digit" });
const CY_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Nicosia", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", hellip: "…" };
export const clean = (s) => String(s ?? "")
  .replace(/<[^>]*>/g, " ")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
  .replace(/\s+/g, " ").trim();
// Performer names in a title such as "Christmas Day: Mr. Gloss + DJ Samy" or "DJ Wolf / Open Mike Night".
export const splitActs = (s) => clean(s).split(/\s+(?:\+|\/)\s+/).map(x => x.trim()).filter(x => x.length >= 3);
const hm = (h, m) => { h = +h; const ap = h >= 12 ? "pm" : "am"; const h12 = h % 12 || 12; return m && m !== "00" ? `${h12}:${m}${ap}` : `${h12}${ap}`; };

// The Meeting Bar: a JavaScript file with one entry per day.
export function meetingAssetUrl(homeHtml, base) {
  const m = homeHtml.match(/assets\/entertainment-schedule-[A-Za-z0-9_-]+\.js/);
  return m ? new URL("/" + m[0], base).href : null;
}
export function parseMeeting(js, url) {
  const out = [];
  const re = /"(\d{4}-\d\d-\d\d)":\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(js))) {
    const body = m[2];
    const get = (k) => { const x = body.match(new RegExp(k + ":`([^`]*)`")); return x ? x[1] : ""; };
    const kind = get("kind"), ent = get("entertainerTitle"), title = ent || get("title");
    if (!title || kind === "open" || kind === "closed" || /^free slot$|^closed$/i.test(title.trim())) continue;
    const t = get("note").match(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/i);
    const acts = ent ? splitActs(ent) : kind === "live" ? splitActs(title) : [];
    out.push({ date: m[1], title: clean(title), time: t ? `${t[1]}${t[2] ? ":" + t[2] : ""}${t[3].toLowerCase()}` : "", url, acts });
  }
  return out;
}

// Du Soleil and Moondog's: WordPress "The Events Calendar" feed.
export function parseTribe(json, fallbackUrl) {
  const out = [];
  for (const e of (json && json.events) || []) {
    const m = String(e.start_date || "").match(/^(\d{4}-\d\d-\d\d) (\d\d):(\d\d)/);
    if (!m) continue;
    const title = clean(e.title);
    // "Christmas Eve | Nataly + DJ Romi" or "Christmas Day: Mr. Gloss + DJ Samy": performers come after the separator.
    const sep = title.match(/\s*(?::|\s\|)\s+/);
    const after = sep ? title.slice(sep.index + sep[0].length) : title;
    const acts = sep || /\s\+\s/.test(after) || /^DJ\s/i.test(after.trim()) ? splitActs(after) : [];
    out.push({ date: e.all_day ? m[1] : nightOf(m[1], `${m[2]}:${m[3]}`), title, time: e.all_day ? "" : hm(m[2], m[3]), url: e.url || fallbackUrl, acts });
  }
  return out;
}

// Bor Dello: a Wix events page with the event data embedded as JSON.
export function parseWix(html, url) {
  const out = [], seen = new Set();
  const re = /"title":"((?:[^"\\]|\\.)*)","description"/g;
  let m;
  while ((m = re.exec(html))) {
    const before = html.slice(Math.max(0, m.index - 6000), m.index);
    const starts = [...before.matchAll(/"startDate":"(\d{4}-\d\d-\d\dT\d\d:\d\d[^"]*)"/g)];
    if (!starts.length) continue;
    const iso = starts[starts.length - 1][1];
    const d = new Date(iso);
    if (isNaN(d)) continue;
    const date = nightOf(CY_DATE.format(d), CY_TIME.format(d));
    const tf = [...before.matchAll(/"startTimeFormatted":"([^"]*)"/g)];
    let title;
    try { title = JSON.parse('"' + m[1] + '"'); } catch { title = m[1]; }
    title = clean(title);
    const key = date + "|" + title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key);
    const acts = [];
    for (const part of title.split(/\s+-\s*|\s*-\s+/)) {
      const p = part.trim();
      if (/^DJ\s/i.test(p)) acts.push(p);
      else { const live = p.match(/^(.+?)\s+LIVE\b/i); if (live) acts.push(live[1].trim()); }
    }
    out.push({ date, title, acts, time: tf.length ? tf[tf.length - 1][1].replace(/\s+/g, "").toLowerCase().replace(/:00/, "") : "", url });
  }
  return out;
}

// Aura: sports screenings listed as <li class="ev-row" data-...>.
export function parseAura(html, url) {
  const out = [];
  for (const m of html.matchAll(/<li class="ev-row"([^>]*)>/g)) {
    const a = {};
    for (const x of m[1].matchAll(/data-([a-z]+)="([^"]*)"/g)) a[x[1]] = clean(x[2]);
    const s = (a.start || "").match(/^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)/);
    if (!s) continue;
    const what = a.home && a.away ? `${a.home} vs ${a.away}` : "";
    const title = [a.title, what].filter(Boolean).join(": ") || "Sports screening";
    out.push({ date: nightOf(s[1], `${s[2]}:${s[3]}`), title: "Live on screen: " + title, time: hm(s[2], s[3]), url, acts: [] });
  }
  return out;
}

// A calendar file (.ics: Google Calendar, Outlook, Apple, most booking sites). Repeating weekly or daily events
// are expanded for the next 120 days. Times are shown in Cyprus time.
const icsText = (s) => String(s || "").replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
// Local wall-clock time in a named zone -> the real moment.
function zoned(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  try {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
    const p = Object.fromEntries(f.formatToParts(new Date(guess)).map(x => [x.type, x.value]));
    const asLocal = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
    return new Date(guess - (asLocal - guess));
  } catch { return new Date(guess); }
}
function icsWhen(prop) {
  if (!prop) return null;
  const tz = (prop.params.match(/TZID=([^;:]+)/i) || [])[1];
  const m = prop.value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/);
  if (!m) return null;
  if (!m[4]) return { allDay: true, date: `${m[1]}-${m[2]}-${m[3]}`, at: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) };
  const at = m[7] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])) : zoned(+m[1], +m[2], +m[3], +m[4], +m[5], tz || "Asia/Nicosia");
  return { allDay: false, at };
}
export function parseIcs(text, fallbackUrl, now = new Date()) {
  const lines = String(text).replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const out = [], seen = new Set();
  const from = new Date(now.getTime() - 86400000), until = new Date(now.getTime() + 120 * 86400000);
  let ev = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { ev = {}; continue; }
    if (line === "END:VEVENT") {
      const start = icsWhen(ev.DTSTART), title = icsText(ev.SUMMARY && ev.SUMMARY.value);
      if (start && title && !/CANCELLED/i.test(ev.STATUS ? ev.STATUS.value : "")) {
        const rule = ev.RRULE ? Object.fromEntries(ev.RRULE.value.split(";").map(x => x.split("="))) : null;
        const times = [start.at];
        if (rule && /^(DAILY|WEEKLY)$/.test(rule.FREQ)) {
          const step = (rule.FREQ === "DAILY" ? 1 : 7) * (+rule.INTERVAL || 1) * 86400000;
          const end = rule.UNTIL ? (icsWhen({ params: "", value: rule.UNTIL }) || {}).at || until : until;
          const max = +rule.COUNT || 1000;
          const days = rule.FREQ === "WEEKLY" && rule.BYDAY ? rule.BYDAY.split(",").map(d => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(d.slice(-2))) : null;
          const base = [start.at];
          if (days) for (const d of days) { const diff = (d - start.at.getUTCDay() + 7) % 7; if (diff) base.push(new Date(start.at.getTime() + diff * 86400000)); }
          let n = 0;
          for (let k = 0; n < max; k++) {
            const batch = base.map(b => new Date(b.getTime() + k * step)).filter(t => t >= start.at);
            if (!batch.length || batch[0] > end || batch[0] > until) break;
            for (const t of batch) if (t <= end && n < max) { if (k || t !== start.at) times.push(t); n++; }
          }
        }
        const sep = title.match(/\s*(?::|\s\|)\s+/);
        const after = sep ? title.slice(sep.index + sep[0].length) : title;
        const acts = sep || /\s\+\s/.test(after) || /^DJ\s/i.test(after.trim()) ? splitActs(after) : [];
        for (const t of times) {
          if (t < from || t > until) continue;
          const date = start.allDay ? (times.length === 1 ? start.date : CY_DATE.format(t)) : nightOf(CY_DATE.format(t), CY_TIME.format(t));
          const key = date + "|" + title.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          const [h, mi] = CY_TIME.format(t).split(":");
          out.push({ date, title: clean(title), time: start.allDay ? "" : hm(h, mi), url: (ev.URL && ev.URL.value) || fallbackUrl, acts });
        }
      }
      ev = null; continue;
    }
    if (!ev) continue;
    const m = line.match(/^([A-Z-]+)((?:;[^:]*)?):(.*)$/);
    if (m && !(m[1] in ev)) ev[m[1]] = { params: m[2], value: m[3] };
  }
  return out;
}
