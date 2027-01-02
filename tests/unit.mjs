// Quick checks that need no browser and no database (a few seconds): the daily show check's readers and time limits,
// and the opening-hours tools that swap files with Muse. Run: node tests/unit.mjs
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cyWhen, ldEvents, nightOf, onradarEvents, onradarItems, placedOnly, townsAt } from "../supabase/functions/schedule-check/sources.js";
import { literal, meetingAssetUrl, parseAura, parseIcs, parseMeeting, parseTribe, parseWix } from "../supabase/functions/schedule-check/parsers.js";
import { datesIn, eventText, realNights, unsure } from "../supabase/functions/schedule-check/nights.js";
import { cysoEvents, letsgoEvent, letsgoUrls, limaEvent, limaUrls } from "../supabase/functions/schedule-check/listings.js";
import { GUARDED, pool, reader, runClock, SLOW } from "../supabase/functions/schedule-check/budget.js";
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
same("an event page in UTC, after midnight: part of the night before", ldEvents(page, "https://x.test/e").map((e) => [e.title, e.date, e.time, e.ref]), [["Late show", "2026-12-24", "00:30", "https://x.test/e#2026-12-25"]]);
/* ----- a start after midnight belongs to the night before: New Year's Eve parties from 00:30 were listed on 1 January's night ----- */
same("which night", [["2027-01-01", "00:30"], ["2027-01-01", "05:59"], ["2027-01-01", "06:00"], ["2027-01-01", "00:00"], ["2027-01-01", "22:00"], ["2027-01-01", ""]].map(([d, t]) => nightOf(d, t)), ["2026-12-31", "2026-12-31", "2027-01-01", "2027-01-01", "2027-01-01", "2027-01-01"]);
{ const at = (l) => l.map((e) => [e.date, e.time]), nye = [["2026-12-31", "12:30am"]];
  same("a WordPress calendar", at(parseTribe({ events: [{ title: "NYE", start_date: "2027-01-01 00:30:00" }, { title: "Quiz", start_date: "2027-01-01 20:00:00" }, { title: "Closed", start_date: "2027-01-01 00:00:00", all_day: true }] }, "https://x.test")), [...nye, ["2027-01-01", "8pm"], ["2027-01-01", ""]]);
  same("a Wix page", at(parseWix('{"startDate":"2026-12-31T22:30:00.000Z","startTimeFormatted":"12:30 AM","title":"NYE","description":""}', "https://x.test")), nye);
  same("Aura's screenings", at(parseAura('<li class="ev-row" data-title="UFC" data-start="2027-01-31T03:00">', "https://x.test")), [["2027-01-30", "3am"]]);
  same("a calendar file", at(parseIcs("BEGIN:VEVENT\nDTSTART:20261231T223000Z\nSUMMARY:NYE\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20270101\nSUMMARY:Holiday\nEND:VEVENT", "https://x.test", new Date("2026-12-23T00:00:00Z"))), [...nye, ["2027-01-01", ""]]); }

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
  const said = [], radar = onradarEvents({ events: { fields: ["id", "title", "categories", "occurrences", "venue", "district", "lat", "lng", "kids"], rows: [
    [1, "Concert", ["music"], [["2026-12-22", "20:30"], ["2026-12-23", "20:30"]], "Rialto Theatre, Limassol / Strovolos Municipal Theatre, Nicosia", null, null, null, 0],
    [2, "Jazz", ["music"], [["2026-12-22", "21:00"]], "Rialto Theatre, Limassol", "limassol", null, null, 0]] } }).flatMap((e) => onradarItems(e));
  same("a tour with no place per night is left out", [placedOnly(radar, (t) => said.push(t)).map((e) => e.title), said], [["Jazz"], ["1 touring show left out: the listing doesn't say which night is in which town"]]); }

