#!/usr/bin/env python3
"""Write content/towns/<slug>/data.json for towns in Austria, Italy and Croatia.

    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/export_town_eu.py --wave 1
    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/export_town_eu.py villach trieste

Same data.json shape as the Slovenian towns (scripts/content-engine/export_town.py), plus
the country, the page names and slugs per language and the Slovenian "in <town>" form.
Which towns: content/towns/_eu_wave1.json (a person writes it).

Where the numbers come from (the database is at its 500 MB cap, so EU data stays in files):
  _data/eu/borders/out/        municipality boundaries and the point lookup (eu/borders/lookup.py)
  _data/eu/places/places_<CC>.parquet   stays and food with the Slovenian high-confidence rule
                                        and the website check (eu/places/)
  _data/eu/routes/             signed cycle routes from OpenStreetMap with lines and towns (eu/routes/)
  production pois              water points, sights, repair, chargers and the opening hours,
                               cuisine and kind of the picked places: SELECT only (db.py)
Production poi_municipalities covers Slovenia only, so points are placed in municipalities
here with the borders lookup.

The rules are the Slovenian town rules (export_town.py), with three differences:
  - routes: superroutes stand for their stages (Alpe Adria Radweg, not "Etappe 5"), except a
    whole EuroVelo route, whose length in our extracts is cut at their edge: its country part
    stands instead. Fragmented routes (line_share < 0.8) and the Italian "national" Sentiero
    Italia mountain-bike stages are left out.
  - chargers: only those OpenStreetMap marks for bicycles (the route-page rule); most other
    "charging stations" are car chargers.
  - places have no town label in the database outside Slovenia; the lookup places them.

Outside services: Wikidata and Wikimedia Commons (sight names and photos). They receive
Wikidata ids and file names only. Nothing here writes to the database.
"""
import csv
import json
import os
import re
import sys
import time
import urllib.parse
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, ENGINE)
sys.path.insert(0, os.path.join(HERE, "borders"))
from db import query  # noqa: E402
from export_route import FOOD_KIND, SIGHT_KIND, get, hours, site  # noqa: E402
from export_town import (  # noqa: E402
    LEVEL_ORDER, PICKS, ROUTE_COLORS, SAME_KIND_MAX, STAY_KINDS, WATER_NEAR_ROUTE_M, WIKI_PAUSE,
    NEAR_TIE_M, ROUTE_MIN_KM, ROUTE_MIN_LENGTH_KM, clip_line, cuisine, patiently, pick, sql_list,
)
from geo import NearIndex, hav_km  # noqa: E402
from lookup import Borders  # noqa: E402
from photos import commons_image  # noqa: E402

import pyarrow.parquet as pq  # noqa: E402
from shapely.geometry import mapping, shape  # noqa: E402

REPO = os.path.abspath(os.path.join(ENGINE, "..", ".."))
TOWNS_DIR = os.path.join(REPO, "content", "towns")
IMAGES_DIR = os.path.join(REPO, "rebuild", "assets", "images", "towns")
REGISTRY = os.path.join(TOWNS_DIR, "_eu_wave1.json")
DATA = os.path.expanduser(os.environ.get("EU_DATA", "~/Zyflow/_data/eu"))
LIVE = "p.is_published and not p.is_deleted and p.superseded_by is null"
SIGHT_TYPES = tuple(SIGHT_KIND)
LEVEL_KEY = {"International route": "international", "National route": "national", "Regional route": "regional", "Local route": "local"}
BIKE_CHARGER = "p.metadata->'osm_tags'->>'bicycle' in ('yes','designated')"
# Display names for records whose OpenStreetMap name is a mapper's label, not a name a rider knows.
ROUTE_NAMES = {
    "EuroVelo 8 - Ciclovia del Mediterraneo - parte Italia 8": "EuroVelo 8 – Mediterranean Route, Italian stage 8",
    "EuroVelo 8 - Mediterranean Route - part Croatia": "EuroVelo 8 – Mediterranean Route, Croatian part",
    "EuroVelo 9 - Baltic-Adriatic - part Croatia": "EuroVelo 9 – Baltic–Adriatic, Croatian part",
    "EuroVelo 7 - Sun Route - part Austria": "EuroVelo 7 – Sun Route, Austrian part",
}
# The same names per page language (data.json "names"; the build shows them on DE and SL pages).
ROUTE_NAMES_LANG = {
    "EuroVelo 8 - Ciclovia del Mediterraneo - parte Italia 8": {"en": "EuroVelo 8 stage 8 in Italy", "de": "Etappe 8 der EuroVelo 8 in Italien", "sl": "8. etapa EuroVela 8 v Italiji"},
    "EuroVelo 8 - Mediterranean Route - part Croatia": {"en": "EuroVelo 8 in Croatia", "de": "EuroVelo 8 in Kroatien", "sl": "EuroVelo 8 na Hrvaškem"},
    "EuroVelo 9 - Baltic-Adriatic - part Croatia": {"en": "EuroVelo 9 in Croatia", "de": "EuroVelo 9 in Kroatien", "sl": "EuroVelo 9 na Hrvaškem"},
    "EuroVelo 7 - Sun Route - part Austria": {"en": "EuroVelo 7 in Austria", "de": "EuroVelo 7 in Österreich", "sl": "EuroVelo 7 v Avstriji"},
}


