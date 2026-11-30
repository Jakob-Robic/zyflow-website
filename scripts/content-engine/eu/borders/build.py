#!/usr/bin/env python3
"""Municipality and region borders for Austria, Italy and Croatia, from OpenStreetMap.

Reads Geofabrik country extracts, writes files (never the database):

    /Users/jakobrobic/Zyflow/_data/eu/borders/out/

Run with the borders venv (shapely, pyproj):

    DATA=/Users/jakobrobic/Zyflow/_data/eu
    $DATA/.venv/bin/python scripts/content-engine/eu/borders/build.py download   # polite, skips fresh files
    $DATA/.venv/bin/python scripts/content-engine/eu/borders/build.py build      # extract + process all three

`build` always processes all three countries together, because the slug proposals
and the collision list look across countries (and at the Slovenian town slugs).
"""
import csv
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.request

import numpy as np
import shapely
from pyproj import Geod
from shapely.geometry import mapping, shape
from shapely.strtree import STRtree

DATA = os.environ.get("BORDERS_DATA", "/Users/jakobrobic/Zyflow/_data/eu/borders")
SRC, WORK, OUT, OFFICIAL = (os.path.join(DATA, d) for d in ("src", "work", "out", "official"))
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
SI_TOWNS = os.path.join(REPO, "content", "towns")
OSMIUM = os.environ.get("OSMIUM", "/opt/homebrew/bin/osmium")
UA = "zyflow-content-engine"

# Web-map version. Simplified with GEOS coverage simplification (Visvalingam-Whyatt on the
# shared edges, so neighbours keep touching). Its tolerance 0.0006 keeps about as many points
# as Douglas-Peucker at 0.0003 deg (~30 m) would, without the slivers between neighbours.
WEB_TOLERANCE = 0.0006
LOOKUP_TOLERANCE = 0.00005  # degrees (~4 m), geometry lookup.py loads
LANGS = ["de", "it", "sl", "hr", "en", "fr", "fur", "lld", "hu", "vec", "sc"]

COUNTRIES = {
    "AT": {"geofabrik": "austria", "muni_level": "8", "code_tag": "ref:at:gkz",
           "parents": [("district", "6"), ("state", "4")], "local": "de", "official_total": 2093},
    "IT": {"geofabrik": "italy", "muni_level": "8", "code_tag": "ref:ISTAT",
           "parents": [("province", "6"), ("region", "4")], "local": "it", "official_total": 7896},
    "HR": {"geofabrik": "croatia", "muni_level": "7", "code_tag": None,
           "parents": [("county", "4")], "local": "hr", "official_total": 556},
}

# Region names commonly used in English, German and Slovenian that OSM lacks or words
# differently ("Gespanschaft Istrien" is correct but nobody says it). Filled only where
# OSM has no value; `common` is the short everyday name for page copy.
REGION_NAMES = {
    "HR-18": {"common": {"en": "Istria", "de": "Istrien", "sl": "Istra", "it": "Istria", "hr": "Istra"}, "sl": "Istrska županija"},
    "HR-08": {"common": {"en": "Kvarner", "de": "Kvarner", "sl": "Kvarner", "hr": "Kvarner"}, "sl": "Primorsko-goranska županija"},
    "HR-17": {"common": {"en": "Central Dalmatia", "de": "Mitteldalmatien", "sl": "Srednja Dalmacija", "hr": "Srednja Dalmacija"}, "sl": "Splitsko-dalmatinska županija"},
    "HR-19": {"common": {"en": "Dubrovnik", "de": "Dubrovnik", "sl": "Dubrovnik", "hr": "Dubrovnik"}, "sl": "Dubrovniško-neretvanska županija"},
    "HR-13": {"sl": "Zadrska županija"},
    "HR-15": {"sl": "Šibeniško-kninska županija"},
    "HR-09": {"sl": "Liško-senjska županija"},
    "HR-04": {"sl": "Karlovška županija"},
    "HR-21": {"sl": "Mesto Zagreb"},
    "HR-20": {"common": {"en": "Međimurje", "de": "Međimurje", "sl": "Medžimurje", "hr": "Međimurje"}},
    "HR-02": {"common": {"en": "Zagorje", "de": "Zagorje", "sl": "Zagorje", "hr": "Zagorje"}},
}


