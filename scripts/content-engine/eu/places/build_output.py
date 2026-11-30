"""Join places, Overture matches and website checks into one file per country, with the
Slovenian high-confidence rule applied. Run any time; re-run as the website check advances.

    python build_output.py

Writes _data/eu/places/places_<CC>.parquet (one row per place) and summary.csv / summary.md.

The rule, copied from the view public.poi_public_confidence (app repo, migration
20261116091000_content_engine_place_checks.sql):

    website_usable  = has a website
                      and (not checked yet, or the check says it answers)
                      and not taken over (gambling page, domain for sale)
    high_confidence = Overture match and (Overture confidence >= 0.7 or website_usable)

A website that now lands on another domain still counts (same as Slovenia). A website
that has not been checked yet still counts (same as Slovenia), so until the website check
has finished, high_confidence can still drop for places matched below 0.7.
high_by_score (match with confidence >= 0.7) does not depend on the website check.
"""
from __future__ import annotations

import collections
import csv
import datetime
import json

import pyarrow as pa
import pyarrow.parquet as pq

from common import COUNTRIES, DATA, WORK, ring
from website_check import STATE, clean_url, read_state

TYPES = ("accommodation", "restaurant", "cafe")


def main() -> None:
    state = read_state() if STATE.exists() else {}
    summary = []
    for cc in COUNTRIES:
        places = pq.read_table(WORK / f"places_{cc}.parquet").to_pylist()
        matches = {r["poi_id"]: r for r in pq.read_table(WORK / f"overture_match_{cc}.parquet").to_pylist()}
        rows = []
        for p in places:
            m = matches.get(p["id"], {})
            url = clean_url(p["website"])
            w = state.get(url) if url else None
            checked = w is not None and (w.get("answers") is not None)
            usable = bool(p["website"]) and (w is None or w.get("answers") is not False) \
                and not (w or {}).get("suspect_reason")
            matched = bool(m.get("overture_matched"))
            by_score = matched and (m.get("overture_confidence") or 0) >= 0.7
            rows.append(dict(
                poi_id=p["id"], country=cc, type=p["type"], name=p["name"],
                lon=p["lon"], lat=p["lat"], location_label=p["location_label"],
                border_ring=ring(cc, p["lon"], p["lat"]) if p["lon"] is not None else None,
                overture_matched=matched,
                overture_id=m.get("overture_id"), overture_name=m.get("overture_name"),
                overture_category=m.get("overture_category"),
                overture_confidence=m.get("overture_confidence"),
                overture_distance_m=m.get("overture_distance_m"),
                overture_name_score=m.get("overture_name_score"),
                overture_release=m.get("overture_release"),
                website=p["website"], website_url_checked=url,
                website_checked=checked,
                website_answers=(w or {}).get("answers"),
                website_http_status=(w or {}).get("http_status"),
                website_error=(w or {}).get("error"),
                website_final_url=(w or {}).get("final_url"),
                website_final_domain=(w or {}).get("final_domain"),
                website_domain_changed=(w or {}).get("domain_changed"),
                website_suspect_reason=(w or {}).get("suspect_reason"),
                website_social_only=(w or {}).get("social_only"),
                website_flag=(w or {}).get("flag"),
                website_page_title=(w or {}).get("page_title"),
                website_checked_at=(w or {}).get("checked_at"),
                website_usable=usable,
                high_by_score=by_score,
                high_confidence=matched and (by_score or usable),
            ))
        pq.write_table(pa.Table.from_pylist(rows), DATA / f"places_{cc}.parquet")

        groups = collections.defaultdict(collections.Counter)
        for r in rows:
            for key in (r["type"], "all"):
                g = groups[key]
                g["total"] += 1
                g["matched"] += r["overture_matched"]
                g["high"] += r["high_confidence"]
                g["high_by_score"] += r["high_by_score"]
                g["with_website"] += bool(r["website"])
                g["website_checked"] += r["website_checked"] or bool(r["website_social_only"])
                g["website_dead"] += r["website_answers"] is False
                g["website_taken_over"] += bool(r["website_suspect_reason"])
                g["high_pending_website"] += r["high_confidence"] and not r["high_by_score"] \
                    and r["website_flag"] is None
        for key in (*TYPES, "all"):
            g = groups[key]
            summary.append(dict(country=cc, type=key, **{k: g[k] for k in (
                "total", "matched", "high", "high_by_score", "with_website", "website_checked",
                "website_dead", "website_taken_over", "high_pending_website")}))

    with (DATA / "summary.csv").open("w", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=list(summary[0]))
        wr.writeheader()
        wr.writerows(summary)

    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    lines = [f"# EU places: Overture match and high confidence (built {now})", "",
             "high = Overture match and (confidence >= 0.7 or usable website); rule of the Slovenian view "
             "poi_public_confidence. 'high, website not yet checked' is the part of high that rests on a "
             "website the check has not reached yet.", "",
             "| Country | Type | Places | Matched | Matched % | High | High % | High by score alone | "
             "With website | Website checked | Dead | Taken over | High, website not yet checked |",
             "|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for s in summary:
        t = max(s["total"], 1)
        lines.append(f"| {s['country']} | {s['type']} | {s['total']:,} | {s['matched']:,} | "
                     f"{100 * s['matched'] / t:.0f}% | {s['high']:,} | {100 * s['high'] / t:.0f}% | "
                     f"{s['high_by_score']:,} | {s['with_website']:,} | {s['website_checked']:,} | "
                     f"{s['website_dead']:,} | {s['website_taken_over']:,} | {s['high_pending_website']:,} |")
    (DATA / "summary.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    print(json.dumps({"website_results_read": len(state)}))


if __name__ == "__main__":
    main()
