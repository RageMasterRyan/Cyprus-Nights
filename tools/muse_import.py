#!/usr/bin/env python3
"""Turn a Muse discovery workbook (v13 or later) into one JSON file the
database import function reads (public._muse_upsert).

Usage:
  python3 tools/muse_import.py MUSE.xlsx [PERPLEXITY.xlsx|""] [KNOWN_IDS.txt] > muse.json

Rules (see docs/discovery/source-split.md):
- A place goes on the map when it has a pin, hours for all 7 days and at
  least one link, OR when a show in the Events tab is at it.
- Places the Perplexity check calls permanently/temporarily closed or
  renamed are left out; places with a "Major" data issue are held for Muse.
- Muse IDs (CNV-/CNA-/CNE-/taxi name) are kept, so a re-run updates rows
  instead of adding duplicates.
- Values the script cannot read are listed in "unreadable", word for word.
"""
import sys, json, re, datetime, unicodedata

def sheet(wb, *names):
    for n in wb.sheetnames:
        if any(n.lower().startswith(x.lower()) for x in names):
            ws = wb[n]; rows = list(ws.iter_rows(values_only=True))
            hdr = [str(h).strip() if h is not None else "" for h in rows[0]]
            return [dict(zip(hdr, r)) for r in rows[1:] if any(v not in (None, "") for v in r)]
    return []

def col(r, start):
    for k in r:
        if k.startswith(start): return r[k]
    return None

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
UNREAD = []

def tm(s):
    s = s.strip().lower()
    if s == "late": return 120
    m = re.match(r"^(\d{1,2})[:.](\d{2})$", s)
    if not m: raise ValueError(s)
    return int(m.group(1)) * 60 + int(m.group(2))

def parse(x):
    """[open, close] in minutes (close may pass midnight), None = closed, 'unk' = not known."""
    if x is None or str(x).strip() == "": return "unk"
    x = str(x).strip()
    if x.lower().startswith("closed"): return None
    if x.lower() in ("24 hours", "open 24 hours", "00:00-24:00"): return [0, 1440]
    if "," in x:  # split shifts (lunch and evening): up to 3 openings a day, in order (migration 165)
        ps = [parse(y) for y in x.split(",")]; ps = [q for q in ps if q and q != "unk"]
        if not ps: return None
        if len(ps) == 1: return ps[0]
        if len(ps) > 3 or any(ps[i][0] < ps[i - 1][1] for i in range(1, len(ps))): raise ValueError(x)
        return ps
    m = re.match(r"^(\d{1,2}[:.]\d{2})\s*[-–]\s*(\d{1,2}[:.]\d{2}|late)$", x, re.I)
    if not m: raise ValueError(x)
    o, c = tm(m.group(1)), tm(m.group(2))
    if c <= o: c += 1440
    return [o, c]

def fmt(mn):
    mn %= 1440
    if mn == 0: return "midnight"
    if mn == 720: return "noon"
    h, m = divmod(mn, 60); ap = "am" if h < 12 else "pm"; h = h % 12 or 12
    return f"{h}{':%02d' % m if m else ''}{ap}"

def app_week(hs):
    """The app stores the week SUNDAY first; hours here are Monday first (as Muse writes them). Migration 219."""
    return [hs[6], *hs[:6]]


def lines(hs):
    """The written hours, from a Monday-first week."""
    out, i = [], 0
    while i < 7:
        j = i
        while j + 1 < 7 and hs[j + 1] == hs[i]: j += 1
        lab = "Daily" if (i, j) == (0, 6) else DAYS[i] if i == j else f"{DAYS[i]}–{DAYS[j]}"
        h = hs[i]; rs = [h] if h is None or not isinstance(h[0], list) else h
        out.append(f"{lab} " + ("closed" if h is None else ", ".join(f"{fmt(r[0])}–{fmt(r[1])}" for r in rs)))
        i = j + 1
    return out

