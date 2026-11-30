# Borders: Austria, Italy, Croatia

Municipality and region borders for the town, route and region pages outside Slovenia.
Everything is files. Nothing here reads or writes the database (Jakob, 29 Nov 2026:
the EU data stays in files because the database is close to its 500 MB cap).

## Run it again

```bash
DATA=/Users/jakobrobic/Zyflow/_data/eu
$DATA/.venv/bin/python scripts/content-engine/eu/borders/build.py download   # Geofabrik extracts, skips files under a week old
$DATA/.venv/bin/python scripts/content-engine/eu/borders/build.py build      # about 1 minute once the extracts are local
python3 scripts/content-engine/eu/borders/lookup.py                          # self-test
```

The venv needs `shapely pyproj numpy xlrd`. `osmium` (osmium-tool) comes from Homebrew.
`build` always runs all three countries together: the slug proposals and the collision
list look across countries and at the Slovenian town pages in `content/towns/`.
`BORDERS_ONLY=AT,HR` runs a subset for testing (slugs are then incomplete).

The official lists for the cross-check live in `$DATA/borders/official/`. Download them
again when a country changes its municipalities:

| File | Source |
|---|---|
| `at_gemliste_knz.csv` | https://www.statistik.at/verzeichnis/reglisten/gemliste_knz.csv |
| `it_elenco_comuni.csv` | https://www.istat.it/storage/codici-unita-amministrative/Elenco-comuni-italiani.csv |
| `hr_opcine_gradovi.xls` | data.gov.hr dataset "Popis županija, gradova i općina" (Ministry of Justice and Public Administration) |

## What it writes

In `/Users/jakobrobic/Zyflow/_data/eu/borders/out/`:

| File | Holds |
|---|---|
| `municipalities_{at,it,hr}.geojson` | full OSM geometry (7 decimals) plus every attribute below |
| `municipalities_{at,it,hr}.simple.geojson` | the same, simplified for web maps (see below) |
| `municipalities_{at,it,hr}.csv` | attributes only, one row each |
| `municipalities.json` | attributes of all three countries in one list |
| `regions_{at,it,hr}.geojson`, `.simple.geojson` | AT Bundesländer + Bezirke, IT regioni + province, HR županije |
| `regions.json` | region attributes |
| `lookup_{at,it,hr}.json` | compact geometry (~4 m) for `lookup.py` |
| `slug_collisions.json` | every slug that clashes, and why |
| `summary.json` | counts, the official cross-check, OSM data date, how long the build took |

**Municipality attributes**

- `id`: `AT-<Gemeindekennziffer>`, `IT-<ISTAT code, 6 digits>`, `HR-r<OSM relation id>`
  (OSM has no official Croatian codes, see gaps).
- `code`: AT Gemeindekennziffer, IT ISTAT code; `catasto` (Belfiore code) for Italy.
- `name`: the short name pages show and the slug comes from. For bilingual places the
  first official name (as OSM orders it: "Bozen" in mostly German South Tyrol towns, "Pula" in Istria).
- `name_official`, `names_official` (list, two entries when bilingual), `bilingual`.
- `names`: `{de, it, sl, hr, en, fr, fur, lld, hu, vec}` where OSM has them. Croatian
  prefixes ("Grad", "Općina", "Città di", "Comune di") are removed.
- Parents: AT `district` + `state`; IT `province` + `region` (+ `province_sigla` from ISTAT);
  HR `county`. Each is `{id, name, ref, istat}` and the `id` joins to `regions.json`.
- `centroid`, `label_point` (always inside the shape), `bbox` [minlon, minlat, maxlon, maxlat],
  `area_km2` (geodesic, WGS84).
- `type`: HR `grad` or `općina`.
- `slug_base` (from `name`) and `slug` (the proposal, unique across all three countries and
  the live Slovenian town pages).
- `wikidata`, `osm_relation`, `population` and its date where OSM has them.

**Region attributes**: `name` (local), `names` (de, it, sl, hr, en, …), `common` (the short
everyday name for page copy, e.g. Istria / Istrien / Istra), `iso3166_2`, `istat`, `ref`
(IT province sigla), `nuts`, `wikidata`. A few English, German and Slovenian names that OSM
lacks are filled from `REGION_NAMES` in `build.py`.

