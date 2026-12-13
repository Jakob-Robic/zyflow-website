/**
 * Place names in the page's language: one map for every Slovenian page (town pages, signed
 * route pages, region pages). Data files are written with native names (Villach, Trieste,
 * Pula); a Slovenian page shows the well established Slovenian name (Beljak, Trst, Pulj) and
 * uses its genitive after "od" / "do" ("od Gorice do Šmohorja"). Names without a well
 * established Slovenian form stay as they are (Ossiach, Pörtschach, Lignano Sabbiadoro) and
 * take "kraja" in a span ("od kraja Oberdrauburg do Labota").
 *
 * Town pages abroad add their own name per language from data.json (names.sl), so a town that
 * gets a page is covered without an entry here; this list holds the rest and the genitives.
 */

/** Native (or official) name → [Slovenian name, Slovenian genitive]. Only well established exonyms. */
const SL = {
  // Carinthia
  Villach: ["Beljak", "Beljaka"],
  Klagenfurt: ["Celovec", "Celovca"],
  "Klagenfurt am Wörthersee": ["Celovec", "Celovca"],
  Hermagor: ["Šmohor", "Šmohorja"],
  "Hermagor-Pressegger See": ["Šmohor", "Šmohorja"],
  Arnoldstein: ["Podklošter", "Podkloštra"],
  Lavamünd: ["Labot", "Labota"],
  Völkermarkt: ["Velikovec", "Velikovca"],
  Ferlach: ["Borovlje", "Borovelj"],
  Bleiburg: ["Pliberk", "Pliberka"],
  Wolfsberg: ["Volšperk", "Volšperka"],
  Finkenstein: ["Bekštanj", "Bekštanja"],
  "Finkenstein am Faaker See": ["Bekštanj", "Bekštanja"],
  "Velden am Wörther See": ["Vrba", "Vrbe"],
  "Spittal an der Drau": ["Špital ob Dravi", "Špitala ob Dravi"],
  "St. Kanzian am Klopeiner See": ["Škocjan v Podjuni", "Škocjana v Podjuni"],
  "Sankt Kanzian am Klopeiner See": ["Škocjan v Podjuni", "Škocjana v Podjuni"],
  Salzburg: ["Salzburg", "Salzburga"],
  // Friuli Venezia Giulia
  Trieste: ["Trst", "Trsta"],
  Gorizia: ["Gorica", "Gorice"],
  Muggia: ["Milje", "Milj"],
  Cormons: ["Krmin", "Krmina"],
  "Gradisca d'Isonzo": ["Gradišče ob Soči", "Gradišča ob Soči"],
  Grado: ["Gradež", "Gradeža"],
  Pontebba: ["Tablja", "Tablje"],
  Tarvisio: ["Trbiž", "Trbiža"],
  Udine: ["Videm", "Vidma"],
  Monfalcone: ["Tržič", "Tržiča"],
  "Cividale del Friuli": ["Čedad", "Čedada"],
  Aquileia: ["Oglej", "Ogleja"],
  "Duino-Aurisina": ["Devin Nabrežina", "Devina Nabrežine"],
  "Duino Aurisina": ["Devin Nabrežina", "Devina Nabrežine"],
  "San Dorligo della Valle-Dolina": ["Dolina", "Doline"],
  "Monrupino-Repentabor": ["Repentabor", "Repentabra"],
  // Istria (Croatian names are the Slovenian ones, except Pula)
  Pula: ["Pulj", "Pulja"],
  "Pula - Pola": ["Pulj", "Pulja"],
  Capodistria: ["Koper", "Kopra"],
  // Bilingual municipalities on the Slovenian coast read in Slovenian on Slovenian pages.
  "Koper / Capodistria": ["Koper", "Kopra"],
  "Izola / Isola": ["Izola", "Izole"],
  "Piran / Pirano": ["Piran", "Pirana"],
  "Ankaran / Ancarano": ["Ankaran", "Ankarana"],
};