KIND = {"taverna": "taverna", "kafeneio": "taverna", "restaurant": "restaurant", "late-night food": "restaurant",
        "café": "cafe", "cafe": "cafe", "hotel": "hotel", "resort": "hotel", "hotel with bar": "hotel",
        "grill": "restaurant", "grill house": "restaurant", "kebab": "restaurant", "souvlaki": "restaurant", "fast food": "restaurant", "pizzeria": "restaurant",
        "bakery": "cafe", "snack bar": "cafe", "theatre": "event_venue", "theater": "event_venue", "hall": "event_venue", "event venue": "event_venue"}
# A winery you can visit is a bar with the tag "winery" (migration 233). Any type that is in neither list still goes in as a bar,
# but it's listed in "unreadable", so someone looks: 142 rows typed "other" once became bars without a word.
BARS = {"", "bar", "pub", "club", "nightclub", "beach bar", "wine bar", "cocktail bar", "sports bar", "hotel bar", "lounge", "brewery", "winery", "irish pub", "karaoke bar"}
TAG = {"food": "food", "cocktails": "cocktails", "sports on tv": "sports", "live music": "live_music",
       "outdoor seating": "outdoor", "garden": "outdoor", "terrace": "outdoor", "beachfront": "outdoor",
       "karaoke": "karaoke", "dj": "dj", "sea view": "sea_view", "sunset views": "sea_view", "darts": "pool_darts",
       "dancing": "dancing", "craft beer": "craft_beer", "quiz nights": "quiz", "tribute acts": "live_music", "hotel bar": "hotel_bar"}
DIST = {"Paphos": "Paphos", "Limassol": "Limassol", "Larnaca": "Larnaca", "Nicosia": "Nicosia",
        "Famagusta": "Ayia Napa", "Ayia Napa": "Ayia Napa", "Troodos": "Limassol"}
BLOCKED_LINKS = {"https://www.motowndru.com"}  # casino spam domain, per Muse's brief

def url(u):
    u = (str(u) if u else "").strip()
    return u if re.match(r"^https://\S+\.\S+$", u) and u.rstrip("/") not in BLOCKED_LINKS else None

def nrm(s):
    """Letters and numbers only. A name in Greek letters keeps them: without that, every Greek name was the same empty text."""
    t = unicodedata.normalize("NFKD", str(s))
    return re.sub(r"[^a-z0-9]", "", t.encode("ascii", "ignore").decode().lower()) or \
        re.sub(r"[\W_]", "", "".join(c for c in t if not unicodedata.combining(c)).casefold())


# ----- Sports fixtures ("Key fixtures" tab, migration 163) -----
SPORT_BY = [(r"darts|pdc", "darts"), (r"boxing", "boxing"), (r"ufc|mma", "mma"), (r"rugby", "rugby"), (r"formula|f1|grand prix|motogp", "motorsport"),
            (r"tennis|atp|wta", "tennis"), (r"golf|pga", "golf"), (r"cricket", "cricket"), (r"snooker", "snooker"), (r"basket|euroleague|nba", "basketball"),
            (r"league|division|cup|premiership|uefa|liga|serie|bundesliga|football|fa |efl", "football")]
DUR = {"football": 120, "darts": 240, "boxing": 300, "mma": 300, "motorsport": 150, "rugby": 120, "basketball": 150, "tennis": 180, "golf": 300, "cricket": 420, "snooker": 240}
def cy_iso(d, hh, mm):
    import zoneinfo
    t = datetime.datetime(d.year, d.month, d.day, hh, mm, tzinfo=zoneinfo.ZoneInfo("Asia/Nicosia"))
    return t.isoformat()