/* ----- which nights is an event really on? onradar.events fills in every day between a start and an end (nights.js) ----- */
{ const near = "2026-12-22", list = (t, one) => { const r = datesIn(t, near, one); return r.said.map((x) => x.date.slice(5) + (x.how === "on" ? "" : " " + x.how) + (x.times.length ? " " + x.times.join("+") : "")).join(", "); };
  for (const [text, want] of [
    ["on Friday, December 25, 2026", "12-25"], ["Christmas on December 25th", "12-25"], ["Thursday, 24 December", "12-24"], ["31 Dec 2026 at 9pm", "12-31 21:00"], ["29/12/26 Graduation", "12-29"],
    ["22 and 23 December 2026", "12-22, 12-23"], ["28, 29 and 30 December", "12-28, 12-29, 12-30"], ["Dates: 11 December 2026, 26 December 2026", "12-11, 12-26"],
    ["18–20, 24–27 December 2026", "12-18, 12-19, 12-20, 12-24, 12-25, 12-26, 12-27"], ["from Friday 25 to Sunday 27 December 2026", "12-25, 12-26, 12-27"],
    ["5-6, 12-13, 24-27 and 31 December 2026 and on 1-3 and 6 January 2027", "12-05, 12-06, 12-12, 12-13, 12-24, 12-25, 12-26, 12-27, 12-31, 01-01, 01-02, 01-03, 01-06"],
    ["31 December 2026 – 3 January 2027", "12-31, 01-01, 01-02, 01-03"], ["from 11 December 2026 to 17 January 2027", ""],
    ["Presale until 17 December", "12-17 until"], ["runs through to 21:00 on Friday 1 January 2027", "01-01 until"], ["doors open at 1AM on 1st January", "01-01 until"], ["from 00:30 on 1 January 2027", "01-01 until"], ["premieres on 23 December", "12-23 from"],
    ["26 December at 20:00, 27 and 28 December at 21:30", "12-26 20:00, 12-27 21:30, 12-28 21:30"], ["Saturday, 26 December 2026 | 17:00", "12-26 17:00"], ["📅 Thursday, 31 December 2026\n\n🕘 From 9 PM till late", "12-31 21:00"],
    ["23 December 2026 from 7:00 to 9:00 PM", "12-23 19:00"], ["23 December, 10 to 2 AM", "12-23 22:00"], ["23 December, 11–1 PM", "12-23 11:00"],
    ["Fever Club – 28th October 4, Egkomi", ""], ["tickets €18.12, 20 songs from 1980", ""], ["a table for 4 in December", ""], ["no dates here", ""]]) same(`dates in "${text}"`, list(text), want);
  same("two days in a row are one party when it's a party", list("25–26 December 2026", true), "12-25");
  same("weekdays", [...datesIn("Live music every Wednesday and Saturday", near).every.keys()], [3, 6]);
  // The nights of one event. days: December (31 and below) or January (32 is 1 January).
  const day = (n) => new Date(Date.UTC(2026, 11, n, 12)).toISOString().slice(0, 10), ev = (cats, days, o) => ({ title: "X", summary: "", cats: [cats], place: "A Hall", district: "limassol", nights: days.map((n) => ({ date: day(n), time: "20:00" })), ...o });
  const all = [22, 23, 24, 25, 26, 27, 28, 29, 30], row = (e, text) => { const r = realNights(e, text); return r.on.map((n) => n.date.slice(8) + (n.time === "20:00" ? "" : " " + n.time)).join(" ") + (r.off.length ? " | " + r.off.map((d) => d.slice(8)).join(" ") : ""); };
  same("only the nights in the text", row(ev("music", all), "Live on Friday, December 25, 2026. Doors open at 21:30."), "25 | 22 23 24 26 27 28 29 30");
  same("each night's own time", row(ev("music", [26, 27, 28]), "26 December at 20:00, 27 and 28 December at 21:30"), "26 27 21:30 28 21:30");
  same("every Wednesday", row(ev("music", all), "Greek nights every Wednesday"), "23 30 | 22 24 25 26 27 28 29");
  same("a party that ends after midnight", row(ev("night", [24, 25]), "DJs all night long"), "24 | 25");
  same("three nights", row(ev("music", [24, 25, 26]), "Three unforgettable nights"), "24 25 26");
  same("a play on some evenings", row(ev("stage", [27, 29]), "A comedy"), "27 29");
  same("a long run without dates", row(ev("stage", all), "A comedy"), " | 22 23 24 25 26 27 28 29 30");
  same("a fair is on every day", row(ev("fest", all), "Opens on 1 December"), "22 23 24 25 26 27 28 29 30");
  same("a first night doesn't say the rest", row(ev("stage", [23, 24, 25, 26, 27, 28]), "Premiere: 23 December"), "23 | 24 25 26 27 28");
  same("it was last night", [row(ev("night", [26]), "Friday, 25 December"), row(ev("night", [26]), "Saturday, 26 December"), row(ev("night", [26]), "A great party")], [" | 26", "26", "26"]);
  const tour = "The Christmas tour.\n22 December | 20:30 — Rialto Theatre, Limassol\n23 December | 20:30 — Strovolos Municipal Theatre, Nicosia";
  same("a tour's night in this town", [row(ev("music", [22, 23]), tour), row(ev("music", [22, 23], { district: "nicosia" }), tour)], ["22 20:30 | 23", "23 20:30 | 22"]);
  const opens = "A comedy touring Cyprus. It opens in Nicosia on 27 November 2026 and ends in Paphos on 8 February 2027.";
  same("one night of a tour: the text has another date for this town, or none", [row(ev("stage", [34], { district: "nicosia" }), opens), row(ev("stage", [34]), opens)], [" | 03", "03"]);
  same("whose page to read", [ev("music", [24]), ev("music", [22]), ev("music", [24, 25]), ev("music", [24], { summary: "On tour across Cyprus" }), ev("music", [24], { nights: [{ date: "2026-12-24", time: "01:00" }] })].map((e) => unsure(e, near)), [false, true, true, true, true]);
  // The end of a party is remembered as left out: the next day it would look like a new event.
  // After midnight: the text says which night; without it, 1 January is New Year's Eve and any other date stays as it is.
  const late = (n, text) => { const e = { ...ev("night", [n], {}), id: 8, ends: [] }; e.nights[0].time = "00:30"; const r = realNights(e, text); return onradarItems(e, r.on, r.off).map((x) => x.date.slice(5) + (x.skip ? " skip" : "")).join(" "); };
  same("a party after midnight", [late(32, "Thursday 31 December 2026, doors opening at 00:30"), late(32, "from 00:30 on 1 January 2027"), late(32, "A great night"), late(27, "Saturday 26 December"), late(26, "Saturday 26 December, 00:30"), late(26, "")], ["12-31", "12-31", "12-31", "12-26", "12-26", "12-26"]);
  const radar = onradarEvents({ events: { fields: ["id", "title", "categories", "occurrences", "venue", "district", "lat", "lng", "kids"], rows: [
    [5, "NYE", ["night"], [["2026-12-31", "01:00"], ["2026-12-31", "22:00", "01:00"], ["2027-01-01", "01:00"]], "A Bar", "limassol", null, null, 0], [6, "Kids", ["night"], [["2026-12-31", "10:00"]], "", "", null, null, 1]] } });
  const brief = (l) => l.map((x) => [x.ref, x.time, x.skip ? "skip" : x.sure ? "sure" : ""]);
  same("a party and its end", brief(onradarItems(radar[0])), [["onradar:5:2026-12-31", "22:00", ""], ["onradar:5:2027-01-01", "", "skip"]]);
  const n = realNights(ev("night", [24, 25]), "24 December"); same("what the database is told", brief(onradarItems({ ...ev("night", [24, 25]), id: 7, ends: [] }, n.on, n.off)), [["onradar:7:2026-12-24", "20:00", "sure"], ["onradar:7:2026-12-25", "", "skip"]]);
  same("the text on a page", [eventText('<div class="d-text" lang="en"><p>Rock &amp; roll<br>on 24 December</p><p>21:00</p></div><div class="d-note">Source</div>'),
    eventText('<script type="application/ld+json">{"@type":"MusicEvent","name":"A","description":"Short &#39;copy&#39;"}</script>'), eventText("<p>Something else</p>")], ["Rock & roll\non 24 December\n21:00", "Short 'copy'", ""]); }

