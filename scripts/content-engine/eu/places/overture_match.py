"""Match our food places and stays in AT, IT, HR against Overture Maps places.

    python overture_match.py                    # latest release, all three countries
    python overture_match.py --only HR --reuse-download
    python overture_match.py --release 2026-11-18.0

Same matcher as the Slovenian job (app repo, scripts/content-engine/overture_match.py,
step 1.2 of the content engine), so the result feeds the same high-confidence rule:

    a match is an Overture place within 200 m whose name is similar:
    similarity >= 0.72, or >= 0.55 when the two are within 40 m.

Names are compared without accents, punctuation and generic words. The Slovenian list of
generic words is kept and extended with the German, Italian and Croatian ones (Gasthof,
ristorante, konoba ...); without that, "Gasthof Post" and "Gasthof Krone" would look alike.
The three guards are unchanged (a name that is only a town name, whole-word containment,
generic-only names). One fix against the Slovenian code: the neighbour search looks two
grid cells east and west, because one cell is narrower than 200 m north of 46 degrees.

Downloads: work/overture_<CC>_<release>.parquet, Overture places inside the country box
that lie near one of our places (the rest is dropped to keep files small).
Result: work/overture_match_<CC>.parquet, one row per place.
"""
from __future__ import annotations

import argparse
import collections
import difflib
import json
import math
import re
import time
import unicodedata
import urllib.request

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

from common import COUNTRIES, USER_AGENT, WORK

RADIUS_M = 200
GRID = 400  # cells per degree
CATALOG = "https://stac.overturemaps.org/catalog.json"

# --- words ------------------------------------------------------------------------------
# Slovenian list from the SI job, then German, Italian, Croatian additions (accent-folded).
SI_STOP = ("gostilna gostisce restavracija restaurant pizzerija pizzeria picerija bar caffe cafe "
           "kavarna hotel apartma apartmaji apartments apartment app hostel penzion pension "
           "turisticna kmetija okrepcevalnica bistro pub slascicarna guest house guesthouse rooms "
           "sobe pri the and in na d o s p")
DE_STOP = ("gasthof gasthaus wirtshaus wirt restaurant hotel garni pension fruhstuckspension "
           "appartement appartements apartment apartments ferienwohnung ferienwohnungen ferienhaus "
           "gastehaus haus cafe konditorei heuriger buschenschank beisl stuberl stube hutte alm "
           "jausenstation imbiss pizzeria bar zum zur zu der die das am im und von")
IT_STOP = ("ristorante trattoria osteria pizzeria albergo hotel bar caffe pasticceria gelateria "
           "agriturismo locanda b bnb bed breakfast casa vacanze vacanza affittacamere residence "
           "rifugio camere appartamenti appartamento ostello pensione enoteca taverna paninoteca "
           "il la lo i le l di da del della dei al alla allo e ed")
HR_STOP = ("restoran konoba pizzeria pizzerija kavana caffe bar hotel apartmani apartman sobe "
           "hostel pansion kuca za odmor villa vila i u")
STOP = set(f"{SI_STOP} {DE_STOP} {IT_STOP} {HR_STOP}".split())

STAY_WORDS = set(
    "hotel apartma apartmaji apartments apartment app hostel penzion pension guest house guesthouse "
    "rooms sobe garni fruhstuckspension appartement appartements ferienwohnung ferienwohnungen "
    "ferienhaus gastehaus albergo agriturismo bnb affittacamere residence rifugio camere "
    "appartamenti appartamento ostello pensione apartmani apartman pansion villa vila".split())
FOOD_WORDS = set(
    "gostilna gostisce restavracija restaurant pizzerija pizzeria picerija bar caffe cafe kavarna "
    "okrepcevalnica bistro pub slascicarna gasthof gasthaus wirtshaus konditorei heuriger "
    "buschenschank beisl jausenstation imbiss ristorante trattoria osteria pasticceria gelateria "
    "locanda enoteca taverna paninoteca restoran konoba kavana".split())


def fold(name: str) -> str:
    s = unicodedata.normalize("NFKD", name.lower().replace("ß", "ss"))
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", s).split())


def norm(name: str) -> str:
    words = [w for w in fold(name).split() if w not in STOP]
    return " ".join(words) if words else fold(name)


def word_classes(name: str) -> set[str]:
    w = set(fold(name).split())
    return ({"food"} if w & FOOD_WORDS else set()) | ({"stay"} if w & STAY_WORDS else set())


class Name:
    __slots__ = ("raw", "full", "core", "tokens", "cls", "generic_only", "bare_place")

    def __init__(self, raw: str, place_words: set[str], poi_type: str | None = None):
        self.raw = raw
        full = self.full = fold(raw)
        self.core = norm(raw)
        self.tokens = set(self.core.split())
        self.cls = word_classes(raw) or (
            set() if poi_type is None else {"stay"} if poi_type == "accommodation" else {"food"})
        self.generic_only = bool(full) and all(t in STOP for t in full.split())
        self.bare_place = bool(self.tokens) and not self.generic_only and (
            self.core in place_words or all(t in place_words for t in self.tokens))


def name_score(a: Name, b: Name, place_words: set[str]) -> float:
    """a is our place, b the Overture place. Identical to the SI job."""
    if a.full and a.full == b.full:
        return 1.0
    if a.generic_only or b.generic_only:
        return 0.0
    if a.bare_place or b.bare_place:
        if not (a.cls & b.cls):
            return 0.0
        return difflib.SequenceMatcher(None, a.core, b.core).ratio()
    s = difflib.SequenceMatcher(None, a.core, b.core).ratio()
    short = a if len(a.core) <= len(b.core) else b
    long_ = b if short is a else a
    if (short.tokens <= long_.tokens and len(short.core) >= 4
            and not all(t in place_words for t in short.tokens)):
        s = max(s, 0.9)
    return s


