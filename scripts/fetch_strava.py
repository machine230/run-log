#!/usr/bin/env python3
"""Download your recent Strava activities and shoes with the Strava API.

Used by the auto refresh (.github/workflows/refresh.yml), and you can run it
yourself too. It saves files in data/raw/ in the same shape build_data.py reads,
then you run build_data.py to rebuild data/activities.js.

It needs three values from your own Strava API app, passed as environment
variables. Never write them into a file in this project.

  STRAVA_CLIENT_ID       from strava.com/settings/api
  STRAVA_CLIENT_SECRET   from strava.com/settings/api
  STRAVA_REFRESH_TOKEN   from scripts/strava_auth.py (one time)

Privacy: it never saves GPS routes, maps, or start and end points. It keeps
only the city and state names Strava gives, so the states map can work.

Run:  python3 scripts/fetch_strava.py --months 12
"""
import argparse
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
API = "https://www.strava.com/api/v3"
# Strava stores one leg's steps per minute for these. The site shows both legs.
STEP_SPORTS = {"Run", "TrailRun", "VirtualRun", "Walk", "Hike"}


def post(url, data):
    req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode(), method="POST")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def get(path, token, **params):
    url = f"{API}{path}" + (f"?{urllib.parse.urlencode(params)}" if params else "")
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def access_token():
    need = ("STRAVA_CLIENT_ID", "STRAVA_CLIENT_SECRET", "STRAVA_REFRESH_TOKEN")
    missing = [k for k in need if not os.environ.get(k)]
    if missing:
        print("Missing " + ", ".join(missing) + ". See the README section on auto refresh. Nothing changed.")
        sys.exit(0)
    t = post("https://www.strava.com/oauth/token", {
        "client_id": os.environ["STRAVA_CLIENT_ID"], "client_secret": os.environ["STRAVA_CLIENT_SECRET"],
        "grant_type": "refresh_token", "refresh_token": os.environ["STRAVA_REFRESH_TOKEN"]})
    return t["access_token"]


def shape(a):
    """One API activity in the shape build_data.py reads. No coordinates are kept."""
    has_gps = bool(a.get("start_latlng"))
    place = ", ".join(x for x in (a.get("location_city"), a.get("location_state")) if x)
    cad = a.get("average_cadence")
    if cad and a.get("sport_type") in STEP_SPORTS:
        cad *= 2
    return {
        "id": str(a["id"]),
        "name": a.get("name"),
        "sport_type": a.get("sport_type") or a.get("type"),
        "start_local": (a.get("start_date_local") or "").rstrip("Z"),
        "location_summary": place or ("Outdoors" if has_gps else None),
        "gear_id": a.get("gear_id"),
        "summary": {
            "distance": a.get("distance") or 0,
            "moving_time": a.get("moving_time") or 0,
            "elapsed_time": a.get("elapsed_time") or 0,
            "elevation_gain": a.get("total_elevation_gain") or 0,
            "max_speed": 0 if a.get("manual") else (a.get("max_speed") or 0),
            "avg_cadence": cad,
            "relative_effort": a.get("suffer_score"),
            "kudos_count": a.get("kudos_count", 0),
            "pr_count": a.get("pr_count", 0),
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--months", type=int, default=12, help="how far back to download (default 12)")
    args = ap.parse_args()
    token = access_token()
    os.makedirs(RAW, exist_ok=True)

    since = datetime.now() - timedelta(days=round(args.months * 30.44))
    acts, page = [], 1
    while True:
        batch = get("/athlete/activities", token, after=int(since.timestamp()), per_page=200, page=page)
        if not batch:
            break
        acts += [shape(a) for a in batch]
        page += 1
        time.sleep(0.5)
    # One file for the whole window. Older pages from earlier runs are replaced.
    for f in os.listdir(RAW):
        if f.startswith("api_") and f.endswith(".json"):
            os.remove(os.path.join(RAW, f))
    json.dump({"activities": acts}, open(os.path.join(RAW, "api_activities.json"), "w"))

    shoes = get("/athlete", token).get("shoes") or []
    gear = []
    for s in shoes:
        g = get(f"/gear/{s['id']}", token)
        gear.append({"gear_id": {"id": g["id"], "gear_type": "Shoe"}, "brand": g.get("brand_name"), "model_name": g.get("model_name"),
                     "name": g.get("nickname") or g.get("name"), "retired": bool(g.get("retired")), "total_distance": g.get("distance") or 0})
        time.sleep(0.3)
    now = datetime.now().isoformat(timespec="seconds")
    json.dump({"fetched_at": now, "gear": gear}, open(os.path.join(RAW, "gear.json"), "w"))

    meta_path = os.path.join(RAW, "meta.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    meta.update({"fetched_at": now, "coverage_start": since.strftime("%Y-%m-%dT00:00:00")})
    json.dump(meta, open(meta_path, "w"))
    print(f"Saved {len(acts)} activities and {len(gear)} shoes. Now run: python3 scripts/build_data.py")


if __name__ == "__main__":
    main()