def strip_code(name, code):
    """The name without the code in front ("FVG 6 - Ciclovia del Tagliamento" with code FVG6), if it starts with it."""
    if not code or not name:
        return name
    flat, want, i = "", code.replace(" ", ""), 0
    while i < len(name) and len(flat) < len(want):
        if name[i] != " ":
            flat += name[i]
        i += 1
    if flat == want and name[i:i + 1] in (" ", "-", ":", ""):
        rest = tidy(name[i:].lstrip(" -–:"))
        return rest or name
    return name


ADMIN_PREFIX = re.compile(r"^(?:Grad|Općina|Opcina|Comune di|Občina|Obcina|Gemeinde|Marktgemeinde|Stadtgemeinde|Stadt)\s+")
MOJIBAKE = {"\x9e": "ž", "\x8e": "Ž", "\x9a": "š", "\x8a": "Š"}
PROPER = {"rovinj", "istria", "istrian", "lim", "brijun", "mirna", "učka", "parenzana", "poreč", "pula", "umag", "fontana"}


def place_label(name):
    """A municipality label for running text: no administrative prefix ("Grad Poreč"), no
    broken characters from the source file ("Nabre\x9eina")."""
    if not name:
        return name
    for bad, good in MOJIBAKE.items():
        name = name.replace(bad, good)
    return ADMIN_PREFIX.sub("", name).strip()


def recase(name):
    """An all-caps route name in sentence case ("98 KM FOR 98 VIEWS" -> "98 km for 98 views",
    "212 A POSTCARD FROM ROVINJ" -> "212 A postcard from Rovinj"). Codes with digits stay."""
    words = re.findall(r"[^\W\d_]{2,}", name)
    if len(words) < 2 or sum(w.isupper() for w in words) < len(words):
        return name
    out, first = [], True
    for token in name.split(" "):
        low = token.lower()
        if any(ch.isdigit() for ch in token):
            out.append(token)
            first = False
            continue
        if low == "km":
            out.append(low)
            continue
        word = low.capitalize() if first or low in PROPER else low
        out.append(word)
        first = False
    return " ".join(out)


def tidy(name):
    """A name left after the code is cut off, without wrapping brackets or quotes: '(Ciclovia Alpe Adria)'."""
    # "Tour um den Kolmnock | nock/bike Tour 08": the part before a mapper's " | " is the name.
    name = name.split(" | ")[0].strip()
    if len(name) > 2 and name[0] + name[-1] in ('()', '""', "''", "“”"):
        name = name[1:-1].strip()
    return recase(name)
WHOLE_EUROVELO = re.compile(r"^EuroVelo \d+ - [^-]+$")
# A code a rider sees on the signs: R3, FVG 2, FVG 3/d, EV9, HP2, 211. Other refs in the map data
# are mappers' labels (CAAR5, Drau, PRZ, AIDA, nock23): the route is shown by its name only.
SIGN_CODE = re.compile(r"^(?:[A-Z]{1,3} ?\d{1,3}[A-Za-z]?(?:/[a-z])?|\d{1,3}|EV\d{1,2})$")


def sign_code(code):
    return code if code and SIGN_CODE.match(code.strip()) else None


