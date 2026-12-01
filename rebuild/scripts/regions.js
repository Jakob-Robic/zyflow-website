/**
 * Region and riding-area pages (/cycling/<region>, /sl/kolesarjenje/<region>): one page per
 * statistical region (Gorenjska) and per riding area the way riders search for it (Julian Alps),
 * built from content/regions/<slug>/data.json (scripts/content-engine/export_region.py) and the
 * hand-written text.<lang>.json next to it. Same gate as towns: a language builds when its text
 * says "status": "published", or in a preview with TOWNS_DRAFTS=true. A page with no text yet
 * still renders in a preview from generated lines, so every region can be read before writing.
 *
 * Board approved by Jakob on 2026-11-29 (_notes/region-pages-board/make_regions.py).
 */
const fs = require("fs");
const path = require("path");
const towns = require("./towns");
const signed = require("./signed-routes");

const { esc, cap, listAnd, listAndSl, shortHours, usefulDesc, longDate, shortDate, infoCard, cardSection, TEXT: TOWN_TEXT } = towns.parts;
const places = () => require("./routes-places");

const REPO_ROOT = path.join(__dirname, "..", "..");
const REGIONS_DIR = process.env.REGIONS_CONTENT || path.join(REPO_ROOT, "content/regions");
const LANGS = ["en", "de", "sl"];
const COLORS = ["#2563EB", "#7C3AED", "#E8590C", "#0F9D58", "#D6336C", "#0891B2", "#B45309", "#4F46E5", "#059669", "#DC2626", "#9333EA", "#0D9488"];
const LONG_LEVELS = new Set(["International route", "National route", "Regional route"]);
const MONTHS = {
  en: "January February March April May June July August September October November December".split(" "),
  sl: "januar februar marec april maj junij julij avgust september oktober november december".split(" "),
  de: "Januar Februar März April Mai Juni Juli August September Oktober November Dezember".split(" "),
};
const listAndDe = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} und ${items[items.length - 1]}` : items[0] || "");

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function slPl(n, [one, two, few, many]) {
  const m = n % 100;
  return `${n} ${m === 1 ? one : m === 2 ? two : m === 3 || m === 4 ? few : many}`;
}

const TEXT = {
  en: {
    eyebrow: (r) => `Cycling in ${r.nameIn}, ${r.countryLabel}`,
    title: (r) => `${r.name} <br />by bike`,
    seoTitle: (r) => `Cycling in ${r.nameIn}: routes, towns and when to go | Zyflow`,
    seoDescription: (r) =>
      `Cycling in ${r.nameIn}, ${r.countryLabel}: ${plural(r.counts.routes, "signed route", "signed routes")}, ${r.counts.stays} places to stay, where to base yourself and the best months to ride.`,
    sub: (r) => `Know where to base yourself in ${r.nameIn}, which routes to ride and when to come.`,
    intro: (r) => [
      `Signed cycle routes cross ${r.nameIn}, from long rides to short local loops. Pick a town to start from, and the pages below show where to sleep, eat and refill on the way.`,
    ],
    cta: "Pick a base",
    ctaArea: "See the routes",
    cardLabel: (r) => (r.kind === "region" ? `Region · ${plural(r.counts.municipalities, "municipality", "municipalities")}` : `Area · ${listAnd(r.regionNames)}`),
    cardTitle: (r) => `${plural(r.baseTowns.length, "town", "towns")} · ${plural(r.counts.routes, "route", "routes")}`,
    cardDate: (r) => `${r.counts.stays} stays · ${r.counts.water} water`,
    asideTitle: (r) => `In ${r.nameIn}:`,
    aside: (r) => [
      plural(r.counts.routes, "signed cycle route", "signed cycle routes"),
      ...(r.rides.length ? [plural(r.rides.length, "ride written up by Zyflow", "rides written up by Zyflow")] : []),
      plural(r.counts.stays, "place to stay", "places to stay"),
      plural(r.counts.food, "place to eat", "places to eat"),
      plural(r.counts.water, "water point", "water points"),
      plural(r.baseTowns.length, "town with its own page", "towns with their own page"),
    ],
    asideNote: "Every stop, opening hours and the map are in the app.",
    getApp: "Get the app",
    mosaicLabel: (r) => `${cap(r.nameIn)} in pictures`,
    basesTitle: "Pick your base",
    basesBody: (r) => `Each town below has its own page with routes, places to stay and eat, water and repair.`,
    basesTitleArea: "Where to base yourself",
    routesTitle: (r) => `Cycle routes in ${r.nameIn}`,
    routesBody: (r) =>
      towns.parts.variant(`${r.slug}:routes`, [
        `Long rides and local routes cross ${r.nameIn}. Routes with a Zyflow page show every stay, café and water point along the way.`,
        `Pick a long ride or a short local route in ${r.nameIn}. Routes with a Zyflow page show every stay, café and water point on the way.`,
      ]),
    longRoutes: "Long-distance routes",
    localRoutes: "Local routes",
    inArea: (r) => ` · in ${r.nameIn}`,
    kmIn: (km, r) => `${km} km in ${r.nameIn}`,
    viewRoute: "View route",
    through: (names) => `Through ${listAnd(names)}.`,
    ridesTitle: "Rides we wrote up",
    ridesBody: (r) => `Day rides in ${r.nameIn}, ridden and described by us with the climbs, the stops and where to eat.`,
    areasTitle: (r) => `Riding areas in ${r.nameIn}`,
    areasBody: "Riders don't plan by region borders. These pages cover an area the way you'd ride it, even where it crosses into the next region.",
    regionsTitle: "Part of these regions",
    regionsBody: (r) => `${r.nameIn} covers parts of ${listAnd(r.regionNames)}. The region pages list every town and route in each.`,
    viewArea: "View area",
    viewRegion: "View region",
    townsCount: (n) => plural(n, "town", "towns"),
    routesCount: (n) => plural(n, "route", "routes"),
    stays: (n) => `${n} stays`,
    water: " · water points",
    viewTown: "View town",
    seasonTitle: (r) => `When to ride in ${r.nameIn}`,
    seasonBody: (r, best) => `${best} are the best months to ride, with day highs between 17° and 27°.`,
    bestMonths: "Best months",
    bestSub: "Day highs of 17° to 27°",
    warmest: "Warmest",
    wettest: "Wettest",
    days: (n) => `${n} days`,
    and: " and ",
    to: " to ",
    keyGood: "Day high, best months",
    keyOther: "Day high, other months",
    keyRain: "Wet days",
    colLabel: (m, high, wet) => `${m}: ${high}° day high, ${wet} wet days`,
    tipHigh: (h) => `${h}° day high`,
    tipWet: (w) => `${w} wet days`,
    chartLabel: (place) => `Average day high and wet days per month in ${place}`,
    tableMonth: "Month",
    tableHigh: "Day high",
    tableWet: "Wet days",
    seasonNote: (place) => `Average day high and days with 1 mm of rain or more, ${place}, 2016 to 2025 (Open-Meteo). Green: the best months to ride.`,
    gettingTitle: (r) => `Getting to ${r.nameIn}`,
    staysTitle: "Stays right on a route",
    staysBody: (r) => `Places to stay within 100 metres of a signed route, so you roll out of the door and onto the signs. Every place to stay in ${r.nameIn} is in the app.`,
    partnersTitle: "Made with local partners",
    partnersBody: "Routes and stops checked with the people who look after them.",
    faqTitle: "Common questions",
    faq: (r) => [
      {
        q: `Which signed cycle routes cross ${r.nameIn}?`,
        a: r.longRoutes.length
          ? `The long rides are ${listAnd(r.longRoutes.slice(0, 5).map((x) => x.label))}. ${r.localRoutes.length ? "Local routes add shorter days between the towns." : ""}`.trim()
          : `Local signed routes run through ${r.nameIn}, good for shorter days between the towns.`,
      },
      ...(r.baseTowns.length
        ? [{ q: `Where should I stay for cycling in ${r.nameIn}?`, a: `Pick from ${listAnd(r.baseTowns.map((t) => t.name))}. Each has its own page with places to stay close to a signed route.` }]
        : []),
      { q: `When is the best time to cycle in ${r.nameIn}?`, a: `${r.bestSpan}. Day highs then usually sit between 17° and 27°.` },
      { q: `Where can I fill my water bottle in ${r.nameIn}?`, a: `At the public water points along the way. The app shows every one in ${r.nameIn} on the map, so you see the next refill before you need it.` },
    ],
    report: "Something wrong on this page?",
    reportLink: "Tell us",
    llms: (r, url) => `- [Cycling in ${r.nameIn}](${url}): ${r.kind === "region" ? "region" : "riding area"}, ${plural(r.counts.routes, "signed route", "signed routes")}, ${r.counts.stays} places to stay, ${r.counts.water} water points, best months to ride.`,
  },
  sl: {
    eyebrow: (r) => `Kolesarjenje: ${r.name}, ${r.countryLabel}`,
    title: (r) => `${r.name} <br />s kolesom`,
    seoTitle: (r) => `Kolesarjenje: ${r.name}, poti, kraji in kdaj iti | Zyflow`,
    seoDescription: (r) =>
      `Kolesarjenje: ${r.name}. ${slPl(r.counts.routes, ["označena pot", "označeni poti", "označene poti", "označenih poti"])}, ${slPl(r.counts.stays, ["prenočišče", "prenočišči", "prenočišča", "prenočišč"])}, kje se nastaniti in najboljši meseci za kolo.`,
    sub: (r) => `Kje se nastaniti, katere poti prevoziti in kdaj priti.`,
    intro: (r) => [
      "Čez območje vodijo označene kolesarske poti, od dolgih voženj do kratkih lokalnih krogov. Izberi kraj za izhodišče, strani spodaj pa pokažejo, kje prespati, jesti in natočiti vodo.",
    ],
    cta: "Izberi izhodišče",
    ctaArea: "Poglej poti",
    cardLabel: (r) => (r.kind === "region" ? `Regija · ${slPl(r.counts.municipalities, ["občina", "občini", "občine", "občin"])}` : `Območje · ${listAndSl(r.regionNames)}`),
    cardTitle: (r) => `${slPl(r.baseTowns.length, ["kraj", "kraja", "kraji", "krajev"])} · ${slPl(r.counts.routes, ["pot", "poti", "poti", "poti"])}`,
    cardDate: (r) => `${r.counts.stays} prenočišč · ${r.counts.water} pitnikov`,
    asideTitle: () => "Na območju:",
    aside: (r) => [
      slPl(r.counts.routes, ["označena kolesarska pot", "označeni kolesarski poti", "označene kolesarske poti", "označenih kolesarskih poti"]),
      ...(r.rides.length ? [slPl(r.rides.length, ["tura, ki smo jo opisali", "turi, ki smo ju opisali", "ture, ki smo jih opisali", "tur, ki smo jih opisali"])] : []),
      slPl(r.counts.stays, ["prenočišče", "prenočišči", "prenočišča", "prenočišč"]),
      slPl(r.counts.food, ["gostilna ali kavarna", "gostilni ali kavarni", "gostilne ali kavarne", "gostiln in kavarn"]),
      slPl(r.counts.water, ["pitnik", "pitnika", "pitniki", "pitnikov"]),
      slPl(r.baseTowns.length, ["kraj s svojo stranjo", "kraja s svojo stranjo", "kraji s svojo stranjo", "krajev s svojo stranjo"]),
    ],
    asideNote: "Vsi postanki, delovni časi in zemljevid so v aplikaciji.",
    getApp: "Prenesi aplikacijo",
    mosaicLabel: (r) => `${r.name} v slikah`,
    basesTitle: "Izberi izhodišče",
    basesBody: () => "Vsak kraj spodaj ima svojo stran s potmi, prenočišči, gostilnami, pitniki in servisi.",
    basesTitleArea: "Kje se nastaniti",
    routesTitle: () => "Kolesarske poti na območju",
    routesBody: (r) =>
      towns.parts.variant(`${r.slug}:routes`, [
        "Čez območje vodijo daljinske in lokalne poti. Poti s svojo stranjo na Zyflowu pokažejo vsa prenočišča, kavarne in pitnike ob poti.",
        "Izberi dolgo vožnjo ali krajšo lokalno pot. Poti s svojo stranjo na Zyflowu pokažejo vsa prenočišča, kavarne in pitnike ob poti.",
      ]),
    longRoutes: "Daljinske poti",
    localRoutes: "Lokalne poti",
    inArea: () => " · na območju",
    kmIn: (km, r) => `${km} km ${r.written && r.written.nameIn ? r.written.nameIn : "na območju"}`,
    viewRoute: "Poglej pot",
    through: (names) => `Skozi ${listAndSl(names)}.`,
    ridesTitle: "Ture, ki smo jih opisali",
    ridesBody: () => "Enodnevne ture, ki smo jih prevozili in opisali, z vzponi, postanki in tem, kje se dobro je.",
    areasTitle: () => "Kolesarska območja v regiji",
    areasBody: "Kolesarji ne načrtujejo po mejah regij. Te strani opišejo območje tako, kot ga prevoziš, tudi kjer seže v sosednjo regijo.",
    regionsTitle: "Del teh regij",
    regionsBody: (r) => `Območje sega v ${listAndSl(r.regionNames)}. Strani regij naštejejo vse kraje in poti v vsaki.`,
    viewArea: "Poglej območje",
    viewRegion: "Poglej regijo",
    townsCount: (n) => slPl(n, ["kraj", "kraja", "kraji", "krajev"]),
    routesCount: (n) => slPl(n, ["pot", "poti", "poti", "poti"]),
    stays: (n) => `${n} prenočišč`,
    water: " · pitnikov",
    viewTown: "Poglej kraj",
    seasonTitle: () => "Kdaj kolesariti",
    seasonBody: (r, best) => `Najboljši meseci za kolo so ${best}, z dnevnimi najvišjimi temperaturami med 17° in 27°.`,
    bestMonths: "Najboljši meseci",
    bestSub: "Dnevno od 17° do 27°",
    warmest: "Najtopleje",
    wettest: "Najbolj mokro",
    days: (n) => slPl(n, ["dan", "dneva", "dnevi", "dni"]),
    and: " in ",
    to: " do ",
    keyGood: "Najvišja dnevna, najboljši meseci",
    keyOther: "Najvišja dnevna, drugi meseci",
    keyRain: "Deževni dnevi",
    colLabel: (m, high, wet) => `${m}: dnevno do ${high}°, ${wet} deževnih dni`,
    tipHigh: (h) => `dnevno do ${h}°`,
    tipWet: (w) => `${w} deževnih dni`,
    chartLabel: (place) => `Povprečna najvišja dnevna temperatura in deževni dnevi po mesecih, ${place}`,
    tableMonth: "Mesec",
    tableHigh: "Najvišja dnevna",
    tableWet: "Deževni dnevi",
    seasonNote: (place) => `Povprečna najvišja dnevna temperatura in dnevi z vsaj 1 mm dežja, ${place}, 2016 do 2025 (Open-Meteo). Zeleno: najboljši meseci za kolo.`,
    gettingTitle: () => "Kako pridete",
    staysTitle: "Prenočišča tik ob poti",
    staysBody: () => "Prenočišča do 100 metrov od označene poti: iz vrat greš naravnost na označeno pot. Vsa prenočišča so v aplikaciji.",
    partnersTitle: "Narejeno z lokalnimi partnerji",
    partnersBody: "Poti in postanke preverimo s tistimi, ki zanje skrbijo.",
    faqTitle: "Pogosta vprašanja",
    faq: (r) => [
      {
        q: "Katere označene kolesarske poti vodijo čez območje?",
        a: r.longRoutes.length
          ? `Dolge vožnje so ${listAndSl(r.longRoutes.slice(0, 5).map((x) => x.label))}. ${r.localRoutes.length ? "Lokalne poti dodajo krajše dneve med kraji." : ""}`.trim()
          : "Čez območje vodijo lokalne označene poti, primerne za krajše dneve med kraji.",
      },
      ...(r.baseTowns.length
        ? [{ q: "Kje se nastaniti za kolesarjenje?", a: `Izbiraš lahko med kraji ${listAndSl(r.baseTowns.map((t) => t.name))}. Vsak ima svojo stran s prenočišči blizu označene poti.` }]
        : []),
      { q: "Kdaj je najboljši čas za kolesarjenje?", a: `${cap(r.bestSpanSl)}. Takrat so dnevne najvišje temperature običajno med 17° in 27°.` },
      { q: "Kje lahko natočim vodo?", a: "Na javnih pitnikih ob poti. Aplikacija pokaže vse na območju, zato vidiš naslednjega, še preden ga potrebuješ." },
    ],
    report: "Je na strani kaj narobe?",
    reportLink: "Sporočite nam",
    llms: () => "",
  },
  de: {
    eyebrow: (r) => `Radfahren in ${r.nameIn}, ${r.countryLabel}`,
    title: (r) => `${r.name} <br />mit dem Rad`,
    seoTitle: (r) => `Radfahren in ${r.nameIn}: Routen, Orte und beste Zeit | Zyflow`,
    seoDescription: (r) =>
      `Radfahren in ${r.nameIn}, ${r.countryLabel}: ${r.counts.routes === 1 ? "1 beschilderte Route" : `${r.counts.routes} beschilderte Routen`}, ${r.counts.stays} Unterkünfte, wo du dich einquartierst und die besten Monate zum Fahren.`,
    sub: (r) => `Wo du dich in ${r.nameIn} einquartierst, welche Routen du fährst und wann du kommst.`,
    intro: (r) => [
      `${r.nameIn} hat ${r.counts.routes === 1 ? "eine beschilderte Radroute" : `${r.counts.routes} beschilderte Radrouten`} in ${r.counts.municipalities} Gemeinden, dazu ${r.counts.stays} Unterkünfte und ${r.counts.water} öffentliche Wasserstellen.`,
    ],
    cta: "Standort wählen",
    ctaArea: "Routen ansehen",
    cardLabel: (r) => (r.kind === "region" ? `Region · ${r.counts.municipalities} Gemeinden` : `Gebiet · ${listAndDe(r.regionNames)}`),
    cardTitle: (r) => `${r.baseTowns.length === 1 ? "1 Ort" : `${r.baseTowns.length} Orte`} · ${r.counts.routes === 1 ? "1 Route" : `${r.counts.routes} Routen`}`,
    cardDate: (r) => `${r.counts.stays} Unterkünfte · ${r.counts.water} Wasser`,
    asideTitle: (r) => `In ${r.nameIn}:`,
    aside: (r) => [
      r.counts.routes === 1 ? "1 beschilderte Radroute" : `${r.counts.routes} beschilderte Radrouten`,
      ...(r.rides.length ? [r.rides.length === 1 ? "1 von Zyflow beschriebene Tour" : `${r.rides.length} von Zyflow beschriebene Touren`] : []),
      `${r.counts.stays} Unterkünfte`,
      `${r.counts.food} Lokale`,
      `${r.counts.water} Wasserstellen`,
      r.baseTowns.length === 1 ? "1 Ort mit eigener Seite" : `${r.baseTowns.length} Orte mit eigener Seite`,
    ],
    asideNote: "Alle Stopps, Öffnungszeiten und die Karte findest du in der App.",
    getApp: "App holen",
    mosaicLabel: (r) => `${r.nameIn} in Bildern`,
    basesTitle: "Wähl deinen Standort",
    basesBody: () => "Jeder Ort unten hat eine eigene Seite mit Routen, Unterkünften, Lokalen, Wasser und Reparatur.",
    basesTitleArea: "Wo du dich einquartierst",
    routesTitle: (r) => `Radrouten in ${r.nameIn}`,
    routesBody: (r) =>
      `${r.counts.routes === 1 ? "Eine beschilderte Route führt" : `${r.counts.routes} beschilderte Routen führen`} durch ${r.nameIn}. Routen mit eigener Zyflow Seite zeigen jede Unterkunft, jedes Café und jede Wasserstelle unterwegs.`,
    longRoutes: "Fernrouten",
    localRoutes: "Lokale Routen",
    inArea: (r) => ` · in ${r.nameIn}`,
    kmIn: (km, r) => `${km} km in ${r.nameIn}`,
    viewRoute: "Route ansehen",
    through: (names) => `Durch ${listAndDe(names)}.`,
    ridesTitle: "Touren, die wir beschrieben haben",
    ridesBody: (r) => `Tagestouren in ${r.nameIn}, von uns gefahren und beschrieben, mit Anstiegen, Stopps und Einkehr.`,
    areasTitle: (r) => `Radgebiete in ${r.nameIn}`,
    areasBody: "Radfahrer planen nicht nach Regionsgrenzen. Diese Seiten zeigen ein Gebiet so, wie du es fährst, auch über die Grenze zur nächsten Region.",
    regionsTitle: "Teil dieser Regionen",
    regionsBody: (r) => `${r.nameIn} reicht in ${listAndDe(r.regionNames)}. Die Regionsseiten zeigen jeden Ort und jede Route darin.`,
    viewArea: "Gebiet ansehen",
    viewRegion: "Region ansehen",
    townsCount: (n) => (n === 1 ? "1 Ort" : `${n} Orte`),
    routesCount: (n) => (n === 1 ? "1 Route" : `${n} Routen`),
    stays: (n) => `${n} Unterkünfte`,
    water: " · Wasserstellen",
    viewTown: "Ort ansehen",
    seasonTitle: (r) => `Wann du in ${r.nameIn} fährst`,
    seasonBody: (r, best) => `${best} sind die besten Monate zum Fahren, mit Tageshöchstwerten zwischen 17° und 27°.`,
    bestMonths: "Beste Monate",
    bestSub: "Tageshöchstwerte von 17° bis 27°",
    warmest: "Am wärmsten",
    wettest: "Am nassesten",
    days: (n) => (n === 1 ? "1 Tag" : `${n} Tage`),
    and: " und ",
    to: " bis ",
    keyGood: "Tageshöchstwert, beste Monate",
    keyOther: "Tageshöchstwert, andere Monate",
    keyRain: "Regentage",
    colLabel: (m, high, wet) => `${m}: ${high}° am Tag, ${wet} Regentage`,
    tipHigh: (h) => `${h}° am Tag`,
    tipWet: (w) => `${w} Regentage`,
    chartLabel: (place) => `Durchschnittlicher Tageshöchstwert und Regentage pro Monat in ${place}`,
    tableMonth: "Monat",
    tableHigh: "Tageshöchstwert",
    tableWet: "Regentage",
    seasonNote: (place) => `Durchschnittlicher Tageshöchstwert und Tage mit mindestens 1 mm Regen, ${place}, 2016 bis 2025 (Open-Meteo). Grün: die besten Monate zum Fahren.`,
    gettingTitle: (r) => `Anreise nach ${r.nameIn}`,
    staysTitle: "Unterkünfte direkt an einer Route",
    staysBody: (r) => `Unterkünfte höchstens 100 Meter von einer beschilderten Route: aus der Tür und direkt auf die Schilder. Jede Unterkunft in ${r.nameIn} findest du in der App.`,
    partnersTitle: "Mit Partnern vor Ort",
    partnersBody: "Routen und Stopps, geprüft mit den Menschen, die sich um sie kümmern.",
    faqTitle: "Häufige Fragen",
    faq: (r) => [
      {
        q: `Welche beschilderten Radrouten führen durch ${r.nameIn}?`,
        a: r.longRoutes.length
          ? `Die Fernrouten sind ${listAndDe(r.longRoutes.slice(0, 5).map((x) => x.label))}. ${r.localRoutes.length ? `Dazu kommen ${r.localRoutes.length === 1 ? "eine lokale Route" : `${r.localRoutes.length} lokale Routen`}.` : ""}`.trim()
          : `${r.counts.routes === 1 ? "Eine lokale beschilderte Route führt" : `${r.counts.routes} lokale beschilderte Routen führen`} durch ${r.nameIn}.`,
      },
      ...(r.baseTowns.length
        ? [{ q: `Wo übernachte ich zum Radfahren in ${r.nameIn}?`, a: `Orte mit eigener Zyflow Seite sind ${listAndDe(r.baseTowns.map((t) => t.name))}. Jeder zeigt Unterkünfte nahe einer beschilderten Route.` }]
        : []),
      { q: `Wann ist die beste Zeit zum Radfahren in ${r.nameIn}?`, a: `${r.bestSpan} haben meist Tageshöchstwerte zwischen 17° und 27°.` },
      { q: `Wo kann ich in ${r.nameIn} meine Trinkflasche füllen?`, a: `${r.nameIn} hat ${r.counts.water} öffentliche Wasserstellen. Die App zeigt sie alle auf der Karte.` },
    ],
    report: "Stimmt etwas auf dieser Seite nicht?",
    reportLink: "Sag es uns",
    llms: () => "",
  },
};

/* ---------- loading ---------- */

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function loadRegions(dir = REGIONS_DIR) {
  const registryFile = path.join(dir, "_registry.json");
  if (!fs.existsSync(registryFile)) return [];
  return readJson(registryFile)
    .pages.map((entry) => {
      const folder = path.join(dir, entry.slug);
      const dataFile = path.join(folder, "data.json");
      if (!fs.existsSync(dataFile)) return null;
      const region = { ...readJson(dataFile), slugs: entry.slugs || {}, names: entry.name, text: {} };
      // The region's own photo (photos.json, chosen by a person): its hero and the photo on its
      // region card. One photo, one page (Jakob, 2026-12-01): a region never shows a town's photo
      // as its own; town photos appear here only as cards and mosaic tiles that link to the town.
      const photosFile = path.join(folder, "photos.json");
      region.photos = fs.existsSync(photosFile) ? readJson(photosFile) : {};
      for (const lang of LANGS) {
        const file = path.join(folder, `text.${lang}.json`);
        if (fs.existsSync(file)) region.text[lang] = readJson(file);
      }
      return region;
    })
    .filter(Boolean);
}

const REGIONS = loadRegions();

function regionBySlug(slug) {
  const region = REGIONS.find((r) => r.slug === slug);
  if (!region) throw new Error(`Unknown region: ${slug}`);
  return region;
}

function regionLangs(region) {
  const drafts = towns.showDrafts();
  if (drafts && !Object.keys(region.text).length) return ["en"];
  return LANGS.filter((lang) => {
    const text = region.text[lang];
    return text && (text.status === "published" || drafts);
  });
}

/** Regions outside Slovenia sit under their country hub, like their towns (/cycling/austria/carinthia). */
const regionPath = (region, lang) =>
  `${towns.TOWN_BASE[lang]}${region.country_slugs ? `/${region.country_slugs[lang] || region.country_slugs.en}` : ""}/${region.slugs[lang] || region.slug}`;
const regionCountry = (region) => region.country_id || "slovenia";

/** The built page for a statistical region by its database name (Gorenjska), for town breadcrumbs. */
function regionPageFor(dbRegion, lang) {
  const region = REGIONS.find((r) => r.kind === "region" && r.regions.length === 1 && r.regions[0] === dbRegion);
  if (!region || !regionLangs(region).includes(lang)) return null;
  return { name: region.names[lang] || region.names.en, path: regionPath(region, lang) };
}

/** The built region page with this slug (the route taxonomy uses the same ids: gorenjska, carinthia), for route breadcrumbs. */
function regionPageBySlug(slug, lang) {
  const region = REGIONS.find((r) => r.kind === "region" && r.slug === slug);
  if (!region || !regionLangs(region).includes(lang)) return null;
  return { name: region.names[lang] || region.names.en, path: regionPath(region, lang) };
}

/** The built riding-area page whose municipalities include this town (Julian Alps for Bovec), for town breadcrumbs. */
function areaPageForTown(town, lang) {
  const key = (v) => String(v || "").replace(/_/g, "-").toLowerCase();
  const ids = new Set([key(town.area_code), key(town.slug)].filter(Boolean));
  const area = REGIONS.find((r) => r.kind === "area" && regionLangs(r).includes(lang) && (r.municipalities || []).some((m) => ids.has(key(m.area_code))));
  return area ? { name: area.names[lang] || area.names.en, path: regionPath(area, lang) } : null;
}

/** Built region and area pages in a language, for the /cycling hub. */
function builtRegions(lang) {
  return REGIONS.filter((r) => regionLangs(r).includes(lang));
}

/* ---------- the page's derived content ---------- */

function inBounds([lon, lat], [w, s, e, n]) {
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

function routeLabel(route, lang) {
  // No dash in page text: "Itinerario 2 - Dai territori" reads "Itinerario 2: Dai territori".
  return towns.parts.spokenName(routeLabelRaw(route, lang));
}

function routeLabelRaw(route, lang) {
  const page = route.page;
  const written = page && page.text[lang];
  if (written && written.name) return written.name;
  if (route.code && written && written.from && written.to) return `${route.code} · ${written.from}${lang === "sl" ? " do " : " to "}${written.to}`;
  const name = route.name || "";
  // "Koper–Sečovlje" lists stops; "EuroVelo 7 – Sun Route" (spaced dash) is a title, not stops.
  if (/(?<! )–(?! )/.test(name)) {
    const parts = name.split(/(?<! )–(?! )/).map((p) => p.trim());
    const label = `${parts[0]}${lang === "sl" ? " do " : " to "}${parts[parts.length - 1]}`;
    return route.code && route.code !== name ? `${route.code} · ${label}` : label;
  }
  if (!route.code || route.code === name || /^\d+$/.test(route.code)) return name || route.code;
  return name ? `${route.code} · ${name}` : route.code;
}

function prepare(source, lang) {
  const written = source.text[lang] || {};
  const name = written.name || source.names[lang] || source.names.en;
  const codes = new Set(source.municipalities.map((m) => m.area_code));
  // Towns outside Slovenia show their name in this language (Beljak, Trst).
  const baseTowns = towns.TOWNS.filter((t) => codes.has(t.area_code) && towns.townLangs(t).includes(lang)).map((t) =>
    t.names ? { ...t, name: t.names[lang] || t.name } : t
  );
  // Order bases by the hand-written list where there is one, else by places to stay.
  const order = written.bases && written.bases.order;
  baseTowns.sort((a, b) => (order ? order.indexOf(a.slug) - order.indexOf(b.slug) : b.counts.stays - a.counts.stays));
  const routePages = signed.ROUTES.filter((r) => signed.routeLangs(r).includes(lang));
  // The map data splits some routes into several records (STKP, SI-C): one row per code and name.
  const merged = [];
  for (const route of source.routes) {
    const same = merged.find((m) => (m.code || "") === (route.code || "") && (m.name || "") === (route.name || ""));
    if (same) {
      same.km_inside += route.km_inside;
      same.length_km = Math.max(same.length_km, route.length_km);
      same.line = [...same.line, ...route.line];
      same.ids.push(route.id);
    } else merged.push({ ...route, line: [...route.line], ids: [route.id] });
  }
  const routes = merged.map((route, i) => {
    const page = routePages.find((p) => (p.records || []).some((id) => route.ids.includes(id))) || signed.routePageForRecords(route.ids, lang);
    const item = { ...route, page, color: COLORS[i % COLORS.length] };
    item.label = routeLabel(item, lang);
    return item;
  });
  const regionNames = source.regions.map((dbName) => {
    const page = REGIONS.find((r) => r.kind === "region" && r.regions[0] === dbName);
    return page ? page.names[lang] || page.names.en : dbName;
  });
  const rides = places()
    .routeEntriesFor(lang, { townsPublic: false })
    .filter((entry) => entry.source === "featured")
    .filter((entry) => {
      const coords = entry.coords();
      // A box around Carinthia also covers Jezersko: rides count only in the region's own country.
      return coords.length && inBounds(coords[0], source.bounds) && (entry.country || "slovenia") === regionCountry(source);
    });
  const months = source.climate.months;
  const best = months.filter((m) => m.high >= 17 && m.high <= 27);
  const M = MONTHS[lang];
  const t = TEXT[lang];
  const bestSpan = best.length ? `${cap(M[best[0].m - 1])}${t.to}${M[best[best.length - 1].m - 1]}` : "";
  // Slovenian "od maja do septembra": the months in the genitive.
  const SL_MONTH_GEN = ["januarja", "februarja", "marca", "aprila", "maja", "junija", "julija", "avgusta", "septembra", "oktobra", "novembra", "decembra"];
  const bestSpanSl = best.length ? `od ${SL_MONTH_GEN[best[0].m - 1]} do ${SL_MONTH_GEN[best[best.length - 1].m - 1]}` : "";
  return {
    ...source,
    // Regions outside Slovenia list the long routes and the top local ones; the count stays the full one.
    counts: { ...source.counts, routes: source.counts.routes_shown != null ? source.counts.routes : routes.length },
    countryLabel: (source.country_names && source.country_names[lang]) || { en: "Slovenia", de: "Slowenien", sl: "Slovenija" }[lang],
    lang,
    name,
    nameIn: written.nameIn || name,
    written,
    baseTowns,
    routes,
    longRoutes: routes.filter((r) => LONG_LEVELS.has(r.level)),
    localRoutes: routes.filter((r) => !LONG_LEVELS.has(r.level)),
    regionNames,
    rides,
    best,
    bestSpan,
    bestSpanSl,
  };
}

/* ---------- pieces ---------- */

const ARROW = '<img src="./assets/images/icons/arrow-right-sm.svg" alt="" aria-hidden="true" width="18" height="18" />';
const MOTIF = '<span class="motif" aria-hidden="true"></span>';

function sightPhotos(r) {
  const out = [];
  for (const town of r.baseTowns) {
    for (const sight of town.sights) {
      const label = (r.lang !== "en" && ((sight.names && sight.names[r.lang]) || sight.local_name)) || sight.name;
      // The tile links to the town page that owns the photo (its sight card there).
      const href = `.${towns.townPath(town, r.lang)}.html`;
      if (sight.image) out.push({ src: sight.image.src, name: sight.name, town: town.name, href, caption: `${label}, ${town.name}` });
    }
  }
  return out;
}

function townPhoto(town, lang = "en") {
  if (town.heroPhoto) {
    // Town photo captions are English with an optional caption_<lang>, as on town pages.
    const caption = lang === "en" ? town.heroPhoto.caption : town.heroPhoto[`caption_${lang}`];
    return { src: town.heroPhoto.src, caption: caption || "", alt: caption || town.name };
  }
  const sight = town.sights.find((s) => s.image);
  const name = (lang !== "en" && sight && sight.local_name) || (sight && sight.name);
  return sight ? { src: sight.image.src, caption: `${name}, ${town.name}` } : null;
}

function cardPicture(photo, sizes = "(max-width: 720px) 100vw, (max-width: 1100px) 50vw, 420px") {
  return photo ? `<img src="${esc(photo.src)}" alt="${esc(photo.alt || photo.caption || "")}" sizes="${sizes}" loading="lazy" decoding="async" />` : "";
}

function locLabel(top, bottom) {
  return `<div class="tour-card__loc">
            <div class="tour-card__pin"><img src="./assets/images/icons/location.svg" alt="" aria-hidden="true" width="18" height="18" /></div>
            <div class="tour-card__loc-text"><span>${esc(top)}</span><span>${esc(bottom)}</span></div>
          </div>`;
}

function townCard(town, why, t, lang) {
  const local = { ...town };
  const href = `.${towns.townPath(town, lang)}.html`;
  const written = (town.text && town.text[lang]) || {};
  // First sentence; "St. Kanzian" is not a sentence end.
  const desc = why || String(written.intro || "").split(/(?<!\bSt\.)(?<=\.)\s/)[0] || "";
  return `      <article class="tour-card">
        <div class="tour-card__media">
          ${cardPicture(townPhoto(local, lang))}
          ${locLabel(towns.localTown(town, lang).regionLabel, towns.localTown(town, lang).country)}
        </div>
        <div class="tour-card__body">
          <div>
            <h3 class="tour-card__name"><a href="${href}">${esc((town.names && town.names[lang]) || town.name)}</a></h3>
            <div class="tour-card__meta"><span>${esc(t.routesCount(town.counts.routes))}</span>${MOTIF}<span>${esc(t.stays(town.counts.stays))}</span></div>
          </div>
          <p class="tour-card__desc">${esc(desc)}</p>
          <div class="tour-card__foot">
            <p class="tour-card__price">${town.counts.water}<span>${esc(t.water)}</span></p>
            <a class="tour-card__cta" href="${href}" aria-label="${esc(`${t.viewTown}: ${(town.names && town.names[lang]) || town.name}`)}"><span>${esc(t.viewTown)}</span> ${ARROW}</a>
          </div>
        </div>
      </article>`;
}

/** Cards with a photo first, the order kept within each group, so photo and plain cards do not mix in a grid. */
function photosFirst(items, hasPhoto) {
  return [...items.filter((x) => hasPhoto(x)), ...items.filter((x) => !hasPhoto(x))];
}

const hasCover = (route) => Boolean(route.page && signed.routeCover(route.page));

function routeCard(route, r, t, lang) {
  const length = (route.page && Number(route.page.km)) || signed.pageLengthForRecords(route.ids || [route.id]) || route.length_km;
  const towns3 = route.page ? route.page.towns.map((x) => towns.parts.placeNames.placeName(x.name, lang)).slice(0, 3) : [];
  const level = lang === "sl" ? slLevel(route.level) : lang === "de" ? deLevel(route.level) : route.level;
  // A route with its own page shows its cover (photo or map of the line) in the card's media slot.
  const cover = route.page ? signed.routeCover(route.page) : null;
  return infoCard({
    image: cover ? { src: cover.src, alt: "", label: level } : null,
    color: cover ? null : route.color,
    name: route.label,
    // The route's own length is the big figure (the route page's where it has one); the stretch
    // in the region is a small note, as on town pages.
    facts: [level, t.kmIn(Math.min(route.km_inside, length), r)],
    desc: towns3.length ? t.through(towns3) : "",
    value: `${Number(length).toLocaleString(lang === "en" ? "en-GB" : "de-DE")} km`,
    unit: "",
    link: route.page
      ? { href: `.${signed.routePath(route.page, lang)}.html`, label: t.viewRoute, name: `${t.viewRoute}: ${route.label}` }
      : null,
  });
}

function deLevel(level) {
  return (
    { "International route": "Internationale Route", "National route": "Nationale Route", "Regional route": "Regionale Route", "Local route": "Lokale Route", "Signed route": "Beschilderte Route" }[level] || level
  );
}

function slLevel(level) {
  return (
    { "International route": "Mednarodna pot", "National route": "Državna pot", "Regional route": "Regionalna pot", "Local route": "Lokalna pot", "Signed route": "Označena pot" }[level] || level
  );
}

function areaCard(page, t, lang) {
  const photo = heroPhoto(page, lang);
  const href = `.${regionPath(page, lang)}.html`;
  const label = page.kind === "region" ? t.viewRegion : t.viewArea;
  const written = page.written || {};
  return `      <article class="tour-card">
        <div class="tour-card__media">
          ${cardPicture(photo)}
          ${locLabel(page.kind === "region" ? ({ sl: "Regija", de: "Region" }[lang] || "Region") : listAnd(page.regionNames), page.countryLabel)}
        </div>
        <div class="tour-card__body">
          <div>
            <h3 class="tour-card__name"><a href="${href}">${esc(page.name)}</a></h3>
            <div class="tour-card__meta"><span>${esc(t.townsCount(page.baseTowns.length))}</span>${MOTIF}<span>${esc(t.routesCount(page.counts.routes))}</span></div>
          </div>
          <p class="tour-card__desc">${esc(written.card || (written.intro && written.intro[0] ? written.intro[0].split(/(?<=\.)\s/)[0] : ""))}</p>
          <div class="tour-card__foot">
            <p class="tour-card__price"></p>
            <a class="tour-card__cta" href="${href}" aria-label="${esc(`${label}: ${page.name}`)}"><span>${esc(label)}</span> ${ARROW}</a>
          </div>
        </div>
      </article>`;
}

function textCards(cards = []) {
  return cards.map((c) =>
    infoCard({
      pin: c.icon ? `icon:${c.icon}` : undefined,
      name: c.name,
      detail: c.detail || "",
      desc: c.desc || "",
      link: c.href ? { href: c.href, label: c.link || "Website", external: /^https?:/.test(c.href) } : null,
    })
  );
}

/** A region-scale line: keep a point every ~200 m and round to 4 decimals (about 10 m). */
function thin(line) {
  const out = [];
  for (const [lon, lat] of line) {
    const last = out[out.length - 1];
    if (!last || Math.abs(lon - last[0]) + Math.abs(lat - last[1]) > 0.002) out.push([Math.round(lon * 1e4) / 1e4, Math.round(lat * 1e4) / 1e4]);
  }
  const end = line[line.length - 1];
  if (end && out.length && out[out.length - 1] !== end) out.push([Math.round(end[0] * 1e4) / 1e4, Math.round(end[1] * 1e4) / 1e4]);
  return out;
}

function mapJson(r, routes) {
  const pins = r.baseTowns.map((town) => ({ type: "town", name: town.name, coordinates: town.center }));
  return JSON.stringify({
    town: true,
    routes: routes.filter((x) => x.line && x.line.length).map((x) => ({ color: x.color, name: x.code || x.name, lines: x.line.map(thin).filter((l) => l.length > 1) })),
    pins,
    bounds: r.bounds,
  }).replace(/</g, "\\u003c");
}

function mapBlock(r) {
  const label = r.lang === "sl" ? `Zemljevid območja ${r.name} z označenimi kolesarskimi potmi` : `Map of ${r.name} with signed cycle routes and towns`;
  return `<div class="town-map"><div class="tour-hero__media tour-hero__media--map">
        <div class="tour-hero__map" id="tour-hero-map" data-tour-map data-slug="region-${esc(r.slug)}" role="region" aria-label="${esc(label)}"></div>
        <script type="application/json" data-tour-route-json>${mapJson(r, r.routes)}</script>
      </div></div>`;
}

function weather(r, t, lang) {
  const M = MONTHS[lang];
  const months = r.climate.months;
  const good = new Set(r.best.map((m) => m.m));
  const warm = Math.max(...months.map((m) => m.high));
  const warmMonths = months.filter((m) => m.high === warm).map((m) => cap(M[m.m - 1]));
  const wet = months.reduce((a, b) => (b.wet > a.wet ? b : a));
  const cold = months.reduce((a, b) => (b.high < a.high ? b : a));
  const span = r.best.length ? `${cap(M[r.best[0].m - 1]).slice(0, 3)}${t.to}${cap(M[r.best[r.best.length - 1].m - 1]).slice(0, 3)}` : "";
  const tile = (label, value, sub) => `<div class="region-wx__tile"><span class="region-wx__label">${esc(label)}</span><span class="region-wx__value">${esc(value)}</span><span class="region-wx__sub">${esc(sub)}</span></div>`;
  const cols = months
    .map((m) => {
      const name = cap(M[m.m - 1]);
      const shown = good.has(m.m) || m.m === cold.m;
      return `<li class="region-wx__col${good.has(m.m) ? " is-good" : ""}" tabindex="0" aria-label="${esc(t.colLabel(name, m.high, m.wet))}">` +
        `<span class="region-wx__tip" aria-hidden="true"><strong>${esc(name)}</strong><span>${esc(t.tipHigh(m.high))}</span><span>${esc(t.tipWet(m.wet))}</span></span>` +
        `<span class="region-wx__bar-wrap"><span class="region-wx__val${shown ? " is-shown" : ""}" style="bottom:calc(${((m.high / 30) * 100).toFixed(1)}% + 6px)">${m.high}°</span>` +
        `<span class="region-wx__bar" style="height:${((Math.max(m.high, 0) / 30) * 100).toFixed(1)}%"></span></span>` +
        `<span class="region-wx__rain-wrap"><span class="region-wx__rain" style="height:${((m.wet / 25) * 100).toFixed(1)}%"></span></span>` +
        `<span class="region-wx__month"><span class="region-wx__month-long">${esc(name.slice(0, 3))}</span><span class="region-wx__month-short">${esc(name[0])}</span></span></li>`;
    })
    .join("");
  const rows = months.map((m) => `<tr><th scope="row">${esc(cap(M[m.m - 1]))}</th><td>${m.high}°</td><td>${m.wet}</td></tr>`).join("");
  const place = towns.parts.placeNames.placeName(r.climate.place, lang);
  return `<div class="region-wx">
          <div class="region-wx__tiles">${tile(t.bestMonths, span, t.bestSub)}${tile(t.warmest, `${warm}°`, warmMonths.join(t.and))}${tile(t.wettest, t.days(wet.wet), cap(M[wet.m - 1]))}</div>
          <div class="region-wx__chart">
            <div class="region-wx__legend"><span><i class="region-wx__key region-wx__key--good"></i>${esc(t.keyGood)}</span><span><i class="region-wx__key"></i>${esc(t.keyOther)}</span><span><i class="region-wx__key region-wx__key--rain"></i>${esc(t.keyRain)}</span></div>
            <ol class="region-wx__cols" aria-label="${esc(t.chartLabel(place))}">${cols}</ol>
          </div>
          <table class="visually-hidden"><caption>${esc(t.chartLabel(place))}</caption><tr><th>${esc(t.tableMonth)}</th><th>${esc(t.tableHigh)}</th><th>${esc(t.tableWet)}</th></tr>${rows}</table>
          <p class="region-wx__note">${esc(t.seasonNote(place))}</p>
        </div>`;
}

function mosaic(r, t) {
  const all = sightPhotos(r);
  const wanted = (r.written.mosaic || []).map((pick) => {
    const hit = all.find((p) => p.name === pick.sight);
    return hit ? { ...hit, caption: pick.caption || hit.caption } : null;
  });
  let items = wanted.filter(Boolean);
  if (!items.length) {
    // One photo per town first, then more, until five.
    const seen = new Set();
    for (const p of all) if (!seen.has(p.town) && items.length < 5) { items.push(p); seen.add(p.town); }
    for (const p of all) if (!items.includes(p) && items.length < 5) items.push(p);
  }
  if (items.length < 5) return "";
  items = items.slice(0, 5);
  const cells = items
    .map((p, i) => `<figure class="region-mosaic__cell${i ? "" : " region-mosaic__cell--big"}"><a class="region-mosaic__link" href="${esc(p.href)}">${cardPicture(p, i ? "(max-width: 720px) 50vw, 320px" : "(max-width: 720px) 100vw, 640px")}<figcaption class="region-mosaic__cap">${esc(p.caption)}</figcaption></a></figure>`)
    .join("");
  return `      <div class="town-block" id="pictures"><div class="region-mosaic" role="group" aria-label="${esc(t.mosaicLabel(r))}">${cells}</div></div>`;
}

function block(id, title, lead, body) {
  return `      <div class="town-block" id="${id}" data-section="region.${id}" data-rail>
        <h2 class="town-block__title" id="${id}-title">${esc(title)}</h2>
        ${lead ? `<p class="town-lead town-answer">${esc(lead)}</p>` : ""}
        ${body}
      </div>`;
}

function grid(id, cards, rail = false) {
  return `<div class="adventures__grid town-block__grid ${rail ? "town-rail" : "town-rail--phone"}" id="${id}-row" data-rail-track tabindex="0" role="group" aria-labelledby="${id}-title">
