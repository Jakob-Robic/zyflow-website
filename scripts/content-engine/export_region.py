"""Write content/regions/<slug>/data.json for regions and riding areas.

    python3 scripts/content-engine/export_region.py gorenjska julian-alps
    python3 scripts/content-engine/export_region.py --all

Which pages exist is set in content/regions/_registry.json:
  kind "region"  one of Slovenia's 12 statistical regions, matched on municipalities.region
  kind "area"    a riding area the way riders search for it (Julian Alps, Karst), a list of
                 municipalities that may cross region borders

Everything in data.json comes from this job; nothing in it is edited by hand. Hand-written
material (text.<lang>.json) lives next to it and is never written here.

Counts cover every municipality of the region or area, not only the towns with a page.
Reads the production database (SELECT only, see db.py). Climate normals come from
Open-Meteo's historical archive (2016 to 2025) for one point per page, cached in
.climate-cache/ so a re-run does not ask again.
"""
import json
import os
import sys
import time
import urllib.request
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db import query  # noqa: E402
from export_town import LEVEL_ORDER, LIVE, SIGHT_TYPES, route_lines, sql_list  # noqa: E402
from export_route import LEVELS  # noqa: E402
from names import name_routes  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
REGIONS_DIR = os.path.join(REPO, "content", "regions")
REGISTRY = os.path.join(REGIONS_DIR, "_registry.json")
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".climate-cache")
ROUTE_MIN_KM = {"region": 5.0, "area": 3.0}  # km of a route inside the page's area
ROUTE_MIN_LENGTH_KM = 3.0


def climate(point):
    """Monthly average day high and days with 1 mm of rain or more, 2016 to 2025."""
    os.makedirs(CACHE, exist_ok=True)
    key = os.path.join(CACHE, f"{point['lat']:.3f}_{point['lon']:.3f}.json")
    if os.path.exists(key):
        return json.load(open(key))
    url = (
        "https://archive-api.open-meteo.com/v1/archive?latitude={lat}&longitude={lon}"
        "&start_date=2016-01-01&end_date=2025-12-31&daily=temperature_2m_max,precipitation_sum&timezone=Europe%2FLjubljana"
    ).format(**point)
    for attempt in range(5):
        try:
            data = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "zyflow-content-engine"}), timeout=90))
            break
        except Exception as exc:  # noqa: BLE001
            if attempt == 4:
                raise
            print(f"   (Open-Meteo: {exc}; waiting {30 * (attempt + 1)} s)")
            time.sleep(30 * (attempt + 1))
    highs, wet, years = {}, {}, {}
    for day, tx, pr in zip(data["daily"]["time"], data["daily"]["temperature_2m_max"], data["daily"]["precipitation_sum"]):
        if tx is None:
            continue
        m = int(day[5:7])
        highs.setdefault(m, []).append(tx)
        wet[m] = wet.get(m, 0) + ((pr or 0) >= 1)
        years.setdefault(m, set()).add(day[:4])
    out = {
        "place": point["name"],
        "source": "Open-Meteo historical weather, 2016 to 2025",
        "months": [{"m": m, "high": round(sum(highs[m]) / len(highs[m])), "wet": round(wet[m] / len(years[m]))} for m in range(1, 13)],
    }
    json.dump(out, open(key, "w"))
    time.sleep(2)
    return out