def route_pages():
    """Route pages outside Slovenia by OpenStreetMap relation id: {osm id: (page data, texts)},
    including the relations _eu_registry.json links to an existing page (Parenzana)."""
    base = os.path.join(REPO, "content", "signed-routes")
    reg = json.load(open(os.path.join(base, "_eu_registry.json"), encoding="utf-8"))
    out = {}

    def load(slug):
        folder = os.path.join(base, slug)
        if not os.path.exists(os.path.join(folder, "data.json")):
            return None
        texts = {lang: json.load(open(os.path.join(folder, f"text.{lang}.json"), encoding="utf-8"))
                 for lang in ("en", "de", "sl") if os.path.exists(os.path.join(folder, f"text.{lang}.json"))}
        return json.load(open(os.path.join(folder, "data.json"), encoding="utf-8")), texts

    for entry in reg["routes"]:
        page = load(entry["slug"])
        for osm_id in entry["osm_ids"]:
            if page:
                out[int(osm_id)] = page
    for osm_id, link in reg.get("links", {}).items():
        page = load(link["slug"])
        if page:
            out[int(osm_id)] = page
    return out


def route_facts(route, mid, borders, pages):
    """One length per route and kilometres in town that never exceed it.

    - A route with its own page takes the page's length and name (the ridden line: the Alpe Adria
      Radweg is 381 km, not its relation's 405, which counts the Tauern railway; the Drauradweg
      in Carinthia is the R1 page). Elsewhere the relation's stitched length.
    - km_inside is measured on the line with the borders lookup. The routes index counted points
      every half kilometre, which overshoots short routes (Warmbaderweg: 6.6 km in Villach of 6.1).
    - from, to and climb for the town page's route cards, from the route file.
    """
    rec = route_file(route["osm_id"])
    page = pages.get(int(route["osm_id"]))
    length = float(rec.get("km_exact") or rec.get("km") or 0)
    if page:
        data, texts = page
        length = float(data["km"])
        route["names"] = {lang: t.get("name") or data["official_name"] for lang, t in texts.items()}
        route["name"] = route["names"].get("en") or route["name"]
        route["code"] = data.get("code") or route.get("code")
        # The ends as the route page names them (Parenzana: Muggia to Poreč, not the data's Farnei).
        en = texts.get("en", {})
        route["from"], route["to"], route["climb_m"] = en.get("from") or data.get("from"), en.get("to") or data.get("to"), data.get("climb_m")
        route["ends"] = {
            lang: {"from": t.get("from") or route["from"], "to": t.get("to") or route["to"], **({"from_gen": t["from_gen"], "to_gen": t["to_gen"]} if t.get("from_gen") and t.get("to_gen") else {})}
            for lang, t in texts.items()
        }
        route["page"] = data["slug"]
    elif length <= 250:
        route["from"], route["to"], route["climb_m"] = place_label(rec.get("start_town")), place_label(rec.get("end_town")), rec.get("climb_m")
        # Ends that are wave 1 towns take the page's name in each language (Beljak, Trst).
        towns = rec.get("towns") or []
        names = {t["id"]: t["names"] for t in json.load(open(REGISTRY, encoding="utf-8"))["towns"]}
        first, last = (towns[0]["id"], towns[-1]["id"]) if towns else (None, None)
        route["ends"] = {
            lang: {"from": names[first][lang] if first in names else route["from"], "to": names[last][lang] if last in names else route["to"]}
            for lang in ("en", "de", "sl")
        }
    else:
        # A long route cut by our extracts (Aida, EuroVelo 8 in Croatia) has ends that are only
        # where the data stops: no from, to or climb rather than wrong ones.
        route["from"] = route["to"] = route["climb_m"] = None
    inside = None
    if rec.get("line"):
        hit = next((x for x in borders.km_by_municipality(rec["line"]) if x["id"] == mid), None)
        inside = hit["km"] if hit else 0.0
    km_inside = float(route.get("km_inside") or 0) if inside is None else inside
    route["length_km"] = round(length)
    route["km_inside"] = min(round(km_inside), route["length_km"])
    return route


def load_registry():
    return json.load(open(REGISTRY, encoding="utf-8"))