${cards.join("\n")}
        </div>
        <div class="town-rail__nav${rail ? "" : " town-rail__nav--phone"}">
          <span class="town-rail__count" data-rail-count aria-hidden="true"></span>
          <div class="town-rail__arrows${rail ? "" : " town-rail__arrows--phone"}">
            <button class="town-rail__arrow town-rail__arrow--prev" type="button" aria-label="Previous" aria-controls="${id}-row" data-rail-prev disabled></button>
            <button class="town-rail__arrow" type="button" aria-label="Next" aria-controls="${id}-row" data-rail-next></button>
          </div>
        </div>`;
}

function section(id, written, title, lead, cards, rail) {
  if (!cards.length) return "";
  return block(id, (written && written.title) || title, (written && written.body) || lead, grid(id, cards, rail === undefined ? cards.length > 3 : rail));
}

function stayCards(r, lang) {
  const t = TOWN_TEXT[lang];
  const out = [];
  for (const town of r.baseTowns) {
    const near = town.stays.filter((s) => s.near && s.near.m <= 100).slice(0, 2);
    for (const place of near) {
      const written = (town.text && town.text[lang] && town.text[lang].places) || {};
      const key = Object.keys(written).find((k) => String(place.id).startsWith(k));
      out.push(
        infoCard({
          pin: place.pin,
          name: place.name,
          detail: t.fromRouteShort(place.near).join("").replace(" · ", " "),
          hours: shortHours(place.hours, t),
          desc: usefulDesc(key ? written[key] : place.about || ""),
          lon: place.lon,
          lat: place.lat,
          link: place.site ? { href: place.site.url, label: t.website, name: `${place.name}: ${place.site.label}`, external: true } : null,
        })
      );
    }
  }
  return out.slice(0, 6);
}

/* ---------- render ---------- */

function crumbs(r, lang) {
  const nav = places().NAV[lang] || places().NAV.en;
  return [
    { name: nav.home, path: lang === "en" ? "/" : `/${lang}`, home: true },
    { name: nav.places, path: towns.TOWN_BASE[lang] },
    { name: r.countryLabel, path: towns.countryHubPath(regionCountry(r), lang) },
    { name: r.name, path: regionPath(r, lang), current: true },
  ];
}

/** The region's own hero photo (photos.json), captioned in this language, or null. */
function heroPhoto(r, lang) {
  const own = r.photos && r.photos.hero;
  if (!own || !own.src) return null;
  const caption = (lang === "en" ? own.caption : own[`caption_${lang}`]) || own.caption || "";
  return { ...own, caption, alt: caption || r.name };
}

/** Share-image crops for region pages, from the hero photo: [{ slug, file }] with file relative to rebuild/. */
function regionOgSources() {
  return REGIONS.map((source) => {
    const langs = regionLangs(source);
    if (!langs.length) return null;
    const photo = heroPhoto(prepare(source, langs[0]), langs[0]);
    return photo && photo.src ? { slug: source.slug, file: photo.src.replace(/^\.\//, "") } : null;
  }).filter(Boolean);
}

function renderHero(r, t, lang) {
  const w = r.written;
  // The hero card has no thumbnail: it showed another town's hero photo, which belongs to that town page.
  const photo = heroPhoto(r, lang);
  const cta = r.kind === "region" && r.baseTowns.length ? { href: "#bases", label: w.cta || t.cta } : { href: "#routes", label: w.cta || t.ctaArea };
  return `<section class="hero section town-hero" data-section="region.hero">
  ${places().renderCrumbs(crumbs(r, lang), lang, "crumbs--photo")}
  <div class="hero__frame">
    <div class="hero__media">
      ${photo ? `<img src="${esc(photo.src)}" alt="${esc(photo.alt || photo.caption)}" fetchpriority="high" />` : ""}
      <div class="hero__scrim"></div>
    </div>
    <div class="hero__content">
      <div class="hero__head">
        <h1 class="hero__h1">${esc(t.eyebrow(r))}</h1>
        <p class="hero__title">${t.title({ ...r, name: esc(r.name) })}</p>
      </div>
      <p class="hero__sub">${esc(w.sub || t.sub(r))}</p>
      <a class="btn btn--primary" href="${cta.href}">${esc(cta.label)}</a>
    </div>
    <aside class="hero__card">
      <div class="hero__card-body">
        <div class="hero__card-label">${MOTIF}<span>${esc(t.cardLabel(r))}</span></div>
        <div>
          <p class="hero__card-title">${esc(t.cardTitle(r))}</p>
          <p class="hero__card-date">${esc(t.cardDate(r))}</p>
        </div>
      </div>
    </aside>
  </div>
  ${photo && photo.caption ? `<p class="town-hero__credit">${esc(photo.caption)}</p>` : ""}
