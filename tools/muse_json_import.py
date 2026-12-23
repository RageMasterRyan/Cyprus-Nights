#!/usr/bin/env python3
"""Turn a checked Muse daily file (brief v2) into the payload for public._muse_upsert.

Usage: python3 -I tools/muse_json_import.py <daily.json> <check_result.json> > payload.json
Then:  select public._muse_upsert($J$<payload>$J$::jsonb)

Only rows the checker accepted go in: anything listed under "rows" in the check result is left out,
and new places the checker found already on the map are pointed at the existing place ("resolved").
Event changes and cancels, showings, deal ends and match status changes aren't in the payload: tools/muse_auto.py
turns those into separate items (see supabase/migrations/199_muse_auto_import.sql). build() is shared with it.
"""
import json, sys, os, re
from urllib.parse import urlsplit
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from muse_import import app_week, lines  # same "Mon–Sat 10am–2am" summary lines the workbook import makes
from muse_check import night

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
DOW = {"sun": 0, "mon": 1, "tue": 2, "wed": 3, "thu": 4, "fri": 5, "sat": 6}


KIND_NAME = {"venue_site": "venue's website", "venue_social": "venue's Facebook or Instagram page", "venue_feed": "venue's calendar",
             "act_site": "act's website", "act_social": "act's Facebook or Instagram page", "poster": "poster", "league_site": "league's website"}


def source_label(r):
    """What people read as the source. Without a source_name it's the site's own name ("kids.cy"), never our word for the kind of source."""
    if (r.get("source_name") or "").strip(): return r["source_name"].strip()[:80]
    if r.get("source_kind") in KIND_NAME: return KIND_NAME[r["source_kind"]]
    host = re.sub(r"^(www|m|en|web)\.", "", urlsplit(r.get("source_url") or "").hostname or "")
    if re.search(r"(^|\.)(facebook|fb)\.com$", host): return "Facebook post"
    if re.search(r"(^|\.)instagram\.com$", host): return "Instagram post"
    return host[:80] or "another website"


def m(t): return int(t[:2]) * 60 + int(t[3:])


def day(x):
    """'18:00-02:00' -> [1080, 1560]; split hours -> [[a,b],[c,d]]; Closed -> None; 24 hours -> [0, 1440]."""
    if x == "Closed": return None
    if x == "24 hours": return [0, 1440]
    spans = []
    for p in x.split(","):
        a, b = (m(t.strip()) for t in p.strip().split("-"))
        if b <= a: b += 1440
        spans.append([a, b])
    return spans[0] if len(spans) == 1 else spans


def kickoff(date, start):
    """Cyprus local date + HH:MM -> ISO time with the right UTC offset (summer or winter). No time yet: 20:00, marked tbc."""
    from datetime import datetime
    from zoneinfo import ZoneInfo
    t = datetime.fromisoformat(f"{date}T{start or '20:00'}:00").replace(tzinfo=ZoneInfo("Asia/Nicosia"))
    return t.isoformat()