# ---------------------------------------------------------------- helpers

def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


TRANSLIT = str.maketrans({"đ": "d", "Đ": "D", "ß": "ss", "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE",
                          "ł": "l", "Ł": "L", "œ": "oe", "Œ": "OE", "ı": "i", "’": "", "'": "", "ʼ": ""})


def slugify(name):
    """ASCII, lowercase, dashes. Same as export_town.slugify, plus letters NFKD drops (đ, ß, ł);
    apostrophes break words like spaces ("Sant'Angelo" -> "sant-angelo")."""
    name = name.replace("'", " ").replace("’", " ").replace("ʼ", " ")
    plain = unicodedata.normalize("NFKD", name.translate(TRANSLIT)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")


def run(cmd):
    log("$ " + " ".join(cmd))
    subprocess.run(cmd, check=True)


def rounded(geom, decimals):
    return shapely.transform(geom, lambda c: np.round(c, decimals))


def fix(geom):
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
    if geom.geom_type == "GeometryCollection":
        geom = shapely.union_all([g for g in geom.geoms if g.geom_type in ("Polygon", "MultiPolygon")])
    return geom


GEOD = Geod(ellps="WGS84")


def area_km2(geom):
    return abs(GEOD.geometry_area_perimeter(geom)[0]) / 1e6


def polygons(geom):
    if geom.is_empty:
        return []
    return [geom] if geom.geom_type == "Polygon" else [g for g in geom.geoms if g.geom_type == "Polygon"]


def simplify_set(geoms, tolerance):
    """Simplify neighbours together so they keep sharing edges (no slivers or gaps).

    coverage_simplify needs a clean coverage; if GEOS refuses, fall back to per-polygon
    Douglas-Peucker with topology preserved.
    """
    try:
        out = shapely.coverage_simplify(np.array(geoms, dtype=object), tolerance)
        out = [fix(g) for g in out]
        if all(not g.is_empty for g in out):
            return out, "coverage"
    except Exception as exc:  # noqa: BLE001
        log(f"  coverage_simplify failed ({exc}); per-polygon simplify")
    return [fix(g.simplify(tolerance, preserve_topology=True)) for g in geoms], "per-polygon"


def write_geojson(path, features):
    with open(path, "w", encoding="utf-8") as fh:
        fh.write('{"type":"FeatureCollection","features":[\n')
        for i, f in enumerate(features):
            fh.write(("," if i else "") + json.dumps(f, ensure_ascii=False, separators=(",", ":")) + "\n")
        fh.write("]}\n")


# ---------------------------------------------------------------- download / extract

def download():
    os.makedirs(SRC, exist_ok=True)
    for cc, cfg in COUNTRIES.items():
        name = cfg["geofabrik"]
        path = os.path.join(SRC, f"{name}-latest.osm.pbf")
        if os.path.exists(path) and time.time() - os.path.getmtime(path) < 7 * 86400:
            log(f"{name}: fresh enough, skipped")
            continue
        url = f"https://download.geofabrik.de/europe/{name}-latest.osm.pbf"
        log(f"downloading {url}")
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req) as r, open(path + ".part", "wb") as fh:
            while chunk := r.read(1 << 20):
                fh.write(chunk)
        os.replace(path + ".part", path)
        time.sleep(5)


def extract(cc):
    os.makedirs(WORK, exist_ok=True)
    pbf = os.path.join(SRC, f"{COUNTRIES[cc]['geofabrik']}-latest.osm.pbf")
    admin = os.path.join(WORK, f"{cc.lower()}-admin.osm.pbf")
    seq = os.path.join(WORK, f"{cc.lower()}-admin.geojsonseq")
    if not os.path.exists(seq) or os.path.getmtime(seq) < os.path.getmtime(pbf):
        run([OSMIUM, "tags-filter", pbf, "r/boundary=administrative", "-o", admin, "--overwrite"])
        run([OSMIUM, "export", admin, "-f", "geojsonseq", "--geometry-types=polygon", "-a", "type,id",
             "-o", seq, "--overwrite"])
    return seq


