#!/usr/bin/env python3
"""Check a Muse file (daily discovery or weekly health check) before it is imported.

This is the same check the app will run by itself once Muse uploads to GitHub,
so a file that passes here can be imported with no AI involved.

Usage:
  python3 -I tools/muse_check.py <muse_file.json> [app_folder] [--out result.json]

app_folder defaults to muse/app (the files tools/muse_export.py writes).

Three levels of problem:
  FILE    the file can't be used at all (wrong format, broken JSON, a duplicate ID).
          Nothing in it is imported.
  ROW     that one row is left out, with the reason. The rest goes in.
  NOTE    the row goes in, but something looks off and is worth fixing next time.
The rules are written out in docs/discovery/MUSE_BRIEF.md; keep the two in step.
"""
import datetime, difflib, json, math, re, sys, unicodedata, os

VERSION = 1
DISTRICTS = {"Paphos", "Limassol", "Larnaca", "Nicosia", "Famagusta", "Ayia Napa"}
KINDS = {"bar", "taverna", "restaurant", "cafe", "event_venue"}
TAGS = {"cocktails", "craft_beer", "dancing", "dj", "food", "hotel_bar", "karaoke", "live_music",
        "outdoor", "pool_darts", "quiz", "sea_view", "sports", "winery"}
EVENT_TYPES = {"live_music", "dj", "quiz", "karaoke", "comedy", "dancing", "theatre", "games", "market", "other"}
SPORTS = {"football", "darts", "boxing", "mma", "rugby", "motorsport", "basketball", "tennis", "golf",
          "cricket", "snooker", "other"}
SOURCE_KINDS = {"venue_site", "venue_social", "venue_feed", "act_site", "act_social", "listing_site",
                "ticket_site", "poster", "league_site", "other"}
HEALTH_STATUS = {"open", "seasonal_closed", "temporarily_closed", "permanently_closed", "duplicate", "cannot_verify"}
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
DEAL_DAYS = {"sun", "mon", "tue", "wed", "thu", "fri", "sat"}
# The daily script reads these from the official league sites. Muse must not send their fixtures.
COVERED = {"premier league", "scottish premiership", "scottish cup", "scottish league cup",
           "cyprus first division", "cyprus cup", "uefa champions league", "uefa europa league",
           "uefa conference league"}
NEW_ID = {"place": r"^CNV-[0-9A-F]{8}$", "act": r"^CNA-[0-9A-F]{8}$", "event": r"^CNE-[0-9A-F]{8}$",
          "deal": r"^CND-[0-9A-F]{8}$", "fixture": r"^CNF-[0-9A-F]{8}$"}

out = {"file": [], "rows": [], "notes": [], "counts": {}, "resolved": {}}


def file_err(msg): out["file"].append(msg)
def row_err(sec, i, rid, msg): out["rows"].append({"section": sec, "row": i, "id": rid, "why": msg})
def note(sec, i, rid, msg): out["notes"].append({"section": sec, "row": i, "id": rid, "note": msg})


def bare(s):
    """Without accents: Páfos -> Pafos."""
    return "".join(c for c in unicodedata.normalize("NFKD", str(s or "")) if not unicodedata.combining(c))


def norm(s):
    """Letters and numbers only, without accents. Greek letters stay: dropping them made every Greek-only name look the same."""
    return re.sub(r"[\W_]+", " ", bare(s).casefold()).strip()


def core(s):
    """A name without the words that don't tell places or acts apart. A name of nothing but such words ("The Club") stays whole."""
    words = [w for w in norm(s).split() if w not in {"the", "bar", "pub", "dj", "band", "live", "and", "cafe",
                                                     "restaurant", "taverna", "tavern", "lounge", "club"}]
    return " ".join(words) or norm(s)


# Visitors read names, titles and descriptions word for word, so notes to the team don't belong in them.
JUNK = re.compile(r"\\n|\bmuse\b.{0,20}\b(list|check|discover)|\b(needs?|to be) (checking|checked|verif\w+)\b|\b(unverified|not verified|"
                  r"not confirmed|could not (be )?(confirm\w*|verif\w*)|couldn.t (confirm|verify)|per (its|their|the) (facebook|instagram|website|google))\b", re.I)


def night(date, start):
    """The night a show belongs to. The app counts a start before 6am as part of the evening before (_show_start in the database),
    and the brief asks for that evening's date. On 1 January only New Year's Eve can be meant, whatever date was sent."""
    if start and start < "06:00" and date[5:] == "01-01": return f"{int(date[:4]) - 1}-12-31"
    return date


def same_name(a, b):
    """"the same name" (also with other spaces or dots), "nearly the same name" (a letter or two different), or None."""
    x, y = core(a), core(b)
    if x.replace(" ", "") == y.replace(" ", ""): return "the same name"
    x, y = x.replace(" ", ""), y.replace(" ", "")
    if min(len(x), len(y)) >= 5 and difflib.SequenceMatcher(None, x, y).ratio() >= .85: return "nearly the same name"
    return None


def begins(a, b):
    """One name is the start of the other: "Maze" and "Maze Venue"."""
    x, y = core(a), core(b)
    return min(len(x), len(y)) >= 4 and ((x + " ").startswith(y + " ") or (y + " ").startswith(x + " "))


# A street address sent as a place's name: "11 Giannou Kranidioti Street, 4534 Limassol", "Coral Bay strip, Peyia, Cyprus".
# "Avenue 51" and "36 Bay Street" are real names, so a street and a number alone aren't enough.
ADDRESS = re.compile(r",\s*(cy-?)?\d{4}\b|,\s*cyprus$|"
                     r"\b(street|str|avenue|ave|road)\b[^,]*\d[^,]*,|\d[^,]*\b(street|str|avenue|ave|road)\b[^,]*,", re.I)