def fixtures_from(wb):
    out = []
    for r in sheet(wb, "Key fixtures"):
        comp = str(r.get("Competition") or "").strip(); name = str(r.get("Fixture") or "").strip(); note = str(r.get("Notes") or "").strip()
        tx = str(col(r, "Start time") or "").strip(); d = r.get("Date")
        if isinstance(d, str): d = datetime.date.fromisoformat(d[:10])
        if isinstance(d, datetime.datetime): d = d.date()
        if not d or not name or comp.lower() == "other" or tx in ("", "-"): continue
        if re.search(r"verify", note, re.I) and "TBC" in tx: UNREAD.append(f"Fixture left out until its date is confirmed: {name} ({d})"); continue
        sport = next((sp for rx, sp in SPORT_BY if re.search(rx, comp, re.I)), "other")
        times = re.findall(r"(\d{1,2})[:.](\d{2})", tx); tbc = not times
        if tbc:  # "TBC evening" / "TBC overnight Cyprus time"
            times = [("4", "00")] if re.search(r"overnight|early hours", tx + " " + note, re.I) else [("21", "00")]
        labels = ["afternoon session", "evening session"] if len(times) == 2 else [None]
        for i, (hh, mm) in enumerate(times):
            day = d + datetime.timedelta(days=1) if int(hh) < 6 and tbc else d
            m = re.match(r"(.+?)\s+vs?\.?\s+(.+?)(\s*\(.*)?$", name)
            home, away = (m.group(1).strip(), m.group(2).strip()) if m and sport != "darts" else (None, None)
            short = re.fullmatch(r"\s*\(([A-Z][A-Za-z.' -]{1,20})\)\s*", (m.group(3) or "")) if m else None
            if short and away and not re.search(r"title|belt", short.group(1), re.I): away = short.group(1)  # "Heart of Midlothian (Hearts)" -> Hearts
            title = name
            if sport == "darts" and labels[i]: title = comp + " – " + labels[i]
            out.append({"ref": "KF-" + nrm(str(d) + title)[:70], "sport": sport, "competition": comp[:80], "home": home, "away": away,
                        "title": title[:110], "kickoff": cy_iso(day, int(hh), int(mm)), "duration": DUR.get(sport, 150), "tbc": tbc,
                        "note": note[:300] or None, "source": "Muse fixtures list"})
    return out

DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]  # deal days: 0 = Sunday, like the app (DAYS above is the hours columns)
def days_of(t):
    """'Mon-Fri', 'Thu, Sat', 'Every day', 'Weekends' -> [1,2,3,4,5] etc. Empty list = every day. None = unreadable."""
    t = str(t or "").strip().lower().replace("–", "-").replace("—", "-")
    if t in ("", "daily", "every day", "everyday", "all week", "7 days"): return []
    if t in ("weekends", "weekend"): return [0, 6]
    if t in ("weekdays",): return [1, 2, 3, 4, 5]
    out = []
    for part in re.split(r"[,&/]|\band\b", t):
        m = re.findall(r"(sun|mon|tue|wed|thu|fri|sat)", part)
        if not m: return None
        if "-" in part and len(m) == 2:
            a, b = DOW.index(m[0]), DOW.index(m[1]); i = a
            while True:
                out.append(i)
                if i == b: break
                i = (i + 1) % 7
        else: out += [DOW.index(x) for x in m]
    return sorted(set(out))

def hhmm(x):
    """A cell holding 17:00 (text or a spreadsheet time) -> '17:00'; empty -> None; anything else -> 'bad'."""
    if x is None or str(x).strip() == "": return None
    if isinstance(x, (datetime.time, datetime.datetime)): return f"{x.hour:02d}:{x.minute:02d}"
    m = re.fullmatch(r"(\d{1,2})[:.](\d{2})", str(x).strip())
    return f"{int(m.group(1)):02d}:{m.group(2)}" if m and int(m.group(1)) < 24 and int(m.group(2)) < 60 else "bad"

def deals_from(wb):
    out = []
    for r in sheet(wb, "Deals"):
        title = str(r.get("Deal") or "").strip(); src = url(r.get("Source link"))
        if not title: continue
        who = r.get("Bar ID") or r.get("Bar name") or "?"
        if not src: UNREAD.append(f"Deal left out, no source link: {title} ({who})"); continue
        days = days_of(r.get("Days"))
        if days is None: UNREAD.append(f"Deal left out, days not readable: {title} ({who}): {r.get('Days')}"); continue
        st, en = hhmm(r.get("From")), hhmm(r.get("Until"))
        if "bad" in (st, en) or (st is None) != (en is None): UNREAD.append(f"Deal left out, needs a From and an Until time like 17:00 (or neither): {title} ({who})"); continue
        chk = r.get("Checked on")
        chk = (chk.date() if isinstance(chk, datetime.datetime) else chk)
        out.append({"bar_id": r.get("Bar ID") or None, "bar_name": str(r.get("Bar name") or "").strip() or None,
                    "district": DIST.get(r.get("District")), "title": title[:80], "details": str(r.get("Details") or "").strip()[:300],
                    "days": days, "start": st, "end": en,
                    "source_url": src, "source_label": str(r.get("Source name") or "").strip()[:60] or None,
                    "checked": str(chk or "")[:10] or None})
    return out