def dist_m(lat1, lon1, lat2, lon2) -> float:
    x = (lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2)) * 111320
    y = (lat2 - lat1) * 110540
    return math.hypot(x, y)


def place_words_for(cc: str) -> set[str]:
    words: set[str] = set()
    for n in json.loads((WORK / f"place_words_{cc}.json").read_text()):
        for part in n.split("/"):
            f = fold(part)
            if f:
                words.add(f)
                words.update(t for t in f.split() if len(t) >= 4 and t not in STOP)
    return words


# --- download ---------------------------------------------------------------------------
def latest_release() -> str:
    req = urllib.request.Request(CATALOG, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)["latest"]


def pull(cc: str, release: str, reuse: bool) -> str:
    out = WORK / f"overture_{cc}_{release}.parquet"
    if reuse and out.exists():
        return str(out)
    places = str(WORK / f"places_{cc}.parquet")
    c = duckdb.connect()
    c.execute("install httpfs; load httpfs; set s3_region='us-west-2';")
    x0, x1, y0, y1 = c.execute(
        f"select min(lon)-0.01, max(lon)+0.01, min(lat)-0.01, max(lat)+0.01 from '{places}'").fetchone()
    # cells (and their neighbours) that hold at least one of our places
    c.execute(f"""
        create table cells as
        select distinct cy + dy as cy, cx + dx as cx
          from (select floor(lat * {GRID})::int cy, floor(lon * {GRID})::int cx from '{places}'),
               range(-1, 2) t1(dy), range(-2, 3) t2(dx)""")
    t = time.time()
    c.execute(f"""
        copy (
          select o.* from (
            select id, names.primary as name, confidence, basic_category, taxonomy.primary as category,
                   operating_status, websites[1] as website, socials[1] as social,
                   addresses[1].country as country, bbox.xmin as lon, bbox.ymin as lat
              from read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*',
                                hive_partitioning=1)
             where bbox.xmin between {x0} and {x1} and bbox.ymin between {y0} and {y1}
               and names.primary is not null) o
          semi join cells on cells.cy = floor(o.lat * {GRID})::int and cells.cx = floor(o.lon * {GRID})::int
        ) to '{out}' (format parquet)""")
    n = c.execute(f"select count(*) from '{out}'").fetchone()[0]
    print(f"{cc}: pulled {n} Overture places near our places in {time.time() - t:.0f} s", flush=True)
    return str(out)


# --- match ------------------------------------------------------------------------------
def match(cc: str, release: str, path: str) -> list[dict]:
    pw = place_words_for(cc)
    ov = duckdb.connect().execute(
        f"select id, name, confidence, category, operating_status, lon, lat from '{path}'").fetchall()
    grid = collections.defaultdict(list)
    for oid, name, conf, cat, status, lon, lat in ov:
        grid[(math.floor(lat * GRID), math.floor(lon * GRID))].append(
            (Name(name, pw), name, oid, conf, lat, lon, cat, status))
    places = pq.read_table(WORK / f"places_{cc}.parquet").to_pylist()
    out = []
    for p in places:
        best, best_score, best_rank = None, 0.0, (0.0, 0.0, 0.0)
        if p["name"] and p["lat"] is not None:
            n = Name(p["name"], pw, p["type"])
            ky, kx = math.floor(p["lat"] * GRID), math.floor(p["lon"] * GRID)
            for dy in (-1, 0, 1):
                for dx in (-2, -1, 0, 1, 2):
                    for cand in grid.get((ky + dy, kx + dx), ()):
                        d = dist_m(p["lat"], p["lon"], cand[4], cand[5])
                        if d > RADIUS_M:
                            continue
                        s = name_score(n, cand[0], pw)
                        rank = (s, difflib.SequenceMatcher(None, n.full, cand[0].full).ratio(), -d)
                        if s > 0 and rank > best_rank:
                            best, best_score, best_rank = cand + (d,), s, rank
        ok = bool(best) and (best_score >= 0.72 or (best_score >= 0.55 and best[-1] <= 40))
        out.append(dict(
            poi_id=p["id"], overture_matched=ok,
            overture_id=best[2] if ok else None, overture_name=best[1] if ok else None,
            overture_category=best[6] if ok else None,
            overture_operating_status=best[7] if ok else None,
            overture_confidence=best[3] if ok else None,
            overture_distance_m=round(best[-1], 1) if ok else None,
            overture_name_score=round(best_score, 3) if ok else None,
            overture_release=release))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--release")
    ap.add_argument("--only", choices=COUNTRIES)
    ap.add_argument("--reuse-download", action="store_true")
    a = ap.parse_args()
    release = a.release or latest_release()
    for cc in ([a.only] if a.only else COUNTRIES):
        path = pull(cc, release, a.reuse_download)
        rows = match(cc, release, path)
        pq.write_table(pa.Table.from_pylist(rows), WORK / f"overture_match_{cc}.parquet")
        stats = collections.Counter()
        for r in rows:
            stats["n"] += 1
            if r["overture_matched"]:
                stats["matched"] += 1
                stats["conf>=0.7"] += (r["overture_confidence"] or 0) >= 0.7
        print(f"{cc} (release {release}): {stats['n']} places, matched {stats['matched']} "
              f"({100 * stats['matched'] / max(stats['n'], 1):.0f}%), "
              f"of those confidence >= 0.7: {stats['conf>=0.7']}", flush=True)


if __name__ == "__main__":
    main()
