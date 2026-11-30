#!/usr/bin/env python3
"""Write content/signed-routes/<slug>/data.json for route pages outside Slovenia.

    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/export_route_eu.py --tier 1
    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/export_route_eu.py alpe-adria-radweg

Which routes: content/signed-routes/_eu_registry.json (a person writes it). Same data.json
shape as the Slovenian route pages (export_route.py), from files instead of the database:
  _data/eu/routes/routes/<osm id>.json   the line (several records are stitched into one line
                                         with geo.main_line, as for Slovenia)
  _data/eu/places/places_<CC>.parquet    stays and food, high-confidence rule, website check
  _data/eu/borders/                      which municipality each point of the line is in
  production pois (SELECT only)          water, repair, bike chargers, sights, opening hours
Same rules as export_route.py: picks spread along the line, one per website; stays within
400 m, food 300 m, water 150 m, service 1 km, sights 1.5 km; chargers only when OpenStreetMap
marks them for bicycles; climb from AWS terrain tiles every 250 m (an estimate).

One difference: a straight piece of the line longer than 5 km is a gap the cyclist does not
ride (the Alpe Adria Radweg takes the Tauern railway between Böckstein and Mallnitz). Heights
are not sampled across it, so the climb and the highest point count only ridden road.

Outside services: AWS terrain tiles (coordinates), Wikidata and Wikimedia Commons (ids and
file names). Nothing here writes to the database.
"""
import json
import os
import sys
import time
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, ENGINE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "borders"))
from db import query  # noqa: E402
from export_route import FOOD_KIND, REACH, SIGHT_KIND, STAY_KIND, hours, pick_spread, site  # noqa: E402
from export_town import WIKI_PAUSE, patiently, sql_list  # noqa: E402
from export_town_eu import DATA, LIVE, NOT_SIGHTS, municipality_rows, place_details, places, route_file, sight_entities  # noqa: E402
from geo import Line, NearIndex, hav_km, main_line  # noqa: E402
from lookup import Borders  # noqa: E402
from photos import commons_image  # noqa: E402
import terrain  # noqa: E402

REPO = os.path.abspath(os.path.join(ENGINE, "..", ".."))
ROUTES_DIR = os.path.join(REPO, "content", "signed-routes")
TOWNS_DIR = os.path.join(REPO, "content", "towns")
IMAGES_DIR = os.path.join(REPO, "rebuild", "assets", "images", "signed-routes")
REGISTRY = os.path.join(ROUTES_DIR, "_eu_registry.json")
GAP_KM = 5.0
SERVICE_SHOWN = {"repair": 8, "chargers": 6}
COUNTRY_NAMES = {
    "AT": {"en": "Austria", "de": "Österreich", "sl": "Avstrija"},
    "IT": {"en": "Italy", "de": "Italien", "sl": "Italija"},
    "HR": {"en": "Croatia", "de": "Kroatien", "sl": "Hrvaška"},
}
terrain.CACHE = os.path.join(DATA, "routes", ".terrain-tiles")


def page_towns():
    """Town pages outside Slovenia by municipality id: their page names, for the route's town list."""
    out = {}
    for entry in os.listdir(TOWNS_DIR):
        file = os.path.join(TOWNS_DIR, entry, "data.json")
        if os.path.exists(file):
            d = json.load(open(file, encoding="utf-8"))
            if d.get("country_code"):
                out[d["area_code"]] = d
    return out


def full_lines(ids):
    """The full-resolution stitched lines (lines-full.geojsonl) of these relations."""
    want, out = {int(i) for i in ids}, {}
    with open(os.path.join(DATA, "routes", "lines-full.geojsonl"), encoding="utf-8") as fh:
        for row in fh:
            head = row[:80]
            if not any(f'"osm_id": {i}}}' in head for i in want):
                continue
            f = json.loads(row)
            out[f["properties"]["osm_id"]] = f["geometry"]["coordinates"]
    return out


def stitched(entry):
    """The ridden line at full resolution (for heights and distances) and the route records."""
    recs = [route_file(i) for i in entry["osm_ids"]]
    full = full_lines(entry["osm_ids"])
    pieces = [full.get(i) or route_file(i)["line"] for i in entry["osm_ids"]]
    if len(pieces) == 1:
        path, share = pieces[0], recs[0].get("line_share") or 1.0
    else:
        path, share = main_line(pieces)
    start = entry.get("start_near")
    if start and hav_km(path[-1], start) < hav_km(path[0], start):
        path = list(reversed(path))
    return recs, [list(c) for c in path], share


