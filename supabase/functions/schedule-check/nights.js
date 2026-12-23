// Which nights is an event really on? (onradar.events)
//
// onradar.events gives an event a start and an end and fills in every day between them. So a party that ends at 3am was
// listed on two nights, a play that's on some evenings on every evening, and a tour at one theatre on all of its dates
// (70 of those were taken out of the app on 22 Dec 2026, migration 236). The event's own page usually says when it's on,
// so its text is read here and only those nights are listed. When the text doesn't say:
//   * fairs and markets stay on every day;
//   * more than 4 days in a row is a run or an exhibition with no known nights: left out;
//   * a party, concert or meet-up on 2 to 4 days in a row is one night that ends after midnight: only the first day;
//   * a play or a sports event on up to 4 days, and dates with gaps between them, are real nights.
// Missing a night is better than sending people to a closed door. Muse and the other listings cover what's left out here.
// Everything here takes text that was already downloaded, so it can be tested without the network (tests/unit.mjs).
import { TOWNS, early } from "./sources.js";

const DAY_MS = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10), ms = (d) => Date.parse(d + "T12:00:00Z");
const plus = (d, n) => iso(ms(d) + n * DAY_MS), gap = (a, b) => Math.round((ms(b) - ms(a)) / DAY_MS);
const plain = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/* ---------- Dates in a text ---------- */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const M = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WD = "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?";
const D = "\\d{1,2}(?:st|nd|rd|th)?(?!\\d|[:.]\\d|\\s*(?:am|pm)\\b)"; // a day of the month, not a time
const TO = "–|—|-|to|until|till|through(?:\\s+to)?";                  // "18–20", "25 to 27"
const W = `(?:(?:on\\s+)?${WD},?\\s+)?(?:the\\s+)?`;
const LIST = `${W}${D}(?:\\s*(?:,\\s*and\\b|,|\\band\\b|&|${TO})\\s*${W}${D})*`; // "5-6, 12-13 and 31", "Friday 25 to Sunday 27"
const DAY_FIRST = new RegExp(`(?<![\\d:./€$£]|[€$£]\\s)(${LIST})\\s+(?:of\\s+)?${M}(?:\\s*,?\\s*(20\\d\\d)\\b)?`, "gi");
const MONTH_FIRST = new RegExp(`\\b${M}\\s+(?:the\\s+)?(${D}(?:\\s*(?:,\\s*and\\b|,|\\band\\b|&|${TO})\\s*${W}${D})*)(?:\\s*,?\\s*(20\\d\\d)\\b)?`, "gi");
const NUMBERS = /(?<![\d./])(\d{1,2})[./](\d{1,2})[./](20\d\d|\d\d)(?!\d)/g; // 29/12/26. "18.12" alone could be a price or a time.
const BETWEEN = new RegExp(`^\\s*(?:${TO})\\s*$`, "i");
const TIME = "(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm)?\\b";
const UPTO = /^\s*(?:–|—|-|to|until|till)\s*(\d{1,2})(?:[:.]\d\d)?\s*(am|pm)\b/i; // "7:00 to 9:00 PM" starts at 7 in the evening
const ENDS = new RegExp(`\\b(?:until|till|through(?:\\s+to)?|up\\s+to|ends?(?:\\s+on)?|closes?(?:\\s+on)?|by|before|no\\s+later\\s+than)\\s+(?:midnight\\s+(?:on\\s+)?)?(?:${TIME}\\s*(?:on\\s+)?)?$`, "i");
const EARLY = /\b(?:(?:12|[1-5])(?:[:.]\d\d)?\s*am|0?[0-5][:.]\d\d)\s+on\s+(?:the\s+)?$/i; // "doors open at 1AM on 1st January": the night of the 31st
const STARTS = /\b(?:from|since|starting(?:\s+(?:on|from))?|starts?(?:\s+on)?|begins?(?:\s+on)?|opens?(?:\s+on)?|premieres?(?:\s+on)?|premiere:|first\s+screening:?|as\s+of)\s+(?:the\s+(?:evening|morning|night)\s+of\s+)?$/i;
const STREET = /^\s*(?:street|str\b|avenue|ave\b|square|sq\b|\d{1,3}\b(?![:.]\d|\s*(?:am|pm)))/i; // "28th October 4, Egkomi"