/* ----- two more event sites: lima.events and events.letsgo.cy (listings.js) ----- */
{ const chunk = (t) => `<script>self.__next_f.push([1,${JSON.stringify(t)}])</script>`, spot = (name, address, latitude, longitude) => ({ name, address, latitude, longitude });
  const lima = (o, schedules, text) => limaEvent(chunk(`5:["$","div",null,{"event":${JSON.stringify({ id: 7, title: "A Band live", tags: [{ slug: "concert" }], description: text === undefined ? "" : text, schedules, ...o })}}]\n`));
  const on = (start_date, end_date, place = spot("Rock City Bar", "Rock City Bar, Alkamenous 5, Nicosia", 35.1, 33.3), city_id = 2) => ({ start_date, end_date, place, city_id });
  const brief = (l) => l.map((x) => [x.date.slice(5), x.time, x.place, x.district].filter(Boolean).join(" | ")), at = "Rock City Bar, Alkamenous 5, Nicosia";
  same("Lima: every event page once", limaUrls('<a href="/en/events/12">A</a><a href="/en/events/12"><img></a><a href="/en/events/9">B</a><a href="/en/events">All</a>'), ["https://lima.events/en/events/12", "https://lima.events/en/events/9"]);
  same("Lima: a night that ends after midnight is one night", brief(lima({}, [on("2026-12-26T22:00:00", "2026-12-27T04:00:00")])), [`12-26 | 22:00 | ${at}`]);
  same("Lima: half past eight for a concert is the evening", [brief(lima({}, [on("2026-12-26T08:30:00")], "Doors at 8:30")), brief(lima({}, [on("2026-12-26T10:00:00")], "See you there"))], [[`12-26 | 20:30 | ${at}`], [`12-26 | ${at}`]]);
  same("Lima: only the town, and the text says which bar", brief(lima({}, [on("2026-12-26T21:00:00", null, spot("Nicosia", "Nicosia", 35.17, 33.36))], "Live music\nVenue: Rock City Bar, Nicosia")), ["12-26 | 21:00 | Rock City Bar, Nicosia"]);
  same("Lima: another party's place", brief(lima({}, [on("2026-12-26T21:00:00"), on("2026-12-26T21:00:00", null, spot("7seas", "7seas, Limassol", 34.67, 33.04), 1)], "Live at Rock City Bar")), [`12-26 | 21:00 | ${at}`]);
  same("Lima: a matinee and an evening show are two", brief(lima({ tags: [{ slug: "theatre" }] }, [on("2026-12-26T17:00:00"), on("2026-12-26T20:30:00"), on("2026-12-26T21:00:00")])), [`12-26 | 17:00 | ${at}`, `12-26 | 20:30 | ${at}`]);
  same("Lima: not a night out", [lima({ tags: [{ slug: "kids" }, { slug: "theatre" }] }, [on("2026-12-26T17:00:00")]), lima({ tags: [{ slug: "yoga" }] }, [on("2026-12-26T17:00:00")]), lima({}, [on("2026-12-26T21:00:00", null, spot("Nicosia", "Nicosia", 35.17, 33.36))])], [[], [], []]);
  same("Lima: a long text stands further on in the page", brief(limaEvent(chunk(`5:["$","div",null,{"event":${JSON.stringify({ id: 7, title: "A Band", tags: [{ slug: "party" }], description: "$1a", schedules: [on("2026-12-24T21:00:00", "2026-12-31T21:00:00")] })}}]\n`) + chunk(`1a:T${"Every Saturday — é".length.toString(16)},Every Saturday`) + chunk(" — é rest"))), [`12-26 | 21:00 | ${at}`]);
  // "A Thousand Hands": weeks at home, single nights in other towns, and "Sotira" in the text where the place says "Sotiras"
  { const home = spot("Cyprus Theatre Organisation", "Grigori Afxentiou 9, Nicosia", 35.16, 33.36), tour = lima({ title: "A Play: on tour", tags: [{ slug: "theatre" }] },
      [{ ...on("2026-12-12T20:00:00", "2027-01-31T20:00:00", home) }, on("2027-01-08T20:30:00", null, spot("Rialto Theatre", "Andrea Drousioti 19, Limassol", 34.68, 33.04), 1), on("2027-01-13T20:30:00", null, spot("Dimotiko Theatro Sotiras", "", 35.03, 33.95), 5)],
      "At the Cyprus Theatre Organisation, every Friday and Sunday at 20:00\nTour:\nLimassol, Rialto Theatre: January 8, 8:30pm\nSotira, Municipal Theatre: January 13, 8:30pm");
    same("Lima: a play on tour is in one town a night", tour.filter((x) => x.date > "2027-01-02" && x.date < "2027-01-16").map((x) => `${x.date.slice(5)} ${x.time} ${x.place.split(",")[0]}`),
      ["01-03 20:00 Cyprus Theatre Organisation", "01-10 20:00 Cyprus Theatre Organisation", "01-15 20:00 Cyprus Theatre Organisation", "01-08 20:30 Rialto Theatre", "01-13 20:30 Dimotiko Theatro Sotiras"]);
    const fair = lima({ title: "A Christmas Village", tags: [{ slug: "festival" }] }, [on("2026-12-24T17:00:00", "2026-12-26T17:00:00", spot("Oldtown Christmas Village", "Kaoura Square, Agros", 34.9177, 33.018), 1), on("2026-12-25T17:00:00", null, spot("Kaouras Cafe", "Agrou Ave, Agros", 34.9177, 33.0184), 1)], "Oldtown Christmas Village, next to Kaouras Cafe");
    same("Lima: a café on the same square isn't somewhere else", fair.map((x) => `${x.date.slice(5)} ${x.place.split(",")[0]}`), ["12-24 Oldtown Christmas Village", "12-25 Oldtown Christmas Village", "12-26 Oldtown Christmas Village"]); }
  let msg = ""; try { limaEvent("<html>new design</html>"); } catch (e) { msg = e.message; } same("Lima: a page that looks different is said", msg, "the event page looks different now");

  const concert = (id, title, body) => `<article class="x"><h2 class="entry-title"><a href="https://www.cyso.org.cy/?p=${id}">${title}</a></h2><div class="entry-content">\n<p>${body}</p>\n</div></article>`;
  same("The orchestra's own website: one concert a town, none abroad", cysoEvents("<h2>Current Concerts</h2>" + concert(1, "NEW YEAR’S CONCERT", "Crete: 3-4 January, 2027<br />\nHeraklion, 21:00")
    + concert(2, "LUDWIG VAN BEETHOVEN &#8211; A BICENTENARY TRIBUTE", "Larnaka: 21 January 2027<br />\nMunicipal Theatre G. Lycourgos, 20:30<br />\nLefkosia: 22 January 2027<br />\nPallas Theatre, Pafos Gate, 20:30")
    + concert(3, "Gala", "Pafos: 5-6 February, 2027<br />\nMarkideio Municipal Theatre, 20:00")).map((x) => `${x.date} ${x.time} ${x.place} | ${x.district} | ${x.title}`),
    ["2027-01-21 20:30 Georghios Lykourgos Municipal Theatre | Larnaca | Cyprus Symphony Orchestra: Ludwig van Beethoven – A Bicentenary Tribute", "2027-01-22 20:30 Pallas Theatre, Pafos Gate | Nicosia | Cyprus Symphony Orchestra: Ludwig van Beethoven – A Bicentenary Tribute",
     "2027-02-05 20:00 Markideio Municipal Theatre | Paphos | Cyprus Symphony Orchestra: Gala", "2027-02-06 20:00 Markideio Municipal Theatre | Paphos | Cyprus Symphony Orchestra: Gala"]);
  msg = ""; try { cysoEvents("<html>new design</html>"); } catch (e) { msg = e.message; } same("The orchestra's own website: a new design is said", msg, "the concerts page looks different now");

  const xml = ["creative-evening-2026-12-27-107", "old-2026-12-20-3", "far-2027-06-01-9", "nye-2026-12-26-5"].map((x) => `<url><loc>https://events.letsgo.cy/en/event/${x}</loc></url>`).join("") + "<loc>https://events.letsgo.cy/el/event/nye-2026-12-26-5</loc>";
  same("LetsGo: the pages of the next weeks, soonest first", letsgoUrls(xml, "2026-12-23", "2027-02-20").map((u) => u.split("/").pop()), ["nye-2026-12-26-5", "creative-evening-2026-12-27-107"]);
  const letsgo = (cat, o) => letsgoEvent(`<nav class="crumbs"><a href="/en/limassol/${cat}">x</a></nav><script type="application/ld+json">${JSON.stringify({ "@type": "Event", name: "A Night", startDate: "2026-12-26T22:00:00+02:00", location: { name: "Sugar Bar", address: { streetAddress: "Agiou Andreou 1", addressLocality: "Limassol" }, geo: { latitude: 34.67, longitude: 33.04 } }, ...o })}</script>`, "https://events.letsgo.cy/en/event/a-night-2026-12-26-5");
  same("LetsGo: a party until 10 in the morning is one night", brief(letsgo("parties", { endDate: "2026-12-27T10:00:00+02:00" })), ["12-26 | 22:00 | Sugar Bar, Agiou Andreou 1 | Limassol"]);
  same("LetsGo: a start after midnight belongs to the night before, when the text says it or on 1 January", [["2027-01-01"], ["2027-01-03"], ["2027-01-03", "Doors open at 00:30"]].map(([d, description]) => brief(letsgo("parties", { startDate: d + "T00:30:00+02:00", description }))[0].slice(0, 13)),
    ["12-31 | 00:30", "01-03 | Sugar", "01-02 | 00:30"]);
  same("LetsGo: a play on Fridays", brief(letsgo("theatre", { startDate: "2026-12-24T20:30:00+02:00", endDate: "2027-01-09T20:30:00+02:00", description: "Every Friday at 21:00" })).map((x) => x.slice(0, 13)), ["12-25 | 21:00", "01-01 | 21:00", "01-08 | 21:00"]);
  same("LetsGo: a long run without dates counts on its first night", brief(letsgo("theatre", { endDate: "2027-01-20T22:00:00+02:00" })).length, 1);
  same("LetsGo: dinner, cancelled, or only a town", [letsgo("food", {}), letsgo("concerts", { eventStatus: "https://schema.org/EventCancelled" }), letsgo("concerts", { location: { name: "Limassol" } })], [[], [], []]);
  same("LetsGo: dinner with live music", letsgo("food", { description: "Christmas dinner with live music" }).length, 1); }
