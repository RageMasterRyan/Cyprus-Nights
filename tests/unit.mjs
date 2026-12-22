// Quick checks that need no browser and no database (a few seconds): the daily show check's readers and time limits,
// and the opening-hours tools that swap files with Muse. Run: node tests/unit.mjs
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cyWhen, ldEvents, parseOnradar, placedOnly, townsAt } from "../supabase/functions/schedule-check/sources.js";
import { pool, reader, runClock, SLOW } from "../supabase/functions/schedule-check/budget.js";
import { passOk } from "../supabase/functions/muse-import/pass.js";

let bad = 0, n = 0;
const same = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAILED", what, "\n  got ", JSON.stringify(got), "\n  want", JSON.stringify(want)); } };

/* ----- start times: whatever zone a website writes, the app shows Cyprus time (migration 217: Cyprus.bz writes UTC) ----- */
for (const [v, date, time] of [
  ["2026-12-22T18:30:00+00:00", "2026-12-22", "20:30"], ["2026-12-22T18:30:00.000Z", "2026-12-22", "20:30"], ["2027-07-01T17:00:00Z", "2027-07-01", "20:00"],
  ["2026-12-24T22:30:00Z", "2026-12-25", "00:30"], ["2026-11-20T22:00:00+00:00", "2026-11-21", ""], ["2026-12-24T14:00:00-05:00", "2026-12-24", "21:00"],
  ["2026-12-24T16:00+2:00", "2026-12-24", "16:00"], ["2027-07-01T20:00:00+03:00", "2027-07-01", "20:00"], ["2026-12-24T20:00:00+0200", "2026-12-24", "20:00"],
  ["2026-12-24", "2026-12-24", ""], ["2026-12-24T20:00", "2026-12-24", "20:00"], ["2026-12-24 20:00:00", "2026-12-24", "20:00"], ["2027-1-5T9:30+2:00", "2027-01-05", "09:30"]])
  same(`start time ${v}`, cyWhen(v), { date, time });
for (const v of [null, "", "24/12/2026", "2026-13-45", "soon"]) same(`unreadable start ${v}`, cyWhen(v), null);
const page = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Event","name":"Late show","startDate":"2026-12-24T22:30:00+00:00","location":{"@type":"Place","name":"A Bar"}}</script>`;
same("an event page in UTC", ldEvents(page, "https://x.test/e").map((e) => [e.title, e.date, e.time]), [["Late show", "2026-12-25", "00:30"]]);

/* ----- touring shows: a night only goes in at the place the listing gives for it (22 Dec 2026: one orchestra, two cities at once) ----- */
for (const [place, towns] of [["Rialto Theatre, Limassol / Strovolos Municipal Theatre, Nicosia", ["Limassol", "Nicosia"]], ["Lemesou Avenue 12, Nicosia", ["Nicosia"]],
  ["Δημοτικό Θέατρο «Γ. Λυκούργος», Λάρνακα / Μαρκίδειο Θέατρο, Πάφος / Θέατρο Ριάλτο, Λεμεσός", ["Larnaca", "Paphos", "Limassol"]], ["Paralimni, Nicosia, Larnaca", ["Famagusta", "Nicosia", "Larnaca"]],
  ["Municipal Market, Kanari St. / Saripolou Square, Old Town", []], ["Ayia Napa Square, Ayia Napa, Famagusta", ["Famagusta"]], ["Larnaca Municipal Theatre, Larnaca", ["Larnaca"]], ["", []], [null, []]])
  same(`towns in "${place}"`, townsAt(place), towns);
{ const spot = (n) => ({ "@type": "Place", name: n }), ev = (o) => `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name: "Concert", url: "https://x.test/c", startDate: "2026-12-22T18:30:00Z", endDate: "2026-12-23T18:30:00Z", ...o })}</script>`;
  const night = (d, n) => ({ "@type": "Event", name: "Night", startDate: `2026-12-${d}T18:30:00Z`, location: spot(n) }), brief = (l) => l.map((e) => [e.title, e.date, e.time, e.place, !!e.tour]);
  same("a tour's own page", brief(ldEvents(ev({ location: [spot("B Hall"), spot("A Hall")], subEvent: [night(22, "A Hall"), night(23, "B Hall")] }), "https://x.test/c")),
    [["Concert", "2026-12-22", "20:30", "A Hall", true], ["Concert", "2026-12-23", "20:30", "B Hall", true]]);
  same("several nights at one place aren't a tour", brief(ldEvents(ev({ location: spot("A Hall"), subEvent: [night(22, "A Hall"), night(23, "A Hall")] }), "https://x.test/c")).map((e) => [e[1], e[3], e[4]]),
    [["2026-12-22", "A Hall", false], ["2026-12-23", "A Hall", false]]);
  const said = [], radar = parseOnradar({ events: { fields: ["id", "title", "categories", "occurrences", "venue", "district", "lat", "lng", "kids"], rows: [
    [1, "Concert", ["music"], [["2026-12-22", "20:30"], ["2026-12-23", "20:30"]], "Rialto Theatre, Limassol / Strovolos Municipal Theatre, Nicosia", null, null, null, 0],
    [2, "Jazz", ["music"], [["2026-12-22", "21:00"]], "Rialto Theatre, Limassol", "limassol", null, null, 0]] } });
  same("a tour with no place per night is left out", [placedOnly(radar, (t) => said.push(t)).map((e) => e.title), said], [["Jazz"], ["1 touring show left out: the listing doesn't say which night is in which town"]]); }

