/**
 * Route names a rider recognises (Jakob, 2026-12-11: "no normal user searches for D2"). Page
 * text, titles, cards and meta descriptions name a route by its real name ("Sava Cycle Route",
 * "Parenzana", "Wörthersee Radweg") or, when the route has none, by where it goes ("Kranj to
 * Kamnik"). Network codes (D2, G7, LG-1, R4, FVG 3, K13) are not shown as names. The code stays
 * in the data and in structured data; the one place a page may show it is the route page's
 * signage line, because the code is what the signs on the road say.
 *
 * EuroVelo keeps its number: "EuroVelo 9" is the name riders use and search.
 */

const { placeName, slSpan, slGenitive } = require("./place-names");

/** Publisher names looked up by hand (K1 to K15 of Slovenian Istria): Slovenian pages use name_sl. */
const PUBLISHED = new Map(
  (require("../../content/signed-routes/_names.json").routes || [])
    .filter((r) => r.name && !r.hide)
    .map((r) => [r.name, r]),
);

/** Codes in names: "D2", "D 6", "G-12", "LG-1", "L-041", "R1B", "FVG 3/d", "FVG2b", "K13", "LAS-8", "EV9". */
const CODE = /\b(?:FVG ?\d+[a-z]?(?:\/[a-z])?|LAS-?\d+|LG ?-?\d+|EV ?\d{1,2}|RA\d+[A-Z]?|[DGKLR] ?-?\d{1,3}[A-K]?)\b/;
const CODE_G = new RegExp(CODE.source, "g");

/**
 * Proper names that need a fixed form per language, keyed by the network code. The whole D2
 * (Rateče to Brežice) is the Sava Cycle Route and the whole D8 the Spa Cycle Route, also where
 * a mapped piece carries only its places ("Rateče–Jesenice–Kranj–Ljubljana", "Ptuj–Polčane").
 */
const BY_CODE = {
  D2: { en: "Sava Cycle Route", sl: "Savska kolesarska pot", de: "Save-Radweg" },
  D8: { en: "Spa Cycle Route", sl: "Zdraviliška kolesarska pot", de: "Bäder-Radweg" },
  // No proper name; named by what it passes, as its route page is (riders search Bled and Bohinj).
  G2: { en: "Bled and Bohinj cycle route", sl: "Kolesarska pot mimo Bleda in Bohinja", de: "Radroute über Bled und Bohinj" },
};

/** Slovenian proper names in English and German; the Slovenian page keeps the original. */
const NAMES = {
  "Savska kolesarska pot": { en: "Sava Cycle Route", de: "Save-Radweg" },
  "Zdraviliška kolesarska pot": { en: "Spa Cycle Route", de: "Bäder-Radweg" },
  "Soška kolesarska pot": { en: "Soča Cycle Route", de: "Soča-Radweg" },
  "Murska kolesarska pot": { en: "Mura Cycle Route", de: "Mur-Radweg" },
  "Dravska kolesarska pot": { en: "Drava Cycle Route", de: "Drau-Radweg" },
};

/** "Koper–Sečovlje" lists stops; "EuroVelo 8 – Mediterranean Route" (spaced dash) is a title. */
const STOPS = /(?<! )[–—](?! )/;

/** The network code of a route ("D2", "FVG 3"), or "" when it has none. */
function routeCode(route) {
  return String((route && route.code) || "").trim();
}

function normCode(code) {
  return String(code || "").replace(/[\s-]/g, "").toUpperCase();
}