def thin(path, step_km=0.2):
    """A point every ~200 m (plus both ends): enough for locating places along the line."""
    out, run = [path[0]], 0.0
    for a, b in zip(path, path[1:]):
        run += hav_km(a, b)
        if run >= step_km or hav_km(a, b) > GAP_KM:
            out.append(b)
            run = 0.0
    if out[-1] != path[-1]:
        out.append(path[-1])
    return out


def ridden_samples(line, step_km=0.25, skip=()):
    """Points every step_km along the line, as runs that stop at gaps (straight pieces over GAP_KM)
    and at stretches the registry marks as not ridden (skip: [(from_km, to_km)], a train through a tunnel)."""
    runs, run, gaps = [], [], []
    next_k = 0.0
    for i in range(len(line.path) - 1):
        a, b = line.path[i], line.path[i + 1]
        k0, seg = line.cum[i], line.cum[i + 1] - line.cum[i]
        hole = next(((x, y) for x, y in skip if x <= k0 < y), None)
        if hole:
            if run:
                runs.append(run)
                gaps.append({"from_km": round(hole[0], 1), "km": round(hole[1] - hole[0], 1), "from": line.at_km(hole[0]), "to": line.at_km(hole[1]), "marked": True})
            run, next_k = [], hole[1]
            continue
        if seg > GAP_KM:
            gaps.append({"from_km": round(k0, 1), "km": round(seg, 1), "from": a, "to": b})
            if run:
                runs.append(run)
            run, next_k = [], line.cum[i + 1]
            continue
        while seg > 0 and next_k <= k0 + seg:
            t = (next_k - k0) / seg
            run.append((next_k, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]))
            next_k += step_km
    run.append((line.cum[-1], line.path[-1]))
    runs.append(run)
    return runs, gaps


def climb(line, skip=()):
    runs, gaps = ridden_samples(line, skip=skip)
    up = down = 0.0
    best = (-1e9, 0, None)
    low = 1e9
    first = last = None
    dropped = 0
    for run in runs:
        raw = terrain.heights([c for _, c in run])
        # A height that changes faster than a 20% grade from the last kept sample is not the road:
        # the line passes through a tunnel or along a gorge wall (Klammstein on the Alpe Adria).
        kept, last = [], None
        for (k, c), h in zip(run, raw):
            if last is None or abs(h - last[1]) <= 0.20 * (k - last[0]) * 1000 + 15:
                kept.append(((k, c), h))
                last = (k, h)
            else:
                dropped += 1
        run = [x for x, _ in kept]
        elev = [h for _, h in kept]
        smooth = [sum(elev[max(0, i - 2) : i + 3]) / len(elev[max(0, i - 2) : i + 3]) for i in range(len(elev))]
        ref = smooth[0]
        for value in smooth[1:]:
            if value - ref > 5:
                up, ref = up + value - ref, value
            elif ref - value > 5:
                down, ref = down + ref - value, value
        for (k, c), h in zip(run, elev):
            if h > best[0]:
                best = (h, k, c)
            low = min(low, h)
        first = elev[0] if first is None else first
        last = elev[-1]
    return {
        "climb_m": int(round(up, -1)), "descent_m": int(round(down, -1)),
        "climb_source": "AWS terrain tiles (zoom 13), sampled every 250 m along the ridden line" + (", gaps not sampled" if gaps else "") + (f", {dropped} samples steeper than 20% left out (tunnels, gorge walls)" if dropped else ""),
        "high_m": round(best[0]), "high_at_km": round(best[1]), "low_m": round(low), "start_m": round(first), "end_m": round(last),
    }, best[2], gaps


def db_points(bounds, types):
    w, s, e, n = bounds
    out, last = [], "00000000-0000-0000-0000-000000000000"
    while True:
        page = query(f"""select p.id::text id, p.name, p.type, p.longitude lon, p.latitude lat,
            p.metadata->'osm_tags'->>'wikidata' wikidata, p.metadata->'osm_tags'->>'bicycle' bicycle
          from pois p where p.type in ({sql_list(types)}) and {LIVE}
            and p.longitude between {w} and {e} and p.latitude between {s} and {n}
            and p.id > '{last}'::uuid order by p.id limit 5000""")
        out += page
        if len(page) < 5000:
            return out
        last = page[-1]["id"]


