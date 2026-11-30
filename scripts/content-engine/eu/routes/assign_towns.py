#!/usr/bin/env python3
"""Step 3: which municipalities each route rides through (needs the borders stream's output).

    /Users/jakobrobic/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/routes/assign_towns.py

Reads  _data/eu/routes/routes/<osm id>.json and lines-full.geojsonl   (build.py)
       _data/eu/borders/out/lookup_{at,it,hr}.json                    (eu/borders/build.py: the
       same polygons eu/borders/lookup.py loads) and municipalities.json for the region names
Adds to every route file:
       towns        [{id, slug, name, country, region, km_inside, at_km}] in riding order, like the
                    Slovenian data.json: the municipality under each point of the stitched line,
                    every 0.5 km; a town counts from 0.5 km inside
       start_town / end_town   the municipality at the first and last point (null abroad or at sea)
       counts.towns
and writes _data/eu/routes/<AT|IT|HR>/towns.json: per municipality id, the routes through it
(osm id, level, km inside), which the town pages can read.
Slovenian stretches of cross-border routes get no town here (Slovenia has its own data).
"""
import json
import os
import sys

import shapely
from shapely.geometry import Polygon, MultiPolygon
from shapely.strtree import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..")))
from geo import Line  # noqa: E402
from build import DATA, at_km  # noqa: E402

BORDERS = "/Users/jakobrobic/Zyflow/_data/eu/borders/out"
STEP_KM = 0.5


def load_municipalities():
    attrs = {}
    meta = os.path.join(BORDERS, "municipalities.json")
    if os.path.exists(meta):
        for m in json.load(open(meta)):
            region = None
            for kind in ("state", "region", "county"):
                if isinstance(m.get(kind), dict):
                    region = m[kind].get("name")
                    break
            attrs[m["id"]] = region
    geoms, info = [], []
    for cc in ("at", "it", "hr"):
        path = os.path.join(BORDERS, f"lookup_{cc}.json")
        if not os.path.exists(path):
            sys.exit(f"missing {path}: run the borders stream first (scripts/content-engine/eu/borders/build.py build)")
        for m in json.load(open(path))["municipalities"]:
            polys = [Polygon(rings[0], rings[1:]) for rings in m["polygons"]]
            geoms.append(polys[0] if len(polys) == 1 else MultiPolygon(polys))
            info.append({"id": m["id"], "slug": m.get("slug"), "name": m["name"], "country": m["country"], "code": m.get("code"), "region": attrs.get(m["id"])})
    return STRtree(geoms), info


def main():
    tree, info = load_municipalities()
    route_dir = os.path.join(DATA, "routes")
    by_town = {}
    done = 0
    with open(os.path.join(DATA, "lines-full.geojsonl")) as fh:
        for raw in fh:
            feat = json.loads(raw)
            rid = feat["properties"]["osm_id"]
            path = feat["geometry"]["coordinates"]
            file = os.path.join(route_dir, f"{rid}.json")
            if not os.path.exists(file) or len(path) < 2:
                continue
            rec = json.load(open(file))
            line = Line(path)
            n = max(2, int(line.km / STEP_KM))
            pts = [at_km(line, i * line.km / n) for i in range(n + 1)]
            pi, ti = tree.query(shapely.points(pts), predicate="within")
            hit = {}
            for p, t in zip(pi.tolist(), ti.tolist()):
                hit.setdefault(p, t)  # a point on a shared border: the first municipality
            towns = {}
            for p in sorted(hit):
                m = info[hit[p]]
                t = towns.setdefault(m["id"], {**m, "samples": 0, "at_km": round(p * line.km / n, 1)})
                t["samples"] += 1
            out = []
            for t in sorted(towns.values(), key=lambda t: t["at_km"]):
                km_inside = t.pop("samples") * line.km / n
                if km_inside >= 0.5:
                    out.append({**t, "km_inside": round(km_inside, 1), "at_km": round(t["at_km"])})
            rec["towns"] = out
            rec["start_town"] = info[hit[0]]["name"] if 0 in hit else None
            rec["end_town"] = info[hit[n]]["name"] if n in hit else None
            rec.setdefault("counts", {})["towns"] = len(out)
            with open(file, "w") as w:
                json.dump(rec, w, ensure_ascii=False, indent=1)
            for t in out:
                by_town.setdefault(t["country"], {}).setdefault(t["id"], []).append(
                    {"osm_id": rid, "name": rec.get("official_name"), "code": rec.get("code"), "type": rec.get("type"),
                     "level": rec.get("level"), "kind": rec.get("kind"), "km_inside": t["km_inside"], "km": rec.get("km")})
            done += 1
    for cc, towns in by_town.items():
        os.makedirs(os.path.join(DATA, cc), exist_ok=True)
        for rows in towns.values():
            rows.sort(key=lambda r: -r["km_inside"])
        with open(os.path.join(DATA, cc, "towns.json"), "w") as fh:
            json.dump(towns, fh, ensure_ascii=False, indent=1)
        print(cc, len(towns), "municipalities with at least one route")
    # The country indexes get the end towns too, so a list can show "Villach – Lavamünd".
    for cc in ("AT", "IT", "HR"):
        path = os.path.join(DATA, cc, "index.json")
        if not os.path.exists(path):
            continue
        index = json.load(open(path))
        for row in index["routes"]:
            file = os.path.join(route_dir, f"{row['osm_id']}.json")
            if os.path.exists(file):
                rec = json.load(open(file))
                row["start_town"], row["end_town"] = rec.get("start_town"), rec.get("end_town")
                row["towns"] = len(rec.get("towns", []))
        with open(path, "w") as fh:
            json.dump(index, fh, ensure_ascii=False, indent=1)
    print(done, "routes given towns")


if __name__ == "__main__":
    main()
