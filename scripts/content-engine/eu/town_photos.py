#!/usr/bin/env python3
"""Draft photos.json for towns outside Slovenia from the town's own Wikidata image (P18).

    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/town_photos.py --wave 1

The Slovenian towns' photos were chosen by a person on Wikimedia Commons. For wave 1 the
starting point is the photo Wikidata's editors picked for the municipality (P18): freely
licensed by Commons' rules, with author and licence read from Commons. A town whose entry has
no image, or whose image has no stated licence, gets no photo (the page keeps its map hero).

Writes rebuild/assets/images/towns/<slug>/photo-1.jpg and content/towns/<slug>/photos.json
with an empty caption; a person writes the caption (caption, caption_de, caption_sl) after
looking at the photo. An existing photos.json is never overwritten.
Outside services: Wikidata and Wikimedia Commons (ids and file names only).
"""
import json
import os
import sys
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, ENGINE)
from export_route import get  # noqa: E402
sys.path.insert(0, HERE)
from photos import commons_image  # noqa: E402
from export_town import patiently  # noqa: E402

REPO = os.path.abspath(os.path.join(ENGINE, "..", ".."))
TOWNS_DIR = os.path.join(REPO, "content", "towns")
IMAGES_DIR = os.path.join(REPO, "rebuild", "assets", "images", "towns")


def main():
    reg = json.load(open(os.path.join(TOWNS_DIR, "_eu_wave1.json"), encoding="utf-8"))
    for town in reg["towns"]:
        slug = town["slugs"]["en"]
        folder = os.path.join(TOWNS_DIR, slug)
        data_file = os.path.join(folder, "data.json")
        if not os.path.exists(data_file) or os.path.exists(os.path.join(folder, "photos.json")):
            continue
        qid = town.get("wikidata") or json.load(open(data_file, encoding="utf-8")).get("wikidata")
        if not qid:
            print(f"{slug}: no Wikidata entry, no photo")
            continue
        ent = patiently(get, "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode({"action": "wbgetentities", "ids": qid, "props": "claims", "format": "json"}))["entities"][qid]
        files = [c["mainsnak"].get("datavalue", {}).get("value") for c in ent.get("claims", {}).get("P18", [])]
        if not files or not files[0]:
            print(f"{slug}: no image on {qid}")
            continue
        # Hero size (2560 px, or the original); a file under 2000 px wide or not landscape is refused.
        photo = patiently(commons_image, files[0], os.path.join(IMAGES_DIR, slug), "photo-1.jpg", "hero")
        time.sleep(4)
        if not photo:
            print(f"{slug}: {files[0]} has no stated licence or is too small for a hero, no photo")
            continue
        photo["src"] = f"./assets/images/towns/{slug}/photo-1.jpg"
        out = {
            "_note": f"Draft 2026-11-30: the image Wikidata gives for the municipality ({qid}, P18), with author and licence from Wikimedia Commons. Captions written by a person after looking at the photo. The export job never writes or deletes this file.",
            "photos": [{**photo, "file": files[0], "caption": "", "caption_de": "", "caption_sl": ""}],
        }
        json.dump(out, open(os.path.join(folder, "photos.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"{slug}: {files[0]} ({photo['licence']}, {photo['author']})")


if __name__ == "__main__":
    main()