def contacts(v):
    """A place's phone number and its own web addresses, written one way so two places can be compared."""
    got = set()
    d = re.sub(r"^(00)?357", "", re.sub(r"\D", "", str(v.get("phone") or "")))
    if len(d) >= 8: got.add("phone:" + d[-8:])
    links = v.get("links") or {}
    for u in (list(links.values()) if isinstance(links, dict) else list(links)) + [v.get("website")]:
        u, _, q = re.sub(r"^https?://((www|m|web|el-gr|en-gb)\.)?", "", str(u or "").strip().lower()).split("#")[0].partition("?")
        n = re.search(r"(?:^|&)id=(\d+)", q)   # facebook.com/profile.php?id=...: the number is the page
        if "." in u and (n or not u.startswith("facebook.com/profile.php")): got.add(u.rstrip("/") + ("?" + n.group(1) if n else ""))
    return got


def look_alikes(r, venues):
    """Is this new place on the map already? Every place it could be, likeliest first: [(sure, venue, why)].
    Sure = the same name within 60 m, and then it's the only one. Anything else is a question for Muse, answered with the right venue_id or with not_same_as.
    All of them at once: named one at a time, a hotel hall that shares its phone number with two restaurants came back twice."""
    not_it = r.get("not_same_as") or []
    not_it = {not_it} if isinstance(not_it, str) else set(not_it)
    mine = contacts(r); got = []
    for v in venues:
        if v["venue_id"] in not_it: continue
        nm = same_name(v["name"], r["name"])
        if v.get("lat") is None:   # on the map's lists without a pin: only the name and the district can tell
            if not nm and begins(v["name"], r["name"]): nm = "nearly the same name"
            if nm and v.get("district") == r["district"]: found = (3 if nm.startswith("the") else 5, 0, v, f"{nm}, and the app has no pin for it yet")
            else: continue
        else:
            d = km(r["lat"], r["lng"], v["lat"], v["lng"]) * 1000
            if d <= 60 and core(v["name"]) == core(r["name"]): return [(True, v, f"{int(d)} m away")]
            if d <= 150 and nm: found = (1, d, v, f"{nm}, {int(d)} m away")
            elif d <= 60 and (norm(v["name"])[:6] == norm(r["name"])[:6] or begins(v["name"], r["name"])): found = (2, d, v, f"a name that starts the same, {int(d)} m away")
            elif d <= 300 and mine & contacts(v):
                found = (4, d, v, f"the same {'phone number' if any(x.startswith('phone:') for x in mine & contacts(v)) else 'web page'}, {int(d)} m away")
            elif nm == "the same name" and v.get("district") == r["district"]: found = (6, d, v, f"{nm} in the same district, {d / 1000:.1f} km away")
            else: continue
        got.append(found)
    return [(False, v, why) for _, _, v, why in sorted(got, key=lambda x: x[:2])]


def readable(sec, i, rid, r, *fields):
    for k in fields:
        m = JUNK.search(str(r.get(k) or ""))
        if m: note(sec, i, rid, f"{k}: visitors read this word for word, so leave out notes to us (\"{m.group(0)}\"), and use real line breaks instead of \\n")


def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))


def is_date(x):
    try:
        datetime.date.fromisoformat(x); return bool(re.match(r"^\d{4}-\d{2}-\d{2}$", x))
    except Exception:
        return False


def is_time(x): return isinstance(x, str) and bool(re.match(r"^([01]\d|2[0-3]):[0-5]\d$", x))
def is_url(x): return isinstance(x, str) and bool(re.match(r"^https?://[^\s/]+\.[^\s]+$", x))
def mins(t): return int(t[:2]) * 60 + int(t[3:])


def day_ok(x):
    """One day of opening hours: "18:00-02:00", "12:00-15:00, 18:00-23:00", "Closed" or "24 hours"."""
    if x in ("Closed", "24 hours"): return True
    if not isinstance(x, str): return False
    spans = [p.strip() for p in x.split(",")]
    if not 1 <= len(spans) <= 3: return False
    last = -1
    for p in spans:
        m = re.match(r"^(\d\d:\d\d)-(\d\d:\d\d)$", p)
        if not m or not is_time(m.group(1)) or not is_time(m.group(2)): return False
        a, b = mins(m.group(1)), mins(m.group(2))
        if b <= a: b += 1440   # closes after midnight
        if a <= last: return False
        last = b
    return True


def hours_ok(h):
    return isinstance(h, dict) and set(h) == set(DAYS) and all(day_ok(h[d]) for d in DAYS)


def in_cyprus(lat, lng):
    return isinstance(lat, (int, float)) and isinstance(lng, (int, float)) and 34.4 <= lat <= 35.75 and 32.2 <= lng <= 34.65


def load_app(folder):
    app = {}
    for n in ("venues", "events", "deals", "fixtures", "acts"):
        p = os.path.join(folder, n + ".json")
        try:
            with open(p, encoding="utf-8") as fh:
                d = json.load(fh)
            app[n] = d[n]; app[n + "_made"] = d.get("made")
        except Exception as e:
            file_err(f"Can't read the app's {n}.json in {folder} ({e}). Run tools/muse_export.py first.")
            app[n] = []
    try:   # only a file with answers about missing places needs it
        with open(os.path.join(folder, "missing_places.json"), encoding="utf-8") as fh: app["missing_places"] = json.load(fh)["missing_places"]
    except Exception: app["missing_places"] = []
    return app


def area_of(town):
    """A listing's town or an app district as one word. Ayia Napa, Protaras and Paralimni are in Famagusta district."""
    t = norm(town)
    for k, words in {"paphos": "paphos pafos", "limassol": "limassol lemesos", "larnaca": "larnaca larnaka", "nicosia": "nicosia lefkosia",
                     "famagusta": "famagusta ammochostos napa protaras paralimni"}.items():
        if any(w in t.split() for w in words.split()): return k
    return None


