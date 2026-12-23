// Readers for official fixture lists and public event listings (no AI: each reads a page or data feed the site publishes).
// Fixtures: {ref, sport, competition, home, away, title, kickoff (ISO, UTC), tbc, duration}
// Listing events: {ref, title, date, time, place, district, lat, lng, url, cats}
// Every function here takes text that was already downloaded, so they can be tested without the network.

const strip = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, " ").trim();

// Wall-clock time in a time zone -> UTC ISO string (handles summer time).
export function zonedIso(date, time, tz) {
  const [y, m, d] = date.split("-").map(Number), [hh, mm] = (time || "12:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess - (shown - guess)).toISOString();
}
const cyDate = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Nicosia" }).format(new Date(iso));
const cyTime = (iso) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Nicosia", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
// A start time as a website writes it -> the date and time on a Cyprus clock.
// No zone, "+02:00" or "+03:00": it's already Cyprus time, so it's used as written. Any other zone is converted. Cyprus.bz
// writes UTC ("+00:00"); reading that as Cyprus time listed its shows 2 hours early until 22 Dec 2026 (3 in summer), and
// put shows after midnight on the wrong date. Midnight exactly means the site only knows the day, so the time is left blank.
export function cyWhen(v) {
  const m = String(v ?? "").trim().match(/^(\d{4})-(\d\d?)-(\d\d?)(?:[T ](\d\d?)(?::(\d\d))?(?::\d\d(?:\.\d+)?)?\s*(Z|[+-]\d\d?(?::?\d\d)?)?)?/i);
  if (!m) return null;
  const p2 = (x) => String(x).padStart(2, "0"), blank = (t) => t === "00:00" ? "" : t;
  const date = `${m[1]}-${p2(m[2])}-${p2(m[3])}`;
  if (isNaN(Date.parse(date + "T12:00:00Z"))) return null;
  if (m[4] === undefined || m[5] === undefined) return { date, time: "" };
  const time = `${p2(m[4])}:${m[5]}`, z = m[6];
  if (!z) return { date, time: blank(time) };
  const zm = z.match(/^([+-])(\d\d?):?(\d\d)?$/), off = zm ? (zm[1] === "-" ? -1 : 1) * (+zm[2] * 60 + +(zm[3] || 0)) : 0;
  if (off === 120 || off === 180) return { date, time: blank(time) };
  const iso = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - off * 60000).toISOString();
  return { date: cyDate(iso), time: blank(cyTime(iso)) };
}
// The night a show belongs to. The app counts a start before 6am as part of the night before, and websites give the calendar
// date: a party from 00:30 on 1 January is New Year's Eve, 31 December (five of those were listed a day late until 23 Dec
// 2026). Exactly midnight stays as written: on many sites it only means that no time was given. time: "HH:MM", 24-hour.
export const early = (time) => time > "00:00" && time < "06:00";
export const nightOf = (date, time) => early(time) ? new Date(Date.parse(date + "T12:00:00Z") - 864e5).toISOString().slice(0, 10) : date;
const fx = (o) => ({ sport: "football", duration: 120, tbc: false, ...o, title: `${o.home} vs ${o.away}` });

/* ---------- Premier League: the league's own fixtures feed (footballapi.pulselive.com, used by premierleague.com) ---------- */
export function parsePL(json) {
  return (json.content || []).filter(m => m.kickoff && m.kickoff.millis && m.teams && m.teams.length === 2).map(m => fx({
    ref: `pl:${m.id}`, competition: "Premier League",
    home: m.teams[0].team.name, away: m.teams[1].team.name,
    kickoff: new Date(m.kickoff.millis).toISOString(),
    tbc: m.kickoff.completeness !== undefined && m.kickoff.completeness < 3,
  }));
}

/* ---------- UEFA club competitions: match.uefa.com (used by uefa.com) ---------- */
export function parseUefa(list) {
  return (Array.isArray(list) ? list : []).filter(m => m.kickOffTime && m.kickOffTime.dateTime && m.homeTeam && m.awayTeam && m.status !== "FINISHED")
    .map(m => fx({
      ref: `uefa:${m.id}`, competition: (m.competition && m.competition.metaData && m.competition.metaData.name) || "UEFA",
      home: m.homeTeam.internationalName, away: m.awayTeam.internationalName,
      kickoff: new Date(m.kickOffTime.dateTime).toISOString(),
    }));
}