/** Slovenian nominative → genitive, for names that are already Slovenian (or kept). */
const SL_GEN = {
  Poreč: "Poreča",
  Umag: "Umaga",
  Buje: "Buj",
  Rovinj: "Rovinja",
  Labin: "Labina",
  Buzet: "Buzeta",
  Novigrad: "Novigrada",
  Vrsar: "Vrsarja",
  Medulin: "Medulina",
  Vodnjan: "Vodnjana",
  Pazin: "Pazina",
  Motovun: "Motovuna",
  Grožnjan: "Grožnjana",
  Koper: "Kopra",
  Izola: "Izole",
  Piran: "Pirana",
  Portorož: "Portoroža",
  Ljubljana: "Ljubljane",
  Maribor: "Maribora",
  Celje: "Celja",
  Kranj: "Kranja",
  Bled: "Bleda",
  Bohinj: "Bohinja",
  Tržič: "Tržiča",
  Jezersko: "Jezerskega",
  Radovljica: "Radovljice",
  Jesenice: "Jesenic",
  "Kranjska Gora": "Kranjske Gore",
  Bovec: "Bovca",
  Kobarid: "Kobarida",
  Tolmin: "Tolmina",
  "Nova Gorica": "Nove Gorice",
  Ajdovščina: "Ajdovščine",
  Sežana: "Sežane",
  Postojna: "Postojne",
  Ptuj: "Ptuja",
  Brežice: "Brežic",
  "Novo mesto": "Novega mesta",
  Kamnik: "Kamnika",
  Medvode: "Medvod",
  Dravograd: "Dravograda",
  // Ends of signed routes named by their stops (route-names.js, 2026-12-11).
  Rateče: "Rateč",
  Lesce: "Lesc",
  "Most na Soči": "Mosta na Soči",
  "Bohinjska Bistrica": "Bohinjske Bistrice",
  Mojstrana: "Mojstrane",
  Moste: "Most",
  Krnica: "Krnice",
  "Slovenski Javornik": "Slovenskega Javornika",
  Križe: "Križ",
  Križ: "Križa",
  Velesovo: "Velesovega",
  Podblica: "Podblice",
  Cerkno: "Cerknega",
  "Zali Log": "Zalega Loga",
  Žiri: "Žirov",
  "Šentjošt nad Horjulom": "Šentjošta nad Horjulom",
  "Polhov Gradec": "Polhovega Gradca",
  Želin: "Želina",
  Ljubelj: "Ljubelja",
  Sečovlje: "Sečovelj",
  Vrhnika: "Vrhnike",
  Podlipa: "Podlipe",
  Pokojišče: "Pokojišča",
  "Dolenja Pirošica": "Dolenje Pirošice",
  Obrežje: "Obrežja",
  Martinje: "Martinja",
  Pince: "Pinc",
  Robič: "Robiča",
  Jelšane: "Jelšan",
  Cmurek: "Cmureka",
  Sevnica: "Sevnice",
  Škofljica: "Škofljice",
  Petrina: "Petrine",
  Pesnica: "Pesnice",
  Lenart: "Lenarta",
  "Moravske Toplice": "Moravskih Toplic",
  Ormož: "Ormoža",
  "Ljubljana Vič": "Ljubljane Vič",
  Planina: "Planine",
  Vižmarje: "Vižmarij",
  Trboje: "Trboj",
  Šentvid: "Šentvida",
  Sora: "Sore",
  Podutik: "Podutika",
  Mekinje: "Mekinj",
  "Kamniška Bistrica": "Kamniške Bistrice",
  Domžale: "Domžal",
  Slivna: "Slivne",
  "Babna Gorica": "Babne Gorice",
  Rudnik: "Rudnika",
  Struge: "Strug",
  Litija: "Litije",
  Otočec: "Otočca",
  Idrija: "Idrije",
  "Brezovica pri Ljubljani": "Brezovice pri Ljubljani",
  "Škofja Loka": "Škofje Loke",
  "Zgornja Sorica": "Zgornje Sorice",
  Sorica: "Sorice",
  "SLO/AT border": "",
  "Zgornje Jezersko": "Zgornjega Jezerskega",
  Vinica: "Vinice",
  Osilnica: "Osilnice",
  Velenje: "Velenja",
  Mozirje: "Mozirja",
  "Zagorje ob Savi": "Zagorja ob Savi",
  Vransko: "Vranskega",
  Brestanica: "Brestanice",
  Šentjur: "Šentjurja",
  "Dolenjske Toplice": "Dolenjskih Toplic",
  "Rogaška Slatina": "Rogaške Slatine",
  Polčane: "Poljčan",
  Šentilj: "Šentilja",
  "Središče ob Dravi": "Središča ob Dravi",
};

/** Bilingual official names ("Buje - Buie", "Rovinj - Rovigno") read as their first, Croatian part. */
const bilingual = (name) => String(name || "").replace(/\s+-\s+.*$/, "");

/** Town pages register their names here (towns.js), so a town with a page wins. */
const pages = [];
function registerTowns(list) {
  pages.length = 0;
  for (const town of list) {
    if (!town.names) continue;
    pages.push({ keys: [town.name, town.official_name, town.names.en, town.names.de].filter(Boolean), names: town.names, slLoc: town.sl_loc || "" });
  }
}

