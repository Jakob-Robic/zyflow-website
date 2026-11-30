#!/usr/bin/env python3
"""Step 2: one record per signed cycle route in Austria, Italy and Croatia, from OpenStreetMap.

    /Users/jakobrobic/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/routes/build.py
    ... build.py --only 2116734,1813963      just these relations (for checks; writes per-route files only)
    ... build.py --no-heights                 skip the terrain step (climb fields stay empty)

Reads  _data/eu/routes/work/routes.osm.pbf and countries.geojson (written by extract.py)
Writes _data/eu/routes/routes/<osm id>.json   one route, same field names as content/signed-routes/*/data.json
       _data/eu/routes/lines-full.geojsonl    the whole stitched line of every route (one feature per line)
       _data/eu/routes/<AT|IT|HR>/index.json  routes touching the country, by level then length, counts per level
       _data/eu/routes/<AT|IT|HR>/index.csv   the same as a table
       _data/eu/routes/<AT|IT|HR>/routes.geojson  simplified lines for web maps
       _data/eu/routes/fragmented.csv         routes a person should look at (line_share < 0.8)

The line follows the same rules as the Slovenian routes (geo.main_line: piece ends within
150 m join, gaps up to 3 km are bridged, the longest path wins). Heights come from the
same AWS terrain tiles (terrain.py), cached under _data/eu/routes/.terrain-tiles.
Nothing here touches the database.
"""
import bisect
import csv
import json
import math
import os
import sys
from array import array
from datetime import date
from multiprocessing import Pool

import osmium
import shapely
from shapely.geometry import LineString, MultiLineString, shape
from shapely.ops import linemerge

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..")))
from geo import Line, hav_km, main_line  # noqa: E402
import terrain  # noqa: E402

DATA = "/Users/jakobrobic/Zyflow/_data/eu/routes"
WORK = os.path.join(DATA, "work")
TILES = os.path.join(DATA, ".terrain-tiles")
TARGET = ("AT", "IT", "HR")
LEVELS = {"i": "International route", "n": "National route", "r": "Regional route", "l": "Local route"}
LEVEL_ORDER = ["International route", "National route", "Regional route", "Local route", "Signed route"]
NAME_LANGS = ("de", "en", "it", "sl", "hr", "fr", "fur", "lld")
SIDE_ROLES = {"alternative", "excursion", "approach", "connection", "link"}
FRAGMENTED = 0.8
SIMPLIFY_DEG = 0.00015
WORKERS = 6  # also the number of parallel terrain tile downloads (AWS S3, no rate limit)


def level(network):
    net = (network or "").lower()
    if len(net) == 3 and net[0] in LEVELS and net[1:] in ("cn", "mn"):
        return LEVELS[net[0]]
    return "Signed route"


# ---------------------------------------------------------------- reading OSM

