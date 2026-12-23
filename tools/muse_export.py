#!/usr/bin/env python3
"""Export what the app already knows, for Muse to check against.

Writes these files into the folder given (default muse/app):
  venues.json    every place on the map, with the app's Venue ID, hours, links and tags
  events.json    every upcoming show and sports showing (today onwards)
  deals.json     every deal that is running or starts later
  fixtures.json  every upcoming fixture the app knows
  acts.json      every act (performer) the app knows
  missing_places.json  places that event listings name and the app doesn't know, the likeliest first
  quiet_places.json    the next morning's share of the places that usually have live music, karaoke, a DJ, a quiz or
                       dancing and have nothing listed for the next two weeks

Muse uses these to avoid sending what the app already has, and the health
check works through venues.json. Only public data is read, with the public
(anon) key that the app itself ships, so this is safe to run anywhere.

Usage: python3 -I tools/muse_export.py [out_folder]
"""
import json, os, re, sys, urllib.error, urllib.request, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from muse_check import km, norm

URL = "https://wisabofypanacfgxlcmf.supabase.co/rest/v1/"
KEY = "sb_publishable_rnl0rl80fLXWqsY_6PmlfQ_7H6kMAmU"  # public anon key, the same one the app ships
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]  # the order in Muse's files; the app stores the week Sunday first (migration 219)


def get(table, query):
    """Read every row (the server returns at most 1000 at a time). End "order" with the id: rows that are equal otherwise come in any
    order, so a page could repeat some and leave others out, and every export would look like a big change on GitHub."""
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


# Not places for a night out: they stay turned down, so Muse needn't look at them.
NOT_OUT = re.compile(r"\b(church|cathedral|chapel|monastery|parish|naos|naou|stadium|arena|lyceum|gymnasium|school|picnic site|athletic|"
                     r"sports? (complex|centre|center|hall|ground)|corner of)\b|εκκλησ|μοναστ|\bναο[υσς]\b|σταδιο|σχολειο", re.I)
# Out in the open, usually once a year (a Christmas village, a chestnut festival): after the real venues.
OUTDOOR = re.compile(r"\b(square|plateia|park|streets?|avenue|road|village|bay|municipality|camp ?site)\b|πλατεια|παρκο|χωριο", re.I)
INDOORS = re.compile(r"\b(bar|pub|club|lounge|cafe|kafeneio|restaurant|taverna|tavern|kitchen|hotel|resort|theatre|theater|theatro|hall|cinema|museum|mall)\b|θεατρο|καφε|ταβερνα", re.I)
STREET = re.compile(r"^\d+\w? |\b(street|str|avenue|ave|road)\b.* \d| \d+\w?$", re.I)
GENERIC = set("square plateia park village community municipal municipality hotel beach theatre theater theatro garden gardens kitchen tavern taverna restaurant cafe "
              "coffee centre center house central nicosia limassol larnaca paphos famagusta paralimni protaras christmas cyprus avenue street music sports lounge".split())


def alike(a, b):
    """Do two names share a word that means something ("Kalopanagiotis village" / "Fairytale Christmas Village Kalopanayiotis")?"""
    x, y = ({w[:6] for w in norm(n).split() if len(w) >= 5 and w not in GENERIC} for n in (a, b))
    return bool(x & y)