def osm_date(cc):
    pbf = os.path.join(SRC, f"{COUNTRIES[cc]['geofabrik']}-latest.osm.pbf")
    try:
        out = subprocess.run([OSMIUM, "fileinfo", "-g", "header.option.osmosis_replication_timestamp", pbf],
                             capture_output=True, text=True, check=True).stdout.strip()
        return out or None
    except Exception:  # noqa: BLE001
        return None


# ---------------------------------------------------------------- names

HR_PREFIX = re.compile(r"^(Grad|Općina|Opcina|Città di|Citta di|Comune di|Commune di|Stadt|Gemeinde|Город|Община|Општина)\s+", re.I)


def clean_hr(value):
    return HR_PREFIX.sub("", value).strip() if value else value


def names_of(cc, p):
    names = {}
    for lang in LANGS:
        v = p.get(f"name:{lang}")
        if v:
            v = re.sub(r"\s*\([^)]*\)$", "", v)  # "Štajerska (zvezna dežela)" -> "Štajerska"
            names[lang] = clean_hr(v) if cc == "HR" or lang == "hr" else v
    return names


def split_bilingual(full, names):
    """'Bozen - Bolzano' -> ['Bozen', 'Bolzano'] when the parts are the name in other languages."""
    for sep in (" / ", " - ", " – ", "/", ";"):
        if sep in full:
            parts = [x.strip() for x in full.split(sep)]
            known = set(names.values())
            if len(parts) >= 2 and sum(1 for x in parts if x in known) >= len(parts) - 1:
                return parts
    return [full]


# ---------------------------------------------------------------- per country

def load_features(seq, cc):
    by_level = {}
    for line in open(seq, encoding="utf-8"):
        f = json.loads(line.lstrip("\x1e"))
        p = f["properties"]
        # relations only: closed boundary ways (a border line that happens to loop) are not areas
        if p.get("boundary") != "administrative" or p.get("@type") != "relation":
            continue
        try:
            geom = fix(shape(f["geometry"]))
        except Exception:  # noqa: BLE001
            continue
        if geom.is_empty:
            continue
        by_level.setdefault(p.get("admin_level"), []).append((p, geom))
    return by_level


def country_shape(by_level, cc):
    for p, g in by_level.get("2", []):
        if p.get("ISO3166-1") == cc or p.get("ISO3166-1:alpha2") == cc:
            return g
    raise SystemExit(f"{cc}: country boundary missing in extract")


def inside_country(items, country):
    return [(p, g) for p, g in items if country.contains(g.representative_point())]


def parent_of(geom, tree, items):
    pt = geom.representative_point()
    hits = [i for i in tree.query(pt) if items[i][1].contains(pt)]
    if hits:
        return items[hits[0]]
    cands = list(tree.query(geom))
    if not cands:
        return None
    best = max(cands, key=lambda i: items[i][1].intersection(geom).area)
    return items[best] if items[best][1].intersection(geom).area > 0 else None


def region_record(cc, kind, p, geom):
    names = names_of(cc, p)
    local = COUNTRIES[cc]["local"]
    iso = p.get("ISO3166-2")
    extra = REGION_NAMES.get(iso, {})
    for lang in ("en", "de", "sl", "it", "hr"):
        if lang not in names and extra.get(lang):
            names[lang] = extra[lang]
    name = p.get("name")
    if cc == "IT" and p.get(f"name:{local}"):
        name_local = p.get(f"name:{local}")
    else:
        name_local = name
    code = p.get("ref:ISTAT") if cc == "IT" else None
    return {
        "id": f"{cc}-{kind}-{iso or code or p.get('ref') or p['@id']}",
        "country": cc,
        "kind": kind,
        "name": name_local,
        "name_osm": name,
        "names": names,
        "common": extra.get("common"),
        "iso3166_2": iso,
        "istat": code,
        "ref": p.get("ref"),  # IT province sigla (TO, BZ), AT district plate code
        "nuts": p.get("ref:nuts") or p.get("ref:nuts:2") or p.get("ref:nuts:3"),
        "wikidata": p.get("wikidata"),
        "osm_relation": p["@id"] if p.get("@type") == "relation" else None,
        "_geom": geom,
    }