def need(sec, i, rid, r, field, test, why):
    if not test(r.get(field)):
        row_err(sec, i, rid, f"{field}: {why}"); return False
    return True


def check_ids(sec, rows, kind):
    """IDs must be unique in a section. A repeated ID makes the whole file unusable,
    because the importer couldn't tell which row is the real one."""
    seen = {}
    for i, r in enumerate(rows):
        rid = r.get("id")
        if rid in seen and rid:
            file_err(f"{sec}: the ID {rid} is used twice (rows {seen[rid]} and {i}). Every row needs its own ID.")
        seen[rid] = i


# ---------------------------------------------------------------- daily
def check_daily(f, app):
    V = {v["venue_id"]: v for v in app["venues"]}
    for v in app["venues"]:
        if v.get("muse_id"): V.setdefault(v["muse_id"], v)
    A = {a["act_id"] for a in app["acts"]} | {a["muse_id"] for a in app["acts"] if a.get("muse_id")}
    FX = {x["fixture_id"]: x for x in app["fixtures"]}
    EV = {e["app_event_id"]: e for e in app["events"]}
    for e in app["events"]:
        if e.get("muse_id"): EV.setdefault(e["muse_id"], e)
    DL = {d["app_deal_id"]: d for d in app["deals"]}
    today = f.get("run_date", "")

    # New places first, so events can point at them
    places = f.get("new_places", []); check_ids("new_places", places, "place")
    newV = {}
    for i, r in enumerate(places):
        rid = r.get("id"); sec = "new_places"
        ok = need(sec, i, rid, r, "id", lambda x: isinstance(x, str) and re.match(NEW_ID["place"], x), "must be CNV- plus 8 capital hex characters, e.g. CNV-4EF9DB3F")
        ok &= need(sec, i, rid, r, "name", lambda x: isinstance(x, str) and 2 <= len(x.strip()) <= 80, "2 to 80 characters")
        if ok and ADDRESS.search(bare(r["name"])):
            row_err(sec, i, rid, "name: that's a street address. Find out what the place is called (it may be on the map already) and send its name"); ok = False
        ok &= need(sec, i, rid, r, "kind", lambda x: x in KINDS, f"one of {sorted(KINDS)}")
        ok &= need(sec, i, rid, r, "district", lambda x: x in DISTRICTS, f"one of {sorted(DISTRICTS)}")
        ok &= need(sec, i, rid, r, "lat", lambda x: in_cyprus(x, r.get("lng")), "lat and lng must be a real pin in Cyprus (decimal degrees)")
        ok &= need(sec, i, rid, r, "confidence", lambda x: isinstance(x, int) and 75 <= x <= 100, "a whole number 75-100 (don't send places below 75)")
        ok &= need(sec, i, rid, r, "sources", lambda x: isinstance(x, list) and x and all(is_url(u) for u in x), "at least one https:// link")
        ok &= need(sec, i, rid, r, "checked", is_date, "YYYY-MM-DD")
        if r.get("hours") is not None and not hours_ok(r["hours"]):
            row_err(sec, i, rid, "hours: all 7 days mon-sun, each like 18:00-02:00, '12:00-15:00, 18:00-23:00', Closed or 24 hours"); ok = False
        if any(t not in TAGS for t in r.get("tags", [])):
            row_err(sec, i, rid, f"tags: only these words: {sorted(TAGS)}"); ok = False
        for k, u in (r.get("links") or {}).items():
            if k not in ("website", "facebook", "instagram", "x", "calendar_feed") or not is_url(u):
                row_err(sec, i, rid, f"links.{k}: unknown link name or not an https:// link"); ok = False
        if rid in V:
            row_err(sec, i, rid, f"this ID is already on the map as '{V[rid]['name']}'. Use venue_id, don't add it again"); ok = False
        readable(sec, i, rid, r, "name", "area", "description")
        if ok:
            hits = look_alikes(r, app["venues"])
            if hits:
                sure, v, why = hits[0]; ok = False
                if sure:
                    # Certain: same name, same spot. Rows that point at this new place go to the existing one.
                    out["resolved"][rid] = v["venue_id"]
                    note(sec, i, rid, f"already on the map as '{v['name']}' ({v['venue_id']}), {why}: not added again, and rows using {rid} go to {v['venue_id']}. Use that venue_id next time")
                else:
                    told = r.get("not_same_as") or []; told = [told] if isinstance(told, str) else list(told)
                    every = json.dumps(told + [x["venue_id"] for _, x, _ in hits], ensure_ascii=False)
                    row_err(sec, i, rid, "probably on the map already: " + "; ".join(f"'{x['name']}' ({x['venue_id']}) has {y}" for _, x, y in hits[:6])
                                         + (f"; and {len(hits) - 6} more" if len(hits) > 6 else "") + f". If it's {'one of these' if len(hits) > 1 else 'this one'}, use that venue_id. If it really is another place "
                                         f"(another branch, or another business in the same building), send it with \"not_same_as\": {every} (the whole list, as it stands here) and say in description what it is")
        if ok:
            for j, o in list(newV.items()):
                if km(r["lat"], r["lng"], o["lat"], o["lng"]) * 1000 <= 150 and core(o["name"]) == core(r["name"]):
                    row_err(sec, i, rid, f"same place as {j} earlier in this file"); ok = False
        if ok: newV[rid] = r

    acts = f.get("new_acts", []); check_ids("new_acts", acts, "act")
    newA = set()
    appA = {core(a["name"]): a for a in app["acts"]}
    for i, r in enumerate(acts):
        rid = r.get("id"); sec = "new_acts"
        ok = need(sec, i, rid, r, "id", lambda x: isinstance(x, str) and re.match(NEW_ID["act"], x), "must be CNA- plus 8 capital hex characters")
        ok &= need(sec, i, rid, r, "name", lambda x: isinstance(x, str) and 2 <= len(x.strip()) <= 80, "2 to 80 characters")
        ok &= need(sec, i, rid, r, "sources", lambda x: isinstance(x, list) and x and all(is_url(u) for u in x), "at least one https:// link")
        a = None if r.get("not_same_as") or not ok else appA.get(core(r["name"])) or next((x for x in app["acts"] if same_name(x["name"], r["name"])), None)
        if a:
            row_err(sec, i, rid, f"an act called '{a['name']}' ({a['act_id']}) is already in the app. Use that ID, or if they're different performers add not_same_as: \"{a['act_id']}\" and a note saying how")
            ok = False
        readable(sec, i, rid, r, "name", "type", "description")
        if ok: newA.add(rid)

    fixtures = f.get("fixtures", []); check_ids("fixtures", fixtures, "fixture")
    newF = {}
    for i, r in enumerate(fixtures):
        rid = r.get("id"); sec = "fixtures"
        ok = need(sec, i, rid, r, "id", lambda x: isinstance(x, str) and re.match(NEW_ID["fixture"], x), "must be CNF- plus 8 capital hex characters")
        ok &= need(sec, i, rid, r, "sport", lambda x: x in SPORTS, f"one of {sorted(SPORTS)}")
        ok &= need(sec, i, rid, r, "competition", lambda x: isinstance(x, str) and len(x) >= 2, "the competition's name")
        ok &= need(sec, i, rid, r, "date", is_date, "YYYY-MM-DD")
        ok &= need(sec, i, rid, r, "status", lambda x: x in ("scheduled", "postponed", "cancelled"), "scheduled, postponed or cancelled")
        ok &= need(sec, i, rid, r, "source_url", is_url, "the official organiser's page")
        if r.get("start") is not None and not is_time(r["start"]):
            row_err(sec, i, rid, "start: HH:MM Cyprus time, or null when not announced"); ok = False
        if not (r.get("home") and r.get("away")) and not r.get("title"):
            row_err(sec, i, rid, "give home and away (team sports) or a title (darts sessions, fights, races)"); ok = False
        if norm(r.get("competition")) in COVERED:
            row_err(sec, i, rid, f"{r.get('competition')} fixtures come from the league's own site already; don't send them"); ok = False
        if ok:
            key = (norm(r["competition"]), norm(r.get("home")), norm(r.get("away")), r["date"]) if r.get("home") else (norm(r["competition"]), norm(r.get("title")), r["date"])
            for x in app["fixtures"]:
                xk = (norm(x["competition"]), norm(x.get("home")), norm(x.get("away")), x["kickoff_utc"][:10]) if x.get("home") else (norm(x["competition"]), norm(x.get("title")), x["kickoff_utc"][:10])
                if xk == key:
                    note(sec, i, rid, f"the app already has this fixture ({x['fixture_id']}). It will be linked, not added. Point showings at fixture_id {x['fixture_id']} next time")
            if key in {k for k in newF.values()}:
                row_err(sec, i, rid, "the same fixture is in this file twice"); ok = False
        if ok: newF[rid] = key

    def venue_ok(sec, i, rid, vid):
        if vid in V or vid in newV or vid in out["resolved"]: return True
        row_err(sec, i, rid, f"venue_id '{vid}' isn't on the map or in new_places. Add the place to new_places first, or leave the row out")
        return False

    # Shows
    events = f.get("events", []); check_ids("events", events, "event")
    taken = []   # (venue, date, start minutes, title, acts)
    for e in app["events"]:
        st = None   # the app keeps times as text ("8:30pm", "from 21:00 · monthly"); read the first time in it
        tx = (e.get("time") or "").lower()
        m = re.search(r"\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b", tx) or re.search(r"\b(\d{1,2}):(\d\d)()\b", tx)
        if m:
            h = int(m.group(1)) % 12 if m.group(3) else int(m.group(1)); h += 12 if m.group(3) == "pm" else 0
            st = h * 60 + int(m.group(2) or 0)
        taken.append((e["venue_id"], e["date"], st, norm(e["title"]), set(e.get("act_ids") or []), "app event " + e["app_event_id"]))
    for i, r in enumerate(events):
        rid = r.get("id"); sec = "events"; act = r.get("action")
        if act not in ("add", "change", "cancel"):
            row_err(sec, i, rid, "action: add, change or cancel"); continue
        if act in ("change", "cancel"):
            ref = r.get("app_event_id") or rid
            if ref not in EV:
                row_err(sec, i, rid, "change/cancel needs app_event_id (or your Muse ID) of a show the app has, from events.json"); continue
            if act == "cancel":
                need(sec, i, rid, r, "source_url", is_url, "the page that says it's cancelled"); continue
        ok = True
        if act == "add":
            ok &= need(sec, i, rid, r, "id", lambda x: isinstance(x, str) and re.match(NEW_ID["event"], x), "must be CNE- plus 8 capital hex characters")
        ok &= need(sec, i, rid, r, "venue_id", lambda x: isinstance(x, str), "required") and venue_ok(sec, i, rid, r["venue_id"])
        ok &= need(sec, i, rid, r, "date", lambda x: is_date(x) and x >= today, "YYYY-MM-DD, today or later")
        ok &= need(sec, i, rid, r, "start", is_time, "HH:MM, 24-hour Cyprus time")
        ok &= need(sec, i, rid, r, "title", lambda x: isinstance(x, str) and 3 <= len(x.strip()) <= 120, "3 to 120 characters")
        ok &= need(sec, i, rid, r, "type", lambda x: x in EVENT_TYPES, f"one of {sorted(EVENT_TYPES)}")
        ok &= need(sec, i, rid, r, "source_url", is_url, "the page where you saw it")
        ok &= need(sec, i, rid, r, "source_kind", lambda x: x in SOURCE_KINDS, f"one of {sorted(SOURCE_KINDS)}")
        ok &= need(sec, i, rid, r, "checked", is_date, "YYYY-MM-DD")
        if r.get("end") is not None and not is_time(r["end"]): row_err(sec, i, rid, "end: HH:MM or null"); ok = False
        if r.get("ticket_url") is not None and not is_url(r["ticket_url"]): row_err(sec, i, rid, "ticket_url: https:// link or null"); ok = False
        for a in r.get("act_ids") or []:
            if a not in A and a not in newA:
                row_err(sec, i, rid, f"act '{a}' isn't in acts.json or new_acts"); ok = False
        if re.search(r"\bvs\.?\b|\bv\b", r.get("title") or "", re.I) and r.get("type") == "other":
            note(sec, i, rid, "looks like a match: sports showings go in the showings list, not events")
        readable(sec, i, rid, r, "title")
        if not ok: continue
        if r["start"] < "06:00" and r["date"][5:] != "12-31":
            nx = datetime.date.fromisoformat(r["date"]) + datetime.timedelta(days=1)
            note(sec, i, rid, f"starts at {r['start']}, after midnight. " + (
                "New Year's Eve parties belong to 31 December, so it goes in on that night. Send that date next time" if r["date"][5:] == "01-01" else
                f"The app counts that as the night of {r['date']}, so it says it starts on {nx}. If that's a day late, send it as a change with the date of the evening before"))
        if act == "add" and not r.get("act_ids"):
            who = next((x for x in app["acts"] if len(norm(x["name"]).replace(" ", "")) >= 5 and f" {norm(x['name'])} " in f" {norm(r['title'])} "), None)
            if who:
                note(sec, i, rid, f"the title names the act '{who['name']}' ({who['act_id']}) but act_ids is empty, so the show isn't on the act's page. "
                                  "If it's them, send it as a change with act_ids")
        st = mins(r["start"]); t = norm(r["title"]); acts_ = set(r.get("act_ids") or []); on = night(r["date"], r["start"])
        for (v, d, s, tt, aa, label) in taken:
            if v != r["venue_id"] or d != on: continue
            if act == "change" and label.endswith(r.get("app_event_id") or "\0"): continue
            near = s is not None and abs(s - st) <= 15
            far = s is not None and abs(s - st) > 45
            if far: continue
            if tt == t or (near and acts_ & aa) or (near and (t in tt or tt in t)):
                if act == "add" and label.startswith("row"):
                    row_err(sec, i, rid, f"the same show is in this file twice (events {label}, '{tt}'). Send it once")
                    ok = False; break
                if act == "add":
                    row_err(sec, i, rid, f"duplicate of {label} ('{tt}'). Send it as action change with that ID if something changed, otherwise leave it out")
                    ok = False; break
            elif near and acts_ & aa:
                pass
        if ok: taken.append((r["venue_id"], on, st, t, acts_, "row " + str(i)))
        if r.get("price") not in (None, "Free") and not re.search(r"\d", str(r.get("price"))):
            note(sec, i, rid, "price: an amount like €10 or €5-10, Free, or null when unknown")

    # Sports showings
    showings = f.get("showings", []); check_ids("showings", showings, "event")
    pairs = {(e["venue_id"], e["fixture_id"]) for e in app["events"] if e.get("fixture_id")}
    infile = set()
    for i, r in enumerate(showings):
        rid = r.get("id"); sec = "showings"; act = r.get("action")
        if act not in ("add", "cancel"):
            row_err(sec, i, rid, "action: add or cancel"); continue
        ok = need(sec, i, rid, r, "id", lambda x: isinstance(x, str) and re.match(NEW_ID["event"], x), "must be CNE- plus 8 capital hex characters")
        ok &= need(sec, i, rid, r, "venue_id", lambda x: isinstance(x, str), "required") and venue_ok(sec, i, rid, r["venue_id"])
        fx = r.get("fixture_id")
        if fx not in FX and fx not in newF:
            row_err(sec, i, rid, "fixture_id must be one from fixtures.json or from this file's fixtures list"); ok = False
        ok &= need(sec, i, rid, r, "source_url", is_url, "the bar's post or page saying it's showing the match")
        ok &= need(sec, i, rid, r, "source_kind", lambda x: x in SOURCE_KINDS, f"one of {sorted(SOURCE_KINDS)}")
        ok &= need(sec, i, rid, r, "checked", is_date, "YYYY-MM-DD")
        if ok and act == "add":
            if (r["venue_id"], fx) in infile:
                row_err(sec, i, rid, "this bar and match are in this file twice. Send it once"); ok = False
            elif (r["venue_id"], fx) in pairs:
                row_err(sec, i, rid, "this bar is already showing this match in the app"); ok = False
            else:
                infile.add((r["venue_id"], fx))

    rules = f.get("showing_rules", [])
    for i, r in enumerate(rules):
        rid = r.get("venue_id"); sec = "showing_rules"
        ok = need(sec, i, rid, r, "venue_id", lambda x: isinstance(x, str), "required") and venue_ok(sec, i, rid, r["venue_id"])
        comps = {x["competition"] for x in app["fixtures"]} | {x.get("competition") for x in fixtures}
        need(sec, i, rid, r, "competition", lambda x: x in comps or x == "*",
             "exactly a competition name from fixtures.json (e.g. Premier League), or \"*\" for every match the app lists")
        need(sec, i, rid, r, "source_url", is_url, "the bar's own page or post saying so")
        need(sec, i, rid, r, "source_kind", lambda x: x in ("venue_site", "venue_social"), "venue_site or venue_social: only the bar itself can say what it always shows")
        need(sec, i, rid, r, "checked", is_date, "YYYY-MM-DD")
        if "active" in r and r["active"] is not False:
            row_err(sec, i, rid, "active: leave it out, or false to stop a rule the bar no longer follows")
        if ok and V.get(r["venue_id"], {}).get("owner_managed"):
            row_err(sec, i, rid, "this bar's owner manages it in the app, so they choose what they always show. Leave it out")

    # Deals
    deals = f.get("deals", []); check_ids("deals", deals, "deal")
    have = {(d["venue_id"], d.get("source_url"), norm(d["title"])): d["app_deal_id"] for d in app["deals"]}
    for i, r in enumerate(deals):
        rid = r.get("id"); sec = "deals"; act = r.get("action")
        if act not in ("add", "change", "end"):
            row_err(sec, i, rid, "action: add, change or end"); continue
        if act in ("change", "end") and r.get("app_deal_id") not in DL:
            row_err(sec, i, rid, "change/end needs app_deal_id from deals.json"); continue
        if act == "end":
            need(sec, i, rid, r, "source_url", is_url, "where you saw that it ended (or the page where it no longer appears)"); continue
        if act == "change" and DL[r["app_deal_id"]].get("posted_by") == "owner":
            row_err(sec, i, rid, "the bar's owner posted this deal in the app; Muse doesn't change owner deals"); continue
        ok = True
        if act == "add":
            ok &= need(sec, i, rid, r, "id", lambda x: isinstance(x, str) and re.match(NEW_ID["deal"], x), "must be CND- plus 8 capital hex characters")
        ok &= need(sec, i, rid, r, "venue_id", lambda x: isinstance(x, str), "required") and venue_ok(sec, i, rid, r["venue_id"])
        ok &= need(sec, i, rid, r, "title", lambda x: isinstance(x, str) and 3 <= len(x.strip()) <= 80, "3 to 80 characters")
        ok &= need(sec, i, rid, r, "days", lambda x: x == "daily" or (isinstance(x, list) and x and set(x) <= DEAL_DAYS), "\"daily\" or a list like [\"fri\",\"sat\"]")
        ok &= need(sec, i, rid, r, "source_url", is_url, "the bar's own page or post")
        ok &= need(sec, i, rid, r, "source_kind", lambda x: x in ("venue_site", "venue_social"), "venue_site or venue_social: deals must come from the bar itself")
        ok &= need(sec, i, rid, r, "checked", is_date, "YYYY-MM-DD")
        if (r.get("from") is None) != (r.get("until") is None) or (r.get("from") is not None and not (is_time(r["from"]) and is_time(r["until"]))):
            row_err(sec, i, rid, "from/until: both HH:MM, or both null for all day"); ok = False
        readable(sec, i, rid, r, "title", "details")
        if r.get("details") is not None and len(str(r["details"])) > 300:
            row_err(sec, i, rid, "details: 300 characters at most"); ok = False
        if ok and act == "add":
            k = (r["venue_id"], r["source_url"], norm(r["title"]))
            if k in have:
                row_err(sec, i, rid, f"the app already has this deal ({have[k]}). Send action change with that app_deal_id instead"); ok = False
            else:
                have[k] = rid

    # What Muse found out about the places in missing_places.json
    asked = {k: m for m in app.get("missing_places") or [] for k in [m["place"], *(m.get("also") or [])]}
    told = {}
    for i, r in enumerate(f.get("listing_places", [])):
        sec = "listing_places"; pl = " ".join(str(r.get("place") or "").split()).lower()
        if not 2 <= len(pl) <= 200:
            row_err(sec, i, r.get("place"), "place: copy it from missing_places.json"); continue
        m = asked.get(pl); keys = [m["place"], *(m.get("also") or [])] if m else [pl]
        if keys[0] in told:
            row_err(sec, i, pl, f"answered twice in this file (row {told[keys[0]]} too). One answer for each place"); continue
        told[keys[0]] = i
        vid, why, dunno = r.get("venue_id"), str(r.get("reason") or "").strip(), r.get("cannot_tell") is True
        if vid and not (isinstance(vid, str) and venue_ok(sec, i, pl, vid)): continue
        if not vid and not dunno and not 5 <= len(why) <= 200:
            row_err(sec, i, pl, 'give one answer: "venue_id" (it is this place), "reason" (why it doesn\'t belong in the app, 5 to 200 characters) or "cannot_tell": true'); continue
        if not m: note(sec, i, pl, "isn't on today's list of missing places (it may have an answer already, or its shows are over). The app uses your answer if it still can")
        v = V.get(vid) or newV.get(vid) or V.get(out["resolved"].get(vid)) if vid else None
        if m and v and r.get("pin_wrong") is not True:
            d = km(m["lat"], m["lng"], v["lat"], v["lng"]) if m.get("lat") is not None and v.get("lat") is not None else None
            a, b = area_of(m.get("town")) or area_of(m.get("name")), area_of(v.get("district"))
            if (d is not None and d > 1.5) or (d is None and a and b and a != b):
                row_err(sec, i, pl, (f"the listing's pin is {d:.1f} km from" if d is not None else f"the listing says {a.title()}, which isn't the district of")
                        + f" '{v['name']}'. If it's another place, send the right one; if the listing itself is wrong, send this row again with \"pin_wrong\": true"); continue
        out.setdefault("listing_places", []).append({"keys": keys, "venue_id": out["resolved"].get(vid, vid)} if vid else
                                                    {"keys": keys, "cannot_tell": True, **({"reason": why[:200]} if why else {})} if dunno else {"keys": keys, "reason": why})

    out["counts"] = {k: len(f.get(k, [])) for k in ("new_places", "new_acts", "fixtures", "events", "showings", "showing_rules", "deals", "listing_places")}