def export(entry, munis, borders, pages, today):
    slug = entry["slug"]
    folder = os.path.join(ROUTES_DIR, slug)
    curation = json.load(open(os.path.join(folder, "curation.json"))) if os.path.exists(os.path.join(folder, "curation.json")) else {}
    excluded = set(curation.get("exclude", []))
    recs, full, share = stitched(entry)
    head = recs[0]
    path = thin(full)
    line = Line(path)
    index = NearIndex([("route", full)])
    lons, lats = [c[0] for c in path], [c[1] for c in path]
    pad = 0.02
    bounds = [min(lons) - pad, min(lats) - pad, max(lons) + pad, max(lats) + pad]

    def town_of(lon, lat):
        hit = borders.municipality_at(lon, lat)
        if not hit:
            return None, None
        page = pages.get(hit["id"])
        return (page["name"] if page else munis[hit["id"]]["name"]), hit["id"]

    # Towns along the ridden line: the municipality under each point every half kilometre.
    step = 0.5
    n = max(2, int(line.km / step))
    by_town = {}
    for i in range(n + 1):
        k = i * line.km / n
        c = line.at_km(k)
        hit = borders.municipality_at(c[0], c[1])
        if not hit:
            continue
        t = by_town.setdefault(hit["id"], {"id": hit["id"], "samples": 0, "at_km": k})
        t["samples"] += 1
    towns = []
    for t in sorted(by_town.values(), key=lambda t: t["at_km"]):
        km_in = t["samples"] * line.km / n
        if km_in < 0.5:
            continue
        row = munis[t["id"]]
        page = pages.get(t["id"])
        towns.append({"name": page["name"] if page else row["name"], "area_code": t["id"], "region": row.get("state_name") or row.get("region_name") or row.get("county_name") or "",
                      "country_code": t["id"][:2], "km_inside": round(km_in), "at_km": round(t["at_km"])})

    # Stays and food from the place files, within reach of the line.
    countries = sorted({t["country_code"] for t in towns})
    rows = []
    for cc in countries:
        for p in places(cc):
            if not p["high_confidence"] or p["type"] not in ("accommodation", "restaurant", "cafe"):
                continue
            if not (bounds[0] <= p["lon"] <= bounds[2] and bounds[1] <= p["lat"] <= bounds[3]):
                continue
            reach = REACH["stays"] if p["type"] == "accommodation" else REACH["food"]
            hit = index.nearest(p["lon"], p["lat"], max_m=reach)
            if hit and not any(p["poi_id"].startswith(x) for x in excluded):
                rows.append({**p, "id": p["poi_id"], "m": hit[1], "cc": cc})
    for r in rows:
        r["km"] = line.locate(r["lon"], r["lat"])[0]
        r["conf"] = float(r["overture_confidence"] or 0)
        r["usable"] = r["website_usable"]
    details = place_details(r["id"] for r in rows if r["usable"])
    for r in rows:
        d = details.get(r["id"], {})
        r["stay_type"], r["hours"] = d.get("stay_type"), d.get("hours")
    stays_all = [r for r in rows if r["type"] == "accommodation"]
    food_all = [r for r in rows if r["type"] in ("restaurant", "cafe")]
    stays = pick_spread([r for r in stays_all if r["usable"] and r["conf"] >= 0.7], line.km)
    food = pick_spread([r for r in food_all if r["usable"]], line.km)

    def place(r, kinds, kind_key, fallback, pin):
        town, _ = town_of(r["lon"], r["lat"])
        return {"id": r["id"], "name": r["name"], "kind": kinds.get(r.get(kind_key) or r["type"], fallback), "pin": pin or r["type"],
                "lon": r["lon"], "lat": r["lat"], "town": town, "country_code": r["cc"], "km": round(r["km"]), "m": r["m"],
                "site": site(r["website"]), "hours": hours(r.get("hours"))}

    # Water, repair, chargers and sights from production pois.
    points = []
    for p in db_points(bounds, ("water_point", "bicycle_repair", "bicycle_shop", "charging_station") + tuple(SIGHT_KIND)):
        lon, lat = float(p["lon"]), float(p["lat"])
        reach = {"water_point": REACH["water"], "bicycle_repair": REACH["service"], "bicycle_shop": REACH["service"], "charging_station": REACH["service"]}.get(p["type"], REACH["sights"])
        hit = index.nearest(lon, lat, max_m=reach)
        if hit and not any(p["id"].startswith(x) for x in excluded):
            points.append({**p, "lon": lon, "lat": lat, "m": hit[1]})
    for p in points:
        p["km"] = line.locate(p["lon"], p["lat"])[0]
        p["town"], p["town_id"] = town_of(p["lon"], p["lat"])
    water = [p for p in points if p["type"] == "water_point"]
    repair = sorted((p for p in points if p["type"] in ("bicycle_repair", "bicycle_shop")), key=lambda p: p["km"])
    chargers = sorted((p for p in points if p["type"] == "charging_station" and p.get("bicycle") in ("yes", "designated")), key=lambda p: p["km"])

    def spread(items, count):
        if len(items) <= count:
            return items
        return [items[round(i * (len(items) - 1) / (count - 1))] for i in range(count)]

    # The list names each point's town; points across the border in Slovenia have none in our files, so they are counted, not listed.
    service = sorted(spread([p for p in repair if p["town"]], SERVICE_SHOWN["repair"]) + spread([p for p in chargers if p["town"]], SERVICE_SHOWN["chargers"]), key=lambda p: p["km"])

    candidates = sorted((p for p in points if p["type"] in SIGHT_KIND and p["wikidata"]), key=lambda p: p["m"])
    seen, unique = set(), []
    for p in candidates:
        if p["wikidata"] not in seen:
            seen.add(p["wikidata"])
            unique.append(p)
    entities = sight_entities([p["wikidata"] for p in unique]) if unique else {}

    def keep(p):
        ent = entities.get(p["wikidata"], {})
        kinds = {c["mainsnak"].get("datavalue", {}).get("value", {}).get("id") for c in ent.get("claims", {}).get("P31", [])}
        text = ent.get("descriptions", {}).get("en", {}).get("value", "").lower()
        return ent and not (kinds & NOT_SIGHTS) and not text.startswith(("settlement", "village", "town", "city", "municipality", "human settlement", "commune", "comune", "frazione"))

    unique = [p for p in unique if keep(p)]
    for p in unique:
        ent = entities.get(p["wikidata"], {})
        p["conf"] = len(ent.get("sitelinks", {})) + (5 if ent.get("claims", {}).get("P18") else 0)
        p["website"] = p["wikidata"]
    # Photos from the last run are kept when the file is still there, so a re-run does not download them again.
    previous = {}
    if os.path.exists(os.path.join(folder, "data.json")):
        for old in json.load(open(os.path.join(folder, "data.json"), encoding="utf-8")).get("sights", []):
            if old.get("image") and old["image"].get("width") and os.path.exists(os.path.join(REPO, "rebuild", old["image"]["src"].lstrip("./"))):
                previous[old["id"]] = old["image"]
    sights = []
    for p in pick_spread(unique, line.km):
        ent = entities.get(p["wikidata"], {})
        lab = {k: v["value"] for k, v in ent.get("labels", {}).items()}
        en_title = ent.get("sitelinks", {}).get("enwiki", {}).get("title")
        item = {
            "id": p["id"], "name": lab.get("en") or p["name"], "local_name": p["name"],
            "names": {"en": lab.get("en") or p["name"], "de": lab.get("de") or lab.get("en") or p["name"], "sl": lab.get("sl") or p["name"]},
            "kind": SIGHT_KIND.get(p["type"], "Sight"), "pin": p["type"], "lon": p["lon"], "lat": p["lat"], "town": p["town"],
            "km": round(p["km"]), "m": p["m"], "about": ent.get("descriptions", {}).get("en", {}).get("value"),
            "wiki": "https://en.wikipedia.org/wiki/" + en_title.replace(" ", "_") if en_title else None, "wikidata": p["wikidata"],
        }
        files = [c["mainsnak"].get("datavalue", {}).get("value") for c in ent.get("claims", {}).get("P18", [])]
        if p["id"] in previous:
            item["image"] = previous[p["id"]]
        elif files and files[0]:
            try:
                photo = patiently(commons_image, files[0], os.path.join(IMAGES_DIR, slug), f"sight-{p['id'][:8]}.jpg", "card")
                if photo:
                    photo["src"] = f"./assets/images/signed-routes/{slug}/sight-{p['id'][:8]}.jpg"
            except Exception as exc:  # noqa: BLE001
                print(f"   ! photo for {item['name']} failed: {exc}")
                photo = None
            time.sleep(WIKI_PAUSE)
            if photo:
                item["image"] = photo
        sights.append(item)

    full_line = Line(full)
    # Stretches the registry marks as not ridden (the Tauern railway): kilometres along the line.
    skip = []
    for hole in entry.get("not_ridden", []):
        a, b = sorted((full_line.locate(*hole["from"])[0], full_line.locate(*hole["to"])[0]))
        skip.append((a, b))
    figures, high_point, gaps = climb(full_line, skip)
    not_ridden_km = round(sum(b - a for a, b in skip), 1)
    high_town, _ = town_of(*high_point) if high_point else (None, None)
    codes = sorted({r.get("code") for r in recs if r.get("code")})
    cc_main = max(head.get("countries") or {"AT": 1}, key=lambda k: (head.get("countries") or {}).get(k, 0)) if len(recs) == 1 else entry.get("country", "AT")
    cc_main = cc_main if cc_main in COUNTRY_NAMES else entry.get("country", "AT")
    data = {
        "slug": slug, "tier": entry.get("tier"), "records": [f"osm-{i}" for i in entry["osm_ids"]], "osm_ids": entry["osm_ids"],
        "code": entry.get("code", codes[0] if len(codes) == 1 else None), "official_name": entry.get("official_name") or head.get("official_name"),
        "level": head.get("level") or "Signed route", "kind": head.get("kind"),
        "country": COUNTRY_NAMES[cc_main]["en"], "country_code": cc_main, "country_names": COUNTRY_NAMES[cc_main],
        "countries_km": {k: round(v) for k, v in (head.get("countries") or {}).items()} if len(recs) == 1 else None,
        "checked": today, "website": site(head.get("website")),
        "km": round(line.km - not_ridden_km), "km_exact": round(line.km - not_ridden_km, 1), "not_ridden_km": not_ridden_km, "mapped_km": round(sum(float(r.get("mapped_km") or r.get("km") or 0) for r in recs), 1),
        "line_share": round(float(share), 2),
        "from": towns[0]["name"] if towns else None, "to": towns[-1]["name"] if towns else None,
        "ends": {"start": towns[0]["name"] if towns else None, "end": towns[-1]["name"] if towns else None, "high": high_town},
        **figures, "high_place": high_town, "gaps": gaps,
        "bounds": [round(min(lons), 5), round(min(lats), 5), round(max(lons), 5), round(max(lats), 5)], "line": line.thinned(),
        "towns": towns,
        "counts": {"towns": len(towns), "stays": len(stays_all), "food": len(food_all), "water": len(water), "repair": len(repair), "chargers": len(chargers)},
        "stays": [place(r, STAY_KIND, "stay_type", "Stay", "accommodation") for r in stays],
        "food": [place(r, FOOD_KIND, "type", "Food", None) for r in food],
        "sights": sights,
        "service": [{"id": s["id"], "name": s["name"] or ("Bike repair station" if s["type"] == "bicycle_repair" else s["type"]), "type": s["type"], "town": s["town"], "km": round(s["km"]), "m": s["m"], "lon": s["lon"], "lat": s["lat"]} for s in service],
        "water_by_town": {t["name"]: sum(1 for w in water if w["town_id"] == t["area_code"]) for t in towns},
        "sources": {"line": "OpenStreetMap relation" + ("s " if len(recs) > 1 else " ") + ", ".join(str(i) for i in entry["osm_ids"]) + ", extract of 2026-11-29"},
    }
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, "data.json"), "w", encoding="utf-8") as out:
        json.dump(data, out, ensure_ascii=False, indent=1)
    print(f"{slug}: {data['km']} km, {data['from']} → {data['to']}, +{data['climb_m']} m (high {data['high_m']} m at km {data['high_at_km']}, {high_town}), {len(towns)} towns, picks {len(stays)}/{len(food)}/{len(sights)}, counts {data['counts']}" + (f", gaps {gaps}" if gaps else ""))
    if share < 0.85:
        print(f"   ! only {round(share * 100)}% of the mapped length lies on one line")
    if len(stays) < 3 or len(food) < 3:
        print(f"   ! thin: {len(stays)} stay picks, {len(food)} food picks")
    return data


def main():
    sys.stdout.reconfigure(line_buffering=True)
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    registry = json.load(open(REGISTRY, encoding="utf-8"))["routes"]
    chosen = [e for e in registry if str(e.get("tier")) == args[1]] if args[0] == "--tier" else [e for e in registry if e["slug"] in args]
    munis = municipality_rows()
    borders = Borders(("AT", "IT", "HR"))
    pages = page_towns()
    today = date.today().isoformat()
    for entry in chosen:
        try:
            export(entry, munis, borders, pages, today)
        except Exception as exc:  # noqa: BLE001
            import traceback
            traceback.print_exc()
            print(f"{entry['slug']}: FAILED: {exc}")


if __name__ == "__main__":
    main()