def municipality_rows():
    rows = {}
    for cc in ("at", "it", "hr"):
        with open(os.path.join(DATA, "borders", "out", f"municipalities_{cc}.csv"), encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                rows[r["id"]] = r
    return rows


_BOUNDARIES = {}


def boundary(mid):
    cc = mid[:2].lower()
    if cc not in _BOUNDARIES:
        with open(os.path.join(DATA, "borders", "out", f"municipalities_{cc}.simple.geojson"), encoding="utf-8") as fh:
            _BOUNDARIES[cc] = {f["properties"]["id"]: f["geometry"] for f in json.load(fh)["features"]}
    geom = shape(_BOUNDARIES[cc][mid]).simplify(0.0003, preserve_topology=True)
    out = mapping(geom)

    def rnd(x):
        return [rnd(v) for v in x] if isinstance(x, (list, tuple)) and x and isinstance(x[0], (list, tuple)) else [round(x[0], 5), round(x[1], 5)]

    return {"type": out["type"], "coordinates": rnd(out["coordinates"])}


_PLACES = {}


def places(cc):
    if cc not in _PLACES:
        cols = ["poi_id", "type", "name", "lon", "lat", "high_confidence", "website", "website_usable", "overture_confidence"]
        _PLACES[cc] = pq.read_table(os.path.join(DATA, "places", f"places_{cc}.parquet"), columns=cols).to_pylist()
    return _PLACES[cc]


_ROUTE_FILES = {}


def route_file(osm_id):
    if osm_id not in _ROUTE_FILES:
        _ROUTE_FILES[osm_id] = json.load(open(os.path.join(DATA, "routes", "routes", f"{osm_id}.json"), encoding="utf-8"))
    return _ROUTE_FILES[osm_id]


_TOWN_ROUTES = {}


def town_routes(cc):
    if cc not in _TOWN_ROUTES:
        _TOWN_ROUTES[cc] = json.load(open(os.path.join(DATA, "routes", cc, "towns.json"), encoding="utf-8"))
    return _TOWN_ROUTES[cc]


def ancestors(osm_id, seen=None):
    seen = seen or set()
    for parent in route_file(osm_id).get("parents") or []:
        pid = parent["osm_id"]
        if pid not in seen:
            seen.add(pid)
            ancestors(pid, seen)
    return seen


def is_sentiero_italia(rec):
    name = (rec.get("official_name") or "") + " " + (rec.get("code") or "")
    return "Sentiero Italia" in name or "SICAI" in name or "SI-C" in name


def choose_routes(cc, mid):
    """The signed routes a town page lists, in the Slovenian order (long routes first)."""
    found = []
    for r in town_routes(cc).get(mid, []):
        if r["km_inside"] < ROUTE_MIN_KM or (r.get("km") or 0) < ROUTE_MIN_LENGTH_KM:
            continue
        rec = route_file(r["osm_id"])
        if rec.get("fragmented") or is_sentiero_italia(rec) or not (rec.get("official_name") or rec.get("code")):
            continue
        # A whole EuroVelo route is cut at the edge of our extracts; its country part stands for it.
        if rec.get("type") == "superroute" and WHOLE_EUROVELO.match(rec.get("official_name") or ""):
            continue
        found.append({**r, "rec": rec})
    kept_ids = {r["osm_id"] for r in found}
    # A stage whose superroute is listed is shown as the superroute.
    out = [r for r in found if not (ancestors(r["osm_id"]) & kept_ids)]
    out.sort(key=lambda r: (LEVEL_ORDER.get(LEVEL_KEY.get(r["level"]), 3), -r["km_inside"], r["osm_id"]))
    return out


def in_town(borders, mid, lon, lat):
    hit = borders.municipality_at(lon, lat)
    return bool(hit and hit["id"] == mid)


def db_points(row):
    """Water, sights, repair and chargers in the town's box (paged by id), with the tags we need."""
    w, s, e, n = (float(row[k]) for k in ("minlon", "minlat", "maxlon", "maxlat"))
    types = sql_list(("water_point", "bicycle_repair", "bicycle_shop", "charging_station") + SIGHT_TYPES)
    out, last = [], "00000000-0000-0000-0000-000000000000"
    while True:
        page = query(f"""select p.id::text id, p.name, p.type, p.longitude lon, p.latitude lat,
            p.metadata->'osm_tags'->>'wikidata' wikidata, p.metadata->'osm_tags'->>'bicycle' bicycle
          from pois p where p.type in ({types}) and {LIVE}
            and p.longitude between {w} and {e} and p.latitude between {s} and {n}
            and p.id > '{last}'::uuid order by p.id limit 4000""")
        out += page
        if len(page) < 4000:
            return out
        last = page[-1]["id"]


def place_details(ids):
    """Kind, opening hours, cuisine and outdoor seating of places, by id (SELECT only)."""
    out = {}
    ids = list(ids)
    for i in range(0, len(ids), 150):
        chunk = ids[i : i + 150]
        for r in query(f"""select p.id::text id, p.metadata->>'accommodation_type' stay_type, p.metadata->>'opening_hours' hours,
            p.metadata->>'cuisine' cuisine, p.metadata->>'outdoor_seating' outdoor
          from pois p where p.id in ({sql_list(chunk)})"""):
            out[r["id"]] = r
    return out


def nearest(borders, munis, types, lon, lat, bike_only=False):
    """The nearest place of these types to a point, with its municipality and distance."""
    extra = f" and {BIKE_CHARGER}" if bike_only else ""
    found = query(f"""select p.name, p.type, p.longitude lon, p.latitude lat, mu.short_name si_municipality
      from pois p left join poi_municipalities pm on pm.poi_id = p.id
      left join municipalities mu on mu.area_code = pm.area_code and mu.country_code = pm.country_code
      where p.type in ({sql_list(types)}) and {LIVE}{extra}
      order by p.location::geometry <-> st_setsrid(st_point({lon}, {lat}), 4326) limit 1""")
    if not found:
        return None
    f = found[0]
    hit = borders.municipality_at(float(f["lon"]), float(f["lat"]))
    town = (munis.get(hit["id"], {}).get("name") if hit else None) or f.get("si_municipality")
    item = {"km": round(hav_km((lon, lat), (float(f["lon"]), float(f["lat"]))), 1), "municipality": town, "name": f["name"]}
    if bike_only:
        item.update({"type": f["type"], "lon": float(f["lon"]), "lat": float(f["lat"])})
    return item


def sight_entities(qids):
    entities = {}
    for i in range(0, len(qids), 40):
        chunk = qids[i : i + 40]
        entities.update(patiently(get, "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode({
            "action": "wbgetentities", "ids": "|".join(chunk), "props": "labels|descriptions|claims|sitelinks",
            "languages": "en|de|sl|it|hr", "format": "json"}))["entities"])
        time.sleep(WIKI_PAUSE)
    return entities