const day = (y, m, d) => { const t = Date.UTC(y, m, d, 12), x = new Date(t); return x.getUTCMonth() === m && x.getUTCDate() === d ? iso(t) : null; };
// Without a year, it's the one closest to the dates the listing gives.
const dated = (y, m, d, near) => y ? day(+y, m, d)
  : [-1, 0, 1].map((k) => day(+near.slice(0, 4) + k, m, d)).filter(Boolean).sort((a, b) => Math.abs(gap(near, a)) - Math.abs(gap(near, b)))[0] || null;
const clock = (h, m, half) => { h = +h; if (half) h = h % 12 + (/pm/i.test(half) ? 12 : 0); return h < 24 && (!m || +m < 60) ? `${String(h).padStart(2, "0")}:${m || "00"}` : null; };
// The times written straight after a date ("| 16:00 & 18:30", "at 9pm") or at the start of the next line ("🕘 From 9 PM").
function timesAfter(rest, next) {
  const one = (s, re) => {
    const m = s.match(re), to = m && !m[3] && +m[1] < 13 && s.slice(m[0].length).match(UPTO);
    if (!m || (!m[2] && !m[3] && !to)) return [];
    const same = to && (+m[1] % 12) < (+to[1] % 12 || 12), t = clock(m[1], m[2], to ? (same ? to[2] : /am/i.test(to[2]) ? "pm" : "am") : m[3]);
    return t ? [t, m[0].length] : [];
  };
  let s = rest, [t, n] = one(s, new RegExp(`^\\s*(?:[,|(@:·—–-]|at\\b|from\\b)?\\s*(?:at\\s+|from\\s+)?${TIME}`, "i"));
  if (!t && /^\W*$/.test(rest)) { s = next; [t, n] = one(s, new RegExp(`^[^\\p{L}\\d]*(?:time:?\\s*|from\\s+|at\\s+|starts?(?:\\s+at)?:?\\s*)?${TIME}`, "iu")); }
  const out = [];
  while (t) { out.push(t); s = s.slice(n); [t, n] = one(s, new RegExp(`^\\s*(?:,|and\\b|&|\\+)\\s*${TIME}`, "i")); }
  return out;
}
const townsIn = (s) => new Set([...plain(s).matchAll(TOWN_RE)].map((m) => TOWNS[m[1]]));
const TOWN_RE = new RegExp(`(?<!\\p{L})(${Object.keys(TOWNS).join("|")})(?!\\p{L})(?!\\s+(?:avenue|ave|street|str|road|rd)(?!\\p{L}))`, "gu");

