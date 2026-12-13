#!/usr/bin/env python3
"""Turn your Strava data export into the site's data file.

1. On Strava: Settings > My Account > Download or Delete Your Account >
   Request Your Archive. Strava emails you a zip.
2. Unzip it into a folder named export/ inside this project.
3. Run:  python3 scripts/import_strava_export.py

Input:  export/activities.csv (and export/shoes.csv if it is there)
Output: data/activities.js

Options:
  --months 12      only keep the last N months (default: everything)
  --hide-names     replace activity names with the sport, like "Run"
  --tz America/Los_Angeles   time zone for dates (default: this computer's)

Privacy: this reads only the CSV files. It never opens GPS files, and it keeps
only dates, sport, distance, time, elevation and shoe. No passwords or tokens.
"""
import argparse
import csv
import json
import os
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # Python 3.8
    ZoneInfo = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "activities.js")


def num(v):
    try:
        return float(str(v).replace(",", ""))
    except (TypeError, ValueError):
        return None


def parse_date(s):
    s = (s or "").strip()
    for fmt in ("%b %d, %Y, %I:%M:%S %p", "%b %d, %Y %I:%M:%S %p", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", default=os.path.join(ROOT, "export"))
    ap.add_argument("--months", type=int, default=0)
    ap.add_argument("--hide-names", action="store_true")
    ap.add_argument("--tz", default="")
    args = ap.parse_args()

    tz = ZoneInfo(args.tz) if (args.tz and ZoneInfo) else None
    path = os.path.join(args.export, "activities.csv")
    if not os.path.exists(path):
        raise SystemExit(f"Could not find {path}. Unzip your Strava archive into export/ first.")

    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.reader(f)
        head = [h.strip().lower() for h in next(reader)]
        data = list(reader)

    def col(name, last=False):
        idx = [i for i, h in enumerate(head) if h == name]
        return (idx[-1] if last else idx[0]) if idx else None

    c_id, c_date, c_name, c_type = col("activity id"), col("activity date"), col("activity name"), col("activity type")
    if None in (c_id, c_date, c_type):
        raise SystemExit("This does not look like activities.csv from a Strava archive.")
    c_km, c_m = col("distance"), col("distance", last=True)
    c_mov, c_ela, c_elev = col("moving time"), col("elapsed time"), col("elevation gain")
    c_cad, c_cal, c_gear, c_file = col("average cadence"), col("calories"), col("activity gear"), col("filename")

    # Shoes: names from shoes.csv, distance added up from activities.
    shoes, by_name = [], {}
    shoes_path = os.path.join(args.export, "shoes.csv")
    if os.path.exists(shoes_path):
        with open(shoes_path, newline="", encoding="utf-8-sig") as f:
            for i, r in enumerate(csv.DictReader(f)):
                r = {k.strip().lower(): (v or "").strip() for k, v in r.items() if k}
                brand, model, nick = r.get("shoe brand", ""), r.get("shoe model", ""), r.get("shoe name", "")
                s = {"id": f"s{i + 1}", "brand": brand, "model": model, "nickname": nick, "retired": False, "distance_m": 0}
                shoes.append(s)
                for key in {nick, f"{brand} {model}".strip(), model}:
                    if key:
                        by_name[key.lower()] = s

    cutoff = datetime.now(timezone.utc) - timedelta(days=30.44 * args.months) if args.months else None
    get = lambda r, c: r[c] if c is not None and c < len(r) else ""
    rows = []
    for r in data:
        d = parse_date(get(r, c_date))
        if not d or not get(r, c_id):
            continue
        if cutoff and d < cutoff:
            continue
        local = d.astimezone(tz) if tz else d.astimezone()
        m = num(get(r, c_m)) if c_m != c_km else None
        if not m or m <= 0:
            m = (num(get(r, c_km)) or 0) * 1000
        typ = (get(r, c_type) or "Other").replace(" ", "")
        elev = num(get(r, c_elev))
        manual = not get(r, c_file) and m > 0
        gear = by_name.get(get(r, c_gear).strip().lower()) if c_gear is not None else None
        if gear:
            gear["distance_m"] += m
        rows.append({
            "id": str(get(r, c_id)), "date": local.strftime("%Y-%m-%dT%H:%M:%S"), "type": typ,
            "name": typ if args.hide_names else (get(r, c_name) or typ),
            "distance_m": round(max(0, m), 1),
            "moving_s": int(num(get(r, c_mov)) or num(get(r, c_ela)) or 0),
            "elapsed_s": int(num(get(r, c_ela)) or 0),
            "elev_m": round(elev, 1) if elev and elev > 0 else None,
            "cadence": num(get(r, c_cad)) or None, "effort": None,
            "calories": num(get(r, c_cal)) or None, "kudos": 0,
            "gear": gear["id"] if gear else None, "prs": 0, "manual": manual, "indoor": False,
        })
    if not rows:
        raise SystemExit("No activities found in that date range.")
    rows.sort(key=lambda x: x["date"], reverse=True)
    now = datetime.now().isoformat(timespec="seconds")
    meta = {"source": "Strava data export (activities.csv)", "fetched_at": now, "built_at": now,
            "coverage_start": rows[-1]["date"], "strava_since": int(rows[-1]["date"][:4]),
            "count": len(rows), "oldest": rows[-1]["date"], "newest": rows[0]["date"], "units": "imperial"}
    shoes_out = {"fetched_at": now, "shoes": [s for s in shoes if s["distance_m"] > 0]} if shoes else None
    with open(OUT, "w") as f:
        f.write("// Built by scripts/import_strava_export.py from your Strava archive.\n")
        f.write("window.STRAVA_META = " + json.dumps(meta, indent=1) + ";\n")
        f.write("window.STRAVA_BESTS = null; // the export has no best efforts; the Records section hides\n")
        f.write("window.STRAVA_SHOES = " + json.dumps(shoes_out) + ";\n")
        f.write("window.STRAVA_ACTIVITIES = " + json.dumps(rows, separators=(",", ":")) + ";\n")
    print(f"Wrote {len(rows)} activities to data/activities.js")
    print(f"Range: {meta['oldest'][:10]} to {meta['newest'][:10]}")


if __name__ == "__main__":
    main()
