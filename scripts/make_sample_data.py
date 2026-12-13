#!/usr/bin/env python3
"""Make a year of made-up activities so the site has something to show.

Output: data/activities.js (overwrites it)
Run:    python3 scripts/make_sample_data.py

Every number here is fake. Replace it with your own data using
scripts/import_strava_export.py or scripts/build_data.py.
"""
import json
import os
import random
from datetime import date, datetime, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "activities.js")
MI = 1609.344


def main():
    rnd = random.Random(42)
    today = date.today()
    start = today - timedelta(days=364)
    shoes = [
        {"id": "s1", "brand": "Brand A", "model": "Daily Trainer", "nickname": "", "retired": False, "distance_m": 0},
        {"id": "s2", "brand": "Brand B", "model": "Long Run Max", "nickname": "", "retired": False, "distance_m": 0},
        {"id": "s3", "brand": "Brand C", "model": "Race Flyer", "nickname": "", "retired": False, "distance_m": 0},
        {"id": "s4", "brand": "Brand A", "model": "Old Faithful", "nickname": "", "retired": True, "distance_m": 410 * MI},
    ]
    rows, n = [], 0
    d = start
    while d <= today:
        wd = d.weekday()  # 0 = Monday
        week = (d - start).days // 7
        build = 1 + 0.4 * (week % 16) / 16  # slow build, then reset
        hour = 6 if wd < 5 else 8
        act = None
        if wd in (1, 3) and rnd.random() < 0.9:
            mi = rnd.uniform(4, 6) * build
            act = ("Run", "Morning Run", mi, rnd.uniform(9.3, 10.2), "s1")
        elif wd == 5 and rnd.random() < 0.85:
            mi = rnd.uniform(3, 4.5)
            act = ("Run", "Easy shakeout", mi, rnd.uniform(10.0, 11.0), "s1")
        elif wd == 6 and rnd.random() < 0.9:
            mi = min(13.3, rnd.uniform(7, 10) * build)
            act = ("Run", "Sunday long run", mi, rnd.uniform(9.6, 10.6), "s2")
        elif wd == 2 and rnd.random() < 0.5:
            mi = rnd.uniform(10, 20)
            act = ("Ride", "Evening Ride", mi, rnd.uniform(3.6, 4.4), None)
        elif wd == 0 and rnd.random() < 0.4:
            mi = rnd.uniform(1.5, 3)
            act = ("Walk", "Lunch Walk", mi, rnd.uniform(17, 20), None)
        if act:
            typ, name, mi, pace, gear = act
            if typ == "Run" and wd == 6 and week % 8 == 7:
                name, mi, pace, gear = "Sample Half Marathon", 13.15, rnd.uniform(8.6, 9.1), "s3"
            n += 1
            moving = int(mi * pace * 60)
            when = datetime(d.year, d.month, d.day, hour, rnd.randint(0, 50), rnd.randint(0, 59))
            elev = round(mi * rnd.uniform(8, 25), 1) if typ != "Walk" else round(mi * 5, 1)
            rows.append({
                "id": f"sample{n}", "date": when.isoformat(), "type": typ, "name": name,
                "distance_m": round(mi * MI, 1), "moving_s": moving, "elapsed_s": int(moving * rnd.uniform(1.0, 1.08)),
                "elev_m": elev, "cadence": round(rnd.uniform(80, 88), 1) if typ == "Run" else None,
                "effort": None, "calories": None, "kudos": rnd.randint(0, 12), "gear": gear,
                "prs": 1 if name == "Sample Half Marathon" else 0, "manual": False, "indoor": False,
            })
            for s in shoes:
                if s["id"] == gear:
                    s["distance_m"] += mi * MI
        d += timedelta(days=1)
    rows.sort(key=lambda r: r["date"], reverse=True)
    now = datetime.now().isoformat(timespec="seconds")
    meta = {"source": "Sample data (made up)", "fetched_at": now, "built_at": now,
            "coverage_start": start.isoformat() + "T00:00:00", "strava_since": today.year - 3,
            "count": len(rows), "oldest": rows[-1]["date"], "newest": rows[0]["date"], "units": "imperial"}
    y = today.year
    bests = {"fetched_at": now, "year": y,
             "all_time": [{"type": "FastestMile", "seconds": 452, "date": f"{y - 1}-05-10"},
                          {"type": "Fastest5k", "seconds": 1560, "date": f"{y - 1}-06-01"},
                          {"type": "Fastest10k", "seconds": 3300, "date": f"{y - 2}-10-20"},
                          {"type": "FastestHalfMarathon", "seconds": 7040, "date": f"{y - 1}-09-14"}],
             "this_year": [{"type": "FastestMile", "seconds": 470, "date": f"{y}-04-02"},
                           {"type": "Fastest5k", "seconds": 1610, "date": f"{y}-03-15"},
                           {"type": "Fastest10k", "seconds": 3390, "date": f"{y}-03-15"},
                           {"type": "FastestHalfMarathon", "seconds": 7150, "date": f"{y}-05-04"}]}
    with open(OUT, "w") as f:
        f.write("// Sample data made by scripts/make_sample_data.py. All made up.\n")
        f.write("window.STRAVA_META = " + json.dumps(meta, indent=1) + ";\n")
        f.write("window.STRAVA_BESTS = " + json.dumps(bests) + ";\n")
        f.write("window.STRAVA_SHOES = " + json.dumps({"fetched_at": now, "shoes": shoes}) + ";\n")
        f.write("window.STRAVA_ACTIVITIES = " + json.dumps(rows, separators=(",", ":")) + ";\n")
    print(f"Wrote {len(rows)} sample activities to data/activities.js")


if __name__ == "__main__":
    main()