// Every date a text names: {date, how, towns, around, times}. how: "on", "from" (it starts then), "until" (it ends then, or
// that early morning).
// A range of up to 5 days counts as those days; a longer one is a period: {from, to}.
export function datesIn(text, near, oneNight = false) {
  const said = [], periods = [];
  const lines = String(text ?? "").split(/\n+|(?<=[^\s.]{2}[.!?;])\s+/).filter((l) => l.trim());
  lines.forEach((line, li) => {
    const found = [], streets = [];
    const add = (m, list, month, year) => {
      const from = m.index, to = m.index + m[0].length, street = !year && line.slice(to).match(STREET);
      if ([...found, ...streets].some((f) => from < f.to && to > f.from)) return;
      if (street) { streets.push({ from, to: to + street[0].length }); return; }
      const mo = MONTHS.indexOf(month.slice(0, 3).toLowerCase()), parts = [];
      let end = 0;
      for (const x of list.matchAll(/\d{1,2}/g)) { parts.push({ d: dated(year, mo, +x[0], near), range: parts.length > 0 && new RegExp(`(?:^|\\W)(?:${TO})(?:\\W|$)`, "i").test(list.slice(end, x.index)) }); end = x.index + x[0].length; }
      if (parts.every((p) => p.d)) found.push({ from, to, parts });
    };
    for (const m of line.matchAll(DAY_FIRST)) add(m, m[1], m[2], m[3]);
    for (const m of line.matchAll(MONTH_FIRST)) add(m, m[2], m[1], m[3]);
    for (const m of line.matchAll(NUMBERS)) {
      const [a, b] = +m[2] > 12 ? [+m[2], +m[1]] : [+m[1], +m[2]], d = b < 13 ? day(+m[3] < 100 ? 2000 + +m[3] : +m[3], b - 1, a) : null;
      if (d && Math.abs(gap(near, d)) < 400) found.push({ from: m.index, to: m.index + m[0].length, parts: [{ d, range: false }] });
    }
    found.sort((a, b) => a.from - b.from);
    let open = null; // the start of a range whose end is the next date ("31 December 2026 – 3 January 2027")
    found.forEach((f, i) => {
      const before = line.slice(i ? found[i - 1].to : 0, f.from), after = line.slice(f.to, found[i + 1] ? found[i + 1].from : undefined);
      // In a sentence with several dates, "in Nicosia on" belongs to the date after it, and "| 16:00 — Rialto" to the one before.
      const mine = (i && !/(?:\bon|:)\s*$/i.test(before) ? "" : before) + " " + (found[i + 1] && /(?:\bon|:)\s*$/i.test(after) ? "" : after);
      const at = { towns: townsIn(mine), around: plain(mine), times: timesAfter(line.slice(f.to), lines[li + 1] || "") };
      const joins = found[i + 1] && BETWEEN.test(after);
      const how = (ENDS.test(before) || EARLY.test(before)) && !open ? "until" : STARTS.test(before) ? "from" : "on";
      f.parts.forEach((p, k) => {
        const start = p.range ? f.parts[k - 1].d : k === 0 ? open : null;
        if (start) {
          const n = gap(start, p.d);
          said.splice(said.findLastIndex((x) => x.date === start), 1); // it was the start of this range
          if (n < 1 || n > 4) { if (n > 4) periods.push({ from: start, to: p.d }); return; }
          for (let j = 0; j <= (n === 1 && oneNight ? 0 : n); j++) said.push({ date: plus(start, j), how: "on", ...at });
        } else said.push({ date: p.d, how: k === 0 ? how : "on", ...at });
      });
      open = joins ? f.parts[f.parts.length - 1].d : null;
    });
  });
  const every = new Set(); // "every Wednesday", "each Friday and Saturday"
  for (const m of String(text ?? "").matchAll(new RegExp(`\\b(?:every|each)\\s+(${WD}(?:\\s*(?:,\\s*and\\b|,|\\band\\b|&)\\s*(?:every\\s+)?${WD})*)\\b`, "gi")))
    for (const w of m[1].matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)/gi)) every.add(WEEK.indexOf(w[1].toLowerCase()));
  return { said, periods, every };
}

/* ---------- The event's own page ---------- */
const strip = (s) => String(s ?? "").replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&(?:#0?39|apos|rsquo);/g, "'").replace(/&quot;/g, '"')
  .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
// The description. The copy in the page's Event data stops after 500 characters, so that's only the second choice.
export function eventText(html) {
  const m = String(html).match(/<div class="d-text"[^>]*>([\s\S]*?)<\/div>/);
  if (m && strip(m[1])) return strip(m[1]);
  for (const x of String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const e = [].concat(JSON.parse(x[1])).find((o) => o && /Event$/.test(o["@type"]) && o.description); if (e) return strip(e.description); } catch { /* try the next block */ }
  }
  return "";
}

/* ---------- Real nights ---------- */
const TOUR = /\btour(?:s|ing)?\b|\b(?:across|around|all over) cyprus\b|\b(?:two|three|four|five|six|seven|several|[2-9])\s+(?:different\s+)?(?:cities|towns|venues|theatres)\b/i;
const COUNT = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const MANY = /\b(two|three|four|five|six|seven|[2-7])[\s-]+(?:(?!working\b)[\p{L}-]+\s+){0,3}?(?:nights?|days?|evenings?|parties|concerts?|performances?|shows?)\b(?!\s+(?:before|after|later|prior|ago|earlier|notice|in advance))/giu;
const COMMON = new Set("theatre theater theatro municipal music restaurant street hall live venue village square centre center hotel club park cyprus house stage tavern".split(" "));
const RUN = 4; // more days in a row than this, without written dates, isn't a list of nights

