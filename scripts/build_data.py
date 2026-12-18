#!/usr/bin/env python3
"""Turn saved Strava connector pages into the site's data file.

Input:  data/raw/*.json   (pages from the Strava connector, saved by Claude)
Output: data/activities.js (what the website reads)

Privacy: this keeps only what the site needs. It drops GPS, maps, places,
weather, gear, and activity descriptions. No credentials are used or stored.

Run:  python3 scripts/build_data.py
"""
import glob
import json
import os
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "data", "activities.js")
META = os.path.join(RAW, "meta.json")  # optional: {"coverage_start": "...", "fetched_at": "..."}


STATES = {"Alabama":"AL","Alaska":"AK","Arizona":"AZ","Arkansas":"AR","California":"CA","Colorado":"CO","Connecticut":"CT","Delaware":"DE","District of Columbia":"DC","Florida":"FL","Georgia":"GA","Hawaii":"HI","Idaho":"ID","Illinois":"IL","Indiana":"IN","Iowa":"IA","Kansas":"KS","Kentucky":"KY","Louisiana":"LA","Maine":"ME","Maryland":"MD","Massachusetts":"MA","Michigan":"MI","Minnesota":"MN","Mississippi":"MS","Missouri":"MO","Montana":"MT","Nebraska":"NE","Nevada":"NV","New Hampshire":"NH","New Jersey":"NJ","New Mexico":"NM","New York":"NY","North Carolina":"NC","North Dakota":"ND","Ohio":"OH","Oklahoma":"OK","Oregon":"OR","Pennsylvania":"PA","Rhode Island":"RI","South Carolina":"SC","South Dakota":"SD","Tennessee":"TN","Texas":"TX","Utah":"UT","Vermont":"VT","Virginia":"VA","Washington":"WA","West Virginia":"WV","Wisconsin":"WI","Wyoming":"WY"}
HALF_M = 20990


def state_of(a):
    """Two-letter US state for half-marathon-length runs only. Nothing finer is kept."""
    if (a.get("summary", {}).get("distance") or 0) < HALF_M:
        return None
    loc = a.get("location_summary") or ""
    if "District of Columbia" in loc:
        return "DC"
    return STATES.get(loc.split(",")[-1].strip())


NO_TITLE = set()  # activity IDs whose bib in the half marathon club shows no title
HALF_EXTRAS = set()  # activity IDs to show in the half marathon club even when older than 12 months


def normalize(a):
    s = a.get("summary", {})
    has_gps = bool(a.get("location_summary"))
    manual = (s.get("distance") or 0) > 0 and (s.get("max_speed") or 0) == 0 and not s.get("avg_cadence")
    elev = s.get("elevation_gain")
    return {
        "id": str(a["id"]),
        "date": a["start_local"],
        "type": a.get("sport_type") or "Other",
        "name": a.get("name") or a.get("sport_type") or "Activity",
        "distance_m": round(s.get("distance") or 0, 1),
        "moving_s": int(s.get("moving_time") or 0),
        "elapsed_s": int(s.get("elapsed_time") or 0),
        # Elevation only counts when the activity had GPS. Treadmill and
        # manual entries report 0, which means "not recorded", not "flat".
        "elev_m": round(elev, 1) if (elev is not None and has_gps) else None,
        "cadence": round(s["avg_cadence"], 1) if s.get("avg_cadence") else None,
        "effort": s.get("relative_effort"),
        "calories": s.get("total_calories"),
        "kudos": s.get("kudos_count", 0),
        "gear": a.get("gear_id"),
        "prs": s.get("pr_count", 0),
        "manual": manual,
        "indoor": (not has_gps) and not manual,
        "half": str(a["id"]) in HALF_EXTRAS,
        "notitle": str(a["id"]) in NO_TITLE,
        "state": state_of(a),
    }


def main():
    acts = {}
    if os.path.exists(META):
        _m = json.load(open(META))
        HALF_EXTRAS.update(str(x) for x in _m.get("half_extras", []))
        NO_TITLE.update(str(x) for x in _m.get("half_no_title", []))
    files = [p for p in sorted(glob.glob(os.path.join(RAW, "*.json"))) if not p.endswith(("meta.json", "best_efforts.json", "gear.json"))]
    for path in files:
        if path.endswith("meta.json"):
            continue
        page = json.load(open(path))
        for a in page.get("activities", []):
            acts[str(a["id"])] = normalize(a)  # later files win
    rows = sorted(acts.values(), key=lambda r: r["date"], reverse=True)
    meta = json.load(open(META)) if os.path.exists(META) else {}
    meta.update({
        "source": "Strava connector (read-only, through Claude)",
        "built_at": datetime.now().isoformat(timespec="seconds"),
        "count": len(rows),
        "oldest": rows[-1]["date"] if rows else None,
        "newest": rows[0]["date"] if rows else None,
        "units": "imperial",
    })
    with open(OUT, "w") as f:
        f.write("// Built by scripts/build_data.py. Private: do not publish.\n")
        f.write("window.STRAVA_META = " + json.dumps(meta, indent=1) + ";\n")
        bests_path = os.path.join(RAW, "best_efforts.json")
        bests = json.load(open(bests_path)) if os.path.exists(bests_path) else None
        f.write("window.STRAVA_BESTS = " + json.dumps(bests) + ";\n")
        gear_path = os.path.join(RAW, "gear.json")
        shoes = None
        if os.path.exists(gear_path):
            g = json.load(open(gear_path))
            shoes = {"fetched_at": g.get("fetched_at"), "shoes": [
                {"id": x["gear_id"]["id"], "brand": (x.get("brand") or "").strip(), "model": (x.get("model_name") or "").strip(),
                 "nickname": (x.get("name") or "").strip(), "retired": bool(x.get("retired")), "distance_m": x.get("total_distance") or 0}
                for x in g.get("gear", []) if x["gear_id"]["gear_type"] == "Shoe"]}
        f.write("window.STRAVA_SHOES = " + json.dumps(shoes) + ";\n")
        f.write("window.STRAVA_ACTIVITIES = " + json.dumps(rows, separators=(",", ":")) + ";\n")
    print(f"Wrote {len(rows)} activities from {len(files)} file(s) to data/activities.js")
    print(f"Range: {meta['oldest']} to {meta['newest']}")


if __name__ == "__main__":
    main()