def process(cc):
    cfg = COUNTRIES[cc]
    seq = extract(cc)
    log(f"{cc}: loading {seq}")
    by_level = load_features(seq, cc)
    country = country_shape(by_level, cc)
    shapely.prepare(country)

    # parent layers
    layers = {}
    for kind, level in cfg["parents"]:
        items = inside_country(by_level.get(level, []), country)
        if cc == "AT" and kind == "district":
            # Wien is a Bundesland and a Statutarstadt (= politischer Bezirk 900) at once
            items += [(p, g) for p, g in by_level.get("4", []) if p.get("ref:at:gkz") == "90001"]
        if cc == "IT" and kind == "region":
            items = [(p, g) for p, g in items if p.get("ISO3166-2", "").startswith("IT-") or p.get("ref:ISTAT")]
        layers[kind] = [region_record(cc, kind, p, g) for p, g in items]
        log(f"{cc}: {len(layers[kind])} {kind}")

    # municipalities
    raw = inside_country(by_level.get(cfg["muni_level"], []), country)
    if cc == "AT":
        raw = [(p, g) for p, g in raw if len(p.get("ref:at:gkz", "")) == 5]
        have = {p["ref:at:gkz"] for p, _ in raw}
        # Statutarstädte are mapped once, at level 6 (Bezirk) with a 5-digit Gemeinde code;
        # Wien once, at level 4. Both are also one Gemeinde each.
        for level in ("6", "4"):
            for p, g in inside_country(by_level.get(level, []), country):
                code = p.get("ref:at:gkz", "")
                if len(code) == 5 and code not in have:
                    raw.append((p, g))
                    have.add(code)
    if cc == "IT":
        raw = [(p, g) for p, g in raw if p.get("ref:ISTAT")]
    if cc == "HR":
        # Grad Zagreb is mapped once, as a county (level 4); it is also one of the 128 gradovi
        raw += [(p, g) for p, g in by_level.get("4", []) if p.get("ISO3166-2") == "HR-21"]

    trees = {k: STRtree([r["_geom"] for r in v]) for k, v in layers.items()}
    munis = []
    for p, geom in raw:
        names = names_of(cc, p)
        osm_name = p.get("name", "")
        official = p.get("official_name") or osm_name
        if cc == "HR":
            short = p.get("short_name") or clean_hr(osm_name)
            kind = "grad" if osm_name.startswith("Grad ") else "općina" if "općina" in osm_name.lower() else None
            parts = [clean_hr(x) for x in split_bilingual(clean_hr(official), {**names, "hr": short})]
        else:
            parts = split_bilingual(osm_name, names)
            short = p.get("short_name") if p.get("short_name") and cc == "AT" else parts[0]
            kind = None
        if cc == "IT" and len(parts) > 1:
            # South Tyrol etc.: OSM writes the majority language first; keep the Italian name too.
            for part in parts:
                for lang, v in names.items():
                    if v == part:
                        names.setdefault(lang, v)
        names.setdefault(cfg["local"], short if cc != "IT" else names.get("it", parts[0]))
        code = p.get(cfg["code_tag"]) if cfg["code_tag"] else None
        if cc == "IT" and code:
            code = code.zfill(6)
        rec = {
            "id": f"{cc}-{code}" if code else f"{cc}-r{p['@id']}",
            "country": cc,
            "code": code,
            "name": short,
            "name_official": (" - ".join(parts) if len(parts) > 1 else clean_hr(official)) if cc == "HR"
            else official if len(parts) == 1 or all(x in official for x in parts) else osm_name,
            "names_official": parts if len(parts) > 1 else [parts[0]],
            "bilingual": len(parts) > 1,
            "names": names,
            "type": kind or p.get("border_type") or None,
            "wikidata": p.get("wikidata"),
            "osm_relation": p["@id"] if p.get("@type") == "relation" else None,
            "osm_way": p["@id"] if p.get("@type") == "way" else None,
            "population": p.get("population"),
            "population_date": p.get("population:date"),
            "_geom": geom,
        }
        if cc == "IT":
            rec["catasto"] = p.get("ref:catasto")
        for kind_, items in layers.items():
            hit = parent_of(geom, trees[kind_], [(r, r["_geom"]) for r in items])
            r = hit[0] if hit else None
            rec[kind_] = {"id": r["id"], "name": r["name"], "ref": r.get("ref"), "istat": r.get("istat")} if r else None
        munis.append(rec)
    if cc == "HR":
        hr_bilingual(munis)
    log(f"{cc}: {len(munis)} municipalities")
    return munis, layers


