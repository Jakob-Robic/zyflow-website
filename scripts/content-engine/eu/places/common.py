"""Shared paths and helpers for the EU places stream (AT, IT, HR).

Everything here reads production with SELECT only (through ../../db.py, which refuses
anything else) and writes files under _data/eu/places/. Nothing is written to the database.
"""
from __future__ import annotations

import os
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))  # scripts/content-engine, for db.py
import db  # noqa: E402

DATA = pathlib.Path(os.environ.get(
    "EU_PLACES_DATA", pathlib.Path.home() / "Zyflow" / "_data" / "eu" / "places"))
WORK = DATA / "work"
COUNTRIES = ("AT", "IT", "HR")
USER_AGENT = "zyflow-content-engine"

LIVE_FOOD_AND_STAYS = """
    p.type in ('restaurant', 'cafe', 'accommodation')
    and p.is_published and not p.is_deleted and p.superseded_by is null
"""

# Border ring first for the website check. Rough boxes are enough: they only decide the
# order in which sites are checked, never what is shown.
RINGS = {
    "AT": [("Kaernten", (12.65, 46.36, 15.07, 47.14))],
    "IT": [("Friuli Venezia Giulia", (12.32, 45.57, 13.93, 46.65))],
    "HR": [("Istra", (13.48, 44.74, 14.32, 45.53))],
}


def ring(cc: str, lon: float, lat: float) -> str | None:
    for name, (x0, y0, x1, y1) in RINGS.get(cc, ()):
        if x0 <= lon <= x1 and y0 <= lat <= y1:
            return name
    return None


def query(sql: str):
    return db.query(sql)
