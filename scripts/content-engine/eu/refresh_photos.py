#!/usr/bin/env python3
"""Fetch every wave 1 photo again at a crisp size, without re-running the exports.

    ~/Zyflow/_data/eu/.venv/bin/python scripts/content-engine/eu/refresh_photos.py

Walks the town heroes (photos.json), the town sights (data.json) and the route page sights
(signed-routes/<slug>/data.json) of the wave 1 pages. Each is downloaded again through
photos.commons_image: 1920 px for cards, 2560 px for heroes, or the original when smaller.
A photo whose original is too small for its use is dropped: a sight keeps its card without
a picture, a town loses its hero (listed at the end so a person can pick another). A photo
already fetched this way (it has "width") is left alone. Hand-written captions and authors
in photos.json are kept.
"""
import json
import os
import sys
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..")))
sys.path.insert(0, HERE)
from export_town import patiently  # noqa: E402
from photos import commons_image  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
REBUILD = os.path.join(REPO, "rebuild")


def file_of(image):
    if image.get("file"):
        return image["file"]
    src = image.get("source") or ""
    return urllib.parse.unquote(src.split("/File:")[-1]).replace("_", " ") if "/File:" in src else None


def refresh(image, use, file_name=None):
    """True when the photo is crisp now (or already was); False when it must go."""
    if image.get("width"):
        return True
    name = file_name or file_of(image)
    path = os.path.join(REBUILD, image["src"].lstrip("./"))
    got = patiently(commons_image, name, os.path.dirname(path), os.path.basename(path), use)
    if not got:
        os.remove(path)
        return False
    author = image.get("author")
    image.update({k: v for k, v in got.items() if k != "author"})
    if not author or author == "Wikimedia Commons":
        image["author"] = got["author"]
    return True


def main():
    reg = json.load(open(os.path.join(REPO, "content/towns/_eu_wave1.json"), encoding="utf-8"))
    dropped, heroes_lost = [], []
    for town in reg["towns"]:
        folder = os.path.join(REPO, "content/towns", town["slugs"]["en"])
        pfile = os.path.join(folder, "photos.json")
        if os.path.exists(pfile):
            photos = json.load(open(pfile, encoding="utf-8"))
            keep = []
            for ph in photos.get("photos", []):
                if refresh(ph, "hero"):
                    keep.append(ph)
                else:
                    heroes_lost.append(f"{town['slugs']['en']}: {file_of(ph)}")
            photos["photos"] = keep
            json.dump(photos, open(pfile, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        dfile = os.path.join(folder, "data.json")
        data = json.load(open(dfile, encoding="utf-8"))
        for sight in data["sights"]:
            if sight.get("image") and not refresh(sight["image"], "card", sight.get("image_file")):
                dropped.append(f"{town['slugs']['en']}: {sight['name']} ({sight.get('image_file')})")
                sight.pop("image", None)
                sight.pop("image_file", None)
        json.dump(data, open(dfile, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(town["slugs"]["en"], "done", flush=True)
    for entry in json.load(open(os.path.join(REPO, "content/signed-routes/_eu_registry.json"), encoding="utf-8"))["routes"]:
        dfile = os.path.join(REPO, "content/signed-routes", entry["slug"], "data.json")
        data = json.load(open(dfile, encoding="utf-8"))
        for sight in data["sights"]:
            if sight.get("image") and not refresh(sight["image"], "card"):
                dropped.append(f"{entry['slug']}: {sight['name']} ({file_of(sight.get('image') or {})})")
                sight.pop("image", None)
        json.dump(data, open(dfile, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(entry["slug"], "done", flush=True)
    print("sight photos dropped (original too small):", *dropped, sep="\n  ")
    print("heroes dropped (too small or not landscape):", *heroes_lost, sep="\n  ")


if __name__ == "__main__":
    main()