/* ----- Muse's import has no password: only GitHub's pass for our own import workflow opens its door ----- */
{ const pass = { repository_id: "1487756400", repository: "RageMasterRyan/Cyprus-Nights", event_name: "push", workflow_ref: "RageMasterRyan/Cyprus-Nights/.github/workflows/muse-import.yml@refs/heads/muse-data" };
  const on = (o) => passOk({ ...pass, ...o }), ref = (r) => pass.workflow_ref.replace(/@.*/, "@" + r);
  same("our import, by itself and by hand", [on({}), on({ event_name: "workflow_dispatch", workflow_ref: ref("refs/heads/main") }), on({ workflow_ref: "New/Name/.github/workflows/muse-import.yml@refs/heads/main" })], [true, true, true]);
  same("anything else", [on({ repository_id: "1" }), on({ repository_id: undefined }), on({ event_name: "pull_request" }), on({ workflow_ref: ref("refs/heads/other") }), on({ workflow_ref: ref("refs/pull/3/merge") }),
    on({ workflow_ref: "RageMasterRyan/Cyprus-Nights/.github/workflows/pages.yml@refs/heads/main" }), on({ workflow_ref: undefined }), passOk(null)], Array(8).fill(false)); }

/* ----- time limits: one slow website can't use up the whole check ----- */
{ let t = 0; const c = runClock(100000, () => t);
  same("a website's share", c.until(25000), 25000); t = 90000; same("never past the reading limit", c.until(25000), 100000); t = 100000; same("time is up", c.out(), true); }
{ const hang = (u, { signal }) => new Promise((ok, no) => { const k = setTimeout(ok, 9000); signal.addEventListener("abort", () => { clearTimeout(k); no(signal.reason); }); });
  const t0 = Date.now(), until = t0 + 900, get = reader(hang, until), said = new Set();
  const left = await pool(Array.from({ length: 40 }, (_, i) => i), 4, async () => { try { await get("https://slow.test"); } catch (e) { said.add(e.message); } }, () => Date.now() >= until);
  same("a slow website is given up on in time", [Date.now() - t0 < 1500, left > 30, [...said]], [true, true, [SLOW]]); }
{ let msg = ""; await reader(async () => ({ ok: false, status: 503 }), Date.now() + 5000)("https://x.test").catch((e) => { msg = e.message; }); same("an error page is reported", msg, "https://x.test answered 503"); }

/* ----- opening hours: the app stores the week Sunday first, Muse's files say mon to sun (migration 219) ----- */
const py = `
import json, sys
sys.path.insert(0, ${JSON.stringify(fileURLToPath(new URL("../tools/", import.meta.url)))})
from muse_import import app_week, lines
from muse_json_import import day
from muse_export import DAYS, day_text
muse = {"mon": "18:00-02:00", "tue": "Closed", "wed": "12:00-15:00, 18:00-23:00", "thu": "24 hours", "fri": "10:00-22:00", "sat": "10:00-00:00", "sun": "Closed"}
hs = [day(muse[d]) for d in DAYS]; week = app_week(hs)
print(json.dumps({"week": week, "lines": lines(hs), "back": {d: day_text(week[(i + 1) % 7]) for i, d in enumerate(DAYS)} == muse}))`;
same("hours from Muse and back", JSON.parse(execFileSync("python3", ["-I", "-c", py], { encoding: "utf8" })), {
  week: [null, [1080, 1560], null, [[720, 900], [1080, 1380]], [0, 1440], [600, 1320], [600, 1440]],
  lines: ["Mon 6pm–2am", "Tue closed", "Wed noon–3pm, 6pm–11pm", "Thu midnight–midnight", "Fri 10am–10pm", "Sat 10am–midnight", "Sun closed"], back: true });

console.log(bad ? `${bad} of ${n} quick checks FAILED` : `All ${n} quick checks passed`);
process.exit(bad ? 1 : 0);