/* ----- more ways a text says when something is on ----- */
{ const near = "2026-12-22", list = (t) => { const r = datesIn(t, near); return r.said.map((x) => x.date.slice(5) + (x.how === "on" ? "" : " " + x.how) + (x.times.length ? " " + x.times.join("+") : "")).join(", ") + ([...r.every].length ? " every " + JSON.stringify([...r.every]) : ""); };
  for (const [text, want] of [
    ["There is no fair on 25 December", "12-25 not"], ["closed on 25 December, open on 26 December", "12-25 not, 12-26 from"], ["on until the evening of 31 December", "12-31 until"], ["into 1 January", "01-01 until"],
    ["26 December: 17:00 & 20:30", "12-26 17:00+20:30"], ["every Saturday 8pm & Sunday 6pm", ' every [[6,"20:00"],[0,"18:00"]]'], ["every Saturday (except 26/12 & 2/1)", '12-26 not, 01-02 not every [[6,""]]'],
    ["29 January, Xenion, Paralimni, 20:30", "01-29 20:30"]]) same(`dates in "${text}"`, list(text), want);
  const day = (n) => new Date(Date.UTC(2026, 11, n, 12)).toISOString().slice(0, 10), row = (e, text) => realNights({ title: "X", summary: "", cats: ["stage"], place: "A Hall", district: "limassol", ...e, nights: e.days.map((n) => ({ date: day(n), time: "20:00" })) }, text).on.map((n) => n.date.slice(8)).join(" ");
  same("two towns make it a tour", row({ days: [29, 30] }, "29 December, Limassol; 30 December, Paphos"), "29");
  const eve = (title, days, cats = ["night"]) => row({ title, days, cats }, "Christmas Eve party. The entrance covers both the 24 and 25 December parties, and 31 December and 1 January 2027 too.");
  same("a party named after a night is only on that night", [eve("XMASS EVE at S//IP", [24, 25]), eve("New Year\u2019s Eve with DJ X", [31, 32]), eve("Christmas Eve & NYE", [24, 25, 31]), eve("Christmas Day party", [24, 25]), eve("Christmas Eve market", [24, 25], ["fest"])], ["24", "31", "24 31", "24 25", "24 25"]);
  same("a site's own dates stay when the text only has the first", row({ days: [26, 27, 34], given: true }, "Premiere: 26 December"), "26 27 03");
  const radar = (title, cats) => onradarEvents({ events: { fields: ["id", "title", "categories", "occurrences", "venue"], rows: [[1, title, cats, [["2026-12-26", "18:00"]], "A Hall"]] } }).length;
  same("a match in a hall isn't a night out", [radar("APOEL – Anorthosis", ["sport"]), radar("ENP vs AEP: Second Division", ["sport"]), radar("Darts tournament", ["sport"]), radar("Santa vs Grinch", ["night"])], [0, 0, 1, 1]); }