class Reader(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.rels, self.ways = {}, {}

    def way(self, w):
        coords = array("d")
        for n in w.nodes:
            if n.location.valid():
                coords.append(n.location.lon)
                coords.append(n.location.lat)
        if len(coords) >= 4:
            self.ways[w.id] = coords

    def relation(self, r):
        tags = dict(r.tags)
        self.rels[r.id] = {"tags": tags, "members": [(m.type, m.ref, m.role) for m in r.members]}


def way_coords(arr):
    return [[arr[i], arr[i + 1]] for i in range(0, len(arr), 2)]


def is_route(rel):
    t = rel["tags"]
    return t.get("route") in ("bicycle", "mtb") or t.get("route_master") in ("bicycle", "mtb") or t.get("superroute") in ("bicycle", "mtb")


def member_ways(rid, rels, seen=None, side_too=True):
    """Way ids of a relation, following child relations (super-routes, route masters)."""
    seen = seen if seen is not None else set()
    if rid in seen or rid not in rels:
        return [], 0
    seen.add(rid)
    out, missing = [], 0
    for kind, ref, role in rels[rid]["members"]:
        if kind == "w":
            if side_too or role not in SIDE_ROLES:
                out.append(ref)
        elif kind == "r":
            if ref in rels and is_route(rels[ref]):
                sub, miss = member_ways(ref, rels, seen, side_too)
                out += sub
                missing += miss
            elif ref not in rels:
                missing += 1
    return out, missing


# ---------------------------------------------------------------- the line (runs in workers)

def stitch(job):
    rid, main_pieces = job
    merged = linemerge(MultiLineString([LineString(p) for p in main_pieces]))
    parts = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
    pieces = [[list(c) for c in g.coords] for g in parts if len(g.coords) >= 2]
    path, share = main_line(pieces)
    km = sum(hav_km(path[i], path[i + 1]) for i in range(len(path) - 1)) if len(path) > 1 else 0
    if km == 0:  # a closed loop has no two ends: take its longest piece whole
        lens = [sum(hav_km(p[i], p[i + 1]) for i in range(len(p) - 1)) for p in pieces]
        best = max(range(len(pieces)), key=lambda i: lens[i])
        path, km = pieces[best], lens[best]
        share = km / sum(lens) if sum(lens) else 0
    return rid, path, km, share


def arr_km(a):
    return sum(hav_km((a[i], a[i + 1]), (a[i + 2], a[i + 3])) for i in range(0, len(a) - 2, 2))


def at_km(line, k):
    """Line.at_km (nearest vertex to kilometre k), with a binary search: long lines have 100k+ vertices."""
    j = bisect.bisect_left(line.cum, k)
    if j >= len(line.cum):
        return line.path[-1]
    if j > 0 and k - line.cum[j - 1] < line.cum[j] - k:
        j -= 1
    return line.path[j]


def _init_terrain():
    terrain.CACHE = TILES


def heights_chunk(points):
    """Heights for points sorted by tile; the decoded-tile cache is kept small (each tile is ~2 MB in Python)."""
    out = []
    for key, lon, lat in points:
        if len(terrain._tiles) > 48:
            terrain._tiles.clear()
        for attempt in range(4):
            try:
                out.append((key, terrain.height(lon, lat)))
                break
            except Exception as exc:  # noqa: BLE001  (network hiccup: try again, then give up on this point)
                if attempt == 3:
                    print(f"   height failed at {lon:.5f},{lat:.5f}: {exc}", flush=True)
                    out.append((key, None))
    return out


def tile_of(lon, lat, z=terrain.ZOOM):
    n = 2**z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def climb_from(elevation, km):
    """Same rule as export_route.py: smooth over five samples, count rises and drops of 5 m or more."""
    if not elevation or any(e is None for e in elevation):
        good = [e for e in elevation if e is not None]
        if len(good) < max(2, len(elevation) * 0.9):
            return {}
        last = good[0]
        filled = []
        for e in elevation:
            last = e if e is not None else last
            filled.append(last)
        elevation = filled
    smooth = [sum(elevation[max(0, i - 2): i + 3]) / len(elevation[max(0, i - 2): i + 3]) for i in range(len(elevation))]
    up = down = 0.0
    ref = smooth[0]
    for value in smooth[1:]:
        if value - ref > 5:
            up, ref = up + value - ref, value
        elif ref - value > 5:
            down, ref = down + ref - value, value
    top = max(range(len(elevation)), key=lambda i: elevation[i])
    steps = len(elevation) - 1
    return {
        "climb_m": int(round(up, -1)), "descent_m": int(round(down, -1)),
        "climb_source": "AWS terrain tiles (zoom 13), sampled every 250 m",
        "high_m": round(max(elevation)), "high_at_km": round(km * top / steps) if steps else 0,
        "low_m": round(min(elevation)), "start_m": round(elevation[0]), "end_m": round(elevation[-1]),
    }


# ---------------------------------------------------------------- main

def main():
    args = sys.argv[1:]
    only = set()
    if "--only" in args:
        only = {int(x) for x in args[args.index("--only") + 1].split(",")}
    with_heights = "--no-heights" not in args

    countries = {f["properties"]["cc"]: shape(f["geometry"]) for f in json.load(open(os.path.join(WORK, "countries.geojson")))["features"]}
    for g in countries.values():
        shapely.prepare(g)
    targets = [cc for cc in TARGET if cc in countries]

    print("reading routes.osm.pbf ...", flush=True)
    rd = Reader()
    rd.apply_file(os.path.join(WORK, "routes.osm.pbf"), locations=True, idx="flex_mem")
    rels, ways = rd.rels, rd.ways
    print(f"  {len(rels)} relations, {len(ways)} ways", flush=True)

    # Parents: every relation that lists another as a member.
    parents = {}
    for pid, rel in rels.items():
        for kind, ref, _ in rel["members"]:
            if kind == "r":
                parents.setdefault(ref, []).append(pid)

    def in_target(way_ids):
        """Countries among AT/IT/HR that the route's ways touch (each way's middle point)."""
        hit = set()
        mids = [ways[w] for w in way_ids if w in ways]
        if not mids:
            return hit
        xs = [a[(len(a) // 4) * 2] for a in mids]
        ys = [a[(len(a) // 4) * 2 + 1] for a in mids]
        for cc in targets:
            if shapely.contains_xy(countries[cc], xs, ys).any():
                hit.add(cc)
        return hit

    records, jobs = {}, []
    skipped = {"proposed": 0, "outside": 0, "no_ways": 0}
    for rid, rel in rels.items():
        t = rel["tags"]
        if not is_route(rel) or (only and rid not in only):
            continue
        if t.get("state") == "proposed" or t.get("proposed:route"):
            skipped["proposed"] += 1
            continue
        all_ids, missing = member_ways(rid, rels)
        all_ids = list(dict.fromkeys(all_ids))
        main_ids = list(dict.fromkeys(member_ways(rid, rels, side_too=False)[0])) or all_ids
        have = [w for w in all_ids if w in ways]
        if not have:
            skipped["no_ways"] += 1
            continue
        touched = in_target(have)
        if not touched:
            skipped["outside"] += 1
            continue
        has_children = any(k == "r" for k, _, _ in rel["members"])
        kind_type = "route_master" if t.get("type") == "route_master" else "superroute" if (t.get("type") == "superroute" or has_children) else "route"
        records[rid] = {
            "osm_id": rid,
            "osm_url": f"https://www.openstreetmap.org/relation/{rid}",
            "records": [f"osm:relation/{rid}"],
            "type": kind_type,
            "kind": "mtb" if "mtb" in (t.get("route"), t.get("route_master"), t.get("superroute")) else "bicycle",
            "official_name": t.get("name"),
            "names": {lang: t[f"name:{lang}"] for lang in NAME_LANGS if t.get(f"name:{lang}")},
            "code": t.get("ref"),
            "network": t.get("network"),
            "level": level(t.get("network")),
            "operator": t.get("operator"),
            "website": t.get("website") or t.get("url") or t.get("contact:website"),
            "wikidata": t.get("wikidata"),
            "from": t.get("from"),
            "to": t.get("to"),
            "claimed_km": None,
            "parents": [{"osm_id": p, "name": rels[p]["tags"].get("name"), "ref": rels[p]["tags"].get("ref"), "type": rels[p]["tags"].get("type")} for p in parents.get(rid, []) if p in rels],
            "children": [ref for k, ref, _ in rel["members"] if k == "r"],
            "member_ways": len(all_ids),
            "member_ways_missing": len(all_ids) - len(have),
            "member_relations_missing": missing,
            "touches": sorted(touched),
        }
        dist = (t.get("distance") or "").replace(",", ".").replace("km", "").strip()
        try:
            records[rid]["claimed_km"] = round(float(dist), 1) if dist else None
        except ValueError:
            pass
        main_have = [w for w in main_ids if w in ways] or have
        records[rid]["_mapped"] = round(sum(arr_km(ways[w]) for w in have), 1)
        jobs.append((rid, main_have))
    print(f"  {len(records)} routes touch AT/IT/HR; skipped {skipped}", flush=True)
    print("stitching lines ...", flush=True)
    lines = {}
    jobs.sort(key=lambda j: -len(j[1]))  # big ones first, so the pool ends evenly
    feed = ((rid, [way_coords(ways[w]) for w in ids]) for rid, ids in jobs)
    with Pool(WORKERS) as pool:
        for n, (rid, path, km, share) in enumerate(pool.imap_unordered(stitch, feed, chunksize=4), 1):
            rec = records[rid]
            mapped = rec.pop("_mapped")
            lines[rid] = path
            rec["km"] = round(km)
            rec["km_exact"] = round(km, 1)
            rec["mapped_km"] = round(mapped, 1)
            rec["line_share"] = round(share, 2)
            rec["claimed_share"] = round(km / rec["claimed_km"], 2) if rec["claimed_km"] else None
            rec["fragmented"] = share < FRAGMENTED
            if n % 500 == 0:
                print(f"  {n}/{len(jobs)}", flush=True)
    del jobs, rd, ways

    # Countries along the stitched line, every 0.5 km.
    for rid, path in lines.items():
        rec, line = records[rid], Line(path)
        n = max(2, int(line.km / 0.5))
        pts = [at_km(line, i * line.km / n) for i in range(n + 1)]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        per = {}
        for cc, geom in countries.items():
            inside = int(shapely.contains_xy(geom, xs, ys).sum())
            if inside:
                per[cc] = round(inside * line.km / (n + 1), 1)
        rec["countries"] = per
        rec["country"] = max(per, key=per.get) if per else rec["touches"][0]
        rec["start"] = [round(path[0][0], 6), round(path[0][1], 6)]
        rec["end"] = [round(path[-1][0], 6), round(path[-1][1], 6)]
        xs_all, ys_all = [c[0] for c in path], [c[1] for c in path]
        rec["bounds"] = [round(min(xs_all), 6), round(min(ys_all), 6), round(max(xs_all), 6), round(max(ys_all), 6)]
        simple = LineString(path).simplify(SIMPLIFY_DEG, preserve_topology=False)
        rec["line"] = [[round(x, 5), round(y, 5)] for x, y in simple.coords]
        rec["checked"] = date.today().isoformat()

    if with_heights:
        print("heights ...", flush=True)
        samples = []  # ((rid, i), lon, lat)
        steps_of = {}
        for rid, path in lines.items():
            line = Line(path)
            steps = max(2, int(line.km / 0.25))
            steps_of[rid] = (steps, line.km)
            for i in range(steps + 1):
                c = at_km(line, line.km * i / steps)
                samples.append(((rid, i), c[0], c[1]))
        samples.sort(key=lambda s: tile_of(s[1], s[2]))
        tiles = len({tile_of(s[1], s[2]) for s in samples})
        print(f"  {len(samples)} points on {tiles} tiles (cached under {TILES})", flush=True)
        chunk = max(200, len(samples) // (WORKERS * 40))
        chunks = [samples[i: i + chunk] for i in range(0, len(samples), chunk)]
        got = {}
        os.makedirs(TILES, exist_ok=True)
        with Pool(WORKERS, initializer=_init_terrain) as pool:
            for n, part in enumerate(pool.imap_unordered(heights_chunk, chunks), 1):
                got.update(part)
                if n % 20 == 0:
                    print(f"  {n}/{len(chunks)} chunks", flush=True)
        for rid, (steps, km) in steps_of.items():
            records[rid].update(climb_from([got.get((rid, i)) for i in range(steps + 1)], km))

    out_dir = os.path.join(DATA, "routes")
    os.makedirs(out_dir, exist_ok=True)
    for rid, rec in records.items():
        if rid not in lines:
            continue
        with open(os.path.join(out_dir, f"{rid}.json"), "w") as fh:
            json.dump(rec, fh, ensure_ascii=False, indent=1)
    if only:
        for rid in sorted(only & set(records)):
            r = records[rid]
            print(rid, r["official_name"], r["code"], r["level"], r["countries"], r["km"], "mapped", r["mapped_km"], "share", r["line_share"], "climb", r.get("climb_m"))
        return

    with open(os.path.join(DATA, "lines-full.geojsonl"), "w") as fh:
        for rid, path in lines.items():
            fh.write(json.dumps({"type": "Feature", "properties": {"osm_id": rid}, "geometry": {"type": "LineString", "coordinates": [[round(x, 6), round(y, 6)] for x, y in path]}}) + "\n")

    index_fields = ["osm_id", "type", "kind", "level", "network", "code", "official_name", "km_in_country", "km", "mapped_km", "line_share",
                    "fragmented", "claimed_km", "climb_m", "descent_m", "high_m", "low_m", "from", "to", "countries", "parents", "operator", "website"]
    rank = {lvl: i for i, lvl in enumerate(LEVEL_ORDER)}
    summary = {}
    for cc in targets:
        rows = []
        for rid, rec in records.items():
            if rid not in lines:
                continue
            km_in = rec["countries"].get(cc, 0)
            if km_in < 0.5 and not (cc in rec["touches"] and not rec["countries"]):
                continue
            row = {k: rec.get(k) for k in index_fields}
            row["km_in_country"] = km_in
            row["parents"] = [p["osm_id"] for p in rec["parents"]]
            rows.append(row)
        rows.sort(key=lambda r: (r["type"] != "route", rank[r["level"]], -r["km"]))
        counts = {}
        for r in rows:
            key = "super-routes / route masters" if r["type"] != "route" else r["level"]
            c = counts.setdefault(key, {"routes": 0, "km_in_country": 0.0, "fragmented": 0, "mtb": 0})
            c["routes"] += 1
            c["km_in_country"] = round(c["km_in_country"] + r["km_in_country"], 1)
            c["fragmented"] += int(r["fragmented"])
            c["mtb"] += int(r["kind"] == "mtb")
        summary[cc] = counts
        folder = os.path.join(DATA, cc)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "index.json"), "w") as fh:
            json.dump({"country": cc, "checked": date.today().isoformat(), "source": "OpenStreetMap (ODbL), Geofabrik extracts", "counts": counts, "routes": rows}, fh, ensure_ascii=False, indent=1)
        with open(os.path.join(folder, "index.csv"), "w", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=index_fields)
            w.writeheader()
            for r in rows:
                w.writerow({**r, "countries": json.dumps(r["countries"]), "parents": " ".join(map(str, r["parents"]))})
        with open(os.path.join(folder, "routes.geojson"), "w") as fh:
            feats = [{"type": "Feature", "properties": {k: v for k, v in r.items() if k not in ("countries", "parents")}, "geometry": {"type": "LineString", "coordinates": records[r["osm_id"]]["line"]}} for r in rows]
            json.dump({"type": "FeatureCollection", "features": feats}, fh, ensure_ascii=False)

    with open(os.path.join(DATA, "fragmented.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["osm_id", "osm_url", "type", "level", "code", "official_name", "countries", "km", "mapped_km", "line_share", "member_ways_missing", "member_relations_missing"])
        for rid, rec in sorted(records.items(), key=lambda kv: kv[1].get("line_share", 1)):
            if rid in lines and rec["fragmented"]:
                w.writerow([rid, rec["osm_url"], rec["type"], rec["level"], rec["code"], rec["official_name"], json.dumps(rec["countries"]), rec["km"], rec["mapped_km"], rec["line_share"], rec["member_ways_missing"], rec["member_relations_missing"]])
    with open(os.path.join(DATA, "summary.json"), "w") as fh:
        json.dump({"checked": date.today().isoformat(), "routes": len(lines), "fragmented": sum(1 for r in records.values() if r.get("fragmented")), "skipped": skipped, "per_country": summary}, fh, ensure_ascii=False, indent=1)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