def build(f, res):
    """Return (payload for _muse_upsert, list of 'left out' lines). Rows the checker turned away are left out."""
    bad = {(r["section"], r["row"]) for r in res["rows"]}
    fx = res.get("id_fixes", {})  # Muse CNV- IDs the checker matched to app venue_ids
    for sec in ("events", "showings", "showing_rules", "deals"):
        for r in f.get(sec, []):
            if r.get("venue_id") in fx: r["venue_id"] = fx[r["venue_id"]]
    resolved = res.get("resolved", {})
    ok = lambda sec: [r for i, r in enumerate(f.get(sec, [])) if (sec, i) not in bad]
    where = lambda vid: resolved.get(vid, vid)
    other = lambda r: {"not_same_as": r["not_same_as"]} if r.get("not_same_as") else {}  # the database compares names too (migration 244)
    skipped = []

    venues = []
    for r in ok("new_places"):
        if r["id"] in resolved: continue
        hs = [day(r["hours"][d]) for d in DAYS] if r.get("hours") else None
        L = r.get("links") or {}
        venues.append({"muse_id": r["id"], "name": r["name"].strip(), "area": r.get("area"), "district": r["district"],
                       "lat": r["lat"], "lng": r["lng"], "phone": (r.get("phone") or "").replace(" ", "") or None,
                       "website": L.get("website"), "bio": r.get("description"), "kind": r["kind"],
                       "hours": app_week(hs) if hs else None, "hours_lines": lines(hs) if hs else [],
                       "links": [L[k] for k in ("facebook", "instagram", "x") if L.get(k)], "tags": sorted(r.get("tags") or []),
                       "checked": r.get("checked"), "winter": False, "feed": L.get("calendar_feed"), **other(r)})

    acts = [{"muse_id": r["id"], "name": r["name"].strip(), "descr": r.get("type"), "bio": r.get("description"),
             "links": list((r.get("links") or {}).values()), **other(r)} for r in ok("new_acts")]

    events = []
    for r in ok("events"):
        if r["action"] != "add":
            continue  # change and cancel: items in muse_auto.py
        bits = [f"Price: {r['price']}"] if r.get("price") else []
        if r.get("ticket_url"): bits.append(f"Tickets: {r['ticket_url']}")
        v = where(r["venue_id"])
        events.append({"muse_id": r["id"], "venue_id": v, "venue": v, "act": (r.get("act_ids") or [None])[0],
                       "title": r["title"].strip()[:120], "date": night(r["date"], r["start"]),
                       "time": r["start"] + ("–" + r["end"] if r.get("end") else ""),
                       "descr": " · ".join(bits), "source": source_label(r),
                       "source_url": r["source_url"]})

    deals = []
    for r in ok("deals"):
        if r["action"] == "end": continue  # an item in muse_auto.py
        # "change" keeps the same title and link, so it updates the deal the app has (and renews it for 90 days)
        deals.append({"bar_id": where(r["venue_id"]), "bar_name": None, "district": None, "title": r["title"].strip()[:80],
                      "details": (r.get("details") or "")[:300],
                      "days": [] if r["days"] == "daily" else sorted(DOW[d] for d in r["days"]),
                      "start": r.get("from"), "end": r.get("until"),
                      "source_url": r["source_url"], "source_label": (r.get("source_name") or "")[:60] or None,
                      "checked": r.get("checked")})

    fixtures = []  # Muse fixtures (competitions the league readers don't cover); _fixtures_upsert links ones the app has
    for r in ok("fixtures"):
        title = (r.get("title") or f"{r.get('home')} vs {r.get('away')}").strip()[:120]
        fixtures.append({"ref": r["id"], "sport": r["sport"], "competition": r["competition"], "home": r.get("home"), "away": r.get("away"),
                         "title": title, "kickoff": kickoff(r["date"], r.get("start")), "tbc": not r.get("start"),
                         "source": "Muse fixtures list", "note": None})
    for r in ok("showings"):
        skipped.append(f"showings {r.get('id')}: handled by muse_auto.py as an item")
    rmap = res.get("resolved", {})
    rules = [{"venue_id": rmap.get(r["venue_id"], r["venue_id"]), "competition": r["competition"],
              "source_url": r["source_url"], "checked": r.get("checked"),
              **({"active": False} if r.get("active") is False else {})} for r in ok("showing_rules")]

    return {"venues": venues, "acts": acts, "taxis": [], "events": events, "fixtures": fixtures, "deals": deals, "showing_rules": rules}, skipped


def main(path, result_path):
    f = json.load(open(path, encoding="utf-8"))
    res = json.load(open(result_path, encoding="utf-8"))
    if not res.get("usable"):
        sys.exit("The check says this file isn't usable; nothing to import.")
    payload, skipped = build(f, res)
    venues, acts, events, deals, rules = (payload[k] for k in ("venues", "acts", "events", "deals", "showing_rules"))
    json.dump(payload, sys.stdout, ensure_ascii=False)
    print(f"venues {len(venues)}, acts {len(acts)}, events {len(events)}, deals {len(deals)}, showing rules {len(rules)}, left for later {len(skipped)}", file=sys.stderr)
    for s in skipped: print("LATER", s, file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:3])