/* ----- The Meeting Bar's programme: the days of one year with their details, the days of the next with only a name ----- */
const programme = 'import{t as e}from"./x.js";var g=`/a.webp`,U=[{slug:`dj-wolf`,name:`DJ Wolf`,tagline:`It\\`s [loud]`,schedule:`Every Wednesday from 8pm`,calendarTitle:`DJ Wolf / Open Mike Night`,image:g},'
  + '{slug:`the-show`,name:`Maverick – The Show`,calendarTitle:`The Show`,image:e(g,{a:1})},{slug:`karaoke`,name:`Karaoke`,schedule:`Regular nights from 8pm · Check the calendar`,calendarTitle:`Karaoke`},{slug:`ms-d`,name:`Ms D`,schedule:`Every Friday from 8pm`,calendarTitle:`Ms D Extravaganza`}],'
  + 'G={"2026-11-05":[{title:`Speed Dating Night`,kind:`live`,ticketed:!0,startTime:`19:30`,poster:g,bookingContact:{name:`C`,phone:`99`},note:`7.30pm · book`}]},'
  + 'K={"2026-12-20":{title:`Tom + Ann Lee`,kind:`live`,note:`Sunday Roast 1pm–5pm · €10`},"2026-12-21":{title:`Free Slot`,kind:`open`,note:`8pm`},"2026-12-24":{title:`Bottomless Brunch`,kind:`live`,note:`12.30pm–4.30pm`},"2026-12-25":{title:`Drag night`,kind:`live`,note:`Christmas Day`,entertainerTitle:`Ms D Extravaganza`}},'
  + 'Ee={"2027-01-01":`CLOSED`,"2027-02-14":`The Show`,"2027-02-15":`Karaoke`,"2027-02-17":`DJ Wolf`,"2027-02-18":`Someone New`,"2027-02-19":`Free Slot`},'
  + 'Me={"DJ Wolf":{title:`DJ Wolf`,kind:`karaoke`,note:`Request a banger`,entertainerTitle:`DJ Wolf / Open Mike Night`},Karaoke:{title:`Karaoke`,kind:`karaoke`}};export{K as n};';
