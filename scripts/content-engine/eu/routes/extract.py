#!/usr/bin/env python3
"""Step 1: cut the cycle route relations and the country outlines out of the Geofabrik extracts.

    /Users/jakobrobic/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/routes/extract.py

Reads  <osm dir>/{austria,italy,croatia,slovenia}-latest.osm.pbf
       (from _data/eu/borders/ or _data/eu/osm/, whichever has them; nothing is downloaded here)
Writes _data/eu/routes/work/<country>-routes.osm.pbf   route relations + their ways and nodes
       _data/eu/routes/work/routes.osm.pbf             the four merged (cross-border routes whole)
       _data/eu/routes/work/countries.geojson          AT / IT / HR / SI outlines (admin_level 2)

Slovenia is read only so that routes crossing into AT / IT / HR (Parenzana, Alpe Adria,
EuroVelo 9) arrive whole; routes lying only in Slovenia are dropped in step 2.
Needs osmium-tool (brew install osmium-tool) and pyosmium + shapely in the venv.
"""
import json
import os
import subprocess
import sys

import osmium
import shapely
from shapely.geometry import mapping

DATA = "/Users/jakobrobic/Zyflow/_data/eu"
WORK = os.path.join(DATA, "routes", "work")
OSMIUM = "/opt/homebrew/bin/osmium"
COUNTRIES = {"AT": "austria", "IT": "italy", "HR": "croatia", "SI": "slovenia"}


def source(name):
    for folder in ("borders", "borders/src", "osm"):
        path = os.path.join(DATA, folder, f"{name}-latest.osm.pbf")
        if os.path.exists(path):
            return path
    sys.exit(f"missing {name}-latest.osm.pbf in {DATA}/borders or {DATA}/osm (download it from download.geofabrik.de)")


def run(*args):
    print("  $", " ".join(args), flush=True)
    subprocess.run(args, check=True)


def country_outline(cc, pbf):
    """The country's admin_level=2 boundary as a shapely geometry (complete in its own extract)."""
    tmp = os.path.join(WORK, f"{COUNTRIES[cc]}-admin2.osm.pbf")
    run(OSMIUM, "tags-filter", "--overwrite", "-o", tmp, pbf, "r/admin_level=2")
    found = []
    factory = osmium.geom.WKBFactory()

    class H(osmium.SimpleHandler):
        def area(self, a):
            if a.tags.get("admin_level") == "2" and a.tags.get("ISO3166-1") == cc:
                found.append(shapely.from_wkb(factory.create_multipolygon(a)))

    H().apply_file(tmp, locations=True)
    if not found:
        sys.exit(f"no admin_level=2 boundary for {cc} in {pbf}")
    return max(found, key=lambda g: g.area)


def main():
    os.makedirs(WORK, exist_ok=True)
    parts, features = [], []
    chosen = sys.argv[1:] or list(COUNTRIES)  # e.g. "AT HR SI" for a quick test before Italy is downloaded
    for cc, name in COUNTRIES.items():
        if cc not in chosen:
            continue
        pbf = source(name)
        out = os.path.join(WORK, f"{name}-routes.osm.pbf")
        # Route relations (and route masters / super-routes), with every member they reference.
        run(OSMIUM, "tags-filter", "--overwrite", "-o", out, pbf,
            "r/route=bicycle,mtb", "r/route_master=bicycle,mtb", "r/superroute=bicycle,mtb")
        parts.append(out)
        geom = country_outline(cc, pbf)
        features.append({"type": "Feature", "properties": {"cc": cc}, "geometry": mapping(geom)})
    run(OSMIUM, "merge", "--overwrite", "-o", os.path.join(WORK, "routes.osm.pbf"), *parts)
    with open(os.path.join(WORK, "countries.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh)
    print("done:", os.path.join(WORK, "routes.osm.pbf"))


if __name__ == "__main__":
    main()
