#!/usr/bin/env python3
"""Photos for the signed route pages: one cover per route, and photos for sights that have none.

    python3 scripts/content-engine/route_photos.py --sights [slug ...]
    python3 scripts/content-engine/route_photos.py --covers [slug ...]
    python3 scripts/content-engine/route_photos.py --cover <slug> <choice> [caption]
    python3 scripts/content-engine/route_photos.py --sight <slug> <id start> <File:Name.jpg | none>

Writes content/signed-routes/<slug>/photos.json, which export_route.py never touches:
  cover    the route's cover (route cards, the page's share image), with credit
  sights   a photo for a sight whose encyclopedia entry has none, keyed by the start of its id

--sights   for every sight without a photo, in this order: a photo a person chose for
           the same place on a town page (content/towns/*/photos.json); the place's own
           OpenStreetMap tags (image, wikimedia_commons, wikidata photo or Commons
           category); Commons files taken within 150 m whose title names the place.
           Generic names ("Spomenik NOB") are never matched by title.
--covers   for every route without a cover: a sight photo near the line (wide, not a
           memorial, not a museum), then any other sight photo (no memorials, no museums),
           then a map of the line. Never a town page's own photos, and never a sight photo a
           town page shows: one photo, one page (Jakob, 2026-12-01; test-photo-reuse.js).
           A cover must also not be another route's cover.
           A cover already in photos.json is kept; pass --force to choose again.
--sight    replace a sight's photo with a Commons file (also a weak encyclopedia photo), or
           drop it with "none" (the info card is better than a blurry photo).
--cover    set one by hand. choice is "File:<Commons file>", "sight:<id start>" or "map".

Only freely licensed photos (CC0, public domain, CC BY, CC BY-SA), with author,
licence and source. Commons gets file names and coordinates only, one request at a
time with a pause between them. Reads the production database (SELECT only, see db.py).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db import query  # noqa: E402
from export_route import IMAGES_DIR, REPO, ROUTES_DIR, commons_photo, get  # noqa: E402
from geo import Line, hav_km  # noqa: E402

TOWNS_DIR = os.path.join(REPO, "content", "towns")
REBUILD = os.path.join(REPO, "rebuild")
API = "https://commons.wikimedia.org/w/api.php?"
PAUSE = 1.0
MIN_SIGHT_WIDTH = 1200  # card photos need about 800 x 540 after the crop
CARD_RATIO = 411 / 279
NOTE = (
    "Photos for this route page, chosen by route_photos.py or by a person. The export job never writes or deletes this file. "
    "cover: the route's cover on route cards and its share image (kind photo or map). "
    "sights: a photo for a sight whose encyclopedia entry has none or a weak one, keyed by the start of the sight's id (null drops the photo). "
    "rejected: sights (by id start) whose found photo a person turned down, with the reason; the job does not look for them again. "
    "To swap a cover, run route_photos.py --cover <slug> <choice>, or edit this entry and its image by hand."
)
# Words that say what a place is, not which one it is: never enough for a title match.
GENERIC = {
    "spomenik", "padlim", "padlih", "borcem", "borcev", "zrtvam", "zrtev", "vojne", "vojni", "svetovni", "svetovno", "prvo", "drugo",
    "grobisce", "grob", "skupni", "plosca", "spominska", "soba", "talcev", "fasizma", "kmeckim", "uporom", "slovenia", "slovenija",
    "monument", "memorial", "museum", "muzej", "castle", "grad", "cerkev", "church", "chapel", "kapela", "napis", "jama", "cave",
    "slap", "waterfall", "falls", "soteska", "gorge", "file", "jpeg", "jpg", "the", "and", "pri", "pod", "nad", "med", "museo", "del",
}
MEMORIAL = re.compile(r"spomenik|grobi|grob |memorial|monument|plošča|napis|pokopališ", re.I)
FREE = re.compile(r"^(cc0|cc[ -]by(-sa)?( \d\.\d)?( [a-z]{2})?|public domain|pd|attribution|cc by-sa \d\.\d( [a-z-]+)?)$", re.I)


def pause():
    time.sleep(PAUSE)


def fold(text):
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()
    return re.findall(r"[a-z]{4,}", text)


def keywords(name):
    return {w for w in fold(name) if w not in GENERIC}


def load_json(path, fallback):
    return json.load(open(path)) if os.path.exists(path) else fallback


def save_photos(slug, photos):
    path = os.path.join(ROUTES_DIR, slug, "photos.json")
    ordered = {"_note": NOTE}
    if photos.get("cover"):
        ordered["cover"] = photos["cover"]
    if photos.get("sights"):
        ordered["sights"] = dict(sorted(photos["sights"].items()))  # null = photo dropped
    if photos.get("rejected"):
        ordered["rejected"] = dict(sorted(photos["rejected"].items()))
    with open(path, "w") as out:
        json.dump(ordered, out, ensure_ascii=False, indent=2)
        out.write("\n")


def routes(slugs):
    folders = sorted(e for e in os.listdir(ROUTES_DIR) if os.path.isfile(os.path.join(ROUTES_DIR, e, "data.json")))
    return [s for s in folders if not slugs or s in slugs]


def image_size(path):
    out = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", path], capture_output=True, text=True).stdout
    nums = re.findall(r"pixel(?:Width|Height): (\d+)", out)
    return (int(nums[0]), int(nums[1])) if len(nums) == 2 else (0, 0)


def file_info(title):
    """Licence, size and camera position of one Commons file."""
    data = get(API + urllib.parse.urlencode({"action": "query", "titles": title, "prop": "imageinfo|coordinates", "iiprop": "size|mime|extmetadata", "format": "json"}))
    pause()
    page = list(data["query"]["pages"].values())[0]
    info = (page.get("imageinfo") or [{}])[0]
    meta = info.get("extmetadata", {})
    coords = (page.get("coordinates") or [None])[0]
    return {
        "licence": (meta.get("LicenseShortName") or {}).get("value", ""),
        "mime": info.get("mime", ""),
        "width": info.get("width", 0),
        "height": info.get("height", 0),
        "at": (coords["lon"], coords["lat"]) if coords else None,
    }


def usable(info, min_width=800):
    return FREE.match(info["licence"].strip()) and info["mime"] == "image/jpeg" and info["width"] >= min_width


# ---------------------------------------------------------------- sights


def town_choices():
    """Photos people chose for sights on town pages, by sight id start."""
    out = {}
    for town in sorted(os.listdir(TOWNS_DIR)):
        chosen = load_json(os.path.join(TOWNS_DIR, town, "photos.json"), {}).get("sights", {})
        out.update({k: v for k, v in chosen.items() if k != "_note"})
    return out


def from_tags(tags, near):
    """Commons file names from a place's OSM tags, best first."""
    names = []
    image = tags.get("image") or ""
    if "commons.wikimedia.org" in image or image.startswith("File:"):
        names.append("File:" + urllib.parse.unquote(image.split("File:")[-1]).replace("_", " "))
    commons = tags.get("wikimedia_commons") or ""
    if commons.startswith("File:"):
        names.append(commons)
    elif commons.startswith("Category:"):
        names += category_files(commons, near)
    qid = tags.get("wikidata")
    if qid:
        ent = get("https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode({"action": "wbgetentities", "ids": qid, "props": "claims", "format": "json"}))["entities"].get(qid, {})
        pause()
        claims = ent.get("claims", {})
        names += ["File:" + c["mainsnak"]["datavalue"]["value"] for c in claims.get("P18", []) if c["mainsnak"].get("datavalue")]
        for c in claims.get("P373", []):
            if c["mainsnak"].get("datavalue") and not commons:
                names += category_files("Category:" + c["mainsnak"]["datavalue"]["value"], near)
    return names


def category_files(category, near, radius_km=0.5):
    """JPEG files in a Commons category taken within radius_km of the place (category members can be anywhere)."""
    data = get(API + urllib.parse.urlencode({"action": "query", "generator": "categorymembers", "gcmtitle": category, "gcmtype": "file", "gcmlimit": 40, "prop": "coordinates", "format": "json"}))
    pause()
    out = []
    for page in (data.get("query") or {}).get("pages", {}).values():
        c = (page.get("coordinates") or [None])[0]
        if c and hav_km(near, (c["lon"], c["lat"])) <= radius_km:
            out.append(page["title"])
    return out


def nearby_named(name, local, lon, lat, radius=150):
    """Commons files within radius metres whose title names the place."""
    words = keywords(name) | keywords(local)
    if not words:
        return []
    data = get(API + urllib.parse.urlencode({"action": "query", "list": "geosearch", "gscoord": f"{lat}|{lon}", "gsradius": radius, "gsnamespace": 6, "gslimit": 50, "format": "json"}))
    pause()
    hits = []
    for item in data.get("query", {}).get("geosearch", []):
        title_words = set(fold(item["title"]))
        if words & title_words:
            hits.append((-len(words & title_words), item["dist"], item["title"]))
    return [t for _, _, t in sorted(hits)]


def fill_sights(slugs):
    chosen = town_choices()
    todo = {}
    for slug in routes(slugs):
        data = json.load(open(os.path.join(ROUTES_DIR, slug, "data.json")))
        photos = load_json(os.path.join(ROUTES_DIR, slug, "photos.json"), {})
        have = {**photos.get("sights", {}), **photos.get("rejected", {})}
        for sight in data["sights"]:
            if not sight.get("image") and sight["id"][:8] not in have:
                todo.setdefault(sight["id"], {"sight": sight, "routes": []})["routes"].append(slug)
    if not todo:
        print("every sight has a photo")
        return
    ids = ",".join(f"'{i}'" for i in todo)
    tags = {r["id"]: json.loads(r["tags"]) if isinstance(r["tags"], str) else (r["tags"] or {}) for r in query(f"select id, metadata->'osm_tags' tags from pois where id in ({ids})")}
    found = {}
    for pid, item in todo.items():
        sight = item["sight"]
        key = pid[:8]
        label = f"{key} {sight['name']}"
        if key in chosen:
            found[pid] = ("town page", dict(chosen[key]))
            print(f"{label}: photo chosen on a town page")
            continue
        try:
            candidates = from_tags(tags.get(pid, {}), (sight["lon"], sight["lat"]))
            how = "OSM tags"
            if not candidates:
                candidates = nearby_named(sight["name"], sight.get("local_name"), sight["lon"], sight["lat"])
                how = "Commons near the place, name in the title"
        except Exception as exc:  # noqa: BLE001
            print(f"{label}: lookup failed ({exc})")
            continue
        for title in candidates[:4]:
            info = file_info(title)
            if not usable(info, MIN_SIGHT_WIDTH) or info["width"] / max(1, info["height"]) > 2:
                continue
            first = item["routes"][0]
            photo = commons_photo(title.replace("File:", ""), os.path.join(IMAGES_DIR, first), f"chosen-{key}.jpg")
            pause()
            if photo:
                photo["found"] = f"{how}: {title}"
                found[pid] = (how, photo)
                print(f"{label}: {how}: {title}")
                break
        else:
            print(f"{label}: nothing that fits")
    for pid, (how, photo) in found.items():
        for slug in todo[pid]["routes"]:
            photos = load_json(os.path.join(ROUTES_DIR, slug, "photos.json"), {})
            entry = dict(photo)
            if entry["src"].startswith("./assets/images/signed-routes/"):
                # One copy per route folder, so a route's photos stay together.
                src = os.path.join(REBUILD, entry["src"][2:])
                dest = os.path.join(IMAGES_DIR, slug, os.path.basename(src))
                if os.path.abspath(src) != os.path.abspath(dest):
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    shutil.copyfile(src, dest)
                entry["src"] = f"./assets/images/signed-routes/{slug}/{os.path.basename(src)}"
            photos.setdefault("sights", {})[pid[:8]] = entry
            save_photos(slug, photos)


# ---------------------------------------------------------------- covers


def taken_sources(slug):
    """Photos another page already owns (one photo, one page): every town page's photos and sight
    photos, and every other route's cover. Keyed by source (the Commons page), else src."""
    taken = set()
    key = lambda image: image.get("source") or image.get("src")
    for town in sorted(os.listdir(TOWNS_DIR)):
        folder = os.path.join(TOWNS_DIR, town)
        chosen = load_json(os.path.join(folder, "photos.json"), {})
        for image in chosen.get("photos", []):
            taken.add(key(image))
        sights = {k: v for k, v in chosen.get("sights", {}).items() if k != "_note"}
        for sight in load_json(os.path.join(folder, "data.json"), {}).get("sights", []):
            hit = next((k for k in sights if sight.get("id", "").startswith(k)), None)
            image = sights[hit] if hit else sight.get("image")
            if image:
                taken.add(key(image))
    for other in routes([]):
        if other != slug:
            cover = load_json(os.path.join(ROUTES_DIR, other, "photos.json"), {}).get("cover") or {}
            if cover.get("kind") == "photo":
                taken.add(key(cover))
    return taken


def route_sights(slug, data, photos, skip_taken=False):
    extra = photos.get("sights", {})
    taken = taken_sources(slug) if skip_taken else set()
    out = []
    for sight in data["sights"]:
        key = sight["id"][:8]
        image = extra[key] if key in extra else sight.get("image")  # a chosen photo wins; null drops one
        if image and (image.get("source") or image.get("src")) in taken:
            continue
        if image and os.path.exists(os.path.join(REBUILD, image["src"][2:])):
            out.append((sight, image))
    return out


def cover_from_image(slug, image, caption, caption_sl, how):
    src = os.path.join(REBUILD, image["src"][2:])
    ext = os.path.splitext(src)[1].lower() or ".jpg"
    dest = os.path.join(IMAGES_DIR, slug, f"cover{ext}")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    shutil.copyfile(src, dest)
    cover = {"kind": "photo", "src": f"./assets/images/signed-routes/{slug}/cover{ext}"}
    cover.update({k: image[k] for k in ("author", "licence", "licence_url", "source") if image.get(k)})
    cover["caption"] = caption
    if caption_sl and caption_sl != caption:
        cover["caption_sl"] = caption_sl
    cover["chosen"] = how
    return cover


def auto_cover(slug, data, photos):
    sights = route_sights(slug, data, photos, skip_taken=True)

    # Museum photos are often of the rooms inside: never an automatic cover.
    sights = [(s, i) for s, i in sights if s["kind"] != "Museum"]

    def wide(image):
        w, h = image_size(os.path.join(REBUILD, image["src"][2:]))
        return h and 1.25 <= w / h <= 2 and min(w, h * CARD_RATIO) >= 800 and min(h, w / CARD_RATIO) >= 540  # crisp in a card, no panoramas

    good = [(s, i) for s, i in sights if s["m"] <= 800 and not MEMORIAL.search(f"{s['name']} {s.get('local_name') or ''}") and wide(i)]
    # Landscape first, then the best known kinds, then the closest to the line.
    rank = {"Viewpoint": 0, "Waterfall": 0, "Gorge": 0, "Attraction": 1, "Historic site": 1, "Cave": 2, "Museum": 3}
    good.sort(key=lambda si: (rank.get(si[0]["kind"], 2), si[0]["m"]))
    if good:
        sight, image = good[0]
        return cover_from_image(slug, image, f"{sight['name']}, {sight['town']}" if sight.get("town") else sight["name"], sight.get("local_name") and (f"{sight['local_name']}, {sight['town']}" if sight.get("town") else sight["local_name"]), f"auto: sight {sight['id'][:8]}, {sight['m']} m from the line")
    def sharp_enough(image):
        # What a card (about 411 x 279 CSS px) keeps after its cover crop must fill it at 2x.
        w, h = image_size(os.path.join(REBUILD, image["src"][2:]))
        return h and min(w, h * CARD_RATIO) >= 800 and min(h, w / CARD_RATIO) >= 540 and w / h <= 2

    plain = [(s, i) for s, i in sights if not MEMORIAL.search(f"{s['name']} {s.get('local_name') or ''}") and sharp_enough(i)]
    if plain:
        sight, image = sorted(plain, key=lambda si: si[0]["m"])[0]
        return cover_from_image(slug, image, sight["name"], sight.get("local_name"), f"auto: sight {sight['id'][:8]} (no wide photo near the line)")
    return map_cover(slug, data)


def map_cover(slug, data):
    """A drawing of the route line on the site's map colours (rebuild/scripts/route-map-cover.js)."""
    script = os.path.join(REBUILD, "scripts", "route-map-cover.js")
    dest = os.path.join(IMAGES_DIR, slug, "cover-map.png")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    subprocess.run(["node", script, os.path.join(ROUTES_DIR, slug, "data.json"), dest], check=True)
    return {"kind": "map", "src": f"./assets/images/signed-routes/{slug}/cover-map.png", "chosen": "auto: map of the line (no photo near the route)"}


def hand_cover(slug, data, photos, choice, caption):
    if choice == "map":
        return {**map_cover(slug, data), "chosen": "by hand: map of the line"}
    if choice.startswith("sight:"):
        key = choice.split(":", 1)[1]
        sight, image = next((s, i) for s, i in route_sights(slug, data, photos) if s["id"].startswith(key))
        return cover_from_image(slug, image, caption or sight["name"], sight.get("local_name"), f"by hand: sight {key}")
    if choice.startswith("File:"):
        info = file_info(choice)
        if not usable(info, 1000):
            sys.exit(f"{choice}: not a freely licensed JPEG of 1000 px or more ({info['licence']}, {info['mime']}, {info['width']} px)")
        if info["at"]:
            print(f"   taken {round(Line(data['line']).locate(*info['at'])[1])} m from the line")
        photo = commons_photo(choice[5:], os.path.join(IMAGES_DIR, slug), "cover.jpg")
        pause()
        if not photo:
            sys.exit(f"{choice}: no usable licence")
        cover = {"kind": "photo", **photo, "caption": caption or data.get("official_name"), "chosen": f"by hand: {choice}"}
        return cover
    sys.exit(f"unknown choice: {choice}")


def set_covers(slugs, force=False):
    for slug in routes(slugs):
        data = json.load(open(os.path.join(ROUTES_DIR, slug, "data.json")))
        photos = load_json(os.path.join(ROUTES_DIR, slug, "photos.json"), {})
        if photos.get("cover") and not force:
            continue
        photos["cover"] = auto_cover(slug, data, photos)
        save_photos(slug, photos)
        print(f"{slug}: {photos['cover']['chosen']}")


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    force = "--force" in args
    args = [a for a in args if a != "--force"]
    if args[0] == "--sights":
        fill_sights(args[1:])
    elif args[0] == "--covers":
        set_covers(args[1:], force)
    elif args[0] == "--cover" and len(args) >= 3:
        slug, choice = args[1], args[2]
        data = json.load(open(os.path.join(ROUTES_DIR, slug, "data.json")))
        photos = load_json(os.path.join(ROUTES_DIR, slug, "photos.json"), {})
        photos["cover"] = hand_cover(slug, data, photos, choice, args[3] if len(args) > 3 else None)
        save_photos(slug, photos)
        print(f"{slug}: {photos['cover']['chosen']}")
    elif args[0] == "--sight" and len(args) == 4:
        slug, key, choice = args[1], args[2][:8], args[3]
        photos = load_json(os.path.join(ROUTES_DIR, slug, "photos.json"), {})
        if choice == "none":
            photos.setdefault("sights", {})[key] = None
        else:
            info = file_info(choice)
            if not usable(info, MIN_SIGHT_WIDTH):
                sys.exit(f"{choice}: not a freely licensed JPEG of {MIN_SIGHT_WIDTH} px or more ({info['licence']}, {info['mime']}, {info['width']} px)")
            photo = commons_photo(choice[5:], os.path.join(IMAGES_DIR, slug), f"chosen-{key}.jpg")
            if not photo:
                sys.exit(f"{choice}: no usable licence")
            photos.setdefault("sights", {})[key] = {**photo, "found": f"by hand: {choice}"}
        save_photos(slug, photos)
        print(f"{slug} {key}: {choice}")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