def hr_bilingual(munis):
    """Istrian towns are officially Croatian-Italian ("Bale-Valle"); OSM often has only the
    Croatian name plus name:it. The official list says which ones, and how they are written."""
    path = os.path.join(OFFICIAL, "hr_opcine_gradovi.xls")
    if not os.path.exists(path):
        return
    istrian = [n for n, _, county in official_codes("HR") if "ISTARSKA" in county.upper()]
    for m in munis:
        if (m.get("county") or {}).get("id") != "HR-county-HR-18" or m["bilingual"]:
            continue
        for full in istrian:
            if full.startswith(m["name"] + "-") and len(full) > len(m["name"]) + 1:
                italian = full[len(m["name"]) + 1:]
                m["names_official"] = [m["name"], italian]
                m["name_official"] = f"{m['name']} - {italian}"
                m["bilingual"] = True
                m["names"].setdefault("it", italian)


# ---------------------------------------------------------------- official cross-check

def official_codes(cc):
    """{code: name} from the official list (AT Statistik Austria, IT ISTAT); HR has no code list."""
    if cc == "AT":
        path = os.path.join(OFFICIAL, "at_gemliste_knz.csv")
        rows = list(csv.reader(open(path, encoding="utf-8"), delimiter=";"))
        return {r[0]: r[1] for r in rows if r and r[0].isdigit() and len(r[0]) == 5}
    if cc == "IT":
        path = os.path.join(OFFICIAL, "it_elenco_comuni.csv")
        rows = list(csv.reader(open(path, encoding="latin-1"), delimiter=";"))
        return {r[4].zfill(6): r[5] for r in rows[1:] if r and r[4].isdigit()}
    if cc == "HR":
        import xlrd  # noqa: PLC0415

        sheet = xlrd.open_workbook(os.path.join(OFFICIAL, "hr_opcine_gradovi.xls")).sheet_by_index(0)
        return [(sheet.cell_value(r, 2).strip(), sheet.cell_value(r, 1), sheet.cell_value(r, 0).strip())
                for r in range(1, sheet.nrows)]
    return None


def it_sigla_by_code():
    path = os.path.join(OFFICIAL, "it_elenco_comuni.csv")
    rows = list(csv.reader(open(path, encoding="latin-1"), delimiter=";"))
    head = [h.replace("\n", " ") for h in rows[0]]
    si = next(i for i, h in enumerate(head) if h.startswith("Sigla automobilistica"))
    return {r[4].zfill(6): r[si] for r in rows[1:] if r and r[4].isdigit()}


def it_provinces(munis, layers, sigla):
    """Province sigla (TO, BZ) from ISTAT where OSM has no `ref`; Valle d'Aosta is a region
    and a province at once and OSM maps it only as the region."""
    by_prov = {code[:3]: s for code, s in sigla.items()}
    for r in layers["province"]:
        r["ref"] = r["ref"] or by_prov.get(r["istat"])
    refs = {r["id"]: r["ref"] for r in layers["province"]}
    aosta = next((r for r in layers["region"] if r.get("istat") == "02" or r["name"].startswith("Valle d")), None)
    for m in munis:
        if not m["province"] and aosta and (m.get("region") or {}).get("id") == aosta["id"]:
            m["province"] = {"id": aosta["id"], "name": aosta["name"], "ref": "AO", "istat": "007"}
        if m["province"] and not m["province"].get("ref"):
            m["province"]["ref"] = refs.get(m["province"]["id"])
        m["province_sigla"] = sigla.get(m["code"]) or (m["province"] or {}).get("ref")
    it_official_names(munis)


