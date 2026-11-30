# Signed cycle routes: Austria, Italy, Croatia

Route data for the website's route pages outside Slovenia (like `/tours/parenzana`).
Everything is written to files under `/Users/jakobrobic/Zyflow/_data/eu/routes/`
(too big for git). **Nothing here reads or writes the database** (Jakob's decision: this
data stays in files because Supabase is close to its 500 MB cap).

## Run it again

```bash
PY=/Users/jakobrobic/Zyflow/_data/eu/.venv/bin/python   # needs osmium (pyosmium) + shapely
cd /Users/jakobrobic/Zyflow/_worktrees/website-eu-data

# 0. The Geofabrik extracts: austria, italy, croatia from _data/eu/borders/src/ (the borders
#    stream downloads them), slovenia-latest.osm.pbf in _data/eu/osm/. Get missing ones from
#    https://download.geofabrik.de/europe/<country>-latest.osm.pbf (User-Agent "zyflow-content-engine").
$PY scripts/content-engine/eu/routes/extract.py          # 1. route relations + country outlines   (~1 min)
$PY scripts/content-engine/eu/routes/build.py            # 2. lines, lengths, climb, indexes        (first run: hours, tiles download)
$PY scripts/content-engine/eu/routes/assign_towns.py     # 3. municipalities along each line (needs _data/eu/borders/out/)
```

`build.py --only <id,id>` rebuilds named relations for a check (per-route files only),
`build.py --no-heights` skips the terrain step. Terrain tiles are cached in
`_data/eu/routes/.terrain-tiles/`, so a re-run downloads only tiles for new lines.

## What comes out

| Path (under `_data/eu/routes/`) | Holds |
|---|---|
| `routes/<osm id>.json` | one route; field names follow `content/signed-routes/*/data.json` |
| `<AT\|IT\|HR>/index.json`, `index.csv` | routes with at least 0.5 km in the country, sorted: plain routes by level (International, National, Regional, Local, Signed) then length; super-routes / route masters last. `counts` per level |
| `<AT\|IT\|HR>/routes.geojson` | simplified lines (0.00015°) with the index fields, for web maps |
| `<AT\|IT\|HR>/towns.json` | after step 3: per municipality id, the routes through it |
| `lines-full.geojsonl` | the whole stitched line of every route |
| `fragmented.csv` | routes for a person to look at (`line_share` < 0.8) |
| `summary.json` | counts per country and level, skipped relations |
| `work/` | intermediate .pbf files and `countries.geojson` (admin_level 2 outlines) |

Route record fields: `osm_id`, `osm_url`, `records`, `type` (`route`, `superroute`,
`route_master`), `kind` (`bicycle` or `mtb`), `official_name`, `names` (name:de/en/it/sl/hr/…),
`code` (ref), `network`, `level` (icn/ncn/rcn/lcn → International/National/Regional/Local
route; imn/nmn/rmn/lmn likewise; anything else "Signed route"), `operator`, `website`,
`wikidata`, `from` / `to` (OSM tags, may be null), `parents` (relations that list this one:
super-routes, route masters), `children`, `countries` (km of the stitched line per country),
`country` (most km), `km`, `km_exact`, `mapped_km`, `line_share`, `claimed_km` (OSM
`distance` tag, rarely set) and `claimed_share`, `fragmented`, `member_ways_missing` /
`member_relations_missing` (members outside the four extracts), `start` / `end`
([lon, lat]), `bounds`, `line`, `climb_m`, `descent_m`, `climb_source`, `high_m`,
`high_at_km`, `low_m`, `start_m`, `end_m`, `checked`; after step 3 `towns`,
`start_town`, `end_town`, `counts.towns`.

## How it decides

- **Which relations:** `route=bicycle` or `route=mtb` (plus route masters and super-routes
  for those), from the AT, IT, HR and SI extracts merged, so cross-border routes arrive
  whole (Parenzana, Alpe Adria, Drauradweg, EuroVelo 8/9/13). A route is kept when the
  middle of at least one of its ways lies inside AT, IT or HR (OSM admin_level 2 outline).
  Routes lying only in Slovenia are left out (Slovenia has its own data).
  `state=proposed` is left out.
- **The line:** member ways merged where they share nodes, then `geo.main_line` exactly as
  for Slovenia (ends within 150 m join, gaps up to 3 km are bridged, longest path wins).
  Side roles (`alternative`, `excursion`, `approach`, `connection`, `link`) are left out of
  the line but counted in `mapped_km`. A closed loop with no two ends keeps its longest
  merged piece whole.
- **`line_share`** = stitched km / mapped km, as for Slovenia. Below 0.8 the route is
  `fragmented`: branches, both directions mapped as separate ways, variants, or gaps over 3 km.
  Super-routes are often low by nature (several parallel national parts), so read their
  share with that in mind.