same("The Meeting Bar's programme", parseMeeting(programme, "https://bar.test/").map((x) => [x.date, x.title, x.time, x.acts.join("+"), x.url.slice(16)]), [
  ["2026-11-05", "Speed Dating Night", "7:30pm", "", "/whats-on"], ["2026-12-20", "Tom + Ann Lee", "", "Tom+Ann Lee", "/whats-on"], ["2026-12-24", "Bottomless Brunch", "12:30pm", "", "/whats-on"],
  ["2026-12-25", "Ms D Extravaganza", "8pm", "Ms D", "/entertainers/ms-d"], ["2027-02-14", "The Show", "", "Maverick – The Show", "/entertainers/the-show"], ["2027-02-15", "Karaoke", "8pm", "", "/entertainers/karaoke"],
  ["2027-02-17", "DJ Wolf / Open Mike Night", "8pm", "DJ Wolf", "/entertainers/dj-wolf"], ["2027-02-18", "Someone New", "", "Someone New", "/whats-on"]]);
const readable = (js) => { try { return parseMeeting(js, "https://bar.test/").length; } catch (e) { return e.message; } };
same("a programme it can't read (all of) is an error, not an empty one", [readable("var a=1;"), readable('K={"2026-12-20":{title:`A`,kind:`live`},"2026-12-21":{title:`B'), readable('K={"2026-12-20":{title:`A`}},L={"2026-12-21":{title:`B`,]}')],
  Array(3).fill("its schedule file looks different now, so it can't be read"));
same("values written in JavaScript", literal('{a:1,b:[`x`,"y",-2.5],c:!1,d:v.w(2,`}`),e:`a`+b,"f-g":null,...h,i:`\\u00e9\\n`,j:{k:[]}},z')[0], { a: 1, b: ["x", "y", -2.5], c: false, d: null, e: null, "f-g": null, i: "é\n", j: { k: [] } });
same("its file, from the home page", meetingAssetUrl('<link href="/assets/entertainment-schedule-Bg_C-3.js">', "https://bar.test/"), "https://bar.test/assets/entertainment-schedule-Bg_C-3.js");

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
{ const says = async (body) => reader(async () => ({ ok: true, text: async () => body }), Date.now() + 5000)("https://x.test").then(() => "read", (e) => e.message);
  same("a robot check isn't an empty page", [await says("<html><head><title>One moment, please...</title>"), await says("<title>Events</title> Just a moment of peace"), await says('{"title":"One moment"}')], [GUARDED, "read", "read"]); }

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

/* ----- "Details from …": without a site name in Muse's file, people read the site's own name, never "listing_site" ----- */
const pySrc = `
import json, sys
sys.path.insert(0, ${JSON.stringify(fileURLToPath(new URL("../tools/", import.meta.url)))})
from muse_json_import import source_label
print(json.dumps([source_label(r) for r in (
    {"source_name": " Kids.cy ", "source_kind": "listing_site", "source_url": "https://kids.cy/a"},
    {"source_kind": "listing_site", "source_url": "https://www.eventshub.cy/e/1"},
    {"source_kind": "other", "source_url": "https://m.facebook.com/groups/1"},
    {"source_kind": "venue_site", "source_url": "https://thoc.org.cy/x"},
    {"source_name": None, "source_kind": "other"})]))`;
same("Muse's source names", JSON.parse(execFileSync("python3", ["-I", "-c", pySrc], { encoding: "utf8" })),
  ["Kids.cy", "eventshub.cy", "Facebook post", "venue's website", "another website"]);