NOT_SIGHTS = {"Q5", "Q486972", "Q532", "Q3957", "Q515", "Q2992826", "Q1549591", "Q15284", "Q747074", "Q484170"}


def same_place(ent, lat, lon):
    claims = ent.get("claims", {})
    kinds = {c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id") for c in claims.get("P31", [])}
    if kinds & NOT_SIGHTS:
        return False
    spots = [c.get("mainsnak", {}).get("datavalue", {}).get("value") or {} for c in claims.get("P625", [])]
    spots = [v for v in spots if "latitude" in v]
    if not spots:
        return bool(kinds)
    return any(abs(v["latitude"] - lat) < 0.018 and abs(v["longitude"] - lon) < 0.026 for v in spots)


def export(town, reg, munis, borders, today):
    mid = town["id"]
    cc = mid[:2]
    row = munis[mid]
    country = reg["countries"][cc]
    region = reg["regions"][town["region"]]
    slug = town["slugs"]["en"]
    folder = os.path.join(TOWNS_DIR, slug)
    bound = boundary(mid)
    bounds = [float(row["minlon"]), float(row["minlat"]), float(row["maxlon"]), float(row["maxlat"])]
    centre = (float(row["lon"]), float(row["lat"]))
    excluded, hand = set(), {}
    if os.path.exists(os.path.join(folder, "curation.json")):
        curation = json.load(open(os.path.join(folder, "curation.json")))
        excluded = set(curation.get("exclude", []))
        hand = curation.get("picks", {})

    # Routes and the nearest-route index.
    chosen = choose_routes(cc, mid)
    labels = []
    for r in chosen:
        rec = r["rec"]
        r["display"] = ROUTE_NAMES.get(rec.get("official_name"), rec.get("official_name") or rec.get("code"))
        code = sign_code(rec.get("code"))
        r["code"] = code
        # "281 98 KM FOR 98 VIEWS": the code is the name's first word; keep it once.
        r["display"] = tidy(strip_code(r["display"], code))
        # "212 A POSTCARD FROM ROVINJ" with no code: the number is the code on the signs.
        lead = re.match(r"^(\d{1,3}) (.{3,})$", r["display"])
        if not code and lead:
            rest = tidy(lead.group(2))
            code, r["display"] = lead.group(1), rest[:1].upper() + rest[1:]
            r["code"] = code
        r["label"] = code or r["display"]
        labels.append(r)
    by_code = sorted(labels, key=lambda r: r["code"] is None)
    index = NearIndex([(r["label"], r["rec"]["line"]) for r in by_code if r["rec"].get("line")])

    def near(lon, lat):
        hit = index.nearest(lon, lat, tie_m=NEAR_TIE_M)
        return {"route": hit[0], "m": hit[1]} if hit else None

    # Stays and food: high-confidence places inside the municipality.
    w, s, e, n = bounds
    mine = [p for p in places(cc) if w <= p["lon"] <= e and s <= p["lat"] <= n and in_town(borders, mid, p["lon"], p["lat"])]
    mine = [p for p in mine if not any(p["poi_id"].startswith(x) for x in excluded)]
    high = [p for p in mine if p["high_confidence"]]
    candidates = [p for p in high if p["website_usable"]]
    details = place_details(p["poi_id"] for p in candidates)
    for p in high:
        d = details.get(p["poi_id"], {})
        p.update({"id": p["poi_id"], "conf": float(p["overture_confidence"] or 0), "usable": p["website_usable"],
                  "stay_type": d.get("stay_type"), "hours": d.get("hours"), "cuisine": d.get("cuisine"), "outdoor": d.get("outdoor")})
        p["near"] = near(p["lon"], p["lat"])
        p["near_m"] = p["near"]["m"] if p["near"] else 10**9
    stays_all = [p for p in high if p["type"] == "accommodation"]
    for p in stays_all:
        p["kind"] = STAY_KINDS.get(p["stay_type"], "Stay")
    stays = pick([p for p in stays_all if p["usable"] and p["conf"] >= 0.7], lambda r: (-r["conf"], r["near_m"], r["id"]), kind_max=SAME_KIND_MAX, chosen_first=hand.get("stays", ()))
    food_all = [p for p in high if p["type"] in ("restaurant", "cafe")]
    for p in food_all:
        p["kind"] = FOOD_KIND.get(p["type"], "Food")
    food = pick([p for p in food_all if p["usable"]], lambda r: (r["hours"] is None, -r["conf"], r["near_m"], r["id"]), chosen_first=hand.get("food", ()))

    def place(p, pin):
        item = {"id": p["id"], "name": p["name"], "kind": p["kind"], "pin": pin or p["type"], "lon": p["lon"], "lat": p["lat"],
                "site": site(p["website"]), "near": p["near"]}
        if p["type"] in ("restaurant", "cafe"):
            extras = cuisine(p["cuisine"])
            item["hours"] = hours(p["hours"])
            item["extras"] = ([", ".join(extras).capitalize()] if extras else []) + (["Outdoor seating"] if p["outdoor"] == "true" else [])
        return item

    # Water, sights, repair and chargers from production pois, placed with the lookup.
    points = [p for p in db_points(row) if not any(p["id"].startswith(x) for x in excluded)]
    for p in points:
        p["lon"], p["lat"] = float(p["lon"]), float(p["lat"])
    points = [p for p in points if in_town(borders, mid, p["lon"], p["lat"])]
    for p in points:
        p["near"] = near(p["lon"], p["lat"])
        p["near_m"] = p["near"]["m"] if p["near"] else 10**9
    water = [p for p in points if p["type"] == "water_point"]
    repair = [p for p in points if p["type"] in ("bicycle_repair", "bicycle_shop")]
    chargers = [p for p in points if p["type"] == "charging_station" and p.get("bicycle") in ("yes", "designated")]
    sight_rows = [p for p in points if p["type"] in SIGHT_TYPES]

    seen, sights_raw = set(), []
    for p in sorted((p for p in sight_rows if p["wikidata"] and re.match(r"^Q\d+$", p["wikidata"])), key=lambda r: (r["near_m"], r["id"])):
        if p["wikidata"] in seen:
            continue
        seen.add(p["wikidata"])
        sights_raw.append(p)
    entities = sight_entities([p["wikidata"] for p in sights_raw]) if sights_raw else {}
    dropped = [p["name"] for p in sights_raw if not same_place(entities.get(p["wikidata"], {}), p["lat"], p["lon"])]
    sights_raw = [p for p in sights_raw if same_place(entities.get(p["wikidata"], {}), p["lat"], p["lon"])]
    if dropped:
        print(f"   sights whose encyclopedia entry is a person, a town or another place: {', '.join(dropped[:8])}")
    for p in sights_raw:
        ent = entities.get(p["wikidata"], {})
        p["fame"] = len(ent.get("sitelinks", {})) + (5 if ent.get("claims", {}).get("P18") else 0)
    image_dir = os.path.join(IMAGES_DIR, slug)
    previous = {}
    if os.path.exists(os.path.join(folder, "data.json")):
        for old in json.load(open(os.path.join(folder, "data.json"))).get("sights", []):
            if old.get("image") and old.get("image_file"):
                previous[old["id"]] = old
    sights = []
    for p in sorted(sights_raw, key=lambda r: (-r["fame"], r["near_m"], r["id"]))[:PICKS]:
        ent = entities.get(p["wikidata"], {})
        lab = {k: v["value"] for k, v in ent.get("labels", {}).items()}
        en_title = ent.get("sitelinks", {}).get("enwiki", {}).get("title")
        item = {
            "id": p["id"], "name": lab.get("en") or p["name"], "local_name": p["name"],
            "names": {"en": lab.get("en") or p["name"], "de": lab.get("de") or lab.get("en") or p["name"], "sl": lab.get("sl") or p["name"]},
            "kind": SIGHT_KIND.get(p["type"], "Sight"), "pin": p["type"], "lon": p["lon"], "lat": p["lat"],
            "about": ent.get("descriptions", {}).get("en", {}).get("value"), "near": p["near"],
            "wiki": "https://en.wikipedia.org/wiki/" + en_title.replace(" ", "_") if en_title else None,
            "wikidata": p["wikidata"],
        }
        files = [c["mainsnak"].get("datavalue", {}).get("value") for c in ent.get("claims", {}).get("P18", [])]
        if files and files[0]:
            file_name = f"sight-{p['id'][:8]}.jpg"
            old = previous.get(p["id"])
            # Kept only when it was fetched at card size (photos.py); older 960 px files are fetched again.
            if old and old["image_file"] == files[0] and old["image"].get("width") and os.path.exists(os.path.join(image_dir, file_name)):
                item["image"], item["image_file"] = old["image"], files[0]
            else:
                try:
                    photo = patiently(commons_image, files[0], image_dir, file_name, "card")
                except Exception as exc:  # noqa: BLE001
                    print(f"   ! {slug}: photo for {item['name']} failed: {exc}")
                    photo = None
                time.sleep(WIKI_PAUSE)
                if photo:
                    photo["src"] = f"./assets/images/towns/{slug}/{file_name}"
                    item["image"], item["image_file"] = photo, files[0]
        sights.append(item)
    if os.path.isdir(image_dir):
        used = {os.path.basename(x["image"]["src"]) for x in sights if x.get("image")}
        for file_name in os.listdir(image_dir):
            if file_name.startswith("sight-") and file_name not in used:
                os.remove(os.path.join(image_dir, file_name))

    nearest_shop = None if any(p["type"] == "bicycle_shop" for p in repair) else nearest(borders, munis, ["bicycle_shop"], *centre)
    nearest_charger = None if chargers else nearest(borders, munis, ["charging_station"], *centre, bike_only=True)

    pages = route_pages()
    route_items = []
    for i, r in enumerate(labels):
        item = {
            "id": f"osm-{r['osm_id']}", "osm_id": r["osm_id"], "color": ROUTE_COLORS[i % len(ROUTE_COLORS)], "code": r["code"], "ref": r["rec"].get("code"),
            "name": r["display"], "level": r["level"] if r["level"] in LEVEL_KEY else "Marked route", "kind": r["rec"].get("kind"),
            **({"names": ROUTE_NAMES_LANG[r["rec"].get("official_name")]} if r["rec"].get("official_name") in ROUTE_NAMES_LANG else {}),
            "km_inside": r["km_inside"],
            "website": site(r["rec"].get("website")), "line": clip_line([r["rec"]["line"]], bound, bounds) if r["rec"].get("line") else None,
        }
        route_items.append(route_facts(item, mid, borders, pages))
    data = {
        "slug": slug, "area_code": mid, "name": town["names"]["en"], "official_name": row["name_official"] or row["name"],
        "region": region["names"]["en"], "region_names": region["names"], "region_id": town["region"],
        "country": country["names"]["en"], "country_code": cc, "country_id": country["id"], "country_names": country["names"],
        "country_slugs": country["slugs"], "names": town["names"], "slugs": town["slugs"], "sl_loc": town["sl_loc"],
        "district": row.get("district_name") or "", "wikidata": row.get("wikidata") or None,
        "checked": today,
        "center": [round(centre[0], 5), round(centre[1], 5)], "bounds": bounds, "boundary": bound,
        "counts": {
            "routes": len(labels), "stays": len(stays_all), "food": len(food_all), "water": len(water),
            "repair": len(repair), "chargers": len(chargers), "sights": len(sight_rows),
        },
        "unnamed_routes": [],
        "water_near_route": sum(1 for p in water if p["near_m"] <= WATER_NEAR_ROUTE_M),
        "routes": route_items,
        "featured": [],
        "stays": [place(p, "accommodation") for p in stays],
        "food": [place(p, None) for p in food],
        "sights": sights,
        "repair": [{"id": p["id"], "name": p["name"], "type": p["type"], "lon": p["lon"], "lat": p["lat"]} for p in sorted(repair, key=lambda r: (r["type"], r["name"] or ""))],
        "nearest_shop": nearest_shop,
        "nearest_charger": nearest_charger,
        "neighbours": [],
        "sources": {
            "boundary": "OpenStreetMap (ODbL)" + (", names ISTAT (CC BY 4.0)" if cc == "IT" else ""),
            "places": "OpenStreetMap places checked against Overture Maps (release 2026-11-18.0) and their websites (checked 2026-11-29 to 30)",
            "routes": "OpenStreetMap cycle route relations, extract of 2026-11-29",
        },
    }
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, "data.json"), "w", encoding="utf-8") as out:
        json.dump(data, out, ensure_ascii=False, indent=1)
    flags = []
    if len(stays) < PICKS or len(food) < PICKS:
        flags.append(f"fewer than {PICKS} picks: {len(stays)} stays, {len(food)} food")
    if len(sights) < 3:
        flags.append(f"only {len(sights)} sights with an encyclopedia entry")
    if not labels:
        flags.append("no signed route")
    print(f"{slug} ({mid}): {len(labels)} routes, picks {len(stays)}/{len(food)}/{len(sights)} ({sum(1 for x in sights if x.get('image'))} photos), counts {data['counts']}")
    for flag in flags:
        print("   !", flag)
    return data