def export(entry, today=None):
    slug = entry["slug"]
    if entry["kind"] == "region":
        where = f"m.region = '{entry['db_region']}'"
    else:
        where = f"m.short_name in ({sql_list(entry['municipalities'])})"
    munis = query(f"""select m.area_code, coalesce(m.short_name, m.name) name, m.region,
        st_x(st_centroid(m.geom)) lon, st_y(st_centroid(m.geom)) lat
      from municipalities m where m.country_code = 'SI' and {where} order by 2""")
    if entry["kind"] == "area":
        missing = set(entry["municipalities"]) - {m["name"] for m in munis}
        if missing:
            raise ValueError(f"{slug}: unknown municipalities {sorted(missing)}")
    codes = sql_list([m["area_code"] for m in munis])
    box = query(f"""select st_xmin(e) w, st_ymin(e) s, st_xmax(e) e, st_ymax(e) n, st_x(st_centroid(u)) lon, st_y(st_centroid(u)) lat
      from (select st_extent(geom)::geometry e, st_union(geom) u from municipalities where country_code = 'SI' and area_code in ({codes})) x""")[0]

    in_area = f"join poi_municipalities pm on pm.poi_id = p.id and pm.country_code = 'SI' and pm.area_code in ({codes})"
    c = query(f"""select
        count(distinct p.id) filter (where p.type = 'accommodation' and c.high_confidence) stays,
        count(distinct p.id) filter (where p.type in ('restaurant','cafe') and c.high_confidence) food,
        count(distinct p.id) filter (where p.type = 'water_point') water,
        count(distinct p.id) filter (where p.type in ('bicycle_repair','bicycle_shop')) repair,
        count(distinct p.id) filter (where p.type = 'charging_station' and p.metadata->'osm_tags'->>'bicycle' in ('yes','designated')) chargers,
        count(distinct p.id) filter (where p.type in ({sql_list(SIGHT_TYPES)})) sights
      from pois p {in_area} left join poi_public_confidence c on c.poi_id = p.id where {LIVE}""")[0]

    routes = query(f"""select r.id, r.code, r.display_name, r.kind, r.network_level, r.length_km, r.website, r.member_names,
        round(sum(sm.km_inside)::numeric, 1) km_inside
      from signed_routes r join signed_route_municipalities sm on sm.route_id = r.id
      where sm.country_code = 'SI' and sm.area_code in ({codes}) and not r.is_proposed
      group by r.id having sum(sm.km_inside) >= {ROUTE_MIN_KM[entry['kind']]} order by sum(sm.km_inside) desc, r.id""")
    name_routes(routes)
    routes = [r for r in routes if (r.get("code") or r.get("display_name")) and float(r["length_km"] or 0) >= ROUTE_MIN_LENGTH_KM]
    routes.sort(key=lambda r: (LEVEL_ORDER.get(r["network_level"], 3), -float(r["km_inside"]), r["id"]))
    lines = route_lines([r["id"] for r in routes])

    data = {
        "slug": slug,
        "kind": entry["kind"],
        "name": entry["name"],
        "country": "Slovenia",
        "checked": today or date.today().isoformat(),
        "regions": sorted({m["region"] for m in munis}),
        "municipalities": [{"name": m["name"], "area_code": m["area_code"], "region": m["region"]} for m in munis],
        "center": [round(float(box["lon"]), 5), round(float(box["lat"]), 5)],
        "bounds": [round(float(box[k]), 5) for k in ("w", "s", "e", "n")],
        "counts": {
            "municipalities": len(munis),
            "routes": len(routes),
            **{k: int(c[k]) for k in ("stays", "food", "water", "repair", "chargers", "sights")},
        },
        "routes": [
            {
                "id": r["id"],
                "code": r["code"],
                "name": r["display_name"],
                "level": LEVELS.get(r["network_level"], "Signed route"),
                "kind": r["kind"],
                "length_km": round(float(r["length_km"])),
                "km_inside": round(float(r["km_inside"])),
                "website": r["website"],
                "line": lines.get(r["id"], []),
            }
            for r in routes
        ],
        "climate": climate(entry["climate"]),
    }
    folder = os.path.join(REGIONS_DIR, slug)
    os.makedirs(folder, exist_ok=True)
    # Compact: the route lines make up most of the file.
    json.dump(data, open(os.path.join(folder, "data.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    cn = data["counts"]
    print(f"{slug}: {cn['municipalities']} municipalities, {cn['routes']} routes, {cn['stays']} stays, {cn['food']} food, {cn['water']} water, {cn['repair']} repair, {cn['chargers']} bike chargers")
    return data


def main():
    # Regions outside Slovenia have their own job (eu/export_region_eu.py).
    registry = [e for e in json.load(open(REGISTRY))["pages"] if not e.get("country")]
    args = sys.argv[1:]
    wanted = registry if args == ["--all"] else [e for e in registry if e["slug"] in args]
    if not wanted:
        sys.exit(__doc__)
    today = date.today().isoformat()
    for entry in wanted:
        try:
            export(entry, today)
        except Exception as exc:  # noqa: BLE001
            print(f"{entry['slug']}: FAILED {exc}")


if __name__ == "__main__":
    main()