/* ----- Muse's file check: is a new place on the map already, and which night does a show belong to ----- */
const py2 = `
import json, sys
sys.path.insert(0, ${JSON.stringify(fileURLToPath(new URL("../tools/", import.meta.url)))})
from muse_check import ADDRESS, JUNK, core, look_alikes, night
import muse_check as C
from muse_import import nrm
at = lambda metres: 34.7 + metres / 111320
old = [dict(venue_id="maze", name="Maze Venue", district="Limassol", lat=at(0), lng=33.0, phone="+357 25 111222"),
       dict(venue_id="swan", name="The Swan", district="Larnaca", lat=None, lng=None),
       dict(venue_id="greek", name="Γουνί", district="Nicosia", lat=35.1, lng=33.3),
       dict(venue_id="t42", name="Tea for Two", district="Paphos", lat=34.75, lng=32.4, links=["https://www.facebook.com/profile.php?id=1"])]
def seen(name, district, lat, lng=33.0, **more):
    hits = look_alikes(dict(name=name, district=district, lat=lat, lng=lng, **more), old)
    return [hits[0][0], *[v["venue_id"] for _, v, _ in hits]] if hits else None
# a hall in a resort where two restaurants have the same phone number: both are named at once, with the whole answer to send
resort = [dict(venue_id=i, name=n, district="Paphos", lat=34.7437, lng=32.4312 + x, phone="+35726000000") for i, n, x in (("mex", "Mexican Restaurant", 0), ("horse", "The Wild Horse", -0.0002))]
hall = dict(id="CNV-1A2B3C4D", name="Resort Conference Centre", kind="event_venue", district="Paphos", lat=34.7436, lng=32.4333, phone="+357 26 000000", confidence=90, sources=["https://x.test"], checked="2026-12-24")
def asked(**more):
    C.out["rows"].clear(); C.check_daily(dict(run_date="2026-12-24", new_places=[dict(hall, **more)]), dict(venues=resort, acts=[], fixtures=[], events=[], deals=[], missing_places=[]))
    return [r["why"].split("not_same_as\\": ")[1].split(" (")[0] for r in C.out["rows"]]
print(json.dumps({
    "same spot": seen("The Maze Venue", "Limassol", at(20)), "nearly": seen("MAZE", "Limassol", at(40)), "next door": seen("Rooftop", "Limassol", at(40)),
    "same phone": seen("Rooftop", "Limassol", at(40), phone="0035725111222"), "told apart": seen("MAZE", "Limassol", at(40), not_same_as="maze"),
    "no pin": seen("Swan", "Larnaca", 34.9), "other town": seen("Swan", "Paphos", 34.75), "Greek": seen("Σπίτι", "Nicosia", 35.1, 33.3),
    "another page": seen("Coffee", "Paphos", 34.7501, 32.4, links={"facebook": "https://facebook.com/profile.php?id=2"}),
    "one phone, two places": [asked(), asked(not_same_as="mex"), asked(not_same_as=["mex", "horse"])],
    "names": [core("The Club"), core("Ταβέρνα Γουνί") == core("Γουνί"), nrm("Γουνί") != nrm("Σπίτι"), nrm("Neo's Bar")],
    "address": [bool(ADDRESS.search(x)) for x in ("11 Giannou Kranidioti Street, 4534 Limassol", "Coral Bay strip, Peyia, Cyprus", "Avenue 51", "36 Bay Street", "1900 Art Cafe Limassol")],
    "notes to us": [bool(JUNK.search(x)) for x in ("Bar in Paphos\\\\nTo be checked", "Hours not confirmed", "Live music every Friday", "A museum with a list of wines")],
    "night": [night("2027-01-01", "00:30"), night("2027-01-01", "21:00"), night("2026-12-31", "00:30"), night("2027-01-08", "01:00")]}))`;
same("Muse's new places, names and nights", JSON.parse(execFileSync("python3", ["-I", "-c", py2], { encoding: "utf8" })), {
  "same spot": [true, "maze"], nearly: [false, "maze"], "next door": null, "same phone": [false, "maze"], "told apart": null, "no pin": [false, "swan"], "other town": null, Greek: null, "another page": null,
  "one phone, two places": [['["mex", "horse"]'], ['["mex", "horse"]'], []],
  names: ["the club", false, true, "neosbar"], address: [true, true, false, false, false], "notes to us": [true, true, false, false], night: ["2026-12-31", "2027-01-01", "2026-12-31", "2027-01-08"] });

/* ----- the places event listings name and the app doesn't know: Muse's list, and its answers (migration 252) ----- */
const py3 = `
import json, sys
sys.path.insert(0, ${JSON.stringify(fileURLToPath(new URL("../tools/", import.meta.url)))})
from muse_export import missing_places
import muse_check as C
def row(name, town=None, lat=None, lng=None, n=1, maybe=None):
    return dict(place=" ".join(name.lower().split()), name=name, district=town, lat=lat, lng=lng, shows=n, first_date="2027-01-02", last_date="2027-01-09", titles=["A night"], links=["https://x.test/1"], maybe=maybe)
pk = dict(venue_id="pk", name="PK Club", district="Nicosia", lat=35.16, lng=33.32)
kalo = dict(venue_id="kalo", name="Kalopanagiotis village", district="Nicosia", lat=34.99, lng=32.83)
got = missing_places([row("Omodos Square", "limassol", n=5), row("11 Long Street, Paphos", "paphos", n=3), row("Karanti Bar", "nicosia", 35.02074, 33.41928, n=2),
    row("Karanti Bar, Dali, Georgiou Griva Digeni 11"), row("Holy Cathedral of Virgin Mary", "limassol", n=9), row("Fever Club", "nicosia", 35.16003, 33.32),
    row("𝓒𝓪𝓻𝓸𝓾𝓼𝓮𝓵 𝓑𝓪𝓻 - 𝖔𝖋𝖋𝖎𝖈𝖎𝖆𝖑", "limassol"), row("Carousel Bar", "limassol", maybe="pk"), row("Wonder Hall", "larnaca", 34.9, 33.6), row("Wonder Hall, Nicosia", "nicosia", 35.17, 33.36),
    row("Christmas Village Kalopanayiotis", "nicosia", maybe="kalo")], [pk, kalo])
app = dict(venues=[pk, kalo], acts=[], fixtures=[], events=[], deals=[], missing_places=got)
C.check_daily(dict(run_date="2026-12-24", new_places=[dict(id="CNV-1A2B3C4D", name="Karanti Bar", kind="bar", district="Nicosia", lat=35.0207, lng=33.4193, confidence=85, sources=["https://x.test"], checked="2026-12-24")],
    listing_places=[dict(place="Karanti Bar", venue_id="CNV-1A2B3C4D"), dict(place="fever club", venue_id="pk"), dict(place="carousel bar", reason="It closed for good in 2024"), dict(place="omodos square", cannot_tell=True),
        dict(place="wonder hall", venue_id="pk"), dict(place="11 long street, paphos", venue_id="pk"), dict(place="11 long street, paphos", venue_id="pk"), dict(place="wonder hall, nicosia"), dict(place="gone hall", reason="Never existed")]), app)
C.out["rows"] = [[r["row"], r["why"][:24]] for r in C.out["rows"]]
print(json.dumps({"list": [[g["place"], len(g["also"]), g["shows"], g["only_an_address"], [o["venue_id"] for o in g["ours"]]] for g in got],
    "answers": [[a["keys"], a.get("venue_id") or a.get("reason") or a.get("cannot_tell")] for a in C.out["listing_places"]], "back": C.out["rows"], "notes": [x["row"] for x in C.out["notes"]]}))`;
