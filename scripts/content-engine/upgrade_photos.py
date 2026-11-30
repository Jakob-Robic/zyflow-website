#!/usr/bin/env python3
"""Re-download small Commons photos at card size, into the same files.

    python3 scripts/content-engine/upgrade_photos.py            # every photo in content/
    python3 scripts/content-engine/upgrade_photos.py --check    # list photos a card would show soft

Card photos are about 400 x 280 CSS px, so on a 2x screen a photo needs about 800 x 540
after the crop. The exports used to fetch 960 or 1280 px thumbnails; they now fetch
PHOTO_WIDTH (1920, a standard Commons thumbnail width). This job finds every photo in content/**/*.json that names a Commons
source, and where the local file is under 1200 x 800 and Commons has a bigger original,
downloads the PHOTO_WIDTH version over it. Credits do not change (same file).
Photos whose original is too small, or too wide to crop (panoramas), are listed for a
person to replace or drop: --check lists them without downloading anything.
"""
import glob
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from export_route import PHOTO_WIDTH, REPO, UA, get  # noqa: E402

API = "https://commons.wikimedia.org/w/api.php?"
MIN_W, MIN_H, MAX_RATIO = 800, 540, 2.0


def size(path):
    out = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", path], capture_output=True, text=True).stdout.split()
    try:
        return int(out[out.index("pixelWidth:") + 1]), int(out[out.index("pixelHeight:") + 1])
    except ValueError:
        return 0, 0


def photos():
    """{local path: Commons file title} for every photo in content/ with a Commons source."""
    found = {}

    def walk(node):
        if isinstance(node, dict):
            src, source = node.get("src"), node.get("source")
            if isinstance(src, str) and isinstance(source, str) and "commons.wikimedia.org/wiki/" in source:
                found.setdefault(os.path.join(REPO, "rebuild", src.lstrip("./")), urllib.parse.unquote(source.split("/wiki/")[-1]).replace("_", " "))
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    for file in sorted(glob.glob(os.path.join(REPO, "content", "**", "*.json"), recursive=True)):
        walk(json.load(open(file)))
    return found


def fetch(url, tries=6):
    """Download one file; on 429 wait and try again (waits grow to 8 minutes)."""
    for attempt in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90).read()
        except urllib.error.HTTPError as exc:
            if exc.code != 429 or attempt == tries - 1:
                raise
            time.sleep(min(480, 30 * 2**attempt))


def weak(w, h):
    return w < MIN_W or h < MIN_H or (h and w / h > MAX_RATIO)


def main():
    check = "--check" in sys.argv
    upgraded, left = [], []
    for path, title in photos().items():
        if not os.path.exists(path):
            print("missing", os.path.relpath(path, REPO))
            continue
        w, h = size(path)
        # 1200 x 800 is comfortably sharp for a card; only smaller files are fetched again.
        if check or (w >= 1200 and h >= 800) or w >= PHOTO_WIDTH:
            if weak(w, h):
                left.append((os.path.relpath(path, REPO), w, h, title))
            continue
        data = get(API + urllib.parse.urlencode({"action": "query", "titles": title, "prop": "imageinfo", "iiprop": "size|url", "iiurlwidth": PHOTO_WIDTH, "format": "json"}))
        time.sleep(1)
        info = (list(data["query"]["pages"].values())[0].get("imageinfo") or [{}])[0]
        # The thumbnail Commons serves (PHOTO_WIDTH, or the original when smaller) must be bigger than what we have.
        if min(info.get("thumbwidth", 0), info.get("width", 0)) > w * 1.05 and info.get("thumburl"):
            body = fetch(info["thumburl"])
            with open(path, "wb") as out:
                out.write(body)
            time.sleep(2)
            nw, nh = size(path)
            upgraded.append((os.path.relpath(path, REPO), f"{w}x{h} -> {nw}x{nh}"))
            print(f"upgraded {os.path.relpath(path, REPO)}: {w}x{h} -> {nw}x{nh}", flush=True)
            w, h = nw, nh
        if weak(w, h):
            left.append((os.path.relpath(path, REPO), w, h, title))
    print(f"\n{len(upgraded)} upgraded; {len(left)} still too small or too wide for a card:")
    for path, w, h, title in left:
        print(f"  {w}x{h}  {path}  ({title})")


if __name__ == "__main__":
    main()