/* ---------- Scottish Premiership: spfl.co.uk club fixture pages (times are UK time) ---------- */
const SPFL_COMP = (t) => /premiership/i.test(t) ? "Scottish Premiership" : /scottish cup/i.test(t) ? "Scottish Cup" : /league cup|premier sports cup/i.test(t) ? "Scottish League Cup" : null;
const MONTHS_EN = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const SPFL_KNOWN = ["aberdeen", "celtic", "dundee", "dundee-united", "falkirk", "heart-of-midlothian", "hibernian", "kilmarnock", "livingston", "motherwell", "rangers", "st-mirren"];
export function spflClubs(html) {
  return [...new Set([...SPFL_KNOWN, ...[...String(html).matchAll(/\/clubs\/([a-z0-9-]+)\/(?:fixtures|results|overview|squad)/g)].map(m => m[1])])];
}
export function parseSpfl(html) {
  const out = [];
  for (const g of String(html).split('<div class="fixtures-list__group"').slice(1)) {
    const id = (g.match(/^\s*data-fixture="([^"]+)"/) || [])[1];
    if (!id || !/data-state="PreMatch"/.test(g.slice(0, 120))) continue;
    const comp = SPFL_COMP(strip((g.match(/__title">([\s\S]*?)<\/p>/) || [])[1]));
    const day = strip((g.match(/__day">([\s\S]*?)<\/p>/) || [])[1]).match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/);
    const time = strip((g.match(/<dt>([\s\S]*?)<\/dt>/) || [])[1]).match(/^(\d{1,2}):(\d\d)$/);
    const teams = [...(g.match(/<dd>([\s\S]*?)<\/dd>/) || ["", ""])[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/g)].map(m => strip(m[1]));
    if (!comp || !day || teams.length < 2 || !MONTHS_EN[day[2].toLowerCase()]) continue;
    const date = `${day[3]}-${String(MONTHS_EN[day[2].toLowerCase()]).padStart(2, "0")}-${day[1].padStart(2, "0")}`;
    out.push(fx({ ref: `spfl:${id}`, competition: comp, home: teams[0], away: teams[1],
      kickoff: zonedIso(date, time ? `${time[1].padStart(2, "0")}:${time[2]}` : "15:00", "Europe/London"), tbc: !time,
      note: /svg--tv-/.test(g) ? "Televised in the UK" : null }));
  }
  return out;
}

/* ---------- Cyprus FA (cfa.com.cy): First Division and Cup fixture pages, in Greek, times are Cyprus time ---------- */
const GR_MONTHS = { "Ιανουαρίου": 1, "Φεβρουαρίου": 2, "Μαρτίου": 3, "Απριλίου": 4, "Μαΐου": 5, "Μαίου": 5, "Ιουνίου": 6, "Ιουλίου": 7, "Αυγούστου": 8, "Σεπτεμβρίου": 9, "Οκτωβρίου": 10, "Νοεμβρίου": 11, "Δεκεμβρίου": 12 };
// The English names the app already uses for these clubs, so matches line up with existing listings.
const CY_TEAMS = {
  "KRASAVA Ε.Ν.Y.": "Krasava ENY", "ΑΕΚ ΛΑΡΝΑΚΑΣ": "AEK Larnaca", "ΑΕΛ ΛΕΜΕΣΟΥ": "AEL Limassol", "ΑΛΣ ΟΜΟΝΟΙΑ 29 Μ": "Omonia 29M",
  "ΑΝΟΡΘΩΣΗ ΑΜΜΟΧΩΣΤΟΥ": "Anorthosis", "ΑΠΟΕΛ ΛΕΥΚΩΣΙΑΣ": "APOEL Nicosia", "ΑΠΟΛΛΩΝΑΣ ΛΕΜΕΣΟΥ": "Apollon Limassol", "ΑΡΗΣ ΛΕΜΕΣΟΥ": "Aris Limassol",
  "ΚΑΡΜΙΩΤΙΣΣΑ ΠΟΛΕΜΙΔΙΩΝ": "Karmiotissa", "ΝΕΑ ΣΑΛΑΜΙΝΑ ΑΜΜΟΧΩΣΤΟΥ": "Nea Salamis", "ΟΛΥΜΠΙΑΚΟΣ ΛΕΥΚΩΣΙΑΣ": "Olympiakos Nicosia",
  "ΟΜΟΝΟΙΑ ΑΡΑΔΙΠΠΟΥ": "Omonia Aradippou", "ΟΜΟΝΟΙΑ ΛΕΥΚΩΣΙΑΣ": "Omonia Nicosia", "ΠΑΦΟΣ F.C.": "Pafos FC", "ΕΘΝΙΚΟΣ ΑΧΝΑΣ": "Ethnikos Achna",
  "ΔΟΞΑ ΚΑΤΩΚΟΠΙΑΣ": "Doxa Katokopias", "ΔΙΓΕΝΗΣ ΑΚΡΙΤΑΣ ΜΟΡΦΟΥ": "Digenis Morphou", "ΕΝΠ": "ENP", "ΕΝΩΣΗ ΝΕΩΝ ΠΑΡΑΛΙΜΝΙΟΥ": "ENP",
  "ΑΣΙΛ ΛΥΣΗΣ": "ASIL Lysi", "ΜΕΑΠ ΝΗΣΟΥ": "MEAP Nisou", "ΧΑΛΚΑΝΟΡΑΣ ΙΔΑΛΙΟΥ": "Chalkanoras Idaliou", "ΑΠΕΑ ΑΚΡΩΤΗΡΙΟΥ": "APEA Akrotiri",
  "ΟΘΟΙ ΑΛΛΗΛΟΒΟΗΘΕΙΑ ΚΑΘΗΚΑΣ": "Othellos Athienou", "ΟΘΕΛΛΟΣ ΑΘΗΕΝΟΥ": "Othellos Athienou", "ΕΡΜΗΣ ΑΡΑΔΙΠΠΟΥ": "Ermis Aradippou",
};
const GR_LAT = { Α: "A", Β: "V", Γ: "G", Δ: "D", Ε: "E", Ζ: "Z", Η: "I", Θ: "Th", Ι: "I", Κ: "K", Λ: "L", Μ: "M", Ν: "N", Ξ: "X", Ο: "O", Π: "P", Ρ: "R", Σ: "S", Τ: "T", Υ: "Y", Φ: "F", Χ: "Ch", Ψ: "Ps", Ω: "O", Ά: "A", Έ: "E", Ή: "I", Ί: "I", Ό: "O", Ύ: "Y", Ώ: "O" };
export const cyTeam = (g) => CY_TEAMS[g] || g.split(" ").map(w => [...w].map(c => GR_LAT[c.toUpperCase()] ?? c).join("")).map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
export const cfaFixturesLink = (html) => (String(html).match(/\/(?:Gr|En)\/fixtures\/(\d+)/) || [])[1] || null;
export function parseCfa(html, competition, now = new Date()) {
  const t = strip(String(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, "|")).split(/\s*\|\s*/).filter(x => x && x !== "-->" && x !== ">");
  const out = [], today = cyDate(now.toISOString());
  let date = null;
  for (let i = 0; i < t.length; i++) {
    const dm = t[i].match(/^(\d{1,2})-([^\s\d-]+)-(\d{4})$/);
    if (dm && GR_MONTHS[dm[2]]) { date = `${dm[3]}-${String(GR_MONTHS[dm[2]]).padStart(2, "0")}-${dm[1].padStart(2, "0")}`; continue; }
    // A fixture row: HOME | time or TBD | AWAY | stadium
    if (!date || i + 2 >= t.length) continue;
    const mid = t[i + 1];
    if (!/^(\d{1,2}:\d\d|TBD)$/.test(mid)) continue;
    const home = t[i], away = t[i + 2];
    if (!/[Α-ΩA-Z]{2}/.test(home) || !/[Α-ΩA-Z]{2}/.test(away) || date < today) continue;
    const tbc = mid === "TBD";
    out.push(fx({ ref: `cfa:${date}:${cyTeam(home)}:${cyTeam(away)}`.toLowerCase().replace(/\s+/g, "-"), competition,
      home: cyTeam(home), away: cyTeam(away), kickoff: zonedIso(date, tbc ? "19:00" : mid.padStart(5, "0"), "Asia/Nicosia"), tbc }));
    i += 2;
  }
  const seen = new Set(); // the page lists each round twice (two layouts)
  return out.filter(x => !seen.has(x.ref) && seen.add(x.ref));
}

/* ---------- Touring shows ---------- */
// One listing can cover several towns: "Rialto Theatre, Limassol / Strovolos Municipal Theatre, Nicosia", 22 and 23 December.
// Putting every night at the first place had the orchestra in two cities at once on 22 Dec 2026, so a night only goes in when
// the listing says which place it's at. A town counts when it stands on its own ("..., Limassol"), not inside a street name
// ("Lemesou Avenue 12, Nicosia").
export const TOWNS = { limassol: "Limassol", lemesos: "Limassol", "λεμεσος": "Limassol", nicosia: "Nicosia", lefkosia: "Nicosia", "λευκωσια": "Nicosia",
  larnaca: "Larnaca", larnaka: "Larnaca", "λαρνακα": "Larnaca", paphos: "Paphos", pafos: "Paphos", "παφος": "Paphos",
  "ayia napa": "Famagusta", "agia napa": "Famagusta", "αγια ναπα": "Famagusta", paralimni: "Famagusta", "παραλιμνι": "Famagusta",
  protaras: "Famagusta", "πρωταρας": "Famagusta", famagusta: "Famagusta", ammochostos: "Famagusta", "αμμοχωστος": "Famagusta" };
export const townsAt = (place) => [...new Set(String(place ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .split(/[,;/&|()]|\s-\s|\sand\s|\sκαι\s/).map(x => TOWNS[x.trim()]).filter(Boolean))];
// Leaves out nights whose place names two or more towns, and says so in the check's report.
export function placedOnly(items, note = () => {}) {
  const tour = new Set(items.filter(x => townsAt(x.place).length > 1).map(x => x.title));
  if (tour.size) note(`${tour.size} touring show${tour.size === 1 ? "" : "s"} left out: the listing doesn't say which night is in which town`);
  return items.filter(x => townsAt(x.place).length < 2);
}

/* ---------- Event listings ---------- */
const NIGHT_CATS = new Set(["music", "night", "stage", "fest", "social", "sport"]);
// "APOEL – Anorthosis", "ENP vs AEP: Second Division": 39 of onradar's 49 sports entries are matches in a hall or stadium. Those
// aren't nights out (the app's Sports tab lists who shows the big ones); quiz-like sports nights and tournaments stay.
const MATCH = /^[^–:|!?]{2,45}\s(?:–|vs?\.?)\s[^–:|!?]{2,60}/i;
// onradar.events publishes its listings at /api/events (allowed in its robots.txt). Its dates are a first guess: nights.js
// works out which of them are real. An entry that starts when another one ends, on that night or the next day, is the end
// of the same party (22:00 to 01:00, and 01:00), so it isn't a night (ends).
export function onradarEvents(json) {
  const e = json && json.events, f = e && e.fields;
  if (!f || !Array.isArray(e.rows)) return [];
  const ix = Object.fromEntries(f.map((k, i) => [k, i])), out = [];
  for (const r of e.rows) {
    const cats = r[ix.categories] || [], occ = (r[ix.occurrences] || []).filter(o => o && o[0]);
    if (r[ix.kids] || !cats.some(c => NIGHT_CATS.has(c)) || cats.includes("market")) continue;
    if (cats.every(c => c === "sport") && MATCH.test(r[ix.title])) continue;
    const tail = (o) => o[1] && occ.some(p => p !== o && p[2] === o[1] && p[1] !== o[1] && [0, 864e5].includes(Date.parse(o[0]) - Date.parse(p[0])));
    const seen = new Set(), nights = occ.filter(o => !tail(o)).sort((a, b) => (a[0] + (a[1] || "")).localeCompare(b[0] + (b[1] || "")))
      .filter(o => !seen.has(o[0]) && seen.add(o[0])).map(o => ({ date: o[0], time: o[1] || "" }));
    const ends = [...new Set(occ.map(o => o[0]))].filter(d => !seen.has(d));
    if (nights.length) out.push({ id: r[ix.id], title: r[ix.title], summary: r[ix.summary] || "", cats, nights, ends, place: r[ix.venue] || "",
      district: r[ix.district] || "", lat: r[ix.lat], lng: r[ix.lng], url: `https://onradar.events/en/event/${r[ix.id]}` });
  }
  return out;
}
// The nights of one event as listing items. off: dates that aren't real nights. They're saved too, as left out (skip): the
// site drops days that have passed, so on the day after a party its last date would look like a new event on that day.
// For a start after midnight the site gives sometimes the evening's date, sometimes the calendar date. The text can say which
// (night); without that it's the date as given, except on 1 January, which can only be New Year's Eve.
export const onradarItems = (ev, on = ev.nights, off = []) => [...on, ...[...off, ...ev.ends].map(date => ({ date, time: "", skip: true }))].map(({ date, time, night, sure, skip }) => ({
  ref: `onradar:${ev.id}:${date}`, title: ev.title, date: night || (date.endsWith("-01-01") ? nightOf(date, time) : date), time, place: ev.place, district: ev.district, lat: ev.lat, lng: ev.lng, url: ev.url, cats: ev.cats,
  ...(skip ? { skip } : sure ? { sure } : {}) }));
// schema.org Event data that many sites put in their pages (cyprus.bz, info.cy, Minthis and many bar websites).
export function ldEvents(html, pageUrl) {
  const out = [], at = (x) => ([].concat(x.location || [])[0] || {}).name;
  const walk = (x) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) return x.forEach(walk);
    const ty = [].concat(x["@type"] || []), nights = [].concat(x.subEvent || []).filter(n => n && n.startDate && at(n));
    // A tour: the page lists each night with its own place, so the nights go in and the event as a whole doesn't.
    if (x.name && new Set(nights.map(at)).size > 1 && !x.tour)
      return nights.forEach(n => walk({ ...x, endDate: undefined, ...n, name: x.name, url: x.url, subEvent: undefined, tour: true }));
    if (ty.some(t => /Event$/.test(t)) && x.name && x.startDate) {
      const loc = [].concat(x.location || [])[0] || {}, addr = loc.address || {}, geo = loc.geo || {};
      const when = cyWhen(x.startDate), day = when && when.date, tm = when ? when.time : "";
      if (when && !/Cancelled|Postponed/i.test(String(x.eventStatus || ""))) {
        // Multi-day runs (endDate) are listed once on their first upcoming day; weekly series are left for a person.
        out.push({ ref: `${(x.url || pageUrl || "").replace(/[?#].*$/, "")}#${day}`, title: strip(x.name), date: nightOf(day, tm), time: tm,
          place: strip([loc.name, typeof addr === "string" ? addr : [addr.streetAddress, addr.addressLocality].filter(Boolean).join(", ")].filter(Boolean).join(", ")),
          district: typeof addr === "object" ? strip(addr.addressRegion || addr.addressLocality || "") : "",
          lat: geo.latitude != null ? +geo.latitude : null, lng: geo.longitude != null ? +geo.longitude : null,
          url: x.url || pageUrl || "", end: (cyWhen(x.endDate) || {}).date || null,
          acts: [].concat(x.performer || []).map(p => strip(typeof p === "string" ? p : p.name)).filter(Boolean), ...(x.tour ? { tour: true } : {}) });
      }
    }
    Object.values(x).forEach(v => { if (v && typeof v === "object") walk(v); });
  };
  for (const m of String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch { /* a broken block on the page: skip it */ }
  }
  const seen = new Set();
  return out.filter(e => !seen.has(e.ref) && seen.add(e.ref));
}
// info.cy lists its events on /events; each event page carries the Event data.
export function infoCyLinks(html) {
  const cats = new Set(["comedy", "parties", "concerts", "theatre", "kids", "festivals", "exhibitions", "sport", "markets", "food", "free", "this-weekend", "today", "tomorrow"]);
  return [...new Set([...String(html).matchAll(/href="(?:https:\/\/info\.cy)?\/events\/([a-z0-9-]+)"/g)].map(m => m[1]))]
    .filter(s => !cats.has(s) && /-\d{4}$/.test(s)).map(s => `https://info.cy/events/${s}`);
}