function pageFor(name) {
  return pages.find((p) => p.keys.includes(name) || p.keys.includes(bilingual(name)));
}

/** The name a page in this language shows for a place ("Villach" → "Beljak" in Slovenian). */
function placeName(name, lang) {
  if (!name) return name;
  const page = pageFor(name);
  if (page && page.names[lang]) return page.names[lang];
  if (lang === "sl") {
    const hit = SL[name] || SL[bilingual(name)];
    if (hit) return hit[0];
  }
  return name;
}

/** "v Gorici", "na Vrbi": where a place is, in Slovenian, when a town page gives it; else "". */
function slLocative(name) {
  const sl = placeName(name, "sl");
  const page = pages.find((p) => p.names.sl === sl && p.slLoc && !/^v (?:kraju|občini) /.test(p.slLoc));
  return page ? page.slLoc : "";
}

/** Slovenian genitive of a name as a Slovenian page shows it, or "" when there is none on file. */
function slGenitive(name) {
  const sl = placeName(name, "sl");
  const hit = Object.values(SL).find(([nom]) => nom === sl);
  return (hit && hit[1]) || SL_GEN[sl] || "";
}

/** "od Gorice do Šmohorja", "od kraja Oberdrauburg do Labota". Names go through placeName first. */
function slSpan(from, to) {
  const [a, b] = slSpanParts(from, to);
  return `od ${a} do ${b}`;
}

/** The two halves of slSpan: ["Gorice", "kraja Sacile"]. */
function slSpanParts(from, to) {
  const part = (name) => slGenitive(name) || `kraja ${placeName(name, "sl")}`;
  return [part(from), part(to)];
}

/** True when two names are one place ("Hermagor" and "Hermagor-Pressegger See"). */
function samePlace(a, b, lang = "en") {
  return placeName(a, lang) === placeName(b, lang);
}

/** Every native name with a Slovenian form on file: what a Slovenian page should not show. */
function nativeNamesWithSlovenian() {
  const out = new Map();
  for (const [native, [sl]] of Object.entries(SL)) if (native !== sl) out.set(native, sl);
  for (const p of pages) {
    const sl = p.names.sl;
    for (const key of p.keys) if (sl && key !== sl && bilingual(key) !== sl) out.set(key, sl);
  }
  return out;
}

/** A municipality name without a spaced dash: "Hoče - Slivnica" reads "Hoče-Slivnica" (no dash in page text). */
function tidyTownName(name) {
  return typeof name === "string" ? name.replace(/\s+[-–—]\s+/g, "-") : name;
}

/** Small words that stay lower case inside a recased name ("Cicli Cuk di Cefarin Nicola"). */
const SMALL = new Set(["di", "de", "del", "della", "da", "dei", "in", "na", "pri", "ob", "v", "s", "and", "und", "am", "an", "im"]);
/** Acronyms and legal forms that keep their capitals. */
const ACRONYMS = new Set(["BBQ", "EV", "GMBH", "KG", "OG", "SRL", "SNC", "SAS", "SPA", "DOO", "AG", "UK", "EU"]);

/**
 * A place name written all in capitals, in the case people write it ("MONTE ZARO" → "Monte Zaro",
 * "PIZZERIA&GRILL KRAPEK" → "Pizzeria&Grill Krapek"), as route names are recased. Names with any
 * lower case word stay as they are, except legal forms (s.p., d.o.o.); acronyms (BBQ, B&B) stay.
 */
function tidyPlaceName(name) {
  // "Sunrose 7 - Heritage Boutique Hotel" reads "Sunrose 7, Heritage Boutique Hotel": no dash in page text.
  const text = String(name || "").replace(/\s+[-–—]\s+/g, ", ");
  const words = (text.match(/[^\W\d_]{2,}/gu) || []).filter((w) => !/^(?:sp|doo)$/i.test(w));
  if (words.length < 2 || words.some((w) => w !== w.toUpperCase())) return text;
  let first = true;
  return text.replace(/[^\W\d_]+/gu, (word) => {
    const isFirst = first;
    first = false;
    if (word.length === 1 || word !== word.toUpperCase() || ACRONYMS.has(word)) return word;
    const low = word.toLowerCase();
    if (!isFirst && SMALL.has(low)) return low;
    return low.charAt(0).toUpperCase() + low.slice(1);
  });
}

module.exports = { tidyTownName, tidyPlaceName, slLocative, placeName, slGenitive, slSpan, slSpanParts, samePlace, registerTowns, nativeNamesWithSlovenian, bilingual };