def it_official_names(munis):
    """Official names from ISTAT (Italian + other official language). OSM `name` is sometimes
    the Sardinian or Friulian form ("Agghju" for Aggius); ISTAT decides. For bilingual towns the
    page name stays the one OSM lists first (the local majority's: "Brixen", "Bolzano")."""
    rows = list(csv.reader(open(os.path.join(OFFICIAL, "it_elenco_comuni.csv"), encoding="latin-1"), delimiter=";"))
    istat = {r[4].zfill(6): (r[5].strip(), r[6].strip(), r[7].strip()) for r in rows[1:] if r and r[4].isdigit()}
    for m in munis:
        hit = istat.get(m["code"])
        if not hit:
            continue
        combined, italian, other = hit
        m["names"]["it"] = italian
        if m["name"] != italian and m["name"] not in combined.split("/"):
            m["name_osm"] = m["name"]
        if other:
            parts = [x.strip() for x in combined.split("/")]
            m["names_official"], m["name_official"], m["bilingual"] = parts, combined, True
            if m["name"] not in parts:
                m["name"] = parts[0]
        else:
            m["names_official"], m["name_official"], m["bilingual"] = [italian], italian, False
            m["name"] = italian


def crosscheck(cc, munis):
    codes = official_codes(cc)
    total = COUNTRIES[cc]["official_total"]
    res = {"osm": len(munis), "official_total_stated": total}
    if cc == "HR":
        # no codes: join on the name (official list writes Istrian names as "Pula-Pola")
        def keys(m):
            return {m["name"], "-".join(m["names_official"]), m["name_official"].replace(" - ", "-")}
        osm_keys = set().union(*(keys(m) for m in munis))
        names = {n for n, _, _ in codes}
        types = {"grad": "Grad", "općina": "Općina"}
        res.update({
            "official_list": len(codes),
            "official_types": {t: sum(1 for _, x, _ in codes if x == t) for t in ("Grad", "Općina")},
            "osm_types": {t: sum(1 for m in munis if types.get(m["type"]) == t) for t in ("Grad", "Općina")},
            "missing_in_osm": [{"name": n} for n in sorted(names - osm_keys)],
            "not_in_official": [{"name": m["name"], "osm_relation": m["osm_relation"]} for m in munis if not keys(m) & names],
            "note": "joined on names (no codes in OSM); differences are spelling (č/ć) unless a name is missing on both sides",
        })
        return res
    names = codes
    osm_codes = [m["code"] for m in munis]
    dup = sorted({c for c in osm_codes if osm_codes.count(c) > 1})
    res.update({
        "official_list": len(names),
        "missing_in_osm": [{"code": c, "name": names[c]} for c in sorted(set(names) - set(osm_codes))],
        "not_in_official": [{"code": m["code"], "name": m["name"], "osm_relation": m["osm_relation"]}
                            for m in munis if m["code"] not in names],
        "duplicate_codes_in_osm": dup,
    })
    res["matched"] = len(set(names) & set(osm_codes))
    return res


# ---------------------------------------------------------------- slugs

def si_slugs():
    if not os.path.isdir(SI_TOWNS):
        return set()
    return {d for d in os.listdir(SI_TOWNS) if not d.startswith(("_", ".")) and os.path.isdir(os.path.join(SI_TOWNS, d))}


