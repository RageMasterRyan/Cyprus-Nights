#!/usr/bin/env python3
"""Find map pins for show places that Muse's workbook has no coordinates for.

Usage: python3 tools/muse_geocode.py muse.json docs/discovery/geocache.json > muse_geo.json

Uses OpenStreetMap's Nominatim search (max 1 request a second, cached, honest
user agent). A result is only used when it is a named place in Cyprus whose
name closely matches, or a village/square for names that say "village"/"square".
Matched places become show-only pins (kind event_venue) with a GEO- Muse ID.
"""
import sys, json, time, re, difflib, urllib.request, urllib.parse, unicodedata
m = json.load(open(sys.argv[1])); cpath = sys.argv[2]
try: cache = json.load(open(cpath))
except FileNotFoundError: cache = {}
def nrm(s): return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower())
BACK = {"Ayia Napa": "Famagusta"}
# A pin is only kept if it is within 40 km of its district's main town, so a same-named place elsewhere is not used
CENTRE = {"Paphos": (34.78, 32.42), "Limassol": (34.70, 33.02), "Larnaca": (34.92, 33.62), "Nicosia": (35.15, 33.33), "Ayia Napa": (34.99, 33.95)}
def near(r, d):
    c = CENTRE.get(d); la, lo = float(r["lat"]), float(r["lon"])
    return c and ((la - c[0]) * 111) ** 2 + ((lo - c[1]) * 91) ** 2 < 40 ** 2
def look(q):
    if q in cache: return cache[q]
    u = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"q": q, "countrycodes": "cy", "format": "jsonv2", "limit": 3, "accept-language": "en"})
    rq = urllib.request.Request(u, headers={"User-Agent": "CyprusNightsImport/1.0 (venue pins for a Cyprus events map)"})
    time.sleep(1.1)
    try: cache[q] = json.load(urllib.request.urlopen(rq, timeout=20))
    except Exception as e: print("fail", q, e, file=sys.stderr); return []
    return cache[q]
# Names too vague to pin (chains with many branches, common words): left for Muse to place by hand
VAGUE = {"alphamega", "patio", "posh", "hangar", "alati", "dionysos", "centralnicosia", "kyklaminon", "coralstar", "curryhouse", "thewarehouse", "playlounge"}
places, added = {}, 0
for e in m["events"]:
    if e["venue"] or not e.get("venue_name") or not e.get("district"): continue
    key = (e["venue_name"], e["district"])
    if key not in places:
        base = re.split(r"[(,]", e["venue_name"])[0].strip()
        hit = None
        full = re.sub(r"\s*\(.*?\)", "", e["venue_name"]).strip()
        qs = [f"{full}, {BACK.get(e['district'], e['district'])}"]
        if base != full and (len(base) > 8 or " " in base): qs.append(f"{base}, {BACK.get(e['district'], e['district'])}")  # a lone short word like "Clubhouse" is too vague
        for q in qs:
            for r in look(q):
                nm = r.get("name") or ""
                if not near(r, e["district"]): continue
                close = difflib.SequenceMatcher(None, nrm(base), nrm(nm)).ratio() >= 0.75 or (len(nrm(nm)) > 6 and nrm(nm) in nrm(full))
                vill = re.search(r"village|square|plateia", base, re.I) and r.get("addresstype") in ("village", "town", "hamlet", "square", "suburb")
                if (close and r.get("place_rank", 0) >= 18) or vill:
                    hit = r; break
            if hit: break
        places[key] = hit and {"muse_id": "GEO-" + nrm(e["venue_name"])[:40] + "-" + nrm(e["district"])[:3], "name": base,
            "area": e["district"], "district": e["district"], "lat": float(hit["lat"]), "lng": float(hit["lon"]),
            "phone": None, "website": None, "bio": None, "kind": "event_venue", "hours": None, "hours_lines": [],
            "links": [], "tags": [], "checked": "", "winter": False, "feed": None}
        if places[key]:  # two names for the same building (e.g. "Pattihio Theatre" and "Pattihio Municipal Theatre") share one pin
            twin = next((v for v in places.values() if v and v is not places[key] and abs(v["lat"] - places[key]["lat"]) < 0.0005 and abs(v["lng"] - places[key]["lng"]) < 0.0005), None)
            if twin: places[key] = twin
            else: m["venues"].append(places[key]); added += 1
    if places[key]: e["venue"] = places[key]["muse_id"]
# Shows whose place still has no pin keep a pin-less place (kind event_venue, no coordinates), so they can be
# listed under "Shows at places not on the map yet" (bottom of the lists). When Muse adds a pin, a re-run moves them.
nopin = {}
for e in m["events"]:
    if e["venue"] or not e.get("venue_name") or not e.get("district"): continue
    mid = "NOPIN-" + nrm(e["venue_name"])[:40] + "-" + nrm(e["district"])[:3]
    if mid not in nopin:
        nopin[mid] = {"muse_id": mid, "name": re.sub(r"\s+", " ", e["venue_name"]).strip()[:120], "area": e["venue_name"][:120],
            "district": e["district"], "lat": None, "lng": None, "phone": None, "website": None, "bio": None, "kind": "event_venue",
            "hours": None, "hours_lines": [], "links": [], "tags": [], "checked": "", "winter": False, "feed": None}
        m["venues"].append(nopin[mid])
    e["venue"] = mid
json.dump(cache, open(cpath, "w"), ensure_ascii=False, indent=0)
json.dump(m, sys.stdout, ensure_ascii=False)
print(f"pins found for {added} of {len(places)} places; {len(nopin)} places without a pin yet; {sum(1 for e in m['events'] if not e['venue'])} shows with no place at all", file=sys.stderr)