</section>`;
}

function renderIntro(r, t, lang) {
  const paragraphs = r.written.intro || t.intro(r);
  return `<section class="tour-body section town-body" data-section="region.body">
  <div class="container tour-body__layout">
    <div class="town-main">
      ${paragraphs.map((p) => `<p class="town-intro__text">${esc(p)}</p>`).join("\n      ")}
    </div>
    <aside class="tour-aside">
      <div class="tour-aside__card">
        <p class="tour-aside__title">${esc(t.asideTitle(r))}</p>
        <ul class="tour-aside__list">
${(r.written.aside || t.aside(r)).map((fact) => `          <li>${MOTIF}<span>${esc(fact)}</span></li>`).join("\n")}
        </ul>
        <div class="tour-aside__actions">
          <a class="btn btn--primary tour-aside__cta" href="{{appStoreUrl}}" data-app-modal-open>${esc(t.getApp)}</a>
        </div>
        <p class="tour-aside__note">${esc(t.asideNote)}</p>
      </div>
    </aside>
  </div>
</section>`;
}

function linkedPages(r, lang) {
  // Region page: the areas inside it. Area page: the regions it covers. Only built pages.
  return REGIONS.filter((other) => other.slug !== r.slug && regionLangs(other).includes(lang))
    .filter((other) =>
      r.kind === "region" ? other.kind === "area" && other.regions.some((x) => r.regions.includes(x)) : other.kind === "region" && r.regions.includes(other.regions[0])
    )
    .map((other) => prepare(other, lang));
}

function renderSections(r, t, lang) {
  const w = r.written;
  const isRegion = r.kind === "region";
  const why = (w.bases && w.bases.why) || {};
  const bases = section("bases", w.bases, isRegion ? t.basesTitle : t.basesTitleArea, t.basesBody(r), photosFirst(r.baseTowns, (town) => townPhoto(town, lang)).map((town) => townCard(town, why[town.slug], t, lang)), false);
  const routeBody =
    mapBlock(r) +
    (r.longRoutes.length ? `<h3 class="region-sub">${esc(t.longRoutes)}</h3>` + grid("routes-long", photosFirst(r.longRoutes, hasCover).map((x) => routeCard(x, r, t, lang)), true) : "") +
    (r.localRoutes.length ? `<h3 class="region-sub">${esc(t.localRoutes)}</h3>` + grid("routes-local", photosFirst(r.localRoutes, hasCover).map((x) => routeCard(x, r, t, lang)), true) : "");
  const routes = r.routes.length ? block("routes", (w.routes && w.routes.title) || t.routesTitle(r), (w.routes && w.routes.body) || t.routesBody(r), routeBody) : "";
  const rides = section("rides", w.rides, t.ridesTitle, t.ridesBody(r), r.rides.map((entry) => places().renderRouteCard(entry, lang, { lazy: true, attrs: false })));
  const linked = linkedPages(r, lang);
  const links = isRegion
    ? section("areas", w.areas, t.areasTitle(r), t.areasBody, linked.map((p) => areaCard(p, t, lang)), false)
    : section("regions", w.regions, t.regionsTitle, t.regionsBody(r), linked.map((p) => areaCard(p, t, lang)), false);
  const season = block("season", (w.season && w.season.title) || t.seasonTitle(r), (w.season && w.season.body) || t.seasonBody(r, r.bestSpan), weather(r, t, lang));
  const getting = w.gettingThere ? section("getting-there", w.gettingThere, t.gettingTitle(r), "", textCards(w.gettingThere.cards), false) : "";
  const stays = section("stays", w.stays, t.staysTitle, t.staysBody(r), stayCards(r, lang), false);
  const partners = w.partners ? section("partners", w.partners, t.partnersTitle, t.partnersBody, textCards(w.partners.cards), false) : "";
  const climbs = w.climbs ? section("climbs", w.climbs, "", "", textCards(w.climbs.cards), true) : "";
  const valleys = w.valleys ? section("valleys", w.valleys, "", "", textCards(w.valleys.cards), false) : "";
  const order = isRegion
    ? [mosaic(r, t), bases, routes, rides, links, season, getting, stays, partners]
    : [mosaic(r, t), climbs, valleys, routes, bases, season, getting, stays, links];
  return `<section class="section town-wide" data-section="region.sections">
  <div class="container">