def assign_slugs(all_munis, sigla):
    """slug_base from the short name; slug = unique proposal.

    Duplicates inside one country get the parent as suffix (IT province sigla `-to`,
    AT district, HR county). What still collides across countries or with a live Slovenian
    town page gets the country code (`-at`, `-it`, `-hr`); Slovenia keeps its bare slug.
    """
    si = si_slugs()
    for m in all_munis:
        m["slug_base"] = slugify(m["name"])
    collisions = []

    def parent_suffix(m):
        if m["country"] == "IT":
            return (m.get("province_sigla") or slugify((m.get("province") or {}).get("name") or "")).lower()
        if m["country"] == "AT":
            d = m.get("district") or {}
            return slugify(re.sub(r"^(Bezirk|Statutarstadt)\s+", "", d.get("name") or ""))
        c = m.get("county") or {}
        return slugify(re.sub(r"\s*županija$", "", c.get("name") or "", flags=re.I))

    groups = {}
    for m in all_munis:
        groups.setdefault((m["country"], m["slug_base"]), []).append(m)
    for (cc, base), ms in groups.items():
        if len(ms) > 1:
            collisions.append({"kind": "within_country", "slug": base, "countries": [cc],
                               "members": [f"{m['id']} {m['name']} ({parent_suffix(m)})" for m in ms]})
            for m in ms:
                m["slug"] = f"{base}-{parent_suffix(m)}" if parent_suffix(m) else f"{base}-{m['code']}"
        else:
            ms[0]["slug"] = base
    # still not unique inside a country (same name, same parent): add the code
    seen = {}
    for m in all_munis:
        seen.setdefault((m["country"], m["slug"]), []).append(m)
    for ms in seen.values():
        if len(ms) > 1:
            for m in ms:
                m["slug"] = f"{m['slug']}-{m['code'] or m['osm_relation']}"

    across = {}
    for m in all_munis:
        across.setdefault(m["slug_base"], []).append(m)
    for base, ms in across.items():
        ccs = sorted({m["country"] for m in ms})
        clash_si = base in si
        if len(ccs) > 1 or clash_si:
            collisions.append({"kind": "across_countries" + ("_and_slovenia" if clash_si else ""), "slug": base,
                               "countries": ccs + (["SI"] if clash_si else []),
                               "members": [f"{m['id']} {m['name']}" for m in ms] + ([f"SI town page /{base}"] if clash_si else [])})
            for m in ms:
                if m["slug"] == base:
                    m["slug"] = f"{base}-{m['country'].lower()}"
    return collisions


# ---------------------------------------------------------------- output

def feature(rec, geom, extra=None):
    props = {k: v for k, v in rec.items() if not k.startswith("_")}
    if extra:
        props.update(extra)
    return {"type": "Feature", "id": rec["id"], "properties": props, "geometry": mapping(geom)}


def finish_geometry(recs, label):
    geoms = [r["_geom"] for r in recs]
    web, how_web = simplify_set(geoms, WEB_TOLERANCE)
    look, how_look = simplify_set(geoms, LOOKUP_TOLERANCE)
    log(f"  {label}: simplified web={how_web} lookup={how_look}")
    for r, g, w, l in zip(recs, geoms, web, look):
        c = g.centroid
        lp = g.representative_point()
        r["centroid"] = [round(c.x, 6), round(c.y, 6)]
        r["label_point"] = [round(lp.x, 6), round(lp.y, 6)]
        r["bbox"] = [round(v, 6) for v in g.bounds]
        r["area_km2"] = round(area_km2(g), 3)
        r["_web"] = rounded(w, 5)
        r["_lookup"] = rounded(l, 5)
        r["_full"] = rounded(g, 7)
    return {"web": how_web, "lookup": how_look}


def lookup_entry(m):
    polys = []
    for poly in polygons(m["_lookup"]):
        rings = [list(map(list, poly.exterior.coords))] + [list(map(list, r.coords)) for r in poly.interiors]
        polys.append(rings)
    return {"id": m["id"], "country": m["country"], "code": m["code"], "name": m["name"], "slug": m["slug"],
            "bbox": m["bbox"], "polygons": polys}


