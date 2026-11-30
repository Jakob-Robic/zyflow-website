#!/usr/bin/env python3
"""Draft text.en.json, text.de.json and text.sl.json for the wave 1 towns outside Slovenia.

NOTE (2026-11-30): the published texts (text.en.json, text.sl.json of the published towns) are
hand-edited in the story style Jakob approved on 2026-11-30. They must not be regenerated over;
this script only writes drafts for towns without text files, and --force never touches a
published file. Keep it that way.

    python3 scripts/content-engine/eu/draft_texts_eu.py            (writes only towns without text files)
    python3 scripts/content-engine/eu/draft_texts_eu.py --force    (rewrites every draft; never a published one)

Every number and name comes from the town's data.json (counts, routes, picks, opening hours,
sights, distances); the one sentence about where a town lies comes from content/towns/_eu_facts.json
(Wikidata, cited per town). Nothing else is claimed, so the drafts are plainer than the Slovenian
texts, whose place lines were written from each place's own website. Here "places" stays empty:
a card shows its type and distance until someone writes a line from the website.

Brand rules (design-system brand guidelines §8): second person, sentence case, headlines of
seven words or fewer, no dashes in the text. All files are written with "status": "draft".
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
TOWNS_DIR = os.path.join(REPO, "content", "towns")
NOTE = "Drafted 2026-11-30 from data.json and _eu_facts.json by scripts/content-engine/eu/draft_texts_eu.py, then read by hand. Needs a read by someone who knows the town (and a native {lang} reader) before publishing."

EN_NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]
DE_NUM = ["keine", "eine", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"]


def sl_pl(n, forms):
    r = n % 100
    return f"{n} {forms[0] if r == 1 else forms[1] if r == 2 else forms[2] if r in (3, 4) else forms[3]}"


def sl_v(n, forms=("je", "sta", "so", "je")):
    """The Slovenian verb that agrees with a number: 1 je, 2 sta, 3 so, 5 je."""
    r = n % 100
    return forms[0] if r == 1 else forms[1] if r == 2 else forms[2] if r in (3, 4) else forms[3]


def and_list(items, word):
    items = [i for i in items if i]
    return f"{', '.join(items[:-1])} {word} {items[-1]}" if len(items) > 1 else (items[0] if items else "")


def spoken(name):
    """A route or place name without dashes, as the build shows it (towns.js spokenName)."""
    name = re.sub(r"\s+[–—-]\s+", ": ", name or "")
    return re.sub(r"\s*[–—]\s*", ", ", name)


def dist(m, lang):
    if m >= 1000:
        km = f"{m / 1000:.1f}"
        return (km if lang == "en" else km.replace(".", ",")) + " km"
    m = max(10, round(m / 10) * 10)
    return {"en": f"{m} metres", "de": f"{m} Meter", "sl": f"{m} metrov"}[lang]


def big(n, lang):
    """1,124 (en) or 1.124 (de, sl)."""
    text = f"{n:,}"
    return text if lang == "en" else text.replace(",", ".")


def km_str(v, lang):
    s = f"{v:.1f}".rstrip("0").rstrip(".") if v < 10 else str(round(v))
    return (s if lang == "en" else s.replace(".", ",")) + " km"


def route_label(r, lang):
    """How a text names a route: its name, with the sign code in brackets where there is one."""
    name = spoken((r.get("names") or {}).get(lang) or r["name"])
    if r.get("code") and r["code"] not in name and not r["code"].startswith("EV"):
        return f"{name} ({r['code']})"
    return name


def route_by_label(town, label):
    for r in town["routes"]:
        if (r.get("code") or r["name"]) == label:
            return r
    return None


def near_label(town, label, lang):
    r = route_by_label(town, label)
    return route_label(r, lang) if r else spoken(label)


DAYS = {
    "en": {"Mo": "Monday", "Tu": "Tuesday", "We": "Wednesday", "Th": "Thursday", "Fr": "Friday", "Sa": "Saturday", "Su": "Sunday"},
    "de": {"Mo": "Montag", "Tu": "Dienstag", "We": "Mittwoch", "Th": "Donnerstag", "Fr": "Freitag", "Sa": "Samstag", "Su": "Sonntag"},
    "sl": {"Mo": "ponedeljka", "Tu": "torka", "We": "srede", "Th": "četrtka", "Fr": "petka", "Sa": "sobote", "Su": "nedelje"},
}


def simple_hours(hours, lang):
    """One clean rule only ("Mo–Su 11:00–22:00", "Tu–Sa 08:00–14:00"), in words; else None."""
    if not hours:
        return None
    m = re.match(r"^(Mo|Tu|We|Th|Fr|Sa|Su)(?:–(Mo|Tu|We|Th|Fr|Sa|Su))? (\d{2}):(\d{2})–(\d{2}):(\d{2})$", hours.strip())
    if not m or not m.group(2):
        return None
    a, b, h1, m1, h2, m2 = m.groups()
    t1, t2 = f"{h1}:{m1}", f"{h2}:{m2}"
    if lang == "sl":
        t1, t2 = t1.replace(":", "."), t2.replace(":", ".")
    every = a == "Mo" and b == "Su"
    if lang == "en":
        return f"every day from {t1} to {t2}" if every else f"{DAYS['en'][a]} to {DAYS['en'][b]}, {t1} to {t2}"
    if lang == "de":
        return f"täglich von {t1} bis {t2}" if every else f"{DAYS['de'][a]} bis {DAYS['de'][b]} von {t1} bis {t2}"
    return f"vsak dan od {t1} do {t2}" if every else f"od {DAYS['sl'][a]} do {DAYS['sl'][b]}, od {t1} do {t2}"


def clean_place(name):
    """A place name for running text: the part before a ' - ' tagline ("Das Moser - Hotel am See")."""
    return re.split(r"\s+[–—-]\s+", name)[0].strip()


# ---------------------------------------------------------------------------------------------


def draft(town, facts, lang):
    name = town["names"][lang]
    loc = town["sl_loc"]
    c = town["counts"]
    routes = town["routes"]
    long_routes = [r for r in routes if r["level"] in ("International route", "National route", "Regional route")]
    local = [r for r in routes if r not in long_routes]
    mtb = sum(1 for r in routes if r.get("kind") == "mtb")
    fact = (facts.get(town["slug"]) or {}).get(lang, "")
    stays_near = sorted((p for p in town["stays"] if p.get("near") and p["near"]["m"] <= 300), key=lambda p: p["near"]["m"])[:2]
    food_hours = [(p, simple_hours(p.get("hours"), lang)) for p in town["food"]]
    food_hours = [(p, h) for p, h in food_hours if h][:2]
    food_near = sorted((p for p in town["food"] if p.get("near") and p["near"]["m"] <= 200 and p not in [x for x, _ in food_hours]), key=lambda p: p["near"]["m"])[:1]
    sights = [s for s in town["sights"] if s.get("near")][:3]
    sname = lambda s: s["names"][lang] if s.get("names") else s["name"]  # noqa: E731
    shop, charger = town.get("nearest_shop"), town.get("nearest_charger")
    top = long_routes[:2] or routes[:2]
    out = {"status": "draft", "_note": NOTE.format(lang={"en": "English", "de": "German", "sl": "Slovenian"}[lang])}

    if lang == "en":
        out["lede"] = f"Know where to ride, stay, eat and refill in {name}."
        intro = [fact] if fact else []
        if routes:
            intro.append(f"{EN_NUM[len(routes)].capitalize() if len(routes) < 13 else len(routes)} signed cycle {'route passes' if len(routes) == 1 else 'routes pass'} through {name}" + (f", among them {and_list([route_label(r, lang) for r in top], 'and')}." if top and len(routes) > 1 else f": {route_label(routes[0], lang)}."))
        intro.append(f"You can choose from {c['stays']} places to stay and {c['food']} places to eat that we could confirm, and refill at {c['water']} public water points.")
        out["intro"] = " ".join(intro)
        body = []
        if routes:
            body.append(f"{EN_NUM[len(routes)].capitalize() if len(routes) < 13 else len(routes)} signed {'route passes' if len(routes) == 1 else 'routes pass'} through {name}, so you can follow the signs out of town instead of planning your own line.")
            for r in (long_routes or routes)[:3]:
                body.append(f"{route_label(r, lang)} runs for {r['km_inside']} of its {big(r['length_km'], lang)} km through the municipality.")
            if local and long_routes:
                body.append(f"{EN_NUM[len(local)].capitalize() if len(local) < 13 else len(local)} more {'is a local route' if len(local) == 1 else 'are local routes'} around {name}.")
            if mtb:
                body.append(f"{EN_NUM[mtb].capitalize() if mtb < 13 else mtb} of them {'is' if mtb == 1 else 'are'} marked for mountain bikes.")
        out["routes"] = {"title": f"Cycle routes through {name}" if len(name) < 22 else "Cycle routes here", "body": " ".join(body)}
        body = [f"You have {c['stays']} confirmed places to stay in {name}."]
        for p in stays_near:
            body.append(f"{clean_place(p['name'])} is {dist(p['near']['m'], lang)} from {near_label(town, p['near']['route'], lang)}.")
        if not stays_near and town["stays"]:
            body.append("The picks below each have their own website, so you can check bike storage before you book.")
        out["stays"] = {"title": "Where to stay with your bike", "body": " ".join(body)}
        body = [f"{name} has {c['food']} confirmed places to eat."]
        for p, h in food_hours:
            body.append(f"{clean_place(p['name'])} is open {h}.")
        for p in food_near:
            body.append(f"{clean_place(p['name'])} is {dist(p['near']['m'], lang)} from {near_label(town, p['near']['route'], lang)}.")
        out["food"] = {"title": "Where to stop and eat", "body": " ".join(body)}
        wn = town["water_near_route"]
        near_en = f", and {wn} of them {'is' if wn == 1 else 'are'} within 150 metres of a signed route." if wn else ", though none is within 150 metres of a signed route."
        body = [f"You can refill a bottle at {c['water']} public water points" + (near_en if routes else ".")]
        body.append(f"There {'is one public repair point' if c['repair'] == 1 else f'are {c['repair']} repair points and bike shops'} in town." if c["repair"] else "There is no public repair point in town.")
        if shop:
            body.append(f"For a bike shop, ride to {shop['name']} in {shop['municipality']}, {km_str(shop['km'], lang)} away.")
        if c["chargers"]:
            body.append(f"Riding an e-bike? {name} has {EN_NUM[c['chargers']] if c['chargers'] < 13 else c['chargers']} public {'charger' if c['chargers'] == 1 else 'chargers'} marked for bikes.")
        elif charger:
            body.append(f"Riding an e-bike? {name} has no public charger marked for bikes. The nearest is {spoken(charger['name'])} in {charger['municipality']}, {km_str(charger['km'], lang)} away.")
        out["practical"] = {"title": "Water, repair and charging", "body": " ".join(body)}
        if sights:
            body = [f"{EN_NUM[len(sights)].capitalize()} {'sight is' if len(sights) == 1 else 'sights are'} worth getting off the bike for."]
            for s in sights:
                body.append(f"{sname(s)} is {dist(s['near']['m'], lang)} from {near_label(town, s['near']['route'], lang)}.")
            out["sights"] = {"title": "What to see on the way", "body": " ".join(body)}

    elif lang == "de":
        out["lede"] = f"Wo du in {name} fährst, schläfst, isst und Wasser auffüllst."
        intro = [fact] if fact else []
        n = len(routes)
        if routes:
            head = "Eine beschilderte Radroute führt" if n == 1 else f"{DE_NUM[n].capitalize() if n < 13 else n} beschilderte Radrouten führen"
            intro.append(f"{head} durch {name}" + (f", darunter {and_list([route_label(r, lang) for r in top], 'und')}." if n > 1 else f": {route_label(routes[0], lang)}."))
        intro.append(f"Du hast die Wahl zwischen {c['stays']} geprüften Unterkünften und {c['food']} Lokalen, und an {c['water']} öffentlichen Wasserstellen füllst du deine Flasche auf.")
        out["intro"] = " ".join(intro)
        body = []
        if routes:
            body.append(("Eine beschilderte Route führt" if n == 1 else f"{DE_NUM[n].capitalize() if n < 13 else n} beschilderte Routen führen") + f" durch {name}, also folgst du einfach den Schildern aus dem Ort.")
            for r in (long_routes or routes)[:3]:
                body.append(f"Von den {big(r['length_km'], lang)} km der Route {route_label(r, lang)} {'verläuft' if r['km_inside'] == 1 else 'verlaufen'} {r['km_inside']} durch die Gemeinde.")
            if local and long_routes:
                body.append(("Dazu kommt eine lokale Route" if len(local) == 1 else f"Dazu kommen {DE_NUM[len(local)] if len(local) < 13 else len(local)} lokale Routen") + f" rund um {name}.")
            if mtb:
                body.append(("Eine davon ist" if mtb == 1 else f"{DE_NUM[mtb].capitalize() if mtb < 13 else mtb} davon sind") + " für Mountainbikes ausgeschildert.")
        out["routes"] = {"title": f"Radrouten durch {name}" if len(name) < 22 else "Radrouten hier", "body": " ".join(body)}
        body = [f"In {name} hast du {c['stays']} geprüfte Unterkünfte."]
        for p in stays_near:
            body.append(f"{clean_place(p['name'])} liegt {dist(p['near']['m'], lang)} von der Route {near_label(town, p['near']['route'], lang)} entfernt.")
        if not stays_near and town["stays"]:
            body.append("Jede Unterkunft unten hat eine eigene Website, dort fragst du am besten nach einem Platz fürs Rad.")
        out["stays"] = {"title": "Wo du mit dem Rad schläfst", "body": " ".join(body)}
        body = [f"{name} hat {c['food']} geprüfte Lokale."]
        for p, h in food_hours:
            body.append(f"{clean_place(p['name'])} hat {h} geöffnet.")
        for p in food_near:
            body.append(f"{clean_place(p['name'])} liegt {dist(p['near']['m'], lang)} von der Route {near_label(town, p['near']['route'], lang)} entfernt.")
        out["food"] = {"title": "Wo du einkehrst", "body": " ".join(body)}
        wn = town["water_near_route"]
        near_de = f", {wn} davon {'liegt' if wn == 1 else 'liegen'} höchstens 150 Meter von einer beschilderten Route entfernt." if wn else ", keine davon liegt näher als 150 Meter an einer beschilderten Route."
        body = [f"Deine Flasche füllst du an {c['water']} öffentlichen Wasserstellen auf" + (near_de if routes else ".")]
        body.append(("Im Ort gibt es einen öffentlichen Reparaturpunkt." if c["repair"] == 1 else f"Im Ort gibt es {c['repair']} Reparaturpunkte und Radläden.") if c["repair"] else "Im Ort gibt es keinen öffentlichen Reparaturpunkt.")
        if shop:
            body.append(f"Der nächste Radladen ist {shop['name']} in {shop['municipality']}, {km_str(shop['km'], lang)} entfernt.")
        if c["chargers"]:
            body.append(f"Mit dem E-Bike unterwegs? {name} hat " + ("eine öffentliche Ladestation" if c["chargers"] == 1 else f"{DE_NUM[c['chargers']] if c['chargers'] < 13 else c['chargers']} öffentliche Ladestationen") + " für Räder.")
        elif charger:
            body.append(f"Mit dem E-Bike unterwegs? {name} hat keine öffentliche Ladestation für Räder. Die nächste ist {spoken(charger['name'])} in {charger['municipality']}, {km_str(charger['km'], lang)} entfernt.")
        out["practical"] = {"title": "Wasser, Reparatur und Laden", "body": " ".join(body)}
        if sights:
            body = [("Eine Sehenswürdigkeit lohnt" if len(sights) == 1 else f"{DE_NUM[len(sights)].capitalize()} Sehenswürdigkeiten lohnen") + " einen Halt."]
            for s in sights:
                body.append(f"{sname(s)} liegt {dist(s['near']['m'], lang)} von der Route {near_label(town, s['near']['route'], lang)} entfernt.")
            out["sights"] = {"title": "Was du unterwegs siehst", "body": " ".join(body)}

    else:  # sl
        out["lede"] = f"Kje kolesariti, prespati, jesti in napolniti bidon {loc}."
        intro = [fact] if fact else []
        n = len(routes)
        if routes:
            head = f"{loc[0].upper() + loc[1:]} {sl_v(n)} " + sl_pl(n, ["označena kolesarska pot", "označeni kolesarski poti", "označene kolesarske poti", "označenih kolesarskih poti"])
            intro.append(head + (f", med njimi {and_list([route_label(r, lang) for r in top], 'in')}." if n > 1 else f": {route_label(routes[0], lang)}."))
        intro.append(f"Izbiraš lahko med {sl_pl(c['stays'], ['preverjeno nastanitvijo', 'preverjenima nastanitvama', 'preverjenimi nastanitvami', 'preverjenimi nastanitvami'])} in {sl_pl(c['food'], ['lokalom', 'lokaloma', 'lokali', 'lokali'])}, bidon pa napolniš na {sl_pl(c['water'], ['javni točki', 'javnih točkah', 'javnih točkah', 'javnih točkah'])} s pitno vodo.")
        out["intro"] = " ".join(intro)
        body = []
        if routes:
            body.append(f"{loc[0].upper() + loc[1:]} {sl_v(n, ('vodi', 'vodita', 'vodijo', 'vodi'))} " + sl_pl(n, ["označena pot", "označeni poti", "označene poti", "označenih poti"]) + ", zato lahko iz kraja slediš tablam, namesto da si pot rišeš po svoje.")
            for r in (long_routes or routes)[:3]:
                body.append(f"Od {big(r['length_km'], lang)} km poti {route_label(r, lang)} jih skozi občino vodi {r['km_inside']}.")
            if local and long_routes:
                body.append(f"Poleg teh {sl_v(len(local))} še " + sl_pl(len(local), ["lokalna pot", "lokalni poti", "lokalne poti", "lokalnih poti"]) + ".")
            if mtb:
                body.append({1: "Ena od njih je označena za gorsko kolo.", 2: "Dve od njih sta označeni za gorsko kolo."}.get(mtb, f"{mtb} od njih {'so označene' if mtb in (3, 4) else 'je označenih'} za gorsko kolo."))
        out["routes"] = {"title": "Kolesarske poti skozi kraj", "body": " ".join(body)}
        body = [f"{loc[0].upper() + loc[1:]} imaš " + sl_pl(c["stays"], ["preverjeno nastanitev", "preverjeni nastanitvi", "preverjene nastanitve", "preverjenih nastanitev"]) + "."]
        for p in stays_near:
            body.append(f"{clean_place(p['name'])} je {dist(p['near']['m'], lang)} od poti {near_label(town, p['near']['route'], lang)}.")
        if not stays_near and town["stays"]:
            body.append("Vsaka nastanitev spodaj ima svojo spletno stran, kjer lahko preveriš, kam boš pospravil kolo.")
        out["stays"] = {"title": "Kje prespati s kolesom", "body": " ".join(body)}
        body = [f"{loc[0].upper() + loc[1:]} {sl_v(c['food'])} " + sl_pl(c["food"], ["preverjen lokal", "preverjena lokala", "preverjeni lokali", "preverjenih lokalov"]) + ", kjer lahko ješ."]
        for p, h in food_hours:
            body.append(f"{clean_place(p['name'])} ima odprto {h}.")
        for p in food_near:
            body.append(f"{clean_place(p['name'])} je {dist(p['near']['m'], lang)} od poti {near_label(town, p['near']['route'], lang)}.")
        out["food"] = {"title": "Kje se ustaviti in jesti", "body": " ".join(body)}
        wn = town["water_near_route"]
        near_sl = (", od tega " + sl_pl(wn, ["točka leži", "točki ležita", "točke ležijo", "točk leži"]) + " manj kot 150 metrov od označene poti.") if wn else ", nobena pa ni manj kot 150 metrov od označene poti."
        body = ["Bidon lahko napolniš na " + sl_pl(c["water"], ["javni točki", "javnih točkah", "javnih točkah", "javnih točkah"]) + " s pitno vodo" + (near_sl if routes else ".")]
        body.append(("V kraju je ena javna servisna točka." if c["repair"] == 1 else f"V kraju so servisne točke in kolesarske trgovine, skupaj {c['repair']}.") if c["repair"] else "V kraju ni javne servisne točke.")
        if shop:
            body.append(f"Najbližja kolesarska trgovina je {shop['name']} ({shop['municipality']}), {km_str(shop['km'], lang)} stran.")
        if c["chargers"]:
            body.append("Voziš e-kolo? " + f"{loc[0].upper() + loc[1:]} {sl_v(c['chargers'])} " + sl_pl(c["chargers"], ["javna polnilnica", "javni polnilnici", "javne polnilnice", "javnih polnilnic"]) + " za kolesa.")
        elif charger:
            body.append(f"Voziš e-kolo? {loc[0].upper() + loc[1:]} ni javne polnilnice za kolesa. Najbližja je {spoken(charger['name'])} ({charger['municipality']}), {km_str(charger['km'], lang)} stran.")
        out["practical"] = {"title": "Voda, servis in polnjenje", "body": " ".join(body)}
        if sights:
            body = [{1: "Ena znamenitost je vredna, da stopiš s kolesa.", 2: "Dve znamenitosti sta vredni, da stopiš s kolesa."}.get(len(sights), f"{['', '', '', 'Tri', 'Štiri'][len(sights)]} znamenitosti so vredne, da stopiš s kolesa.")]
            for s in sights:
                body.append(f"{sname(s)} je {dist(s['near']['m'], lang)} od poti {near_label(town, s['near']['route'], lang)}.")
            out["sights"] = {"title": "Kaj videti ob poti", "body": " ".join(body)}
    out["places"] = {"_note": "One line per place, keyed by the start of its id, written from the place's own website. None yet: a card shows its type and distance until someone writes one."}
    return out


DASH = re.compile(r"[–—]|\s-\s|\s-|-\s")


def main():
    force = "--force" in sys.argv
    reg = json.load(open(os.path.join(TOWNS_DIR, "_eu_wave1.json"), encoding="utf-8"))
    facts = json.load(open(os.path.join(TOWNS_DIR, "_eu_facts.json"), encoding="utf-8"))
    for t in reg["towns"]:
        folder = os.path.join(TOWNS_DIR, t["slugs"]["en"])
        town = json.load(open(os.path.join(folder, "data.json"), encoding="utf-8"))
        for lang in ("en", "de", "sl"):
            file = os.path.join(folder, f"text.{lang}.json")
            old = {}
            if os.path.exists(file):
                old = json.load(open(file, encoding="utf-8"))
                if old.get("status") == "published" or not force:
                    continue
            text = draft(town, facts, lang)
            # Hand-written fields survive a redraft.
            for key in ("seoDescription", "seoTitle"):
                if key in old:
                    text[key] = old[key]
            flat = json.dumps({k: v for k, v in text.items() if not k.startswith("_") and k != "places"}, ensure_ascii=False)
            if DASH.search(flat.replace("\\u2013", "–")):
                print(f"   ! {t['slugs']['en']} {lang}: a dash in the text: {DASH.search(flat).group(0)!r}")
            json.dump(text, open(file, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print(t["slugs"]["en"], "drafted")


if __name__ == "__main__":
    main()