// Is it worth reading the event's page? Only when the listing's own dates can be wrong: several days, a tour, a start after
// midnight, or today (a party posted on the day itself is first seen the morning after, when only the day it ended on is left).
export const unsure = (ev, today) => ev.nights.length > 1 || ev.nights[0].date === today || early(ev.nights[0].time) || TOUR.test(ev.title + " " + (ev.summary || ""));

// ev: {title, cats, place, district, nights: [{date, time}]} in date order. Returns {on: [{date, time, sure, night}], off: [dates]};
// sure: the text names that date. night: it starts after midnight and the text gives the evening before, so it's that night.
export function realNights(ev, text) {
  const days = ev.nights.map((n) => n.date), first = days[0], last = days[days.length - 1], fair = ev.cats.includes("fest");
  const party = !fair && !ev.cats.some((c) => c === "stage" || c === "sport");
  const { said, periods, every } = datesIn(text, first, party);
  const all = ev.title + "\n" + (text || ""), tour = TOUR.test(all), home = TOWNS[plain(ev.district).replace(/-/g, " ")];
  const own = plain(ev.place).split(/[^\p{L}\d]+/u).filter((w) => w.length > 4 && !COMMON.has(w) && !TOWNS[w]);
  const here = (x) => (home && x.towns.has(home)) || own.some((w) => x.around.includes(w));
  const away = (x) => home && x.towns.size > 0 && !here(x);
  // On a tour, a date only counts when the text puts it here.
  const mine = said.filter((x) => x.how !== "until" && !away(x) && (!tour || here(x)));
  const elsewhere = new Set(said.filter((x) => x.how !== "until" && away(x)).map((x) => x.date).filter((d) => !mine.some((x) => x.date === d)));
  const rest = days.filter((d) => !elsewhere.has(d)), written = new Set(mine.map((x) => x.date));
  let on;
  const eve = days.length === 1 && !written.has(first) && mine.some((x) => x.how === "on" && x.date === plus(first, -1));
  // One day: left out when a tour's text only has other dates here, or when the text says it was the night before (unless it
  // starts after midnight).
  if (days.length === 1) on = eve ? (early(ev.nights[0].time) ? rest : []) : tour && !written.has(first) && mine.length ? [] : rest;
  else if (rest.some((d) => written.has(d)) && !(fair && periods.some((p) => p.from <= first && p.to >= first)))
    on = rest.filter((d) => written.has(d) || every.has(new Date(ms(d)).getUTCDay()));
  else if (every.size) on = rest.filter((d) => every.has(new Date(ms(d)).getUTCDay()));
  else if (fair) on = rest;
  else if (tour) on = [];
  // It says when it's on, and it's none of these days: the days after the party.
  else if (mine.some((x) => x.how === "on" && x.date >= plus(first, -14) && x.date <= plus(last, 60))) on = [];
  else if ([...all.matchAll(MANY)].some((m) => (COUNT[m[1].toLowerCase()] || +m[1]) === rest.length)) on = rest;
  else {
    const row = rest.every((d, i) => !i || gap(rest[i - 1], d) === 1);
    on = !row ? rest : rest.length > RUN ? [] : party ? rest.slice(0, 1) : rest;
  }
  const keep = new Set(on);
  return {
    on: ev.nights.filter((n) => keep.has(n.date)).map((n) => {
      // The listing repeats one start time for every night; the text can have the right one for each.
      const t = said.filter((x) => x.date === n.date && x.how !== "until" && !away(x)).flatMap((x) => x.times);
      return { date: n.date, time: !t.length || t.includes(n.time) ? n.time : t[0], sure: written.has(n.date), ...(eve ? { night: plus(n.date, -1) } : {}) };
    }),
    off: days.filter((d) => !keep.has(d)),
  };
}
