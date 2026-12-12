"""Turns data/seed_export.json (dumped from the running prototype) into supabase/seed.sql.
Run from the repo root: python3 data/make_seed_sql.py
Excludes entries that are not bars (associations, orchestras, cinema, festivals, estates...)."""
import json
EXCLUDE = {"v1382","v1445","v1601","v1659","v1694","v1760","v1762","v1838","v1806","v708","v773"}
d = json.load(open("data/seed_export.json"))
def q(x):
    if x is None: return "null"
    if isinstance(x, (int, float)): return str(x)
    return "'" + str(x).replace("'", "''") + "'"
rows = []
for v in d["venues"]:
    if v["id"] in EXCLUDE: continue
    hl = "null" if not v["hours_lines"] else "array[" + ",".join(q(h) for h in v["hours_lines"]) + "]::text[]"
    hrs = "null" if not v["hours"] else q(json.dumps(v["hours"])) + "::jsonb"
    site = None  # website URLs are not known yet; the old field only held a status string
    rows.append(f"({q(v['id'])},{q(v['name'])},{q(v['area'])},{q(v['district'])},{q(v['lat'])},{q(v['lng'])},{q(v['phone'] or None)},{q(site)},{q(v['tier'])},{q(v['source'] or None)},{q(v['level'] or None)},{hrs},{hl},{'true' if v['seed'] else 'false'})")
sql = "insert into public.venues (id,name,area,district,lat,lng,phone,website,tier,source,level,hours,hours_lines,seed) values\n" + ",\n".join(rows) + ";\n"
sql += "insert into public.acts (id,name,descr,slot,home_venue) values\n" + ",\n".join(f"({q(a['id'])},{q(a['name'])},{q(a['descr'])},{q(a['slot'] or None)},{q(a['venue'])})" for a in d["acts"]) + ";\n"
sql += "insert into public.events (venue_id,act_ids,title,event_date,time_text) values\n" + ",\n".join(f"({q(e['venue'])},array[{','.join(q(a) for a in e['acts'])}]::text[],{q(e['title'])},{q(e['date'])},{q(e['time'])})" for e in d["events"]) + ";\n"
open("supabase/seed.sql", "w").write(sql)
print(len(rows), "venues,", len(d["acts"]), "acts,", len(d["events"]), "events")
