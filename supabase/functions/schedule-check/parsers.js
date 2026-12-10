// Pure functions that turn each bar's published schedule into [{date, title, time, url, acts}].
// Kept free of Deno APIs so they can be tested with Node.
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
    out.push({ date: m[1], title, time: e.all_day ? "" : hm(m[2], m[3]), url: e.url || fallbackUrl, acts });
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
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Nicosia", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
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
    out.push({ date: s[1], title: "Live on screen: " + title, time: hm(s[2], s[3]), url, acts: [] });
  }
  return out;
}
