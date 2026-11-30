#!/usr/bin/env python3
"""Write content/regions/<slug>/data.json for regions outside Slovenia (Carinthia, Friuli Venezia Giulia, Istria).

    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/export_region_eu.py --all
    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/export_region_eu.py carinthia

Which pages: the entries with "country" in content/regions/_registry.json. Same data.json shape
as export_region.py (Slovenia), plus the country. Counts cover every municipality of the region:
  stays, food        _data/eu/places/places_<CC>.parquet, high-confidence rule
  water, repair, bike chargers, sights   production pois, SELECT only, placed with the borders lookup
  routes             _data/eu/routes/<CC>/towns.json summed over the region's municipalities,
                     with the town-page rules (no fragmented routes, no Sentiero Italia stages,
                     superroutes stand for their stages; whole EuroVelo routes give way to their
                     country part). At least 5 km inside the region and 3 km long, as for Slovenia.
                     A region page shows every long-distance route and the 24 local routes with the
                     most kilometres in the region (Carinthia alone has hundreds of mapped MTB loops).
Climate: Open-Meteo, 2016 to 2025, for one point per page (export_region.climate, same cache).
Nothing here writes to the database.
"""
import csv
import json
import os
import sys
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, ENGINE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "borders"))
from db import query  # noqa: E402
from export_region import climate  # noqa: E402
from export_route import SIGHT_KIND  # noqa: E402
from export_town import LEVEL_ORDER, sql_list  # noqa: E402
from export_town_eu import DATA, LEVEL_KEY, sign_code, strip_code, tidy, route_pages, LIVE, ROUTE_NAMES, WHOLE_EUROVELO, ancestors, is_sentiero_italia, places, route_file, town_routes  # noqa: E402
from lookup import Borders  # noqa: E402

REPO = os.path.abspath(os.path.join(ENGINE, "..", ".."))
REGIONS_DIR = os.path.join(REPO, "content", "regions")
REGISTRY = os.path.join(REGIONS_DIR, "_registry.json")
TOWNS_REG = os.path.join(REPO, "content", "towns", "_eu_wave1.json")
ROUTE_MIN_KM, ROUTE_MIN_LENGTH_KM, LOCAL_SHOWN = 5.0, 3.0, 24
LONG = {"International route", "National route", "Regional route"}


