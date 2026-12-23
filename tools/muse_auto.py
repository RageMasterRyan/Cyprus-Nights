#!/usr/bin/env python3
"""Automatic import of Muse's files (run by .github/workflows/muse-import.yml; you can also run it by hand).

    python3 -I tools/muse_auto.py plan   <muse-file.json> <check-result.json> <plan.json> [app_folder]
    python3 -I tools/muse_auto.py sql    <plan.json>                                   > run.sql   (by hand only: psql "$DB_URL" -f run.sql)
    python3 -I tools/muse_auto.py report <check-result.json> <plan.json> <db-reply.json> <results/run_id.json>

The check result comes from tools/muse_check.py, the same checker used by hand. "plan" turns the rows it accepted into:
  * payload: adds that public._muse_upsert already handles (new places, acts, shows, deals, fixtures, showing rules);
  * items:   one change each, marked "auto" (goes in by itself) or "hold" (an admin decides in Admin → Muse);
  * checks:  every health row's status, kept so "no sign of it three checks in a row" can be spotted;
  * listing_places: what Muse found out about places that listings name and the app didn't know (migration 252). After any
             file the database looks again at the shows it had turned down, and for shows it has twice.
The database (supabase/migrations/199_muse_auto_import.sql) checks every auto item again before applying it.

What goes in by itself follows the table in docs/discovery/MUSE_BRIEF.md section 5. In short:
  open 75+            hours, phone, website, links, tags, calendar feed apply, and a show-only place becoming a bar,
                      restaurant, café or taverna; renames, pin moves and other type changes wait for an admin
  open below 75       changes wait for an admin (the row still counts as checked)
  permanently_closed  90+ with evidence: off the map (kept in Admin → Removed); below 90: admin
  seasonal/temporary  75+: closed until the day before "reopens" (or 90 days, to be checked again), but never on a night with
                      a show (closed_days below); below 75, or when its shows contradict the closure: admin
  duplicate           merged only if the app's duplicate rule agrees (checked in the database); otherwise admin
  show change/cancel  applied unless the bar posted the show or the owner manages the place
If a file would change more than LIMITS below, nothing in it goes in: it waits whole for an admin to let it in.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from muse_check import night
from muse_json_import import build, day, source_label, DAYS
from muse_import import app_week, lines

# The safety limit: more than this many of one kind in one file and the whole file waits for an admin.
LIMITS = {"venue_merge": 30, "venue_remove": 10, "venue_close": 40, "hours": 100, "event_cancel": 30, "event_change": 60, "showing_cancel": 60, "all_items": 400}
AUTO_FIELDS = ("hours", "phone", "website", "add_links", "remove_links", "add_tags", "remove_tags")
SHOW_ONLY_TO = ("bar", "restaurant", "cafe", "taverna")
ADMIN_FIELDS = {"name": "Rename", "kind": "Change the type of", "location": "Move the pin for"}


def load(p): return json.load(open(p, encoding="utf-8"))


def in_words(iso):
    """2027-03-27 -> 27 March 2027 (the closing note is shown on the place's page)."""
    import datetime
    d = datetime.date.fromisoformat(iso)
    return f"{d.day} {d:%B %Y}"


def days_on(iso, n):
    import datetime
    return (datetime.date.fromisoformat(iso) + datetime.timedelta(days=n)).isoformat()


def closed_days(first, last, shows):
    """The first and last day a place is closed, given the dates of the shows listed there: nobody is closed on a show night.
    Shows in the first three weeks come before the closure (Castle Club was "closed for the winter" during its own holiday
    parties, December 2026); a later show ends it the day before. None when that leaves less than two weeks: then the shows
    and the closure contradict each other and a person has to look."""
    inside = sorted({d for d in shows if first <= d <= last})
    if not inside: return first, last
    soon = [d for d in inside if d <= days_on(first, 21)]
    later = [d for d in inside if d > days_on(first, 21)]
    a = days_on(soon[-1], 1) if soon else first
    b = days_on(later[0], -1) if later else last
    return (a, b) if b >= days_on(a, 13) else None


def plan(path, res_path, out_path, app_dir="muse/app"):
    res = load(res_path)
    try: f = load(path)
    except Exception: f = {}  # not JSON: the check result already says so
    p = {"run_id": f.get("run_id"), "kind": "daily" if f.get("format") == "cyprus-nights-daily" else "health",
         "payload": {}, "items": [], "checks": [], "over_limit": None}
    if not res.get("usable"):
        p["unusable"] = True
        json.dump(p, open(out_path, "w"), ensure_ascii=False, indent=1); return p
    V = {v["venue_id"]: v for v in load(os.path.join(app_dir, "venues.json"))["venues"]}
    E = {e["app_event_id"]: e for e in load(os.path.join(app_dir, "events.json"))["events"]}
    FX = {x["fixture_id"]: x for x in load(os.path.join(app_dir, "fixtures.json"))["fixtures"]}
    newV = {r["id"]: r for r in f.get("new_places", [])}
    newF = {r["id"]: r for r in f.get("fixtures", [])}
    bad = {(r["section"], r["row"]) for r in res["rows"]}
    fx = res.get("id_fixes", {}); resolved = res.get("resolved", {})
    vid = lambda x: resolved.get(fx.get(x, x), fx.get(x, x))
    vname = lambda x: (V.get(x) or newV.get(x) or {}).get("name", x)
    items = p["items"]

    def add(kind, label, decision="auto", reason=None, **kw):
        items.append({"key": f"{kind}:{len(items)}", "kind": kind, "label": label[:200], "decision": decision, "reason": reason, **kw})

    if p["kind"] == "daily":
        p["payload"], _ = build(f, res)
        p["listing_places"] = res.get("listing_places", [])
        for i, r in enumerate(f.get("events", [])):
            if ("events", i) in bad or r.get("action") == "add": continue
            e = E.get(r.get("app_event_id"), {}); t = e.get("title") or r.get("title") or "a show"
            if r["action"] == "cancel":
                add("event_cancel", f"Cancel “{t}” ({e.get('date', '?')}) at {vname(e.get('venue_id'))}", event_id=r["app_event_id"],
                    source_url=r.get("source_url"))
            elif r["action"] == "change":
                bits = [f"Price: {r['price']}"] if r.get("price") else []
                if r.get("ticket_url"): bits.append(f"Tickets: {r['ticket_url']}")
                s = {"venue_id": vid(r["venue_id"]), "title": r["title"].strip()[:120], "date": night(r["date"], r["start"]),
                     "time": r["start"] + ("–" + r["end"] if r.get("end") else ""), "descr": " · ".join(bits),
                     "source": source_label(r), "source_url": r["source_url"]}
                if r.get("act_ids"): s["act_ids"] = r["act_ids"]
                add("event_change", f"Update “{t}” at {vname(e.get('venue_id'))}: now “{s['title']}”, {s['date']} {s['time']} at {vname(s['venue_id'])}",
                    event_id=r["app_event_id"], set=s)
        for i, r in enumerate(f.get("showings", [])):
            if ("showings", i) in bad: continue
            fxr = FX.get(r["fixture_id"]) or newF.get(r["fixture_id"]) or {}
            what = fxr.get("title") or f"{fxr.get('home')} vs {fxr.get('away')}"
            add("showing_add" if r["action"] == "add" else "showing_cancel",
                f"{vname(vid(r['venue_id']))} {'shows' if r['action'] == 'add' else 'no longer shows'} {what}",
                venue_id=vid(r["venue_id"]), fixture=r["fixture_id"], source=source_label(r),
                source_url=r.get("source_url"))
        for i, r in enumerate(f.get("fixtures", [])):
            if ("fixtures", i) in bad or r.get("status", "scheduled") == "scheduled": continue
            add("fixture_status", f"{r.get('title') or str(r.get('home')) + ' vs ' + str(r.get('away'))}: {r['status']}", ref=r["id"], status=r["status"])
        for i, r in enumerate(f.get("deals", [])):
            if ("deals", i) in bad or r.get("action") != "end": continue
            add("deal_end", f"End the deal “{r.get('title') or r.get('app_deal_id')}” at {vname(vid(r.get('venue_id')))}", deal_id=r["app_deal_id"])
    else:
        rd = f.get("run_date")
        for i, r in enumerate(f.get("venues", [])):
            if ("venues", i) in bad: continue
            v_id = vid(r["venue_id"]); st = r["status"]; c = r.get("confidence") or 0; nm = vname(v_id)
            p["checks"].append({"venue_id": v_id, "checked": r.get("checked") or rd, "status": st, "confidence": c})
            ch = dict(r.get("changes") or {}); app = V.get(v_id, {})
            if "hours" in ch and ch["hours"].get("value") == app.get("hours"): ch.pop("hours")  # same as the app already has
            if st == "open":
                sure = c >= 75
                s = {}
                for k in AUTO_FIELDS:
                    if k not in ch: continue
                    val = ch[k].get("value")
                    if k == "hours":
                        hs = [day(val[d]) for d in DAYS]; s["hours"] = app_week(hs); s["hours_lines"] = lines(hs)
                    else: s[k] = val
                if s:
                    desc = "; ".join(("hours " + ", ".join(s["hours_lines"])) if k == "hours" else f"{k.replace('_', ' ')} {s[k]}" for k in s if k != "hours_lines")
                    add("venue_set", f"{nm}: {desc}", "auto" if sure else "hold", None if sure else f"Muse is only {c}% sure the place is open",
                        venue_id=v_id, set=s, source_url=ch.get("hours", {}).get("source_url"))
                if "calendar_feed" in ch and ch["calendar_feed"].get("value"):
                    add("venue_feed", f"{nm}: calendar feed {ch['calendar_feed']['value']}", "auto" if sure else "hold",
                        None if sure else f"Muse is only {c}% sure the place is open", venue_id=v_id, url=ch["calendar_feed"]["value"])
                # A show-only place that's really a bar, restaurant, café or taverna changes type by itself (owner, 20 Dec 2026).
                kv = (ch.get("kind") or {}).get("value")
                if sure and app.get("kind") == "event_venue" and kv in SHOW_ONLY_TO:
                    add("venue_set", f"{nm}: type {kv} (was show-only)", venue_id=v_id, set={"kind": kv}, source_url=ch["kind"].get("source_url"))
                    ch.pop("kind")
                for k, verb in ADMIN_FIELDS.items():
                    if k not in ch: continue
                    val = ch[k].get("value")
                    s2 = {"lat": val["lat"], "lng": val["lng"]} if k == "location" else {k: val}
                    add("venue_set", f"{verb} {nm}" + ("" if k == "location" else f" to “{val}”"), "hold",
                        "Name, type and pin changes are checked by a person" + ("" if sure else f" (and Muse is only {c}% sure)"),
                        venue_id=v_id, set=s2, source_url=ch[k].get("source_url"))
            elif st == "permanently_closed":
                ok = c >= 90 and r.get("evidence")
                add("venue_remove", f"Take {nm} off the map: closed for good", "auto" if ok else "hold",
                    None if ok else f"Muse is {c}% sure it has closed for good (90 needed)", venue_id=v_id,
                    note=("Closed for good (Muse " + (r.get("checked") or rd) + "): " + " ".join(r.get("evidence") or [])[:200]))
            elif st in ("seasonal_closed", "temporarily_closed"):
                first = r.get("checked") or rd
                last = days_on(r["reopens"], -1) if r.get("reopens") else days_on(rd, 90)  # the last closed day, not the first open one
                if last < first: continue  # it reopens today
                # Matches don't count: the app lists them by itself from a bar's sports rule.
                shows = [e["date"] for e in E.values() if e.get("venue_id") == v_id and not e.get("fixture_id")]
                span = closed_days(first, last, shows)
                a, b = span or (first, last)
                note = ("Closed for the season" if st == "seasonal_closed" else "Closed for now") + \
                       ("" if b != last else f", reopening {in_words(r['reopens'])}" if r.get("reopens") else " (no reopening date yet; check nearer the time)")
                here = sorted(d for d in shows if first <= d <= last)
                why = f"Muse is only {c}% sure" if c < 75 else None if span else \
                      f"It has {len(here)} show{'' if len(here) == 1 else 's'} listed in that time, the next on {in_words(here[0])}"
                add("venue_close", f"Close {nm} from {in_words(a)} to {in_words(b)}", "hold" if why else "auto", why, venue_id=v_id, **{"from": a, "to": b, "note": note})
            elif st == "duplicate":
                keep = vid(r["duplicate_of"])
                add("venue_merge", f"Merge {nm} into {vname(keep)}", keep=keep, drop=v_id)
    counts = {}
    for it in items:
        if it["decision"] != "auto": continue
        k = "hours" if it["kind"] == "venue_set" and "hours" in it.get("set", {}) else it["kind"]
        counts[k] = counts.get(k, 0) + 1
    counts["all_items"] = len(items)
    over = [f"{n} {k.replace('_', ' ')} (limit {LIMITS[k]})" for k, n in counts.items() if k in LIMITS and n > LIMITS[k]]
    if over: p["over_limit"] = "This file would make more changes than the safety limit allows: " + ", ".join(over)
    json.dump(p, open(out_path, "w"), ensure_ascii=False, indent=1)
    return p


def sql(plan_path):
    body = open(plan_path, encoding="utf-8").read()
    tag = "MUSEPLAN"
    while f"${tag}$" in body: tag += "X"
    print(f"select public._muse_run(${tag}${body}${tag}$::jsonb);")


def report(res_path, plan_path, reply_path, out_path):
    res, p = load(res_path), load(plan_path)
    try: reply = load(reply_path) if reply_path and os.path.getsize(reply_path) else {}
    except (OSError, ValueError): reply = {}
    # Only files without an answer in muse/results/ get this far. "Already imported" with its report therefore means an earlier try
    # reached the database but was cut off before its answer was written: that report is the answer.
    if reply.get("already") and reply.get("report"): reply = reply["report"]
    elif reply.get("already") and reply.get("status") == "held": reply = {"held": True, "why": "it changes more than one file may change by itself"}
    if p.get("unusable"):
        res["imported"] = {"mode": "automatic", "result": "Nothing imported: the file as a whole isn't usable (see file)."}
        nxt = "Fix the problems listed under file, then upload the file again with the next run letter (-b, -c…)."
    elif reply.get("already"):
        res["imported"] = {"mode": "automatic", "result": "This run_id was imported before; nothing done again. Use a new run letter for a new file."}
        nxt = "No action needed (if this was a new file, give it the next run letter)."
    elif reply.get("held"):
        res["imported"] = {"mode": "automatic", "result": "Waiting for the owner: " + reply.get("why", "")}
        nxt = "No action needed now. The owner will look at this file; check muse/app/decisions.json and the next result."
    else:
        outs = reply.get("items", [])
        held = [o for o in outs if str(o.get("outcome", "")).startswith("hold:")]
        res["imported"] = {"mode": "automatic", "adds": reply.get("imported"),
                           "applied": [o for o in outs if str(o.get("outcome", "")).startswith("done:")],
                           "nothing_to_do": [o for o in outs if str(o.get("outcome", "")).startswith("skip:")],
                           "held_for_owner": held, "held_count": reply.get("held_for_admin", len(held))}
        if reply.get("listing_places"): res["imported"]["listing_places"] = reply["listing_places"]
        back, dup = reply.get("again") or {}, reply.get("duplicates") or {}
        if back.get("new"): res["imported"]["shows_brought_back"] = {"new": back["new"], "places": back.get("places")}
        if dup.get("merged"): res["imported"]["shows_merged_as_duplicates"] = dup["merged"]
        if res.get("rows"):
            nxt = "Fix the rows listed under rows (keep the same IDs) and send them again in your next run."
        elif held:
            nxt = "Nothing to fix. Some changes are waiting for the owner; their decisions appear in muse/app/decisions.json."
        else:
            nxt = "No action needed."
    res["next_action"] = nxt
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    json.dump(res, open(out_path, "w"), ensure_ascii=False, indent=1)
    print(nxt)


if __name__ == "__main__":
    cmd, *a = sys.argv[1:]
    if cmd == "plan":
        pl = plan(*a)
        print(f"{pl['run_id']}: {len(pl['items'])} items, {sum(1 for i in pl['items'] if i['decision'] == 'hold')} held"
              + (f"; OVER LIMIT: {pl['over_limit']}" if pl.get("over_limit") else "") + ("; UNUSABLE" if pl.get("unusable") else ""), file=sys.stderr)
    elif cmd == "sql": sql(*a)
    elif cmd == "report": report(*a)
    else: sys.exit(__doc__)
