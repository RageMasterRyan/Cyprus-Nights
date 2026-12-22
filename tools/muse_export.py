#!/usr/bin/env python3
"""Export what the app already knows, for Muse to check against.

Writes four files into the folder given (default muse/app):
  venues.json    every place on the map, with the app's Venue ID, hours, links and tags
  events.json    every upcoming show and sports showing (today onwards)
  deals.json     every deal that is running or starts later
  fixtures.json  every upcoming fixture the app knows
  acts.json      every act (performer) the app knows

Muse uses these to avoid sending what the app already has, and the health
check works through venues.json. Only public data is read, with the public
(anon) key that the app itself ships, so this is safe to run anywhere.

Usage: python3 -I tools/muse_export.py [out_folder]
"""
import json, os, sys, urllib.request, datetime

URL = "https://wisabofypanacfgxlcmf.supabase.co/rest/v1/"
KEY = "sb_publishable_rnl0rl80fLXWqsY_6PmlfQ_7H6kMAmU"  # public anon key, the same one the app ships
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]  # the order in Muse's files; the app stores the week Sunday first (migration 219)


def get(table, query):
    """Read every row (the server returns at most 1000 at a time)."""
    rows, start = [], 0
    while True:
        req = urllib.request.Request(f"{URL}{table}?{query}&limit=1000&offset={start}",
                                     headers={"apikey": KEY, "Authorization": "Bearer " + KEY})
        with urllib.request.urlopen(req, timeout=60) as r:
            page = json.load(r)
        rows += page
        if len(page) < 1000:
            return rows
        start += 1000


def hhmm(m):
    m = int(m) % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def day_text(d):
    """One day of the app's hours as Muse writes them: "18:00-02:00", "12:00-15:00, 18:00-23:00" or "Closed"."""
    if d is None:
        return "Closed"
    spans = d if d and isinstance(d[0], list) else [d]
    if len(spans) == 1 and spans[0][0] == 0 and spans[0][1] >= 1440:
        return "24 hours"
    return ", ".join(f"{hhmm(a)}-{hhmm(b)}" for a, b in spans)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "muse/app"
    os.makedirs(out, exist_ok=True)
    today = datetime.date.today().isoformat()
    made = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Closures that are on now or coming up: Muse doesn't need to re-check a place we already know is shut until a date.
    closed = {}
    for c in get("closures", f"select=target,from_date,to_date,note&kind=eq.venue&to_date=gte.{today}&order=from_date"):
        closed.setdefault(c["target"], {"from": c["from_date"], "until": c["to_date"], "note": c.get("note")})

    venues = []
    for v in get("venues", "select=id,muse_id,name,kind,district,area,lat,lng,hours,phone,website,links,tags,claimed_by,test_only&order=id"):
        if v.get("test_only"):
            continue
        h = v.get("hours")
        venues.append({
            "venue_id": v["id"], "muse_id": v.get("muse_id"), "name": v["name"], "kind": v.get("kind") or "bar",
            "district": v.get("district"), "area": v.get("area"),
            "lat": v.get("lat"), "lng": v.get("lng"),
            "hours": {d: day_text(h[(i + 1) % 7]) for i, d in enumerate(DAYS)} if isinstance(h, list) and len(h) == 7 else None,
            "phone": v.get("phone"), "website": v.get("website"), "links": v.get("links") or [],
            "tags": v.get("tags") or [],
            # Owner-managed: the bar's owner keeps this listing up to date. Muse reports status only.
            "owner_managed": v.get("claimed_by") is not None,
            "closed": closed.get(v["id"]),  # {"from", "until", "note"} when we already know it's shut, else null
        })

    events = []
    for e in get("events", f"select=id,muse_id,venue_id,title,event_date,time_text,act_ids,fixture_id,source,source_url&event_date=gte.{today}&cancelled_at=is.null&order=event_date"):
        events.append({"app_event_id": e["id"], "muse_id": e.get("muse_id"), "venue_id": e["venue_id"],
                       "date": e["event_date"], "time": e.get("time_text"), "title": e["title"],
                       "act_ids": e.get("act_ids") or [], "fixture_id": e.get("fixture_id"),
                       "source": e.get("source"), "source_url": e.get("source_url")})

    deals = []
    # Through a function, not the table: what a bar posts in the app is for people with an account, so those deals arrive without
    # their text ("there is one, on these days"). Deals found on public pages arrive in full. (Migration 228)
    for d in get("rpc/muse_known_deals", "select=*"):
        deals.append({"app_deal_id": d["id"], "venue_id": d["venue_id"], "title": d["title"] or "(posted by the bar in the app)",
                      "days": [["sun", "mon", "tue", "wed", "thu", "fri", "sat"][i] for i in (d.get("weekdays") or [])] or "daily",
                      "from": d.get("start_time"), "until": d.get("end_time"),
                      "runs_until": d.get("to_date"),
                      "posted_by": "owner" if d.get("source") != "listing" else "listing",
                      "source_url": d.get("source_url")})

    fixtures = []
    for f in get("fixtures", f"select=id,sport,competition,home,away,title,kickoff,time_tbc,status,source&kickoff=gte.{today}&order=kickoff"):
        fixtures.append({"fixture_id": f["id"], "sport": f.get("sport"), "competition": f["competition"],
                         "home": f.get("home"), "away": f.get("away"), "title": f.get("title"),
                         "kickoff_utc": f["kickoff"], "time_tbc": f.get("time_tbc"), "status": f.get("status"),
                         "source": f.get("source")})

    acts = [{"act_id": a["id"], "muse_id": a.get("muse_id"), "name": a["name"], "links": a.get("links") or []}
            for a in get("acts", "select=id,muse_id,name,links,test_only&order=id") if not a.get("test_only")]

    for name, rows in (("venues", venues), ("events", events), ("deals", deals), ("fixtures", fixtures), ("acts", acts)):
        with open(os.path.join(out, name + ".json"), "w", encoding="utf-8") as fh:
            json.dump({"made": made, "count": len(rows), name: rows}, fh, ensure_ascii=False, indent=0)
        print(f"{name}: {len(rows)}", file=sys.stderr)


if __name__ == "__main__":
    main()
