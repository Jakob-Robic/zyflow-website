# EU places: which stays, restaurants and cafés are reliable enough for public pages

Places stream of the EU content data job (Austria, Italy, Croatia). Same rule as Slovenia.
Reads production with SELECT only; **writes files only, never the database** (Jakob's
decision: the DB is near its 500 MB free-plan cap, this data stays in files).

Outputs: `~/Zyflow/_data/eu/places/`

| File | What |
|---|---|
| `places_AT.parquet`, `places_IT.parquet`, `places_HR.parquet` | one row per place: poi id, type, name, lon/lat, Overture fields, website fields, `high_confidence` |
| `summary.csv`, `summary.md` | per country and type: total, matched, high, website check progress |
| `work/places_<CC>.parquet`, `work/place_words_<CC>.json` | our places as read from production; town names for the matcher |
| `work/overture_<CC>_<release>.parquet` | Overture places near our places (downloaded) |
| `work/overture_match_<CC>.parquet` | match result per place |
| `work/website_state.jsonl` | website check results, one line per address (append-only, resumable) |
| `work/website_check.log`, `work/website_check.pid` | background run log and process id |

## The rule (from Slovenia, unchanged)

Defined in the view `public.poi_public_confidence`, app repo, migration
`supabase/migrations/20261116091000_content_engine_place_checks.sql` (worktree
`~/Zyflow/_worktrees/app-content-engine-data`), decided 2026-11-13
(`_notes/2026-11-12-content-engine-plan.md`, `_notes/2026-11-13-content-engine-data-reliability.md`):

```
website_usable  = has a website
                  and (not checked yet, or the check says it answers)
                  and not taken over (gambling page, domain for sale)
high_confidence = Overture match and (Overture confidence >= 0.7 or website_usable)
```

A website that now lands on another domain still counts. Public pages show only the
high-confidence group. `high_by_score` (match with confidence >= 0.7) is the part that
does not depend on the website check.

**Why AT/IT/HR showed 0 high in production:** the view covers every country, but both
jobs that fill it (`overture_match.py`, `website_check.py` in the app repo) only ever ran
for `country_code = 'SI'`, so AT/IT/HR places have no row in `poi_overture_matches`
(and none in `poi_website_checks`); without an Overture match the flag is always false.

## Sources and licences

- **Our places:** Zyflow production `pois` (mostly OpenStreetMap, ODbL).
- **Overture Maps places**, release picked from `https://stac.overturemaps.org/catalog.json`
  (2026-11-18.0 on the first run), read with DuckDB from
  `s3://overturemaps-us-west-2/release/<release>/theme=places/type=place/*`.
  Places theme licence: CDLA Permissive 2.0 (attribution to Overture Maps Foundation and
  the listed sources). Only places near one of our places are kept.
- **Websites:** fetched directly, first 64 KB, page title kept. No personal data sent;
  User-Agent `zyflow-content-engine`.
- **Foursquare open places:** not used. The Slovenia test found the account-free copy 21
  months old, current data needs an account, its closed flag misled, and Overture already
  confirms 80% of AT and IT places, so it would add little; at most worth a look for
  Croatian stays (50% matched).

## Matcher

Copied from the Slovenian job: an Overture place within 200 m with name similarity
>= 0.72, or >= 0.55 within 40 m; names without accents, punctuation and generic words;
same three guards (town-name-only names, whole-word containment, generic-only names).
Changes, both needed outside Slovenia:

1. Generic words extended with German, Italian and Croatian ones (Gasthof, Pension,
   ristorante, trattoria, agriturismo, konoba, apartmani ...); town names come from each
   country's `area_regions` and `location_label`s with 5+ places.
2. The neighbour search looks two grid cells east and west (one cell is narrower than
   200 m north of 46°), so no candidate inside 200 m is missed.

Not hand-checked. A glance at 30 random Italian matches found 3 wrong ones (e.g. "Bar
Dante" matched to a gelateria "Dante"), so read match counts as roughly 90% precise.

## Website check

Polite: 8 requests at a time, one at a time per host and 3 s between requests to the same
host, 12 s timeout, 64 KB read. Order: border ring first (Kärnten, Friuli Venezia Giulia,
Istra, by rough boxes in `common.py`), then the rest of Austria, Croatia, Italy.
Facebook/Instagram addresses are not fetched (`social_only`). A failure that may be a bad
day (DNS, timeout, refused, 5xx) gets a second check after the first pass; 404/410 is dead
at once (with `root_answers` noting whether the home page still answers).

`flag`: `ok`, `dead`, `dead_page_site_answers`, `parked_or_for_sale`, `gambling_page`,
`social_only`, `redirect_social`, `redirect_platform` (Booking, Airbnb, TripAdvisor ...),
`redirect_other_domain`. Only `dead`, `dead_page_site_answers`, `parked_or_for_sale` and
`gambling_page` make a website unusable (Slovenian rule).

## Run / resume

```bash
cd ~/Zyflow/_worktrees/website-eu-data/scripts/content-engine/eu/places
PY=~/Zyflow/_data/eu/.venv/bin/python     # needs duckdb, pyarrow, tldextract

$PY export_places.py                       # 1. our places from production (SELECT only), ~2 min
$PY overture_match.py                      # 2. Overture pull + match, ~3 min (IT needs ~6 GB RAM)
nohup $PY -u website_check.py >> ~/Zyflow/_data/eu/places/work/website_check.log 2>&1 &
echo $! > ~/Zyflow/_data/eu/places/work/website_check.pid   # 3. hours; resumable
$PY website_check.py --status              #    progress
$PY build_output.py                        # 4. files + summary; re-run whenever
```

Resume the website check: run step 3 again; addresses in `website_state.jsonl` are
skipped. Stop it with `kill $(cat ~/Zyflow/_data/eu/places/work/website_check.pid)`
(it finishes the requests in flight and exits). `--reuse-download` on step 2 skips the
Overture download.