def main(path, ppath=None, known_path=None):
    """known_path (optional): a text file of Muse IDs already in the database, one per line. Used for
    delta packs (v14 and later): a place already on the map is updated even if this pack doesn't
    repeat its hours or links. Its hours are kept when the pack's are unknown."""
    import openpyxl  # only the workbook import needs it; the automatic JSON import runs without it
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    KNOWN = set(open(known_path).read().split()) if known_path else set()
    B, A, T, E = sheet(wb, "Bars"), sheet(wb, "Acts"), sheet(wb, "Taxis"), sheet(wb, "Events")
    pk = {}
    if ppath:
        for p in sheet(openpyxl.load_workbook(ppath, read_only=True, data_only=True), "Business status"):
            if "Bars!" in str(p.get("Found in tabs (tab!row)") or ""):
                pk.setdefault((nrm(p["Business name"]), p.get("District")), p)
    used = {e.get("Venue ID") for e in E if e.get("Venue ID")}
    venues, held = [], []
    for r in B:
        mid = r.get("Venue ID")
        if not mid or not r.get("Latitude") or not r.get("Longitude"): continue
        p = pk.get((nrm(r["Name"]), r.get("District")))
        if p and p.get("Operating status") in ("Permanently closed", "Temporarily closed", "Renamed"): continue
        try: hs = [parse(r.get(d)) for d in DAYS]
        except ValueError as e:
            UNREAD.append({"id": mid, "name": r["Name"], "field": "hours", "value": str(e)}); hs = ["unk"] * 7
        known = all(h != "unk" for h in hs)
        links = [x for x in (url(r.get("Facebook")), url(r.get("Instagram")), url(r.get("X"))) if x]
        web = url(r.get("Website"))
        if not ((known and (links or web)) or mid in used or mid in KNOWN): continue
        if p and p.get("Data issue severity") == "Major" and mid not in used:
            held.append({"id": mid, "name": r["Name"], "issue": p.get("Data / identity issues")}); continue
        dist = DIST.get(r.get("District"))
        if not dist: continue
        typ = str(col(r, "Type") or "").strip().lower()
        feats = [f.strip().lower() for f in str(r.get("Features") or "").split(",")]
        season = str(r.get("Season") or "")
        if typ not in KIND and typ not in BARS: UNREAD.append({"id": mid, "name": r["Name"], "field": "type", "value": typ + " (went in as a bar)"})
        tags = {TAG[f] for f in feats if f in TAG} | ({"winery"} if typ == "winery" else set())
        venues.append({
            "muse_id": mid, "name": str(r["Name"]).strip(), "area": (str(r.get("Area") or "").strip() or None),
            "district": dist, "lat": float(r["Latitude"]), "lng": float(r["Longitude"]),
            "phone": str(r["Phone"]).replace(" ", "") if r.get("Phone") else None, "website": web,
            "bio": r.get("Description") or None, "kind": KIND.get(typ, "bar"),
            "hours": app_week(hs) if known else None, "hours_lines": lines(hs) if known else [],
            "links": links, "tags": sorted(tags),
            "checked": str(r.get("Date checked") or "")[:10],
            "winter": "winter closed" in season.lower() or (p or {}).get("Operating status") == "Seasonal",
            "feed": url(r.get("Calendar feed"))})
    vids = {v["muse_id"] for v in venues}
    acts = [{"muse_id": a["Act ID"], "name": str(a["Name"]).strip(), "descr": a.get("Type") or None,
             "bio": a.get("Description") or None,
             "links": [x for x in (url(a.get("Website")), url(a.get("Facebook")), url(a.get("Instagram")), url(a.get("X"))) if x]}
            for a in A if a.get("Act ID")]
    aids = {a["muse_id"] for a in acts}
    taxis = []
    for t in T:
        if not (t.get("Latitude") and t.get("Phone")): continue
        taxis.append({"muse_id": "TX-" + nrm(t["Name"])[:40], "name": str(t["Name"]).strip(), "area": t.get("Area"),
                      "district": DIST.get(t.get("District"), "Paphos"), "lat": float(t["Latitude"]), "lng": float(t["Longitude"]),
                      "phone": str(t["Phone"]).replace(" ", ""), "website": url(t.get("Website")), "bio": t.get("Description") or None,
                      "links": [x for x in (url(t.get("Facebook")), url(t.get("Instagram"))) if x]})
    # Shows at places that are not in the Bars tab (theatres, resorts, halls): find the
    # place in the Venues tab by name and add it as a show-only pin (kind event_venue).
    VS, VID = {}, {}
    for v in sheet(wb, "Venues"):
        if v.get("Venue ID") and v.get("Latitude") and v.get("Longitude"):
            VID[v["Venue ID"]] = v
            VS.setdefault((nrm(v["Name"]), v.get("District")), v); VS.setdefault((nrm(v["Name"]), None), v)
    today = datetime.date.today().isoformat(); events = []
    for e in E:
        d = str(e.get("Date") or "")[:10]
        if not e.get("Event ID") or d < today: continue
        v = None
        if e.get("Venue ID") not in vids:
            nm = str(e.get("Venue") or "").strip()
            v = VID.get(e.get("Venue ID")) or VS.get((nrm(nm), e.get("District"))) or VS.get((nrm(nm), None)) or VS.get((nrm(nm.split(",")[0]), None))
            if v and not DIST.get(v.get("District")): v = None
            if v: e["Venue ID"] = v["Venue ID"]
            elif e.get("Venue ID") not in KNOWN:
                # Not in this pack or the database: the database tries to match the name to a place already on the map.
                e["Venue ID"] = None
        if v and e["Venue ID"] not in vids:
            vids.add(v["Venue ID"])
            venues.append({"muse_id": v["Venue ID"], "name": str(v["Name"]).strip(), "area": v.get("Town") or v.get("Address"),
                "district": DIST[v["District"]], "lat": float(v["Latitude"]), "lng": float(v["Longitude"]),
                "phone": str(v["Phone"]).replace(" ", "") if v.get("Phone") else None, "website": url(v.get("Website")),
                "bio": None, "kind": "event_venue", "hours": None, "hours_lines": [],
                "links": [x for x in (url(v.get("Facebook")), url(v.get("Instagram"))) if x], "tags": [],
                "checked": str(v.get("Last checked") or "")[:10], "winter": False, "feed": None})
        st, en = (str(e.get("Start time") or "").strip()), (str(e.get("End time") or "").strip())
        price = str(e.get("Price") or "").strip()
        bits = [f"Price: {price}"] if price else []  # blank means not known, not free
        if url(e.get("Ticket link")): bits.append(f"Tickets: {url(e.get('Ticket link'))}")
        events.append({"muse_id": e["Event ID"], "venue": e["Venue ID"], "venue_name": str(e.get("Venue") or "")[:120],
                       "district": DIST.get(e.get("District")), "act": e.get("Act ID") if e.get("Act ID") in aids else None,
                       "title": (str(e.get("Event") or e.get("Act") or "Live show").strip())[:120], "date": d,
                       "time": st + ("–" + en if en else "") if st else "Time to be confirmed",
                       "descr": " · ".join(bits), "source": str(e.get("Source") or "Muse")[:80],
                       "source_url": url(e.get("Source URL"))})
    fixtures = fixtures_from(wb); deals = deals_from(wb)
    json.dump({"venues": venues, "acts": acts, "taxis": taxis, "events": events, "fixtures": fixtures, "deals": deals, "held": held, "unreadable": UNREAD},
              sys.stdout, ensure_ascii=False)
    print(f"venues {len(venues)}, acts {len(acts)}, taxis {len(taxis)}, events {len(events)}, fixtures {len(fixtures)}, deals {len(deals)}, held {len(held)}, unreadable {len(UNREAD)}", file=sys.stderr)

if __name__ == "__main__":
    main(*sys.argv[1:4])
