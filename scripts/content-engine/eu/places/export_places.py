"""Read our published food places and stays for AT, IT, HR from production (SELECT only).

    python export_places.py            # all three countries
    python export_places.py --only HR

Pages by id (5,000 rows a query) so each query stays small. Writes
_data/eu/places/work/places_<CC>.parquet and place_words_<CC>.json (town names that the
matcher must not treat as a business name; see overture_match.py).
"""
from __future__ import annotations

import argparse
import json

import pyarrow as pa
import pyarrow.parquet as pq

from common import COUNTRIES, LIVE_FOOD_AND_STAYS, WORK, query

PAGE = 5000


def export(cc: str) -> None:
    rows, last = [], "00000000-0000-0000-0000-000000000000"
    while True:
        page = query(
            f"select p.id::text id, p.type, p.name, p.longitude lon, p.latitude lat, "
            f"p.location_label, p.source_id, public.poi_website(p.metadata) website "
            f"from public.pois p where p.country_code = '{cc}' and {LIVE_FOOD_AND_STAYS} "
            f"and p.id > '{last}'::uuid order by p.id limit {PAGE}")
        rows += page
        print(f"  {cc}: {len(rows)}", flush=True)
        if len(page) < PAGE:
            break
        last = page[-1]["id"]
    tbl = pa.Table.from_pylist(rows, schema=pa.schema([
        ("id", pa.string()), ("type", pa.string()), ("name", pa.string()),
        ("lon", pa.float64()), ("lat", pa.float64()), ("location_label", pa.string()),
        ("source_id", pa.string()), ("website", pa.string())]))
    pq.write_table(tbl, WORK / f"places_{cc}.parquet")

    words = query(
        f"select name_local n from public.area_regions where country_code = '{cc}' "
        f"union select name_alt from public.area_regions where country_code = '{cc}' "
        f"union select location_label from public.pois where country_code = '{cc}' "
        f"and location_label is not null group by location_label having count(*) >= 5")
    (WORK / f"place_words_{cc}.json").write_text(
        json.dumps(sorted({r["n"] for r in words if r["n"]}), ensure_ascii=False))
    print(f"{cc}: {len(rows)} places, {len(words)} place names")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=COUNTRIES)
    a = ap.parse_args()
    WORK.mkdir(parents=True, exist_ok=True)
    for cc in ([a.only] if a.only else COUNTRIES):
        export(cc)


if __name__ == "__main__":
    main()