def municipalities(cc, match):
    with open(os.path.join(DATA, "borders", "out", f"municipalities_{cc.lower()}.csv"), encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    want = set(match.values())
    return [r for r in rows if want & {r.get("state_name"), r.get("region_name"), r.get("county_name")}]


def clip(line, bounds, pad=0.05):
    w, s, e, n = bounds
    inside = [w - pad <= c[0] <= e + pad and s - pad <= c[1] <= n + pad for c in line]
    out, run = [], []
    for c, ok in zip(line, inside):
        if ok:
            run.append(c)
        elif run:
            if len(run) > 1:
                out.append(run)
            run = []
    if len(run) > 1:
        out.append(run)
    return out


def export(entry, borders, today):
    cc = entry["country"]
    munis = municipalities(cc, entry["match"])
    ids = {m["id"] for m in munis}
    bounds = [min(float(m["minlon"]) for m in munis), min(float(m["minlat"]) for m in munis), max(float(m["maxlon"]) for m in munis), max(float(m["maxlat"]) for m in munis)]

    def inside(lon, lat):
        hit = borders.municipality_at(lon, lat)
        return bool(hit and hit["id"] in ids)

    stays = food = 0
    w, s, e, n = bounds
    for p in places(cc):
        if p["high_confidence"] and w <= p["lon"] <= e and s <= p["lat"] <= n and inside(p["lon"], p["lat"]):
            if p["type"] == "accommodation":
                stays += 1
            else:
                food += 1
    counts = {"water": 0, "repair": 0, "chargers": 0, "sights": 0}
    types = sql_list(("water_point", "bicycle_repair", "bicycle_shop", "charging_station") + tuple(SIGHT_KIND))
    last = "00000000-0000-0000-0000-000000000000"
    while True:
        page = query(f"""select p.id::text id, p.type, p.longitude lon, p.latitude lat, p.metadata->'osm_tags'->>'bicycle' bicycle
          from pois p where p.type in ({types}) and {LIVE} and p.longitude between {w} and {e} and p.latitude between {s} and {n}
            and p.id > '{last}'::uuid order by p.id limit 5000""")
        for p in page:
            if not inside(float(p["lon"]), float(p["lat"])):
                continue
            if p["type"] == "water_point":
                counts["water"] += 1
            elif p["type"] in ("bicycle_repair", "bicycle_shop"):
                counts["repair"] += 1
            elif p["type"] == "charging_station":
                counts["chargers"] += p.get("bicycle") in ("yes", "designated")
            else:
                counts["sights"] += 1
        if len(page) < 5000:
            break
        last = page[-1]["id"]

    # Routes: kilometres inside the region summed over its municipalities.
    totals = {}
    for mid in ids:
        for r in town_routes(cc).get(mid, []):
            t = totals.setdefault(r["osm_id"], {**r, "km_inside": 0.0})
            t["km_inside"] += r["km_inside"]
    found = []
    for r in totals.values():
        if r["km_inside"] < ROUTE_MIN_KM or (r.get("km") or 0) < ROUTE_MIN_LENGTH_KM:
            continue
        rec = route_file(r["osm_id"])
        if rec.get("fragmented") or is_sentiero_italia(rec) or not (rec.get("official_name") or rec.get("code")):
            continue
        if rec.get("type") == "superroute" and WHOLE_EUROVELO.match(rec.get("official_name") or ""):
            continue
        found.append({**r, "rec": rec})
    kept = {r["osm_id"] for r in found}
    routes = [r for r in found if not (ancestors(r["osm_id"]) & kept)]
    routes.sort(key=lambda r: (LEVEL_ORDER.get(LEVEL_KEY.get(r["level"]), 3), -r["km_inside"], r["osm_id"]))
    long_routes = [r for r in routes if r["level"] in LONG]
    local = [r for r in routes if r["level"] not in LONG]
    shown = long_routes + local[:LOCAL_SHOWN]

    def name(rec):
        display = ROUTE_NAMES.get(rec.get("official_name"), rec.get("official_name") or rec.get("code"))
        code = sign_code(rec.get("code"))
        return tidy(strip_code(display, code))

    # One length per route (a route with a page takes the page's), and kilometres in the region
    # measured on the line, never more than the route is long.
    pages = route_pages()

    def facts(r):
        rec, page = r["rec"], pages.get(int(r["osm_id"]))
        length = float(page[0]["km"]) if page else float(rec.get("km_exact") or rec.get("km") or 0)
        inside = sum(x["km"] for x in borders.km_by_municipality(rec["line"]) if x["id"] in ids) if rec.get("line") else r["km_inside"]
        return round(length), min(round(inside), round(length)), page

    towns_reg = json.load(open(TOWNS_REG, encoding="utf-8"))
    country = towns_reg["countries"][cc]
    region_label = entry["name"]["en"]
    data = {
        "slug": entry["slug"], "kind": entry["kind"], "name": entry["name"],
        "country": country["names"]["en"], "country_code": cc, "country_id": country["id"], "country_names": country["names"], "country_slugs": country["slugs"],
        "checked": today,
        "regions": [region_label],
        "municipalities": [{"name": m["name"], "area_code": m["id"], "region": region_label} for m in sorted(munis, key=lambda m: m["name"])],
        "center": [round(sum(float(m["lon"]) for m in munis) / len(munis), 5), round(sum(float(m["lat"]) for m in munis) / len(munis), 5)],
        "bounds": [round(x, 5) for x in bounds],
        "counts": {"municipalities": len(munis), "routes": len(routes), "routes_shown": len(shown), "stays": stays, "food": food, **counts},
        "routes": [
            {
                "id": f"osm-{r['osm_id']}", "code": (f[2][0].get("code") if f[2] else None) or sign_code(r["rec"].get("code")),
                "name": (f[2][1].get("en", {}).get("name") if f[2] else None) or name(r["rec"]),
                **({"names": {lang: t.get("name") for lang, t in f[2][1].items() if t.get("name")}} if f[2] else {}),
                "level": r["level"] if r["level"] in LEVEL_KEY else "Signed route", "kind": r["rec"].get("kind"),
                "length_km": f[0], "km_inside": f[1],
                "website": r["rec"].get("website"), "line": clip(r["rec"].get("line") or [], bounds),
            }
            for r, f in ((r, facts(r)) for r in shown)
        ],
        "climate": climate(entry["climate"]),
        "sources": {"routes": "OpenStreetMap cycle route relations, extract of 2026-11-29", "places": "OpenStreetMap places checked against Overture Maps and their websites (2026-11-29 to 30)"},
    }
    folder = os.path.join(REGIONS_DIR, entry["slug"])
    os.makedirs(folder, exist_ok=True)
    json.dump(data, open(os.path.join(folder, "data.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    c = data["counts"]
    print(f"{entry['slug']}: {c['municipalities']} municipalities, {c['routes']} routes ({c['routes_shown']} shown, {len(long_routes)} long), {c['stays']} stays, {c['food']} food, {c['water']} water, {c['repair']} repair, {c['chargers']} bike chargers, {c['sights']} sights")
    return data


def main():
    registry = [e for e in json.load(open(REGISTRY, encoding="utf-8"))["pages"] if e.get("country")]
    args = sys.argv[1:]
    wanted = registry if args == ["--all"] else [e for e in registry if e["slug"] in args]
    if not wanted:
        sys.exit(__doc__)
    borders = Borders(sorted({e["country"] for e in wanted}))
    today = date.today().isoformat()
    for entry in wanted:
        export(entry, borders, today)


if __name__ == "__main__":
    main()