def build():
    os.makedirs(OUT, exist_ok=True)
    started = time.time()
    results, regions, checks, simpl = {}, {}, {}, {}
    only = os.environ.get("BORDERS_ONLY")
    if only:  # testing: a subset (slugs and collisions are then incomplete)
        for cc in list(COUNTRIES):
            if cc not in only.split(","):
                del COUNTRIES[cc]
    for cc in COUNTRIES:
        munis, layers = process(cc)
        results[cc], regions[cc] = munis, layers
        checks[cc] = crosscheck(cc, munis)
        simpl[cc] = finish_geometry(munis, f"{cc} municipalities")
        for kind, recs in layers.items():
            finish_geometry(recs, f"{cc} {kind}")

    sigla = it_sigla_by_code()
    if "IT" in results:
        it_provinces(results["IT"], regions["IT"], sigla)
    all_munis = [m for cc in COUNTRIES for m in results[cc]]
    collisions = assign_slugs(all_munis, sigla)

    log("writing files")
    attrs_all = []
    for cc in COUNTRIES:
        low = cc.lower()
        munis = sorted(results[cc], key=lambda m: m["id"])
        write_geojson(os.path.join(OUT, f"municipalities_{low}.geojson"), [feature(m, m["_full"]) for m in munis])
        write_geojson(os.path.join(OUT, f"municipalities_{low}.simple.geojson"), [feature(m, m["_web"]) for m in munis])
        with open(os.path.join(OUT, f"lookup_{low}.json"), "w", encoding="utf-8") as fh:
            json.dump({"country": cc, "tolerance_deg": LOOKUP_TOLERANCE,
                       "municipalities": [lookup_entry(m) for m in munis]}, fh, ensure_ascii=False, separators=(",", ":"))
        attrs = [{k: v for k, v in m.items() if not k.startswith("_")} for m in munis]
        attrs_all.extend(attrs)
        with open(os.path.join(OUT, f"municipalities_{low}.csv"), "w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            parent_kinds = [k for k, _ in COUNTRIES[cc]["parents"]]
            w.writerow(["id", "code", "slug", "slug_base", "name", "name_official", "bilingual", "name_de", "name_it",
                        "name_sl", "name_hr", "name_en", *[f"{k}_name" for k in parent_kinds], "lon", "lat",
                        "area_km2", "minlon", "minlat", "maxlon", "maxlat", "wikidata", "osm_relation"])
            for m in attrs:
                n = m["names"]
                w.writerow([m["id"], m["code"], m["slug"], m["slug_base"], m["name"], m["name_official"], m["bilingual"],
                            n.get("de"), n.get("it"), n.get("sl"), n.get("hr"), n.get("en"),
                            *[(m.get(k) or {}).get("name") for k in parent_kinds], *m["centroid"], m["area_km2"],
                            *m["bbox"], m["wikidata"], m["osm_relation"]])
        reg_feats, reg_simple = [], []
        for kind, recs in regions[cc].items():
            for r in sorted(recs, key=lambda r: r["id"]):
                reg_feats.append(feature(r, r["_full"]))
                reg_simple.append(feature(r, r["_web"]))
        write_geojson(os.path.join(OUT, f"regions_{low}.geojson"), reg_feats)
        write_geojson(os.path.join(OUT, f"regions_{low}.simple.geojson"), reg_simple)

    with open(os.path.join(OUT, "municipalities.json"), "w", encoding="utf-8") as fh:
        json.dump(attrs_all, fh, ensure_ascii=False, indent=0)
    reg_attrs = [{k: v for k, v in r.items() if not k.startswith("_")}
                 for cc in COUNTRIES for recs in regions[cc].values() for r in recs]
    with open(os.path.join(OUT, "regions.json"), "w", encoding="utf-8") as fh:
        json.dump(reg_attrs, fh, ensure_ascii=False, indent=1)
    with open(os.path.join(OUT, "slug_collisions.json"), "w", encoding="utf-8") as fh:
        json.dump(collisions, fh, ensure_ascii=False, indent=1)
    summary = {
        "built": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "seconds": round(time.time() - started),
        "osm_data": {cc: osm_date(cc) for cc in COUNTRIES},
        "simplification": {"web_tolerance_deg": WEB_TOLERANCE, "lookup_tolerance_deg": LOOKUP_TOLERANCE, "method": simpl},
        "counts": {cc: {"municipalities": len(results[cc]),
                        **{kind: len(v) for kind, v in regions[cc].items()},
                        "missing_parent": {kind: sum(1 for m in results[cc] if not m.get(kind)) for kind, _ in COUNTRIES[cc]["parents"]}}
                   for cc in COUNTRIES},
        "crosscheck": checks,
        "slug_collisions": {k: sum(1 for c in collisions if c["kind"].startswith(k)) for k in ("within_country", "across_countries")},
        "licence": "Data © OpenStreetMap contributors, ODbL 1.0",
    }
    with open(os.path.join(OUT, "summary.json"), "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=1)
    log(f"done in {summary['seconds']} s")
    print(json.dumps({k: summary[k] for k in ("counts", "slug_collisions")}, indent=1))
    for cc, c in checks.items():
        print(cc, {k: (len(v) if isinstance(v, list) else v) for k, v in c.items()})


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "build"
    if cmd == "download":
        download()
    elif cmd == "build":
        build()
    else:
        raise SystemExit(__doc__)