def fix_muse_ids(f, app):
    """Muse sometimes writes its own CNV- ID for a place the app already has. Swap it for the app's venue_id
    (the importer does the same from out["id_fixes"]) and say so, instead of dropping the row."""
    V = {v["venue_id"] for v in app["venues"]}
    M = {v["muse_id"]: v["venue_id"] for v in app["venues"] if v.get("muse_id")}
    newV = {r.get("id") for r in f.get("new_places", [])}
    fixes = {}
    for sec in ("events", "showings", "showing_rules", "deals", "listing_places", "venues"):
        for r in f.get(sec, []):
            vid = r.get("venue_id")
            if isinstance(vid, str) and vid not in V and vid not in newV and vid in M:
                fixes[vid] = M[vid]; r["venue_id"] = M[vid]
    if fixes:
        out["id_fixes"] = fixes
        out["notes"].append({"section": "file", "note": f"{len(fixes)} places were given by your own CNV- ID instead of the app's venue_id; matched them this time: "
                             + ", ".join(f"{k} = {v}" for k, v in fixes.items()) + ". Use the venue_id from venues.json"})


# ---------------------------------------------------------------- health
def check_health(f, app):
    V = {v["venue_id"]: v for v in app["venues"]}
    rows = f.get("venues", [])
    seen = {}
    for i, r in enumerate(rows):
        vid = r.get("venue_id")
        if vid in seen:
            file_err(f"venues: {vid} is in the file twice (rows {seen[vid]} and {i}). One row per venue.")
        seen[vid] = i
    if f.get("coverage") == "full":
        # Show-only places (theatres, squares, villages) don't need a weekly check, so "full" means every other place.
        # ...and places we already know are shut until a date more than 14 days after the run (venues.json "closed").
        soon = (datetime.date.fromisoformat(f["run_date"]) + datetime.timedelta(days=14)).isoformat() if is_date(f.get("run_date", "")) else "9999"
        missing = [k for k, v in V.items() if k not in seen and v.get("kind") != "event_venue"
                   and not ((v.get("closed") or {}).get("until", "") > soon)]
        if missing:
            file_err(f"coverage is 'full' but {len(missing)} venues from venues.json are missing (e.g. {', '.join(missing[:5])}). Send every venue, or say coverage: part")
    used = {}  # evidence link -> venues it was given for
    for i, r in enumerate(rows):
        vid = r.get("venue_id"); sec = "venues"
        if vid not in V:
            row_err(sec, i, vid, "venue_id isn't in venues.json (new places go in the daily file's new_places)"); continue
        v = V[vid]
        ok = need(sec, i, vid, r, "checked", is_date, "YYYY-MM-DD")
        ok &= need(sec, i, vid, r, "status", lambda x: x in HEALTH_STATUS, f"one of {sorted(HEALTH_STATUS)}")
        ok &= need(sec, i, vid, r, "confidence", lambda x: isinstance(x, int) and 0 <= x <= 100, "a whole number 0-100: how sure you are the status is right")
        if not ok: continue
        st = r["status"]
        ev = r.get("evidence") or []
        if not all(is_url(u) for u in ev):
            row_err(sec, i, vid, "evidence: a list of https:// links"); continue
        if st != "cannot_verify" and not ev:
            row_err(sec, i, vid, "evidence: at least one link that shows the status (a recent post, the bar's site, a closure notice)"); continue
        if st == "duplicate" and r.get("duplicate_of") not in V:
            row_err(sec, i, vid, "duplicate_of must be the venue_id of the listing it duplicates"); continue
        if st in ("seasonal_closed", "temporarily_closed") and r.get("reopens") is not None and not is_date(r["reopens"]):
            row_err(sec, i, vid, "reopens: YYYY-MM-DD or null"); continue
        ch = r.get("changes") or {}
        if ch and v.get("owner_managed"):
            note(sec, i, vid, "owner-managed listing: changes go to the owner and admin as suggestions, they aren't applied")
        for k, c in ch.items():
            if not isinstance(c, dict) or "value" not in c:
                row_err(sec, i, vid, f"changes.{k}: must be {{\"value\": ..., \"source_url\": ...}}"); continue
            if k in ("name", "kind", "hours", "location", "phone", "website") and not is_url(c.get("source_url")):
                row_err(sec, i, vid, f"changes.{k}: source_url is required"); continue
            val = c["value"]
            if k == "name" and not (isinstance(val, str) and 2 <= len(val) <= 80): row_err(sec, i, vid, "changes.name: 2 to 80 characters")
            elif k == "kind" and val not in KINDS: row_err(sec, i, vid, f"changes.kind: one of {sorted(KINDS)}")
            elif k == "hours":
                if not hours_ok(val): row_err(sec, i, vid, "changes.hours: all 7 days mon-sun, each like 18:00-02:00, '12:00-15:00, 18:00-23:00', Closed or 24 hours")
                elif v.get("hours") == val: note(sec, i, vid, "changes.hours is the same as the app already has; leave it out")
            elif k == "location":
                if not (isinstance(val, dict) and in_cyprus(val.get("lat"), val.get("lng"))): row_err(sec, i, vid, "changes.location: {lat, lng} in Cyprus")
                elif v.get("lat") is not None and km(val["lat"], val["lng"], v["lat"], v["lng"]) * 1000 < 30:
                    note(sec, i, vid, "changes.location is less than 30 m from the app's pin; leave it out")
            elif k == "phone" and val is not None and not re.match(r"^\+?[0-9 ]{8,16}$", str(val)): row_err(sec, i, vid, "changes.phone: digits with optional +, or null to remove")
            elif k in ("website", "calendar_feed") and val is not None and not is_url(val): row_err(sec, i, vid, f"changes.{k}: https:// link or null to remove")
            elif k in ("add_links", "remove_links") and not (isinstance(val, list) and all(is_url(u) for u in val)): row_err(sec, i, vid, f"changes.{k}: list of https:// links")
            elif k in ("add_tags", "remove_tags") and not (isinstance(val, list) and set(val) <= TAGS): row_err(sec, i, vid, f"changes.{k}: only these words: {sorted(TAGS)}")
            elif k not in ("name", "kind", "hours", "location", "phone", "website", "calendar_feed", "add_links", "remove_links", "add_tags", "remove_tags"):
                row_err(sec, i, vid, f"changes.{k}: not a field the app knows")
        if v.get("kind") == "event_venue" and st == "open" and not ch:
            if re.search(r"\b(bar|pub|tavern|taverna|restaurant|grill|caf[eé]|lounge|bistro|kitchen|tapas|brewery|diner|pizzeria)\b", v.get("name", ""), re.I):
                note(sec, i, vid, f"'{v.get('name')}' is listed in the app as a show-only place but its name says it's a bar or restaurant. Send a kind change (and its hours) instead of a plain row")
            else:
                note(sec, i, vid, "show-only place (event_venue) with nothing changed: no need to send it; spend the time on bars, tavernas, restaurants and cafés")
        for u in ev:
            if re.search(r"/guides?/|/blog/|/best-|top-\d+|ultimate-", u):
                note(sec, i, vid, f"evidence {u} looks like a general guide or blog. It doesn't show the place is open now; use the place's own page or a dated post")
            elif re.search(r"[?&]shelf=|/events?(/(january|february|march|april|may|june|july|august|september|october|november|december|today|this-week))?/?(\?[^/]*)?$", u, re.I):
                note(sec, i, vid, f"evidence {u} is a whole listing page, not this place's own event or page. Link the event itself (or the place's page), so a person can check it")
            elif re.search(r"community\.|/forum|/t/[\w-]+/\d+", u) and st == "open" and r["confidence"] >= 80:
                note(sec, i, vid, f"evidence {u} is a forum or community post, which is someone else's post: that's 70–79 at most (section 5), not {r['confidence']}")
            used.setdefault(u, []).append(vid)
        if st == "open" and r["confidence"] < 50:
            note(sec, i, vid, "open with low confidence: this goes to the admin to look at")
    for u, vids in used.items():
        if len(set(vids)) > 1 and not re.search(r"/t/[\w-]+/\d+|[?&]shelf=|/events?(/[a-z-]+)?/?(\?[^/]*)?$", u, re.I):
            out["notes"].append({"section": "venues", "note": f"the same evidence {u} was used for {', '.join(sorted(set(vids)))}. Check it really shows each of them: if it's one place under two names, send a duplicate row"})
    by = {}
    for r in rows: by[r.get("status")] = by.get(r.get("status"), 0) + 1
    out["counts"] = {"venues": len(rows), "with_changes": sum(1 for r in rows if r.get("changes")), "by_status": by}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--out")]
    dest = None
    if "--out" in sys.argv:
        dest = sys.argv[sys.argv.index("--out") + 1]; args = [a for a in args if a != dest]
    if not args:
        print(__doc__); sys.exit(2)
    app = load_app(args[1] if len(args) > 1 else "muse/app")
    try:
        with open(args[0], encoding="utf-8") as fh:
            f = json.load(fh)
    except Exception as e:
        file_err(f"Not valid JSON: {e}"); f = {}
    if f:
        fmt = f.get("format")
        if f.get("version") != VERSION: file_err(f"version must be {VERSION}")
        if not is_date(f.get("run_date", "")): file_err("run_date must be YYYY-MM-DD")
        if re.match(r"^(daily|health)-\d{4}-\d{2}-\d{2}-\d+$", f.get("run_id", "")):
            out["notes"].append({"section": "file", "note": "run_id: a second run the same day ends -b, -c (not -2, -3). Accepted this time"})
        elif not re.match(r"^(daily|health)-\d{4}-\d{2}-\d{2}(-[a-z])?$", f.get("run_id", "")): file_err("run_id must look like daily-2026-12-20 or health-2026-12-21 (add -b, -c for a second run that day)")
        if f.get("run_id", "")[6:16] != f.get("run_date") and f.get("run_id", "")[7:17] != f.get("run_date"):
            file_err("run_id's date must be the run_date")
        if f.get("app_files_made") != app.get("venues_made"):
            out["notes"].append({"section": "file", "note": f"app_files_made is {f.get('app_files_made')!r} but the app files here were made {app.get('venues_made')!r}. Muse should use the newest app files"})
        fix_muse_ids(f, app)
        if fmt == "cyprus-nights-daily": check_daily(f, app)
        elif fmt == "cyprus-nights-health":
            if f.get("coverage") not in ("full", "part"): file_err("coverage must be full or part")
            check_health(f, app)
        else: file_err("format must be cyprus-nights-daily or cyprus-nights-health")
    res = {"run_id": f.get("run_id"), "usable": not out["file"], **out}
    if dest:
        with open(dest, "w", encoding="utf-8") as fh: json.dump(res, fh, ensure_ascii=False, indent=1)
    print(f"{'USABLE' if not out['file'] else 'NOT USABLE'}: {f.get('run_id')}  counts {out['counts']}")
    for m in out["file"]: print("FILE ", m)
    for m in out["rows"]: print("ROW  ", f"{m['section']}[{m['row']}] {m['id']}: {m['why']}")
    for m in out["notes"]: print("NOTE ", f"{m.get('section')}[{m.get('row', '')}] {m.get('id', '')}: {m['note']}")
    sys.exit(0 if not out["file"] else 1)


if __name__ == "__main__":
    main()