- **Countries:** points every 0.5 km along the stitched line tested against the country
  outlines; the index of a country lists a route with ≥ 0.5 km there.
- **Climb:** `terrain.py` heights every 250 m along the line, smoothed over five samples,
  rises/drops of 5 m or more counted (same rule as `export_route.py`). An estimate.
- **Direction:** OSM member order; not flipped to match the name (`from` / `to` tags are
  kept as they are). The page job decides the riding direction.
- **Towns:** points every 0.5 km on the stitched line in the borders stream's municipality
  polygons (`_data/eu/borders/out/lookup_<cc>.json`, the geometry `eu/borders/lookup.py`
  loads); a town counts from 0.5 km inside, as in `export_route.py`.

## Sources and licences

- **OpenStreetMap** via Geofabrik extracts: © OpenStreetMap contributors, ODbL 1.0. Pages
  built from this need the OSM attribution; derived databases stay ODbL.
- **Heights:** AWS Open Data terrain tiles (Terrarium; Mapzen, sources incl. SRTM, EU-DEM,
  national DEMs). Attribution as listed at https://github.com/tilezen/joerd/blob/master/docs/attribution.md

## Official open datasets (not ingested)

OSM coverage in Carinthia, Friuli Venezia Giulia and Istria looked complete for the
known routes (see spot checks), so none of these were ingested. For a future cross-check:

| Region | Dataset | Licence | URL |
|---|---|---|---|
| Austria (all states) | GIP OGD export (Graphenintegrations-Plattform) with Radrouten, every 2 months; new format since Dec 2025 | Austrian OGD, CC BY 4.0 per data.gv.at (confirm in the "Lizenz" section of the GIP OGD documentation) | https://www.gip.gv.at/en/ , docs https://gip.gv.at/assets/downloads/2509_dokumentation_gipat_ogd.pdf |
| Kärnten | Verkehrsnetz Kärnten (incl. überregionales Radwegenetz R1 Drauradweg etc.) | data.gv.at OGD (CC BY 4.0 usual; check the entry) | https://www.data.gv.at/katalog/dataset/land-ktn_verkehrsnetz-karnten |
| Friuli Venezia Giulia | RECIR (Rete delle Ciclovie di Interesse Regionale) inside the regional cycling information system SICID; no direct download found | regional open-data law LR 7/2014; IODL 2.0 referenced in planning documents, not confirmed for the layer | https://www.regione.fvg.it/rafvg/cms/RAFVG/infrastrutture-lavori-pubblici/infrastrutture-logistica-trasporti/ciclovie/ and the INSPIRE geoportal (search "friuve" ciclovie) |
| Veneto (for reference) | Itinerari ciclabili regionali | see record | https://inspire-geoportal.ec.europa.eu/srv/api/records/r_veneto:itinerari_regionali_veneto |
| Istria | no county open dataset found; routes are in the county's cycle-tourism plan (PDF) and on istra.hr / istria-bike.com (not open data). National portal data.gov.hr has city datasets (Zagreb) only | n/a | https://www.istra-istria.hr/fileadmin/urednici/Turizam/Operativni_plan_cikloturizam_IZ_2019-2025.pdf |

## Known gaps (run of 2026-11-29)

- 8,414 routes kept (AT 3,813, IT 3,608, HR 636 incl. super-routes; a cross-border route
  counts in each country), 1,435 flagged `fragmented` (mostly local / MTB networks mapped
  as one relation with many branches, and super-routes). Review list: `fragmented.csv`.
- Italy's "National route" level is dominated by 639 stages of the Sentiero Italia CAI
  in bici (`SI-C…`, `route=mtb`, `network=ncn`): filter `kind == "mtb"` for road pages.
  The Bicitalia routes (BI-1 … BI-20, AIDA, Ciclovia Tirrenica) are there too.
- "Signed route" = no or non-standard `network` tag (AT 558, IT 971, HR 98; mostly MTB).
- Parenzana (relation 1775016): only ~3 km of the Italian stretch is in the relation
  (it starts at Muggia); the Trieste–Muggia section is not part of it in OSM.
- EuroVelo and other long routes are only as complete as the four extracts: parts in
  Germany, Switzerland, Hungary, France etc. are missing (`member_ways_missing`), and the
  EuroVelo super-routes have low `line_share` because their national parts run in parallel.
- `from` / `to` are OSM tags; there are no reverse-geocoded end names. `start_town` /
  `end_town` are null where the line ends abroad (Slovenia, Montenegro) or at sea.
- Direction is OSM member order (Drauradweg Teil 3 runs Lavamünd → Villach).
- No stays / food / sights here: those come from the places stream.
- Heights are an estimate (zoom 13 tiles, 250 m sampling); 0 failed samples in this run.