/** A name with its codes taken out: "Drauradweg R1" → "Drauradweg", "FVG 2 Ciclovia del Mare Adriatico" → "Ciclovia del Mare Adriatico". */
function stripCodes(name) {
  return String(name || "")
    .replace(/\s*-\s*Nr\.\s*\d+$/i, "")
    .replace(CODE_G, " ")
    .replace(/^[\s:·,–—/-]+|[\s:·,–—/-]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** True when a name is a list of stops ("Kranj–Cerklje na Gorenjskem–Kamnik"). */
/** Words that make a part a route's title, not a place ("Kolesarska Jakobova pot–Gorenjska veja"). */
const TITLE_WORDS = /\b(?:pot|veja|krak|kolesarska|route|trail|path|radweg|weg|ciclovia|staza|tour|runde)\b/i;

function isStops(name) {
  const parts = String(name || "").split(STOPS);
  return parts.length > 1 && parts.every((p) => p.trim() && !/\s[–—]\s/.test(p) && !TITLE_WORDS.test(p));
}

function stopsOf(name) {
  return String(name || "")
    .replace(/\bLj\.\s*Vič(?![\p{L}])/gu, "Ljubljana Vič")
    .replace(/\bBohinska Bistrica\b/g, "Bohinjska Bistrica")
    .split(STOPS)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** "Kranj to Kamnik" / "od Kranja do Kamnika" / "Kranj bis Kamnik" for a list of stops. */
function spanName(from, to, lang) {
  // "SLO/AT border" in the data: the route ends at the Austrian border.
  if (/border/i.test(to)) {
    if (lang === "sl") return `od ${slGenitive(from) || `kraja ${placeName(from, "sl")}`} do avstrijske meje`;
    return lang === "de" ? `${placeName(from, "de")} bis zur österreichischen Grenze` : `${placeName(from, lang)} to the Austrian border`;
  }
  if (lang === "sl") return slSpan(from, to);
  const a = placeName(from, lang);
  const b = placeName(to, lang);
  return lang === "de" ? `${a} bis ${b}` : `${a} to ${b}`;
}

/** A loop that starts and ends in one place: "Loop from Rudnik" / "Krog od Rudnika" / "Runde ab Rudnik". */
function loopName(place, lang) {
  if (lang === "sl") return `Krog od ${slGenitive(place) || `kraja ${placeName(place, "sl")}`}`;
  return lang === "de" ? `Runde ab ${placeName(place, "de")}` : `Loop from ${placeName(place, lang)}`;
}

/** "EuroVelo 8 – Mediterranean Route, Croatian part" → "EuroVelo 8, Mediterranean Route". */
function euroVelo(name, code) {
  const n = String(name || "");
  const num = (n.match(/EuroVelo\s*(\d{1,2})/i) || normCode(code).match(/^EV(\d{1,2})$/) || [])[1];
  if (!num) return "";
  const title = n
    .replace(/EuroVelo\s*\d{1,2}/i, "")
    .replace(/^[\s:–—-]+/, "")
    .replace(/,\s*(?:\w+\s+)?(?:part|stage)\b.*$/i, "")
    .replace(/^in\s+\w+$|\s+in\s+\w+$/i, "")
    .trim();
  return title ? `EuroVelo ${num}, ${title}` : `EuroVelo ${num}`;
}

/**
 * The name to show for a route, in the page's language, with no network code and no dash.
 * Returns "" when the route has no name beyond its code: the caller then says what kind of
 * route it is ("local cycle route") instead of showing a code.
 */
function riderName(route, lang = "en") {
  const code = routeCode(route);
  const raw = String((route && (route.name || route.official_name)) || "").trim();
  const fixed = BY_CODE[normCode(code)];
  if (fixed) return fixed[lang] || fixed.en;
  const ev = /^EV\d/i.test(normCode(code)) || /EuroVelo/i.test(raw) ? euroVelo(raw, code) : "";
  if (ev) return ev;
  if (!raw || normCode(raw) === normCode(code)) return "";
  if (isStops(raw)) {
    const stops = stopsOf(raw);
    if (stops.length > 2 && stops[0] === stops[stops.length - 1]) return loopName(stops[0], lang);
    if (stops.length > 1) return spanName(stops[0], stops[stops.length - 1], lang);
  }
  const clean = stripCodes(raw)
    .replace(/\s+[-–—]\s+/g, ": ")
    .replace(/\s*[–—]\s*/g, ", ");
  if (!clean || /^\d+$/.test(clean)) return "";
  const published = PUBLISHED.get(raw) || PUBLISHED.get(clean);
  if (published && lang === "sl" && published.name_sl) return published.name_sl.replace(/\s+[-–—]\s+/g, ": ");
  const known = NAMES[clean];
  if (known && lang !== "sl") return known[lang] || known.en;
  return clean;
}

/** True when text shows a network code as a name (for tests and checks). */
function hasCode(text) {
  return CODE.test(String(text || ""));
}

module.exports = { riderName, stripCodes, hasCode, spanName, routeCode, CODE, BY_CODE, NAMES };