def missing_places(rows, venues):
    """The places listings name and the app doesn't know, one entry per place ("Karanti Bar" and "Karanti Bar, Dali, Georgiou Griva
    Digeni 11" are one), without the ones that are no night out, the likeliest venues first."""
    groups = []
    for r in rows:
        first = r["name"].split(",")[0]
        who, town = norm(first).replace(" official", ""), norm(r.get("district"))
        if NOT_OUT.search(who) or not who: continue
        pin = r.get("lat") is not None and r.get("lng") is not None
        for g in groups:
            far = pin and g["lat"] is not None and km(r["lat"], r["lng"], g["lat"], g["lng"]) > 1
            if g["who"] == who and not far and (pin and g["lat"] is not None or not town or not g["_town"] or town == g["_town"]): break
        else:
            g = {"who": who, "_town": town, "place": r["place"], "also": [], "name": " ".join(r["name"].split()), "town": r.get("district") or None,
                 "lat": None, "lng": None, "shows": 0, "from": r["first_date"], "to": r["last_date"], "titles": [], "links": [], "maybe": None}
            groups.append(g)
        if r["place"] != g["place"]:
            g["also"].append(r["place"])
            if len(r["name"]) > len(g["name"]): g["name"] = " ".join(r["name"].split())  # the longer one has the address
        if pin and g["lat"] is None: g["lat"], g["lng"] = round(r["lat"], 6), round(r["lng"], 6)
        g["_town"] = g["_town"] or town; g["town"] = g["town"] or r.get("district") or None
        g["shows"] += r["shows"]
        g["from"], g["to"] = min(g["from"], r["first_date"]), max(g["to"], r["last_date"])
        g["titles"] = (g["titles"] + [t for t in r.get("titles") or [] if t not in g["titles"]])[:3]
        g["links"] = (g["links"] + [u for u in r.get("links") or [] if u not in g["links"]])[:3]
        g["maybe"] = g["maybe"] or r.get("maybe")
    byid = {v["venue_id"]: v for v in venues}
    pinned = [v for v in venues if v.get("lat") is not None]
    out = []
    for g in groups:
        ours = []
        if g["lat"] is not None:
            near = sorted((km(g["lat"], g["lng"], v["lat"], v["lng"]) * 1000, v["venue_id"], v["name"]) for v in pinned
                          if abs(v["lat"] - g["lat"]) < 0.001 and abs(v["lng"] - g["lng"]) < 0.001)
            ours = [{"venue_id": i, "name": n, "why": f"{int(d)} m from the listing's pin"} for d, i, n in near if d <= 40][:3]
        if g["maybe"] in byid and g["maybe"] not in {o["venue_id"] for o in ours} and alike(g["name"], byid[g["maybe"]]["name"]):
            ours.append({"venue_id": g["maybe"], "name": byid[g["maybe"]]["name"], "why": "the closest name we have, but the app wasn't sure"})
        inside = INDOORS.search(g["who"])
        street = not inside and "," in g["name"] and bool(STREET.search(norm(g["name"].split(",")[0]) if not g["name"][:1].isdigit() else norm(g["name"])))
        order = (0 if inside else 1 if street else 2 if OUTDOOR.search(g["who"]) else 0, -min(g["shows"], 6), g["from"], g["place"])
        out.append((order, {**{k: g[k] for k in ("place", "also", "name", "town", "lat", "lng", "shows", "from", "to", "titles", "links")},
                            "only_an_address": street, "ours": ours}))
    return [x for _, x in sorted(out, key=lambda t: t[0])]


def optional(table):
    """A list the database may not have yet (the app files must never fail because of it)."""
    try: return get(table, "select=*")
    except urllib.error.HTTPError as e:
        print(f"{table}: not there yet ({e.code})", file=sys.stderr); return None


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
    for c in get("closures", f"select=target,from_date,to_date,note&kind=eq.venue&to_date=gte.{today}&order=from_date,id"):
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
    for e in get("events", f"select=id,muse_id,venue_id,title,event_date,time_text,act_ids,fixture_id,source,source_url&event_date=gte.{today}&cancelled_at=is.null&order=event_date,id"):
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
    for f in get("fixtures", f"select=id,sport,competition,home,away,title,kickoff,time_tbc,status,source&kickoff=gte.{today}&order=kickoff,id"):
        fixtures.append({"fixture_id": f["id"], "sport": f.get("sport"), "competition": f["competition"],
                         "home": f.get("home"), "away": f.get("away"), "title": f.get("title"),
                         "kickoff_utc": f["kickoff"], "time_tbc": f.get("time_tbc"), "status": f.get("status"),
                         "source": f.get("source")})

    acts = [{"act_id": a["id"], "muse_id": a.get("muse_id"), "name": a["name"], "links": a.get("links") or []}
            for a in get("acts", "select=id,muse_id,name,links,test_only&order=id") if not a.get("test_only")]

    lists = [("venues", venues), ("events", events), ("deals", deals), ("fixtures", fixtures), ("acts", acts)]
    # Two lists of things to look for (migration 252)
    missing, quiet = optional("rpc/muse_missing_places"), optional("rpc/muse_quiet_places")
    if missing is not None: lists.append(("missing_places", missing_places(missing, venues)))
    if quiet is not None: lists.append(("quiet_places", quiet))
    for name, rows in lists:
        with open(os.path.join(out, name + ".json"), "w", encoding="utf-8") as fh:
            json.dump({"made": made, "count": len(rows), name: rows}, fh, ensure_ascii=False, indent=0)
        print(f"{name}: {len(rows)}", file=sys.stderr)


if __name__ == "__main__":
    main()
