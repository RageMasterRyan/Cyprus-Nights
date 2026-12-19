#!/usr/bin/env python3
"""Turn a checked Muse daily file (brief v2) into the payload for public._muse_upsert.

Usage: python3 -I tools/muse_json_import.py <daily.json> <check_result.json> > payload.json
Then:  select public._muse_upsert($J$<payload>$J$::jsonb)

Only rows the checker accepted go in: anything listed under "rows" in the check result is left out,
and new places the checker found already on the map are pointed at the existing place ("resolved").
Not handled yet (reported on stderr, left for later): event change/cancel, showings, showing rules.
This is the piece the automatic GitHub import will run once uploads are switched on.
"""
import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from muse_import import lines  # same "Mon–Sat 10am–2am" summary lines the workbook import makes

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
DOW = {"sun": 0, "mon": 1, "tue": 2, "wed": 3, "thu": 4, "fri": 5, "sat": 6}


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


def main(path, result_path):
    f = json.load(open(path, encoding="utf-8"))
    res = json.load(open(result_path, encoding="utf-8"))
    if not res.get("usable"):
        sys.exit("The check says this file isn't usable; nothing to import.")
    bad = {(r["section"], r["row"]) for r in res["rows"]}
    fx = res.get("id_fixes", {})  # Muse CNV- IDs the checker matched to app venue_ids
    for sec in ("events", "showings", "showing_rules", "deals"):
        for r in f.get(sec, []):
            if r.get("venue_id") in fx: r["venue_id"] = fx[r["venue_id"]]
    resolved = res.get("resolved", {})
    ok = lambda sec: [r for i, r in enumerate(f.get(sec, [])) if (sec, i) not in bad]
    where = lambda vid: resolved.get(vid, vid)
    skipped = []

    venues = []
    for r in ok("new_places"):
        if r["id"] in resolved: continue
        hs = [day(r["hours"][d]) for d in DAYS] if r.get("hours") else None
        L = r.get("links") or {}
        venues.append({"muse_id": r["id"], "name": r["name"].strip(), "area": r.get("area"), "district": r["district"],
                       "lat": r["lat"], "lng": r["lng"], "phone": (r.get("phone") or "").replace(" ", "") or None,
                       "website": L.get("website"), "bio": r.get("description"), "kind": r["kind"],
                       "hours": hs, "hours_lines": lines(hs) if hs else [],
                       "links": [L[k] for k in ("facebook", "instagram", "x") if L.get(k)], "tags": sorted(r.get("tags") or []),
                       "checked": r.get("checked"), "winter": False, "feed": L.get("calendar_feed")})

    acts = [{"muse_id": r["id"], "name": r["name"].strip(), "descr": r.get("type"), "bio": r.get("description"),
             "links": list((r.get("links") or {}).values())} for r in ok("new_acts")]

    events = []
    for r in ok("events"):
        if r["action"] != "add":
            skipped.append(f"events {r.get('id') or r.get('app_event_id')}: {r['action']} isn't imported automatically yet"); continue
        bits = [f"Price: {r['price']}"] if r.get("price") else []
        if r.get("ticket_url"): bits.append(f"Tickets: {r['ticket_url']}")
        v = where(r["venue_id"])
        events.append({"muse_id": r["id"], "venue_id": v, "venue": v, "act": (r.get("act_ids") or [None])[0],
                       "title": r["title"].strip()[:120], "date": r["date"],
                       "time": r["start"] + ("–" + r["end"] if r.get("end") else ""),
                       "descr": " · ".join(bits), "source": (r.get("source_name") or r["source_kind"])[:80],
                       "source_url": r["source_url"]})

    deals = []
    for r in ok("deals"):
        if r["action"] != "add":
            skipped.append(f"deals {r.get('id') or r.get('app_deal_id')}: {r['action']} isn't imported automatically yet"); continue
        deals.append({"bar_id": where(r["venue_id"]), "bar_name": None, "district": None, "title": r["title"].strip()[:80],
                      "details": (r.get("details") or "")[:300],
                      "days": [] if r["days"] == "daily" else sorted(DOW[d] for d in r["days"]),
                      "start": r.get("from"), "end": r.get("until"),
                      "source_url": r["source_url"], "source_label": (r.get("source_name") or "")[:60] or None,
                      "checked": r.get("checked")})

    fixtures = []  # Muse fixtures (competitions the league readers don't cover)
    for r in ok("fixtures"):
        skipped.append(f"fixtures {r['id']}: not imported automatically yet")
    for r in ok("showings"):
        skipped.append(f"showings {r.get('id')}: not imported automatically yet")
    rmap = res.get("resolved", {})
    rules = [{"venue_id": rmap.get(r["venue_id"], r["venue_id"]), "competition": r["competition"],
              "source_url": r["source_url"], "checked": r.get("checked"),
              **({"active": False} if r.get("active") is False else {})} for r in ok("showing_rules")]

    json.dump({"venues": venues, "acts": acts, "taxis": [], "events": events, "fixtures": fixtures, "deals": deals, "showing_rules": rules}, sys.stdout, ensure_ascii=False)
    print(f"venues {len(venues)}, acts {len(acts)}, events {len(events)}, deals {len(deals)}, showing rules {len(rules)}, left for later {len(skipped)}", file=sys.stderr)
    for s in skipped: print("LATER", s, file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:3])
