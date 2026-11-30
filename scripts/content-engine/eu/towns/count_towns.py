"""Count, per municipality in Austria, Italy and Croatia, what the Slovenian town bar looks at.

    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/towns/count_towns.py

Same bar as Slovenia (export_town.py, decided 2026-11-16):
    stays >= 8, food >= 8 (high-confidence places only), water >= 2, sights >= 3
Signed routes are counted next to it (not part of the bar), with the Slovenian town-page rule:
at least 1 km of the route inside the municipality and a route of 5 km or more.

Inputs (all files, except one read-only SELECT for water and sights):
    _data/eu/places/places_<CC>.parquet      stays and food with high_confidence
    production pois (SELECT only)            water points and sights
    _data/eu/borders/out/lookup_<cc>.json    which municipality a point is in
    _data/eu/routes/<CC>/towns.json          routes per municipality

Writes _data/eu/towns/bar_<CC>.csv (every municipality) and _data/eu/towns/summary.json.
Never writes the database.
"""
import csv
import json
import os
import sys
import time

import pyarrow.parquet as pq

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "borders"))
sys.path.insert(0, os.path.join(HERE, "..", ".."))
from lookup import Borders  # noqa: E402
from db import query  # noqa: E402

DATA = os.path.expanduser("~/Zyflow/_data/eu")
OUT = os.path.join(DATA, "towns")
COUNTRIES = ("AT", "IT", "HR")
BAR = {"stays": 8, "food": 8, "water": 2, "sights": 3}
SIGHT_TYPES = ("historic", "attraction", "viewpoint", "waterfall", "gorge", "cave", "museum")
ROUTE_MIN_KM = 1.0
ROUTE_MIN_LENGTH_KM = 5.0
PAGE = 5000
# Wave 1 is the border ring: these states / regions / counties.
RING = {"AT": {"Kärnten"}, "IT": {"Friuli-Venezia Giulia", "Friuli Venezia Giulia"}, "HR": {"Istarska županija"}}
LIVE = "p.is_published and not p.is_deleted and p.superseded_by is null"


def db_points(cc):
    """Water points and sights of one country, paged by id."""
    types = ",".join(f"'{t}'" for t in ("water_point",) + SIGHT_TYPES)
    rows, last = [], "00000000-0000-0000-0000-000000000000"
    while True:
        for attempt in range(3):
            try:
                page = query(
                    f"select p.id::text id, p.type, p.longitude lon, p.latitude lat from public.pois p "
                    f"where p.country_code = '{cc}' and p.type in ({types}) and {LIVE} "
                    f"and p.id > '{last}'::uuid order by p.id limit {PAGE}")
                break
            except RuntimeError:
                if attempt == 2:
                    raise
                time.sleep(10)
        rows += page
        if len(page) < PAGE:
            break
        last = page[-1]["id"]
    print(f"  {cc}: {len(rows)} water points and sights", flush=True)
    return rows


def municipalities(cc):
    with open(os.path.join(DATA, "borders", "out", f"municipalities_{cc.lower()}.csv"), encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def main():
    os.makedirs(OUT, exist_ok=True)
    borders = Borders(COUNTRIES)
    summary = {"built": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "bar": BAR, "countries": {}}
    for cc in COUNTRIES:
        munis = municipalities(cc)
        region_key = next(k for k in ("state_name", "region_name", "county_name") if k in munis[0])
        rows = {m["id"]: {
            "id": m["id"], "name": m["name"], "slug": m["slug"],
            "district": m.get("district_name") or m.get("province_name") or "",
            "region": m.get(region_key) or "",
            "stays": 0, "food": 0, "water": 0, "sights": 0, "routes": 0, "bike_routes": 0, "unplaced": 0,
        } for m in munis}
        outside = 0

        def put(lon, lat, key):
            nonlocal outside
            hit = borders.municipality_at(lon, lat)
            if hit and hit["id"] in rows:
                rows[hit["id"]][key] += 1
            else:
                outside += 1

        places = pq.read_table(os.path.join(DATA, "places", f"places_{cc}.parquet"),
                               columns=["type", "lon", "lat", "high_confidence"]).to_pylist()
        for p in places:
            if p["high_confidence"]:
                put(p["lon"], p["lat"], "stays" if p["type"] == "accommodation" else "food")
        for p in db_points(cc):
            put(float(p["lon"]), float(p["lat"]), "water" if p["type"] == "water_point" else "sights")

        with open(os.path.join(DATA, "routes", cc, "towns.json"), encoding="utf-8") as fh:
            towns = json.load(fh)
        for mid, routes in towns.items():
            if mid not in rows:
                continue
            ok = [r for r in routes if r["km_inside"] >= ROUTE_MIN_KM and (r.get("km") or 0) >= ROUTE_MIN_LENGTH_KM]
            rows[mid]["routes"] = len(ok)
            rows[mid]["bike_routes"] = sum(1 for r in ok if r.get("kind") != "mtb")

        table = sorted(rows.values(), key=lambda r: (r["region"], r["name"]))
        for r in table:
            r["passes"] = all(r[k] >= v for k, v in BAR.items())
            r["ring"] = r["region"] in RING[cc]
        fields = ["id", "name", "slug", "district", "region", "ring", "passes", "stays", "food", "water", "sights", "routes", "bike_routes"]
        with open(os.path.join(OUT, f"bar_{cc}.csv"), "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
            w.writeheader()
            w.writerows(table)

        good = [r for r in table if r["passes"]]
        by_region = {}
        for r in good:
            by_region[r["region"]] = by_region.get(r["region"], 0) + 1
        # How far each part of the bar holds towns back: towns that miss only this one.
        only_miss = {k: sum(1 for r in table if r[k] < v and all(r[o] >= ov for o, ov in BAR.items() if o != k))
                     for k, v in BAR.items()}
        summary["countries"][cc] = {
            "municipalities": len(table),
            "pass": len(good),
            "pass_with_bike_route": sum(1 for r in good if r["bike_routes"] > 0),
            "ring_pass": sum(1 for r in good if r["ring"]),
            "ring_municipalities": sum(1 for r in table if r["ring"]),
            "missing_only": only_miss,
            "points_outside_municipalities": outside,
            "pass_by_region": dict(sorted(by_region.items(), key=lambda kv: -kv[1])),
        }
        print(cc, json.dumps(summary["countries"][cc], ensure_ascii=False), flush=True)
    with open(os.path.join(OUT, "summary.json"), "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
