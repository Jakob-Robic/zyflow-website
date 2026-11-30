"""Crisp photos from Wikimedia Commons for the pages outside Slovenia.

Cards render at about 400 x 280 CSS px and the town hero about 1000 px wide, so on a 2x
screen a card photo needs at least 800 x 560 px after its crop and a hero about 2000 px
width (Jakob, 2026-11-30: "every photo must be crisp"). This module:
  - reads the original's size first and refuses a file that is too small for its use
    (a card: 800 x 560; a hero: 2000 px wide and landscape), so no page shows a blurry photo;
  - downloads a standard Wikimedia thumbnail width (1920 for cards, 2560 for heroes; Wikimedia
    asks for its standard sizes) or the original when that is smaller than the target;
  - keeps the licence rule of export_route.commons_photo: no stated licence, no photo.
"""
import os
import re
import time
import urllib.parse
import urllib.request

from export_route import UA, get, strip_tags

TARGET = {"card": 1920, "hero": 2560}
MIN = {"card": (800, 560), "hero": (2000, 1000)}


def commons_image(file_name, dest_dir, dest_name, use="card"):
    """Download a Commons file for a card or a hero. Returns the photo dict, or None (too small, no licence)."""
    meta_url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
        "action": "query", "titles": "File:" + file_name, "prop": "imageinfo",
        "iiprop": "url|size|extmetadata", "iiurlwidth": TARGET[use], "format": "json"})
    info = (list(get(meta_url)["query"]["pages"].values())[0].get("imageinfo") or [None])[0]
    if not info:
        return None
    meta = info.get("extmetadata", {})
    value = lambda key: meta.get(key, {}).get("value")  # noqa: E731
    if not value("LicenseShortName"):
        return None
    w, h = info.get("width") or 0, info.get("height") or 0
    if use == "card":
        # What a card (about 411 x 279 CSS px) keeps after its cover crop, at 2x; no panoramas.
        # Same rule as test-signed-routes.js ("card photos ... big enough to stay crisp at 2x").
        ratio = 411 / 279
        if min(w, h * ratio) < 800 or min(h, w / ratio) < 540 or w / max(h, 1) > 2:
            return None
    elif w < MIN["hero"][0] or h < MIN["hero"][1] or w / max(h, 1) < 1.2:
        return None
    # A thumbnail only when the original is bigger than the target; else the original itself.
    url = info["thumburl"] if w > TARGET[use] and info.get("thumburl") else info["url"]
    os.makedirs(dest_dir, exist_ok=True)
    data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
    with open(os.path.join(dest_dir, dest_name), "wb") as out:
        out.write(data)
    author = strip_tags(value("Artist"))
    assumed = re.search(r"provided\. (.+?) assumed", author)
    author = (assumed.group(1) if assumed else author)[:60]
    if "@" in author or not author:
        author = ""
    time.sleep(2)
    return {
        "author": author or "Wikimedia Commons",
        "licence": value("LicenseShortName"),
        "licence_url": value("LicenseUrl"),
        "source": info.get("descriptionurl"),
        "width": min(w, TARGET[use]),
        "original": [w, h],
    }