${order.filter(Boolean).join("\n")}
  </div>
</section>`;
}

function renderFaq(r, t) {
  const items = r.written.faq || t.faq(r);
  return `<section class="faq faq--town section" id="faq" data-section="region.faq">
  <div class="faq__inner">
    <h2 class="faq__title">${esc(t.faqTitle)}</h2>
    <div class="faq__list">
${items
  .map(
    (item, i) => `      <div class="faq__item${i ? "" : " is-open"}">
        <h3 class="faq__heading"><button class="faq__q" type="button" aria-expanded="${i ? "false" : "true"}"><span>${esc(item.q)}</span>${MOTIF}</button></h3>
        <div class="faq__panel"><p class="faq__a">${esc(item.a)}</p></div>
      </div>`
  )
  .join("\n")}
    </div>
    <p class="faq__foot">
      <span>${esc(t.report)}</span>
      <a class="link link--arrow" href="./contact.html#message">${esc(t.reportLink)}</a>
    </p>
  </div>
</section>`;
}

/* ---------- build hooks ---------- */

function regionPages() {
  const pages = [];
  for (const source of REGIONS) {
    const langs = regionLangs(source);
    const alternates = Object.fromEntries(langs.map((lang) => [lang, regionPath(source, lang)]));
    const langSwitch = { en: alternates.en || towns.TOWN_BASE.en, sl: alternates.sl || towns.TOWN_BASE.sl };
    if (alternates.de) langSwitch.de = alternates.de;
    for (const lang of langs) {
      const r = prepare(source, lang);
      const t = TEXT[lang];
      const pagePath = regionPath(source, lang);
      pages.push({
        id: `region-${source.slug}-${lang}`,
        file: "town.html",
        out: `${pagePath.slice(1)}.html`,
        path: pagePath,
        locales: [lang],
        localePrefix: false,
        indexable: true,
        regionSlug: source.slug,
        townLang: lang,
        dateUpdated: source.checked,
        langSwitch,
        alternates,
        seo: {
          title: r.written.seoTitle || t.seoTitle(r),
          description: r.written.seoDescription || t.seoDescription(r),
          // The hero photo as the share image, as town pages do.
          ...(heroPhoto(r, lang) ? { ogImage: `/assets/images/og/regions/${source.slug}.jpg` } : {}),
        },
      });
    }
  }
  return pages;
}

function injectRegion(html, page) {
  if (!page.regionSlug) return html;
  const lang = page.townLang;
  const r = prepare(regionBySlug(page.regionSlug), lang);
  const t = TEXT[lang];
  return html
    .replace("<!-- TOWN_HERO -->", renderHero(r, t, lang))
    .replace("<!-- TOWN_BODY -->", renderIntro(r, t, lang) + "\n" + renderSections(r, t, lang))
    .replace("<!-- TOWN_SIGHTS -->", "")
    .replace("<!-- TOWN_FAQ -->", renderFaq(r, t));
}

function regionSitemapDate(page) {
  return page.regionSlug ? page.dateUpdated || "" : null;
}

function regionStructuredNodes(page, origin) {
  if (!page.regionSlug) return null;
  const lang = page.townLang;
  const r = prepare(regionBySlug(page.regionSlug), lang);
  const t = TEXT[lang];
  const url = `${origin}${page.path}`;
  return [
    {
      "@type": "WebPage",
      "@id": `${url}#webpage`,
      url,
      name: page.seo.title.replace(/ \| Zyflow$/, ""),
      description: page.seo.description,
      inLanguage: lang,
      dateModified: r.checked,
      publisher: { "@id": `${origin}/#organization` },
      about: { "@id": `${url}#place` },
      breadcrumb: { "@id": `${url}#breadcrumb` },
    },
    places().crumbsLd(crumbs(r, lang), origin, `${url}#breadcrumb`),
    {
      "@type": "TouristDestination",
      "@id": `${url}#place`,
      name: r.name,
      description: (r.written.intro || t.intro(r))[0],
      url,
      touristType: "Cyclists",
      geo: { "@type": "GeoCoordinates", latitude: r.center[1], longitude: r.center[0] },
      containedInPlace: { "@type": "Country", name: r.countryLabel },
      containsPlace: r.baseTowns.map((town) => ({ "@type": "City", name: town.name, url: `${origin}${towns.townPath(town, lang)}` })),
    },
    {
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      mainEntity: (r.written.faq || t.faq(r)).map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
    },
  ];
}

function regionLlmsLines(origin) {
  return REGIONS.filter((r) => regionLangs(r).includes("en")).map((source) => {
    const r = prepare(source, "en");
    return TEXT.en.llms(r, `${origin}${regionPath(source, "en")}`);
  });
}

/** Cards for the /cycling hub: every built region, then every built area. */
function hubCards(lang, countryId = "slovenia") {
  const t = TEXT[lang];
  return builtRegions(lang)
    .filter((source) => regionCountry(source) === countryId)
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "region" ? -1 : 1))
    .map((source) => areaCard(prepare(source, lang), t, lang));
}

module.exports = {
  hubCards,
  REGIONS,
  TEXT,
  loadRegions,
  regionLangs,
  regionPath,
  regionPages,
  regionOgSources,
  regionPageFor,
  regionPageBySlug,
  areaPageForTown,
  builtRegions,
  prepare,
  injectRegion,
  regionSitemapDate,
  regionStructuredNodes,
  regionLlmsLines,
};
