#!/usr/bin/env python3
"""Build close-up street and building files for a district town from OpenStreetMap
(via an Overpass server), in the same compact format as public/data/roads_paphos.json:
  roads: [[category, [dx, dy, dx, dy, ...]], ...]  buildings: [[dx, dy, ...], ...]
x = (lng - 32) * 1e5, y = (lat - 34) * 1e5, each point stored as the change from the last.
Usage: python3 tools/street_maps.py limassol   (writes public/data/roads_limassol.json, bld_limassol.json)
Map data © OpenStreetMap contributors (ODbL)."""
import sys, json, time, urllib.request, urllib.parse
REGIONS = {  # south, west, north, east
    "limassol": (34.635, 32.97, 34.735, 33.14),
    "larnaca": (34.875, 33.575, 34.965, 33.665),
    "nicosia": (35.115, 33.30, 35.20, 33.42),
    "ayianapa": (34.965, 33.92, 35.06, 34.09),
}
SERVER = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
CAT = {"motorway": "M", "motorway_link": "M", "trunk": "T", "trunk_link": "T", "primary": "P", "primary_link": "P",
       "secondary": "S", "secondary_link": "S", "tertiary": "3", "tertiary_link": "3", "pedestrian": "p",
       "residential": "R", "living_street": "R", "unclassified": "U", "service": "v",
       "footway": "f", "path": "f", "steps": "f", "cycleway": "f", "track": "f"}

def q(query):
    for attempt in range(4):
        try:
            rq = urllib.request.Request(SERVER, urllib.parse.urlencode({"data": query}).encode(), {"User-Agent": "CyprusNightsMap/1.0 (street map build)"})
            return json.load(urllib.request.urlopen(rq, timeout=300))["elements"]
        except Exception as e:
            print("retry", e, file=sys.stderr); time.sleep(20 * (attempt + 1))
    raise SystemExit("Overpass failed")

def enc(geom):
    out, px, py = [], 0, 0
    for p in geom:
        x, y = round((p["lon"] - 32) * 1e5), round((p["lat"] - 34) * 1e5)
        if out and x == px and y == py: continue
        out += [x - px, y - py]; px, py = x, y
    return out

name = sys.argv[1]; s, w, n, e = REGIONS[name]; bb = f"({s},{w},{n},{e})"
roads = [[CAT[x["tags"]["highway"]], enc(x["geometry"])] for x in q(f'[out:json][timeout:240];way["highway"]{bb};out tags geom;')
         if x.get("geometry") and x["tags"].get("highway") in CAT]
blds = [enc(x["geometry"]) for x in q(f'[out:json][timeout:240];way["building"]{bb};out geom;') if x.get("geometry") and len(x["geometry"]) >= 4]
json.dump(roads, open(f"public/data/roads_{name}.json", "w"), separators=(",", ":"))
json.dump(blds, open(f"public/data/bld_{name}.json", "w"), separators=(",", ":"))
print(name, len(roads), "roads,", len(blds), "buildings", file=sys.stderr)