def main():
    sys.stdout.reconfigure(line_buffering=True)
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    reg = load_registry()
    towns = reg["towns"]
    if args[0] != "--wave":
        wanted = set(args)
        towns = [t for t in towns if t["id"] in wanted or t["slugs"]["en"] in wanted]
        missing = wanted - {t["id"] for t in towns} - {t["slugs"]["en"] for t in towns}
        if missing:
            sys.exit(f"not in {os.path.basename(REGISTRY)}: {', '.join(sorted(missing))}")
    munis = municipality_rows()
    borders = Borders(sorted({t["id"][:2] for t in towns}))
    today = date.today().isoformat()
    started, failed = time.time(), []
    for town in towns:
        for attempt in (1, 2):
            try:
                export(town, reg, munis, borders, today)
                break
            except Exception as exc:  # noqa: BLE001
                if attempt == 2:
                    failed.append(town["id"])
                    print(f"{town['id']}: FAILED: {str(exc)[:300]}")
                else:
                    print(f"{town['id']}: failed once ({str(exc)[:200]}); trying again")
                    time.sleep(10)
    print(f"{len(towns) - len(failed)} of {len(towns)} towns written in {round(time.time() - started)} s" + (f"; failed: {', '.join(failed)}" if failed else ""))


if __name__ == "__main__":
    main()