same("places listings name: Muse's list and its answers", JSON.parse(execFileSync("python3", ["-I", "-c", py3], { encoding: "utf8" })), {
  list: [["karanti bar", 1, 3, false, []], ["𝓒𝓪𝓻𝓸𝓾𝓼𝓮𝓵 𝓑𝓪𝓻 - 𝖔𝖋𝖋𝖎𝖈𝖎𝖆𝖑", 1, 2, false, []], ["fever club", 0, 1, false, ["pk"]], ["wonder hall", 0, 1, false, []], ["wonder hall, nicosia", 0, 1, false, []],
    ["11 long street, paphos", 0, 3, true, []], ["omodos square", 0, 5, false, []], ["christmas village kalopanayiotis", 0, 1, false, ["kalo"]]],
  answers: [[["karanti bar", "karanti bar, dali, georgiou griva digeni 11"], "CNV-1A2B3C4D"], [["fever club"], "pk"], [["𝓒𝓪𝓻𝓸𝓾𝓼𝓮𝓵 𝓑𝓪𝓻 - 𝖔𝖋𝖋𝖎𝖈𝖎𝖆𝖑", "carousel bar"], "It closed for good in 2024"], [["omodos square"], true], [["gone hall"], "Never existed"]],
  back: [[4, "the listing's pin is 38."], [5, "the listing says Paphos,"], [6, "answered twice in this f"], [7, "give one answer: \"venue_"]], notes: [8] });

/* ----- a place that closes for the winter: never on a night with a show, and open again on the day it says ----- */
const py4 = `
import json, os, sys, tempfile
sys.path.insert(0, ${JSON.stringify(fileURLToPath(new URL("../tools/", import.meta.url)))})
import muse_auto as M
here = tempfile.mkdtemp(); at = lambda n: os.path.join(here, n)
def put(n, x): json.dump(x, open(at(n), "w")); return at(n)
put("venues.json", dict(venues=[dict(venue_id=v, name=v) for v in ("club", "beach", "sports", "weekly", "quiet", "today", "unsure")]))
put("fixtures.json", dict(fixtures=[]))
show = lambda v, d, **k: dict(app_event_id=v + d, venue_id=v, date=d, **k)
put("events.json", dict(events=[show("club", d) for d in ("2026-12-24", "2026-12-31", "2027-01-01", "2027-05-05")] + [show("beach", "2027-03-14"), show("sports", "2026-12-28", fixture_id="f1")]
    + [show("weekly", d) for d in ("2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25")]))
row = lambda v, st="seasonal_closed", c=80, back=None: dict(venue_id=v, status=st, confidence=c, reopens=back, checked="2026-12-24", evidence=["https://x.test"])
f = put("health.json", dict(format="cyprus-nights-health", run_id="health-2026-12-24", run_date="2026-12-24", venues=[row("club", back="2027-04-01"), row("beach"), row("sports", back="2027-03-01"),
    row("weekly"), row("quiet", "temporarily_closed", back="2027-01-05"), row("today", "temporarily_closed", back="2026-12-24"), row("unsure", c=60)]))
p = M.plan(f, put("res.json", dict(usable=True, rows=[])), at("plan.json"), here)
print(json.dumps({i["venue_id"]: [i["from"], i["to"], i["decision"], i["reason"], i["note"]] for i in p["items"]}))`;
same("closed for the winter, but not on a show night", JSON.parse(execFileSync("python3", ["-I", "-c", py4], { encoding: "utf8" })), {
  club: ["2027-01-02", "2027-03-31", "auto", null, "Closed for the season, reopening 1 April 2027"], beach: ["2026-12-24", "2027-03-13", "auto", null, "Closed for the season"],
  sports: ["2026-12-24", "2027-02-28", "auto", null, "Closed for the season, reopening 1 March 2027"],
  weekly: ["2026-12-24", "2027-03-24", "hold", "It has 5 shows listed in that time, the next on 28 December 2026", "Closed for the season (no reopening date yet; check nearer the time)"],
  quiet: ["2026-12-24", "2027-01-04", "auto", null, "Closed for now, reopening 5 January 2027"],
  unsure: ["2026-12-24", "2027-03-24", "hold", "Muse is only 60% sure", "Closed for the season (no reopening date yet; check nearer the time)"] });

console.log(bad ? `${bad} of ${n} quick checks FAILED` : `All ${n} quick checks passed`);
process.exit(bad ? 1 : 0);