**Slugs.** ASCII, lowercase, dashes, like the Slovenian town pages (`slugify` also turns
đ, ß, ł into letters instead of dropping them). Same name twice in one country: both get the
parent as suffix (IT province sigla `samone-to`, AT district `krumbach-bregenz`, HR county
`novigrad-istarska`). Same slug in two countries, or the same as a live Slovenian town page:
the country code (`-at`, `-it`, `-hr`); Slovenia keeps its bare slug. If page addresses get a
country prefix (`/at/…`), only the within-country suffixes are needed.

**Simplification.** Neighbours are simplified together with GEOS coverage simplification,
so they keep sharing edges (no slivers or gaps between towns). Web version: tolerance
0.0006, about the point count of Douglas-Peucker at 0.0003° (~30 m). Lookup version: 0.00005.

## lookup.py

Standard library only, so the routes and places jobs can import it without the venv.

```python
import sys; sys.path.insert(0, "scripts/content-engine/eu/borders")
from lookup import Borders
b = Borders()                                   # or Borders(["AT"]) for one country
b.municipality_at(14.3055, 46.6247)             # {"id": "AT-20101", "name": "Klagenfurt am Wörthersee", ...} or None
b.km_by_municipality([[lon, lat], ...])         # [{"id", "country", "code", "name", "slug", "km"}, ...]; id None = outside
```

Points are found through a 0.1° bbox grid, then ray casting on edges bucketed in bands.
Lines are walked in 50 m steps; where the municipality changes, the crossing is bisected
to 1 m. A detour into a neighbour shorter than one step can be missed.

## Sources and licences

- Geometry, names, ISTAT codes, Gemeindekennziffern: © OpenStreetMap contributors,
  ODbL 1.0 (Geofabrik extracts). Pages that show these borders credit OpenStreetMap.
- Cross-check only (except the Italian names and sigla below and the official spelling of the bilingual Istrian names):
  Statistik Austria Gemeindeverzeichnis (CC BY 4.0), ISTAT Elenco dei comuni (CC BY 4.0),
  Croatian list of općine and gradovi from data.gov.hr (Otvorena dozvola, open licence).
  Italian official names (Italian / other language) and province sigla come from the ISTAT file (CC BY 4.0, credit ISTAT).

## Known gaps

Build of 29 Nov 2026 (OSM data 28 Nov 2026 21:20 UTC, build 47 s):

| | OSM | Official | Notes |
|---|---|---|---|
| AT Gemeinden | 2,092 | 2,092 (Statistik Austria list, Gebietsstand 2026) | all codes match. The often quoted 2,093 is out of date. 94 politische Bezirke (incl. 15 Statutarstädte and Wien), 9 Länder |
| IT comuni | 7,894 | 7,896 in the ISTAT file | the ISTAT file we got is behind 2026: Lirio was merged into Montalto Pavese (31 Jan 2026) and Castegnero + Nanto became Castegnero Nanto (024129). OSM is current. 20 regioni, 109 province (Sardinia's new provinces, codes 113–119) |
| HR gradovi + općine | 556 (128 + 428) | 556 (128 + 428) | joined on names: 5 differ only in spelling (Budinšćina/Budinščina, Hraščina/Hrašćina, Okućani/Okučani) or the long Italian form. 21 županije |

- **No official Croatian codes.** OSM has none and we found no open list with codes. Croatian
  ids are `HR-r<OSM relation>`; they stay stable unless the relation is redrawn. Wikidata ids
  are filled for 458 of 556. If an official code list turns up (DGU Registar prostornih jedinica),
  join it on the name + county.
- **Three Sardinian comuni** (Agghju/Aggius, Armùngia/Armungia, Seulu/Seulo) carry new ISTAT
  codes in OSM (Sardinia's 2026 provinces) that the ISTAT file does not have yet, so they keep
  OSM's name order ("Seulu" first). Check these when ISTAT publishes the new list.
- **Page names in bilingual Italian towns** follow OSM's order where it matches the ISTAT
  official name ("Brixen", "Meran", "Bolzano"), otherwise ISTAT's first name ("Curon Venosta",
  "Ortisei"; the Ladin and German names are in `names`). Decide per page if this matters.
- **Region names**: English, German and Slovenian are complete for AT Länder, IT regioni and
  HR županije (Slovenian for 12 of 21 županije, plus the `common` names). AT Bezirke and IT
  province mostly have only the local name in OSM.
- `population` is OSM's (HR: DZS 2021 for most; AT/IT often missing). Not for display without checking.
- The ISTAT and Statistik Austria lists are only cross-checks; refresh them from the URLs above.
