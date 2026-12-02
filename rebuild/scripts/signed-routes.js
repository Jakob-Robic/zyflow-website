/**
 * Signed route pages ("G2: Radovljica to Sorica"): one page per signed cycle
 * route that passes the bar, built from the town page's parts (hero with map,
 * fact boxes, cards, swipe rows, questions). Data comes from
 * content/signed-routes/<slug>/data.json, written text from text.<lang>.json.
 * These pages live beside the described routes under /tours.
 *
 * Published with the town pages (TOWNS_PUBLIC); each route also needs
 * "status": "published" in its text file, as towns do.
 */
const fs = require("fs");
const path = require("path");
const towns = require("./towns");
const { facilitiesLine, amenityFeature } = require("./stay-facilities");

const { variant, fitDescription, slInPlaces, fitTitle, placeNames, esc, cap, listAnd, listAndSl, slPl, shortHours, usefulDesc, numberWord, longDate, shortDate, infoCard, cardSection, sightCard, TOWN_LANGS } = towns.parts;

const REPO_ROOT = path.join(__dirname, "..", "..");
const ROUTES_DIR = process.env.SIGNED_ROUTES_CONTENT || path.join(REPO_ROOT, "content/signed-routes");
const ROUTE_BASE = { en: "/tours", sl: "/sl/tours", de: "/de/tours" };
const ROUTE_BLUE = "#2F6FD6"; // the map kit's route colour: one route, so the brand's own blue

const km = (n) => `${n} km`;
// Slovenian groups thousands as the written text does ("1.287 m"), not "1287 m".
const metres = (n, lang = "en") => `${new Intl.NumberFormat({ sl: "sl-SI", de: "de-DE" }[lang] || "en-GB", lang === "sl" ? { useGrouping: "always" } : {}).format(Number(n))} m`;
const dist = (m, lang = "en") =>
  m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", lang === "en" ? "." : ",")} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`;
const listAndDe = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} und ${items[items.length - 1]}` : items[0] || "");

/** "od Radovljice do Sorice": text.sl.json may give the genitive (from_gen, to_gen); otherwise "od kraja X do kraja Y". */
const slSpan = (r) => `od ${r.from_gen || `kraja ${r.from}`} do ${r.to_gen || `kraja ${r.to}`}`;

/** How many places of a list lie in each town, in ride order: [[town, n], ...]. Places abroad (no town) count under "". */
function perTown(items) {
  const out = new Map();
  for (const item of [...items].sort((a, b) => a.km - b.km)) {
    const town = item.town || "";
    out.set(town, (out.get(town) || 0) + 1);
  }
  return [...out.entries()];
}
const plural = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** The towns of a list in ride order, each once; places abroad without a town are left out. */
const townsOf = (items) => perTown(items).map(([town]) => town).filter(Boolean);
/** "Ptuj (kilometre 45 and 46) and Maribor (kilometre 73)": where along the route, per town. */
function kmByTown(items, lang) {
  return perTown(items).map(([town]) => {
    const kms = items.filter((s) => (s.town || "") === town).map((s) => s.km).sort((a, b) => a - b);
    const list = lang === "sl" ? listAndSl(kms.map((k) => `${k}.`)) : listAnd(kms.map(String));
    const where = lang === "sl" ? `${list} km` : `kilometre ${list}`;
    const name = town || (lang === "sl" ? "zunaj Slovenije" : "outside Slovenia");
    return `${name} (${where})`;
  });
}
// Up to this many places a card names each one; above it, the card counts them per town (like the water card).
const NAME_UP_TO = 4;

const TEXT = {
  en: {
    lang: "en",
    home: "Home",
    crumb: "Routes",
    crumbHref: "./tours.html",
    seoTitle: (r) =>
      fitTitle([
        `${r.code && !r.named ? `${r.code} cycle route` : r.short}: ${r.from} to ${r.to}, ${r.km} km`,
        `${r.code && !r.named ? `${r.code} cycle route` : r.short}: ${r.from} to ${r.to}`,
        `${r.code || r.short}: ${r.from} to ${r.to}, ${r.km} km`,
        `${r.code || r.short}: ${r.from} to ${r.to}`,
      ]),
    seoDescription: (r) =>
      fitDescription(`${r.slug}:seo`, [
        `${r.short} by bike, ${r.from} to ${r.to}: ${r.km} km and about ${metres(r.climb_m)} of climbing, with places to stay, eat, refill and fix your bike on the way.`,
        `${r.short} by bike, ${r.from} to ${r.to}: ${r.km} km and about ${metres(r.climb_m)} of climbing. Where to sleep, eat, refill and fix your bike on the way.`,
        `${r.short}: ${r.km} km from ${r.from} to ${r.to}, about ${metres(r.climb_m)} of climbing, and where to stop for a bed, a meal or water.`,
        `${r.short}, ${r.from} to ${r.to}: ${r.km} km and the stops on the way.`,
      ]),
    title: (r) => `${r.code ? `${r.code} ` : ""}<br />${r.from} to ${r.to}`,
    lede: (r) => `${r.km} km from ${r.from} to ${r.to}, with about ${metres(r.climb_m)} of climbing.`,
    intro: (r) =>
      `${r.code || r.official_name} is a ${r.level.toLowerCase()} of ${r.km} km from ${r.from} to ${r.to}. It climbs about ${metres(r.climb_m)} and tops out at ${metres(r.high_m)} near kilometre ${r.high_at_km}.`,
    heroUnit: (r) => ` · ${metres(r.climb_m)} up`,
    checkedLabel: "Last checked",
    getApp: "Get the app",
    seeTowns: "See the towns",
    facts: { length: "Length", climb: "Climb", high: "Highest point" },
    asideTitle: (r) => `On ${r.named ? r.short : r.code || "this route"}:`,
    asideItems: (r) => [
      `${r.counts.towns} towns`,
      `${r.counts.stays} places to stay`,
      `${r.counts.food} places to eat`,
      `${r.counts.water} water points`,
      r.counts.repair === 1 ? "1 repair point" : `${r.counts.repair} repair points`,
      r.counts.chargers === 1 ? "1 e-bike charger" : r.counts.chargers ? `${r.counts.chargers} e-bike chargers` : "No e-bike charger",
    ],
    asideNote: "Ride it with the stops on your map in the app.",
    townsTitle: "Towns along the route",
    townFacts: (t) => [`Kilometre ${t.at_km}`, `${t.km_inside} km of the route`],
    // A town without its own page: the card's facts say where and how far; no filler line.
    townDesc: () => "",
    viewTown: "View town",
    ofRoute: (r) => ` · of ${r.code || "the route"}`,
    atKm: (town, k) => (town ? `${town}, kilometre ${k}` : `Kilometre ${k}`),
    placeDetail: (town, k, d) => [town, `km ${k}`, `${d} off the route`].filter(Boolean).join(" · "),
    sightLabel: (town, k) => [town, `km ${k}`].filter(Boolean).join(" · "),
    sightMeta: (kind, d) => `${kind} · ${d} off the route`,
    placeFallback: (kind, town) => `${kind} in ${town}.`,
    mapLabel: (r) => `Map of ${r.code || r.official_name} from ${r.from} to ${r.to}, with stops`,
    staysTitle: "Where to stay",
    foodTitle: "Where to stop and eat",
    practicalTitle: "Water, repair and charging",
    sightsTitle: "What to see on the way",
    placeFacts: (p) => [p.town ? `${p.town}, kilometre ${p.km}` : `Kilometre ${p.km}`, towns.parts.readableHours(p.hours)],
    fromRoute: " · from the route",
    website: "Website",
    more: (n, what) => `${n} more ${what} in the app`,
    moreStays: "places to stay",
    moreFood: "places to eat",
    waterTitle: "Water points",
    repairTitle: "Bike repair",
    chargeTitle: "E-bike charging",
    onRoute: " · along the route",
    water: (r) => {
      const where = Object.entries(r.water_by_town).filter(([, n]) => n).map(([town]) => town);
      if (!r.counts.water || !where.length) return "There is no public water point within 150 m of the route, so carry what you need.";
      return variant(`${r.slug}:water`, [
        `You can refill in ${listAnd(where)}: ${r.counts.water === 1 ? "one public water point lies" : `${r.counts.water} public water points lie`} within 150 m of the route.`,
        `${r.counts.water === 1 ? "One public water point lies" : `${r.counts.water} public water points lie`} within 150 m of the route, in ${listAnd(where)}.`,
      ]);
    },
    repair: (r) => {
      const items = r.service.filter((s) => s.type !== "charging_station");
      if (!items.length) return "There is no public repair point near the route, so carry what you need to fix a flat.";
      const shops = items.filter((s) => s.type === "bicycle_shop").length;
      const kinds = shops === items.length ? "bike shops" : shops ? "bike shops and public repair stands" : "public repair stands";
      if (items.length > NAME_UP_TO) return `For repairs, there are ${kinds} near the route in ${listAnd(townsOf(items))}.`;
      const one = (s) => `${s.type === "bicycle_shop" ? `the bike shop ${s.name}` : "a public repair stand"} (${s.town || "outside Slovenia"}, kilometre ${s.km})`;
      return `For repairs: ${listAnd(items.map(one))}.`;
    },
    charge: (r) => {
      const items = r.service.filter((s) => s.type === "charging_station");
      if (!items.length) return "There is no public e-bike charger near the route, so leave with a full battery.";
      if (items.length > NAME_UP_TO) return `On an e-bike, you can charge near the route in ${listAnd(townsOf(items))}.`;
      return `On an e-bike, you can charge near the route in ${listAnd(kmByTown(items, "en"))}.`;
    },
    faqTitle: "Common questions",
    faq: (r) => [
      {
        q: `How long is ${r.code || "the route"} and how much climbing is there?`,
        a: `${r.km} km from ${r.from} to ${r.to}. You climb about ${metres(r.climb_m)} and come down about ${metres(r.descent_m)} on the way.`,
      },
      {
        q: `Where is the highest point of ${r.code || "the route"}?`,
        a: `The top is at ${metres(r.high_m)}, near kilometre ${r.high_at_km}${r.high_place ? ` by ${r.high_place}` : ""}.`,
      },
      {
        q: `Which towns does ${r.code || "the route"} pass through?`,
        a: r.towns.length === 1 ? `${r.towns[0].name}.` : `In ride order: ${listAnd(r.towns.map((t) => t.name))}.`,
      },
      { q: `Where can I refill water on ${r.code || "the route"}?`, a: TEXT.en.water(r) },
      { q: `Is there bike repair or e-bike charging on ${r.code || "the route"}?`, a: `${TEXT.en.repair(r)} ${TEXT.en.charge(r)}` },
    ],
    photo: "Photo",
    hoursSite: "Hours on their website",
  },
  sl: {
    lang: "sl",
    home: "Domov",
    crumb: "Poti",
    crumbHref: "./sl/tours.html",
    seoTitle: (r) =>
      fitTitle([
        `${r.code && !r.named ? `Kolesarska pot ${r.code}` : r.short} ${slSpan(r)}, ${r.km} km`,
        `${r.code && !r.named ? `Kolesarska pot ${r.code}` : r.short} ${slSpan(r)}`,
        `${r.code || r.short}: ${slSpan(r)}, ${r.km} km`,
        `${r.code || r.short}: ${slSpan(r)}`,
      ]),
    seoDescription: (r) =>
      fitDescription(`${r.slug}:seo`, [
        `${r.short} s kolesom, ${slSpan(r)}: ${r.km} km in približno ${metres(r.climb_m, "sl")} vzpona. Kje ob poti prespati, jesti, natočiti vodo in popraviti kolo.`,
        `${r.short}, ${slSpan(r)}: ${r.km} km in približno ${metres(r.climb_m, "sl")} vzpona, s prenočišči, hrano, vodo in servisom ob poti.`,
        `${r.short} ${slSpan(r)}: ${r.km} km, približno ${metres(r.climb_m, "sl")} vzpona in postanki, kjer prespiš, poješ ali natočiš vodo.`,
        `${r.short}, ${slSpan(r)}: ${r.km} km in postanki ob poti.`,
      ]),
    title: (r) => `${r.code ? `${r.code} ` : ""}<br />${cap(slSpan(r))}`,
    lede: (r) => `${r.km} km ${slSpan(r)}, s približno ${metres(r.climb_m, "sl")} vzpona.`,
    intro: (r) =>
      `${r.code || r.official_name} je ${r.level.toLowerCase()} dolžine ${r.km} km, ${slSpan(r)}. Vzpona je približno ${metres(r.climb_m, "sl")}, najvišja točka je ${metres(r.high_m, "sl")} pri ${r.high_at_km}. kilometru.`,
    heroUnit: (r) => ` · ${metres(r.climb_m, "sl")} vzpona`,
    checkedLabel: "Nazadnje preverjeno",
    getApp: "Prenesi aplikacijo",
    seeTowns: "Poglej kraje",
    facts: { length: "Dolžina", climb: "Vzpon", high: "Najvišja točka" },
    asideTitle: (r) => `Ob poti ${r.named ? r.short : r.code || ""}:`.replace(" :", ":"),
    asideItems: (r) => [
      slPl(r.counts.towns, ["kraj", "kraja", "kraji", "krajev"]),
      slPl(r.counts.stays, ["nastanitev", "nastanitvi", "nastanitve", "nastanitev"]),
      slPl(r.counts.food, ["lokal", "lokala", "lokali", "lokalov"]),
      slPl(r.counts.water, ["točka s pitno vodo", "točki s pitno vodo", "točke s pitno vodo", "točk s pitno vodo"]),
      slPl(r.counts.repair, ["servisna točka", "servisni točki", "servisne točke", "servisnih točk"]),
      r.counts.chargers ? slPl(r.counts.chargers, ["polnilnica za e-kolesa", "polnilnici za e-kolesa", "polnilnice za e-kolesa", "polnilnic za e-kolesa"]) : "Brez polnilnice za e-kolesa",
    ],
    asideNote: "Prevozi jo s postanki na zemljevidu v aplikaciji.",
    townsTitle: "Kraji ob poti",
    townFacts: (t) => [`${t.at_km}. kilometer`, `${t.km_inside} km poti`],
    townDesc: () => "",
    viewTown: "Poglej kraj",
    ofRoute: (r) => ` · poti ${r.code || ""}`.trimEnd(),
    atKm: (town, k) => (town ? `${town}, ${k}. km` : `${k}. km`),
    placeDetail: (town, k, d) => [town, `${k}. km`, `${d} od poti`].filter(Boolean).join(" · "),
    sightLabel: (town, k) => [town, `${k}. km`].filter(Boolean).join(" · "),
    sightMeta: (kind, d) => `${kind} · ${d} od poti`,
    placeFallback: (kind, town) => `${kind}, ${town}.`,
    mapLabel: (r) => `Zemljevid poti ${r.code || r.official_name} ${slSpan(r)}, s postanki`,
    staysTitle: "Kje prespati",
    foodTitle: "Kje se ustaviti in jesti",
    practicalTitle: "Voda, servis, polnjenje",
    placeFacts: (p) => [p.town ? `${p.town}, ${p.km}. km` : `${p.km}. km`, towns.parts.readableHours(p.hours, "sl")],
    fromRoute: " · od poti",
    website: "Spletna stran",
    more: (n, what) => `Še ${n} ${what} v aplikaciji`,
    moreStays: "nastanitev",
    moreFood: "lokalov",
    waterTitle: "Pitna voda",
    repairTitle: "Kolesarski servis",
    chargeTitle: "Polnjenje e-koles",
    onRoute: " · ob poti",
    water: (r) => {
      const where = Object.entries(r.water_by_town).filter(([, n]) => n).map(([town]) => town);
      if (!r.counts.water || !where.length) return "Do 150 m od poti ni javne točke s pitno vodo, zato vzemi dovolj s seboj.";
      const points = `${towns.parts.slJe(r.counts.water)} ${slPl(r.counts.water, ["javna točka s pitno vodo", "javni točki s pitno vodo", "javne točke s pitno vodo", "javnih točk s pitno vodo"])}`;
      return variant(`${r.slug}:water`, [
        `Bidon napolniš ${slInPlaces(where)}: do 150 m od poti ${points}.`,
        `Do 150 m od poti ${points}, ${slInPlaces(where)}.`,
      ]);
    },
    repair: (r) => {
      const items = r.service.filter((s) => s.type !== "charging_station");
      if (!items.length) return "Ob poti ni javne servisne točke, zato vzemi s seboj, kar potrebuješ za predrto gumo.";
      const shops = items.filter((s) => s.type === "bicycle_shop").length;
      const kinds = shops === items.length ? "kolesarske trgovine s servisom" : shops ? "kolesarske trgovine s servisom in javna servisna stojala" : "javna servisna stojala";
      if (items.length > NAME_UP_TO) return `Za popravilo so ob poti ${kinds} ${slInPlaces(townsOf(items))}.`;
      const one = (s) => `${s.type === "bicycle_shop" ? `kolesarska trgovina ${s.name}` : "javno servisno stojalo"} (${s.town || "zunaj Slovenije"}, ${s.km}. km)`;
      return `Za popravilo: ${listAndSl(items.map(one))}.`;
    },
    charge: (r) => {
      const items = r.service.filter((s) => s.type === "charging_station");
      if (!items.length) return "Ob poti ni javne polnilnice za e-kolesa, zato se odpravi s polno baterijo.";
      if (items.length > NAME_UP_TO) return `E-kolo lahko napolniš ob poti ${slInPlaces(townsOf(items))}.`;
      return `E-kolo lahko napolniš ob poti: ${listAndSl(kmByTown(items, "sl"))}.`;
    },
    faqTitle: "Pogosta vprašanja",
    faq: (r) => {
      const name = r.code ? `pot ${r.code}` : "pot";
      return [
        {
          q: `Kako dolga je ${name} in koliko je vzpona?`,
          a: `${r.km} km ${slSpan(r)}. Med vožnjo se vzpneš za približno ${metres(r.climb_m, "sl")} in spustiš za približno ${metres(r.descent_m, "sl")}.`,
        },
        {
          q: `Kje je najvišja točka?`,
          a: `Vrh je na ${metres(r.high_m, "sl")}, pri ${r.high_at_km}. kilometru${r.high_place ? ` (${r.high_place})` : ""}.`,
        },
        { q: `Skozi katere kraje vodi ${name}?`, a: r.towns.length === 1 ? `${r.towns[0].name}.` : `Po vrsti: ${listAndSl(r.towns.map((t) => t.name))}.` },
        { q: `Kje lahko ob poti napolnim bidon?`, a: TEXT.sl.water(r) },
        { q: `Je ob poti kolesarski servis ali polnilnica za e-kolesa?`, a: `${TEXT.sl.repair(r)} ${TEXT.sl.charge(r)}` },
      ];
    },
    photo: "Fotografija",
    hoursSite: "Ure na njihovi spletni strani",
  },
  de: {
    lang: "de",
    home: "Start",
    crumb: "Routen",
    crumbHref: "./tours.html",
    seoTitle: (r) =>
      fitTitle([
        `${r.code && !r.named ? `Radroute ${r.code}` : r.short}: ${r.from} nach ${r.to}, ${r.km} km`,
        `${r.code && !r.named ? `Radroute ${r.code}` : r.short}: ${r.from} nach ${r.to}`,
        `${r.code || r.short}: ${r.from} nach ${r.to}`,
      ]),
    seoDescription: (r) =>
      `${r.short} mit dem Rad, von ${r.from} nach ${r.to}: ${r.km} km, etwa ${metres(r.climb_m, "de")} Anstieg. Wo du unterwegs schläfst, isst, Wasser auffüllst und dein Rad reparierst.`,
    title: (r) => `${r.code ? `${r.code} ` : ""}<br />${r.from} nach ${r.to}`,
    lede: (r) => `${r.km} km von ${r.from} nach ${r.to}, mit etwa ${metres(r.climb_m, "de")} Anstieg.`,
    intro: (r) =>
      `${r.code || r.official_name} ist eine ${r.level.replace(/^./, (c) => c.toLowerCase())} mit ${r.km} km von ${r.from} nach ${r.to}. Sie steigt etwa ${metres(r.climb_m, "de")} an; der höchste Punkt liegt auf ${metres(r.high_m, "de")} bei Kilometer ${r.high_at_km}.`,
    heroUnit: (r) => ` · ${metres(r.climb_m, "de")} bergauf`,
    checkedLabel: "Zuletzt geprüft",
    getApp: "App holen",
    seeTowns: "Orte ansehen",
    facts: { length: "Länge", climb: "Anstieg", high: "Höchster Punkt" },
    asideTitle: (r) => `Auf ${r.named ? r.short : r.code || "dieser Route"}:`,
    asideItems: (r) => [
      `${r.counts.towns} Orte`,
      `${r.counts.stays} Unterkünfte`,
      `${r.counts.food} Lokale`,
      `${r.counts.water} Wasserstellen`,
      r.counts.repair === 1 ? "1 Reparaturpunkt" : `${r.counts.repair} Reparaturpunkte`,
      r.counts.chargers === 1 ? "1 Ladestation für E-Bikes" : r.counts.chargers ? `${r.counts.chargers} Ladestationen für E-Bikes` : "Keine Ladestation für E-Bikes",
    ],
    asideNote: "Fahr sie mit den Stopps auf deiner Karte in der App.",
    townsTitle: "Orte entlang der Route",
    townFacts: (t) => [`Kilometer ${t.at_km}`, `${t.km_inside} km der Route`],
    townDesc: (t, r) => `${t.km_inside} km von ${r.code || "der Route"} führen durch ${t.name}.`,
    viewTown: "Ort ansehen",
    ofRoute: (r) => ` · von ${r.code || "der Route"}`,
    atKm: (town, k) => (town ? `${town}, Kilometer ${k}` : `Kilometer ${k}`),
    placeDetail: (town, k, d) => [town, `km ${k}`, `${d} abseits der Route`].filter(Boolean).join(" · "),
    sightLabel: (town, k) => [town, `km ${k}`].filter(Boolean).join(" · "),
    sightMeta: (kind, d) => `${kind} · ${d} abseits der Route`,
    placeFallback: (kind, town) => `${kind} in ${town}.`,
    mapLabel: (r) => `Karte von ${r.code || r.official_name} von ${r.from} nach ${r.to}, mit Stopps`,
    staysTitle: "Wo du schläfst",
    foodTitle: "Wo du einkehrst",
    practicalTitle: "Wasser, Reparatur und Laden",
    sightsTitle: "Was du unterwegs siehst",
    placeFacts: (p) => [p.town ? `${p.town}, Kilometer ${p.km}` : `Kilometer ${p.km}`, towns.parts.readableHours(p.hours, "de")],
    fromRoute: " · von der Route",
    website: "Website",
    more: (n, what) => `${n} weitere ${what} in der App`,
    moreStays: "Unterkünfte",
    moreFood: "Lokale",
    waterTitle: "Wasserstellen",
    repairTitle: "Radreparatur",
    chargeTitle: "E-Bike laden",
    onRoute: " · entlang der Route",
    water: (r) =>
      `${r.counts.water} öffentliche Wasserstellen liegen höchstens 150 m von der Route entfernt: ${listAndDe(
        Object.entries(r.water_by_town)
          .filter(([, n]) => n)
          .map(([town, n]) => `${n} in ${town}`)
      )}.`,
    repair: (r) => {
      const items = r.service.filter((s) => s.type !== "charging_station");
      if (!items.length) return "Nahe der Route gibt es keinen öffentlichen Reparaturpunkt.";
      return `${listAndDe(
        items.map((s) => `${s.type === "bicycle_shop" ? `${s.name} (Radladen)` : "eine öffentliche Reparaturstation"} in ${s.town} bei Kilometer ${s.km}`)
      )}.`.replace(/^./, (c) => c.toUpperCase());
    },
    charge: (r) => {
      const items = r.service.filter((s) => s.type === "charging_station");
      if (!items.length) return "Nahe der Route gibt es keine öffentliche Ladestation für E-Bikes, also starte mit vollem Akku.";
      return `${listAndDe(items.map((s) => `${s.name} in ${s.town} bei Kilometer ${s.km}, ${dist(s.m, "de")} abseits der Route`))}.`;
    },
    faqTitle: "Häufige Fragen",
    faq: (r) => {
      const name = r.code || "die Route";
      return [
        { q: `Wie lang ist ${name} und wie viele Höhenmeter hat sie?`, a: `${r.km} km von ${r.from} nach ${r.to}, mit etwa ${metres(r.climb_m, "de")} Anstieg und ${metres(r.descent_m, "de")} Abfahrt.` },
        { q: `Wo ist der höchste Punkt von ${name}?`, a: `${metres(r.high_m, "de")} über dem Meer, bei Kilometer ${r.high_at_km}${r.high_place ? ` bei ${r.high_place}` : ""}.` },
        { q: `Durch welche Orte führt ${name}?`, a: `${listAndDe(r.towns.map((t) => `${t.name} (${t.km_inside} km)`))}.` },
        { q: `Wo kann ich auf ${name} Wasser auffüllen?`, a: TEXT.de.water(r) },
        { q: `Gibt es auf ${name} Radreparatur oder Ladestationen für E-Bikes?`, a: `Reparatur: ${TEXT.de.repair(r)} Laden: ${TEXT.de.charge(r)}` },
      ];
    },
    photo: "Foto",
    hoursSite: "Zeiten auf ihrer Website",
  },
};

/** data.json is written in English: swap labels (kinds, level, country) and sight names for another language. */
function localRoute(route, lang) {
  if (lang === "en") return route;
  const labels = (towns.parts.TEXT[lang] && towns.parts.TEXT[lang].labels) || {};
  const label = (v) => labels[v] || v;
  const place = (p) => ({ ...p, kind: label(p.kind) });
  const written = route.text[lang] || {};
  // Place names in this language through the one name map (Pula → Pulj, Villach → Beljak): stop
  // lists, kilometres per town, place rows and the water count all show the same name as the title.
  const name = (n) => (n ? placeNames.placeName(n, lang) : n);
  const from = written.from || name(route.from);
  const to = written.to || name(route.to);
  const gen = (n) => (lang === "sl" ? placeNames.slGenitive(n) || undefined : undefined);
  return {
    ...route,
    from,
    to,
    from_gen: written.from_gen || gen(from),
    short: written.name || route.code || route.official_name,
    named: Boolean(written.name),
    to_gen: written.to_gen || gen(to),
    high_place: name(route.high_place),
    service: (route.service || []).map((x) => ({ ...x, town: name(x.town) })),
    water_by_town: Object.fromEntries(
      Object.entries(route.water_by_town || {}).reduce((acc, [town, n]) => {
        const key = name(town);
        const hit = acc.find(([k]) => k === key);
        if (hit) hit[1] += n;
        else acc.push([key, n]);
        return acc;
      }, [])
    ),
    level: label(route.level),
    country: (route.country_names && route.country_names[lang]) || (lang === "sl" ? "Slovenija" : route.country),
    // Towns outside Slovenia take their page name in this language (Trst, Triest).
    towns: (route.towns || []).map((town) => {
      const page = towns.TOWNS.find((entry) => (entry.area_code || entry.slug) === town.area_code);
      return page && page.names ? { ...town, name: page.names[lang] || town.name } : { ...town, name: name(town.name) };
    }),
    stays: route.stays.map((x) => ({ ...place(x), town: name(x.town) })),
    food: route.food.map((x) => ({ ...place(x), town: name(x.town) })),
    sights: route.sights.map((x) => ({ ...place(x), town: name(x.town), name: (x.names && x.names[lang]) || x.local_name || x.name, about: null })),
  };
}

function loadRoutes(dir = ROUTES_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
    .map((entry) => path.join(dir, entry.name, "data.json"))
    .filter((file) => fs.existsSync(file))
    .map((file) => {
      const route = JSON.parse(fs.readFileSync(file, "utf8"));
      // Place names written all in capitals read in normal case ("PIZZERIA&GRILL KRAPEK" → "Pizzeria&Grill Krapek").
      // Town names without a spaced dash ("Hoče - Slivnica" → "Hoče-Slivnica").
      const town = placeNames.tidyTownName;
      for (const key of ["stays", "food", "sights", "service"]) {
        if (Array.isArray(route[key])) route[key] = route[key].map((p) => (p && p.name ? { ...p, name: placeNames.tidyPlaceName(p.name), ...(p.local_name ? { local_name: placeNames.tidyPlaceName(p.local_name) } : {}), ...(p.names ? { names: Object.fromEntries(Object.entries(p.names).map(([l, v]) => [l, placeNames.tidyPlaceName(v)])) } : {}), town: town(p.town) } : p));
      }
      route.towns = (route.towns || []).map((t) => ({ ...t, name: town(t.name) }));
      route.water_by_town = Object.fromEntries(Object.entries(route.water_by_town || {}).map(([k, n]) => [town(k), n]));
      // photos.json (route_photos.py or a person; never written by the export): the cover,
      // and photos for sights whose encyclopedia entry has none, keyed by the start of the id.
      const photosFile = path.join(path.dirname(file), "photos.json");
      const photos = fs.existsSync(photosFile) ? JSON.parse(fs.readFileSync(photosFile, "utf8")) : {};
      route.cover = photos.cover || null;
      const chosen = photos.sights || {};
      // A chosen photo also replaces a weak encyclopedia photo; null drops it (the info card is better than a blurry photo).
      route.sights = (route.sights || []).map((sight) => {
        const key = sight.id.slice(0, 8);
        if (!(key in chosen)) return sight;
        const { image, ...rest } = sight;
        return chosen[key] === null ? rest : { ...rest, image: chosen[key] };
      });
      route.text = {};
      for (const lang of Object.keys(TEXT)) {
        const textFile = path.join(path.dirname(file), `text.${lang}.json`);
        if (fs.existsSync(textFile)) route.text[lang] = JSON.parse(fs.readFileSync(textFile, "utf8"));
      }
      return route;
    })
    .map((route) => {
      // data.json holds the ends as found on the mapped line (village names); a
      // written "from" / "to" in the English text gives the names a rider knows.
      const names = route.text.en || {};
      return { ...route, from: names.from || route.from, to: names.to || route.to, short: names.name || route.code || route.official_name, named: Boolean(names.name) };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

const ROUTES = loadRoutes();

function routeBySlug(slug) {
  const route = ROUTES.find((r) => r.slug === slug);
  if (!route) throw new Error(`Unknown signed route: ${slug}`);
  return route;
}

function routeLangs(route) {
  return TOWN_LANGS.filter((lang) => {
    const text = TEXT[lang] && ROUTE_BASE[lang] && route.text[lang];
    return text && (text.status === "published" || towns.showDrafts());
  });
}

const routePath = (route, lang) => `${ROUTE_BASE[lang]}/${route.slug}`;

function signedRoutePages() {
  const pages = [];
  for (const route of ROUTES) {
    const langs = routeLangs(route);
    const alternates = Object.fromEntries(langs.map((lang) => [lang, routePath(route, lang)]));
    const langSwitch = { en: alternates.en || "/tours", sl: alternates.sl || "/sl/tours" };
    if (alternates.de) langSwitch.de = alternates.de;
    for (const lang of langs) {
      const pagePath = routePath(route, lang);
      pages.push({
        id: `signed-route-${route.slug}-${lang}`,
        file: "town.html",
        out: `${pagePath.slice(1)}.html`,
        path: pagePath,
        locales: [lang],
        localePrefix: false,
        indexable: true,
        signedRouteSlug: route.slug,
        townLang: lang,
        dateUpdated: route.checked,
        langSwitch,
        alternates,
        seo: {
          title: (route.text[lang] || {}).seoTitle || TEXT[lang].seoTitle(localRoute(route, lang)),
          description: (route.text[lang] || {}).seoDescription || TEXT[lang].seoDescription(localRoute(route, lang)),
          // The hero is a live map, so a shared link shows the route's cover.
          ...(route.cover ? { ogImage: `/assets/images/og/signed-routes/${route.slug}.jpg` } : {}),
        },
      });
    }
  }
  return pages;
}

/** The published town page for a town on the route (matched on the database code; the page slug is a cleaned name, senana -> sezana). */
function townPage(town, lang) {
  return towns.TOWNS.find((entry) => (entry.area_code || entry.slug) === town.area_code && towns.townLangs(entry).includes(lang)) || null;
}

const townPhoto = (town, lang) => (townPage(town, lang) || {}).heroPhoto || null;

/**
 * One photo, one page (Jakob, 2026-11-30, confirmed 2026-12-01: "Yes, give each route its own
 * photo"). A sight photo belongs to exactly one page:
 *   1. a published town page that lists the sight (the town page shows every sight it lists);
 *   2. else the route whose cover it is;
 *   3. else the route that passes nearest to the sight (ties: slug order).
 * A route page shows only the sight photos it owns; any other sight is a plain card. Town photos
 * appear on a route page only as town cards, which link to the town page that owns them.
 * Checked on the built site by test-photo-reuse.js.
 */
const photoKey = (image) => (image && (image.source || image.src)) || "";
let sightOwners = null;
function sightPhotoOwner(image) {
  if (!sightOwners) {
    sightOwners = new Map();
    for (const town of towns.TOWNS) {
      if (!towns.townLangs(town).length) continue;
      for (const sight of town.sights || []) if (sight.image && sight.image.src && !sightOwners.has(photoKey(sight.image))) sightOwners.set(photoKey(sight.image), `town:${town.slug}`);
    }
    const published = ROUTES.filter((route) => routeLangs(route).length);
    for (const route of published) {
      const cover = routeCover(route);
      if (cover && cover.kind !== "map" && !sightOwners.has(photoKey(cover))) sightOwners.set(photoKey(cover), `route:${route.slug}`);
    }
    const claims = published
      .flatMap((route) => (route.sights || []).filter((sight) => sight.image && sight.image.src).map((sight) => ({ slug: route.slug, m: Number(sight.m) || 0, key: photoKey(sight.image) })))
      .sort((a, b) => a.m - b.m || a.slug.localeCompare(b.slug));
    for (const claim of claims) if (!sightOwners.has(claim.key)) sightOwners.set(claim.key, `route:${claim.slug}`);
  }
  return sightOwners.get(photoKey(image)) || null;
}

/** True when this route page shows the sight with its photo (it owns the photo). */
const ownsSightPhoto = (route, sight) => Boolean(sight && sight.image && sight.image.src) && sightPhotoOwner(sight.image) === `route:${route.slug}`;

/** A photo's caption in this language ("" when that language has none). */
const captionIn = (photo, lang) => (lang === "en" ? photo.caption : photo[`caption_${lang}`]) || "";

/**
 * The photo under the intro (Jakob, 2026-11-30: "always place an image here"), always the route's
 * own: its cover photo (shown nowhere else as content; route cards elsewhere link here), else the
 * first sight photo it owns. The sight whose photo moved up is a plain card in the sights rail,
 * so the page never shows one photo twice. A route with neither keeps the slot empty.
 * Returns { photo, sightId }.
 */
function routeIntroPhoto(route) {
  const cover = routeCover(route);
  if (cover && cover.kind !== "map") {
    const same = (route.sights || []).find((sight) => sight.image && photoKey(sight.image) === photoKey(cover));
    return { photo: cover, sightId: same ? same.id : null };
  }
  const sight = (route.sights || []).find((x) => ownsSightPhoto(route, x));
  return sight ? { photo: sight.image, sightId: sight.id } : { photo: null, sightId: null };
}

/** The intro photo with its caption in this language (a sight photo is captioned with the sight's name). */
function introPhotoIn(route, lang) {
  const { photo, sightId } = routeIntroPhoto(route);
  if (!photo) return null;
  const sight = sightId ? route.sights.find((x) => x.id === sightId) : null;
  const sightName = sight ? (lang !== "en" && ((sight.names && sight.names[lang]) || sight.local_name)) || sight.name : "";
  return { ...photo, caption: captionIn(photo, lang) || sightName || "" };
}

/** A town on the route: links to its town page where one is published in this language. */
function townCard(town, route, t, lang) {
  const page = townPage(town, lang);
  const written = page && page.text[lang];
  // First sentence of the town's intro ("St. Kanzian" is not a sentence end).
  const intro = written && written.intro ? (written.intro.replace(/\bSt\. /g, "St\u0000 ").match(/[^.!?]+[.!?]+/g) || [written.intro])[0].replace(/\u0000/g, ".").trim() : "";
  const photo = page && page.heroPhoto;
  return infoCard({
    image: photo ? { src: photo.src, alt: photo[`caption_${lang}`] || photo.caption || town.name, label: (page.region_names && page.region_names[lang]) || town.region } : null,
    pin: "marker-pin",
    name: town.name,
    facts: t.townFacts(town),
    desc: intro || t.townDesc(town, route),
    value: km(town.km_inside),
    unit: t.ofRoute(route),
    link: page ? { href: `.${towns.townPath(page, lang)}.html`, label: t.viewTown, name: `${t.viewTown}: ${town.name}` } : null,
  });
}

/** The written line for a place (text.<lang>.json "places", keyed by the start of its id), or a plain fallback. */
function aboutPlace(place, written, fallback) {
  const lines = (written && written.places) || {};
  const key = Object.keys(lines).find((id) => id !== "_note" && String(place.id || "").startsWith(id));
  return key ? lines[key] : fallback;
}

function placeCard(place, t, written) {
  return infoCard({
    pin: place.pin,
    name: place.name.split(" - ")[0],
    detail: t.placeDetail(place.town, place.km, dist(place.m, t.lang)),
    hours: shortHours(place.hours, t),
    facilities: facilitiesLine(place.id, t.lang),
    desc: usefulDesc(aboutPlace(place, written, "")),
    lon: place.lon,
    lat: place.lat,
    link: place.site
      ? {
          href: place.site.url,
          label: /(^|\.)facebook\.com$/.test(place.site.label) ? "Facebook" : t.website,
          name: `${place.name}: ${place.site.label}`,
          external: true,
        }
      : null,
  });
}

function mapJson(route) {
  const pins = [];
  for (const group of [route.stays, route.food, route.sights, route.service]) {
    for (const place of group) pins.push({ type: place.pin || place.type, name: place.name, coordinates: [place.lon, place.lat] });
  }
  return JSON.stringify({
    town: true,
    routes: [{ color: ROUTE_BLUE, name: route.code || route.official_name, lines: [route.line] }],
    pins,
    bounds: route.bounds,
  });
}

/** Breadcrumb shared with the described routes and towns (routes-places.js; loaded on use, it requires this file). */
function crumbItems(route, lang) {
  const places = require("./routes-places");
  const entry = places.routeEntries({ townsPublic: true }).find((e) => e.source === "signed" && e.slug === route.slug);
  return entry ? places.routeCrumbs(entry, lang, route.named ? route.short : route.code || route.official_name) : [];
}

function crumbsHtml(route, lang) {
  const items = crumbItems(route, lang);
  return items.length ? require("./routes-places").renderCrumbs(items, lang, "crumbs--hero") : "";
}

function renderHero(route, t, lang, written) {
  return `<section class="tour-hero section" data-section="signed-route.hero">
  <div class="container">
    ${crumbsHtml(route, lang)}
    <div class="tour-hero__panel">
      <div class="tour-hero__copy">
        <h1 class="tour-hero__title">${written.title ? esc(written.title).replace(": ", ": <br />") : t.title({ ...route, code: esc(route.code || ""), from: esc(route.from), to: esc(route.to) })}</h1>
        <p class="tour-hero__lede">${esc(written.lede || t.lede(route))}</p>
        <div class="tour-hero__foot">
          <p class="tour-hero__price"><span>${esc(km(route.km))}</span><span>${esc(t.heroUnit(route))}</span></p>
          <div class="tour-hero__cta">
            <div class="tour-hero__next">
              <span>${esc(t.checkedLabel)}</span>
              <strong>${esc(shortDate(route.checked, lang))}</strong>
            </div>
            <a class="btn btn--primary" href="{{appStoreUrl}}" data-app-modal-open>${esc(t.getApp)}</a>
            <a class="btn btn--secondary" href="#towns">${esc(t.seeTowns)}</a>
          </div>
        </div>
      </div>
      <div class="tour-hero__media tour-hero__media--map">
        <div class="tour-hero__map" id="tour-hero-map" data-tour-map data-slug="signed-${esc(route.slug)}" role="region" aria-label="${esc(t.mapLabel(route))}"></div>
        <script type="application/json" data-tour-route-json>${mapJson(route).replace(/</g, "\\u003c")}</script>
      </div>
    </div>

    <div class="tour-meta">
      <div class="tour-meta__box tour-meta__box--accent">
        <p class="tour-meta__value">${esc(route.code || route.from)}</p>
        <p class="tour-meta__label"><img src="./assets/images/icons/location.svg" alt="" aria-hidden="true" width="18" height="18" /><span>${esc(`${route.level}, ${route.country}`)}</span></p>
      </div>
      <div class="tour-meta__box">
        <p class="tour-meta__value">${esc(km(route.km))}</p>
        <p class="tour-meta__label"><span class="motif" aria-hidden="true"></span><span>${esc(t.facts.length)}</span></p>
      </div>
      <div class="tour-meta__box">
        <p class="tour-meta__value">${esc(metres(route.climb_m, lang))}</p>
        <p class="tour-meta__label"><span class="motif" aria-hidden="true"></span><span>${esc(t.facts.climb)}</span></p>
      </div>
      <div class="tour-meta__box">
        <p class="tour-meta__value">${esc(metres(route.high_m, lang))}</p>
        <p class="tour-meta__label"><span class="motif" aria-hidden="true"></span><span>${esc(t.facts.high)}</span></p>
      </div>
    </div>
  </div>
</section>`;
}

function renderBody(route, t, lang, written) {
  const moreLink = (shown, total, what) =>
    total > shown
      ? `\n        <p class="town-more--cards"><a class="link link--arrow" href="{{appStoreUrl}}" data-app-modal-open>${esc(t.more(total - shown, what))}</a></p>`
      : "";
  const intro = introPhotoIn(route, lang);
  const { sightId: movedId } = routeIntroPhoto(route);
  const sights = route.sights.map((sight) =>
    ownsSightPhoto(route, sight) && !(movedId && sight.id === movedId)
      ? sightCard(
          {
            ...sight,
            about: aboutPlace(sight, written, sight.about ? cap(sight.about) : ""),
            near: null,
            label: t.sightLabel(sight.town, sight.km),
            meta: t.sightMeta(sight.kind, dist(sight.m, t.lang)),
          },
          { name: sight.town },
          t
        )
      : infoCard({
          pin: sight.pin,
          name: sight.name,
          detail: t.placeDetail(sight.town, sight.km, dist(sight.m, t.lang)),
          desc: aboutPlace(sight, written, sight.about ? `${cap(sight.about)}.` : ""),
          lon: sight.lon,
          lat: sight.lat,
        })
  );
  const blocks = [
    // Towns with a photo first (ride order kept within each group), so photo and plain cards do not mix in the grid.
    cardSection({ id: "towns", title: t.townsTitle, cards: [...route.towns.filter((town) => townPhoto(town, lang)), ...route.towns.filter((town) => !townPhoto(town, lang))].map((town) => townCard(town, route, t, lang)), written: written.towns }),
    cardSection({ id: "stays", title: t.staysTitle, cards: route.stays.map((p) => placeCard(p, t, written)), after: moreLink(route.stays.length, route.counts.stays, t.moreStays), written: written.stays }),
    cardSection({ id: "food", title: t.foodTitle, cards: route.food.map((p) => placeCard(p, t, written)), after: moreLink(route.food.length, route.counts.food, t.moreFood), written: written.food }),
    cardSection({
      id: "practical",
      title: t.practicalTitle,
      written: written.practical,
      cards: [
        // With a written paragraph above, the cards keep their figure: the sentences are the questions' answers below.
        infoCard({ pin: "water_point", name: t.waterTitle, desc: written.practical ? "" : t.water(route), value: String(route.counts.water), unit: t.onRoute }),
        infoCard({ pin: "bicycle_repair", name: t.repairTitle, desc: written.practical ? "" : t.repair(route), value: String(route.counts.repair), unit: t.onRoute }),
        infoCard({ pin: "charging_station", name: t.chargeTitle, desc: written.practical ? "" : t.charge(route), value: String(route.counts.chargers), unit: t.onRoute }),
      ],
    }),
    sights.length ? cardSection({ id: "sights", title: t.sightsTitle, cards: sights, rail: sights.length > 3, written: written.sights }) : "",
  ].filter(Boolean);

  return `<section class="tour-body section town-body" data-section="signed-route.body">
  <div class="container tour-body__layout">
    <div class="town-main">
      <p class="town-intro__text">${esc(written.intro || t.intro(route))}</p>
${towns.figureHtml(intro)}
    </div>

    <aside class="tour-aside">
      <div class="tour-aside__card">
        <p class="tour-aside__title">${esc(t.asideTitle(route))}</p>
        <ul class="tour-aside__list">
${t
  .asideItems(route)
  .map((item) => `          <li><span class="motif" aria-hidden="true"></span><span>${esc(item)}</span></li>`)
  .join("\n")}
        </ul>
        <div class="tour-aside__actions">
          <a class="btn btn--primary tour-aside__cta" href="{{appStoreUrl}}" data-app-modal-open>${esc(t.getApp)}</a>
        </div>
        <p class="tour-aside__note">${esc(t.asideNote)}</p>
      </div>
    </aside>
  </div>
</section>
<section class="section town-wide" data-section="signed-route.sections">
  <div class="container">
${blocks.join("\n")}
  </div>
</section>`;
}

function renderFaq(route, t) {
  return `<section class="faq faq--town section" id="faq" data-section="signed-route.faq">
  <div class="faq__inner">
    <h2 class="faq__title">${esc(t.faqTitle)}</h2>
    <div class="faq__list">
${t
  .faq(route)
  .map(
    (item, i) => `      <div class="faq__item${i === 0 ? " is-open" : ""}">
        <h3 class="faq__heading"><button class="faq__q" type="button" aria-expanded="${i === 0 ? "true" : "false"}"><span>${esc(item.q)}</span><span class="motif" aria-hidden="true"></span></button></h3>
        <div class="faq__panel">
          <p class="faq__a">${esc(item.a)}</p>
        </div>
      </div>`
  )
  .join("\n")}
    </div>
    <p class="faq__foot">
      <span data-i18n="home.faq.footnote">If you have any further questions, reach out to our team.</span>
      <a class="link link--arrow" href="./contact.html#message" data-i18n="home.faq.contactLink">Contact us</a>
    </p>
  </div>
</section>`;
}

function injectSignedRoute(html, page) {
  if (!page.signedRouteSlug) return html;
  const lang = page.townLang;
  const route = localRoute(routeBySlug(page.signedRouteSlug), lang);
  const t = TEXT[lang];
  const written = route.text[lang] || {};
  return html
    // town.html is the Places template; a signed route page belongs to Routes in the nav.
    .replace('data-nav="places"', 'data-nav="routes"')
    .replace("<!-- TOWN_HERO -->", renderHero(route, t, lang, written))
    .replace("<!-- TOWN_BODY -->", renderBody(route, t, lang, written))
    .replace("<!-- TOWN_SIGHTS -->", "")
    .replace("<!-- TOWN_FAQ -->", renderFaq(route, t));
}

function signedRouteSitemapDate(page) {
  return page.signedRouteSlug ? page.dateUpdated || "" : null;
}

function signedRouteStructuredNodes(page, origin) {
  if (!page.signedRouteSlug) return null;
  const lang = page.townLang;
  const route = localRoute(routeBySlug(page.signedRouteSlug), lang);
  const t = TEXT[lang];
  const written = route.text[lang] || {};
  const url = `${origin}${page.path}`;
  const geo = (item) => ({ "@type": "GeoCoordinates", latitude: item.lat, longitude: item.lon });
  const stop = (type) => (place) => ({
    "@type": type(place),
    name: place.name,
    ...(place.site ? { url: place.site.url } : {}),
    ...(aboutPlace(place, written, "") ? { description: aboutPlace(place, written, "") } : {}),
    geo: geo(place),
    address: { "@type": "PostalAddress", addressLocality: place.town, addressCountry: place.country_code || route.country_code || "SI" },
  });
  const list = (id, name, items) => ({
    "@type": "ItemList",
    "@id": `${url}#${id}`,
    name,
    numberOfItems: items.length,
    itemListElement: items.map((item, i) => ({ "@type": "ListItem", position: i + 1, item })),
  });
  return [
    {
      "@type": "WebPage",
      "@id": `${url}#webpage`,
      url,
      name: page.seo.title.replace(/ \| Zyflow$/, ""),
      description: page.seo.description,
      inLanguage: lang,
      dateModified: route.checked,
      publisher: { "@id": `${origin}/#organization` },
      about: { "@id": `${url}#route` },
      breadcrumb: { "@id": `${url}#breadcrumb` },
    },
    require("./routes-places").crumbsLd(crumbItems(route, lang), origin, `${url}#breadcrumb`),
    {
      "@type": "TouristTrip",
      "@id": `${url}#route`,
      name: `${route.code ? `${route.code} ` : ""}${route.official_name}`,
      description: written.intro || t.intro(route),
      url,
      touristType: "Cyclists",
      itinerary: {
        "@type": "ItemList",
        itemListElement: route.towns.map((town, i) => ({ "@type": "ListItem", position: i + 1, item: { "@type": "City", name: town.name } })),
      },
    },
    list("stays", (written.stays && written.stays.title) || t.staysTitle, route.stays.map((p) => ({
      ...stop((x) => ({ Hotel: "Hotel", Guesthouse: "BedAndBreakfast", Hostel: "Hostel", Campsite: "Campground" })[x.kind] || "LodgingBusiness")(p),
      ...amenityFeature(p.id, lang),
    }))),
    list("food", (written.food && written.food.title) || t.foodTitle, route.food.map(stop((p) => (p.kind === "Café" ? "CafeOrCoffeeShop" : "Restaurant")))),
    list("sights", (written.sights && written.sights.title) || t.sightsTitle, route.sights.map((sight) => ({
      "@type": "TouristAttraction",
      name: sight.name,
      ...(sight.local_name && sight.local_name !== sight.name ? { alternateName: sight.local_name } : {}),
      ...(aboutPlace(sight, written, sight.about || "") ? { description: aboutPlace(sight, written, sight.about || "") } : {}),
      ...(sight.wiki ? { sameAs: sight.wiki } : {}),
      geo: geo(sight),
    }))),
    {
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      mainEntity: t.faq(route).map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
    },
  ];
}

/**
 * The route's cover for route cards (photo or map, from photos.json), or null.
 * Cards elsewhere (routes-places.js, regions.js) call this rather than reading photos.json.
 */
function routeCover(route) {
  return route && route.cover && route.cover.src ? route.cover : null;
}

/** Share-image crops for every published route with a cover: [{ slug, file }], file relative to rebuild/. */
function signedRouteOgSources() {
  return ROUTES.filter((route) => routeLangs(route).length && routeCover(route)).map((route) => ({ slug: route.slug, file: route.cover.src.replace(/^\.\//, "") }));
}

/**
 * Routes outside Slovenia that a Slovenian route page already covers whole (Parenzana runs on to
 * Poreč): OpenStreetMap relation id → page slug, from content/signed-routes/_eu_registry.json.
 */
const EU_LINKS = (() => {
  const file = path.join(ROUTES_DIR, "_eu_registry.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).links || {} : {};
})();

/** Published page path for a signed route by its code (or OpenStreetMap relation), for links from town pages. */
function signedRouteHref(code, lang, name, areaCode, osmId) {
  if (osmId) {
    const linked = EU_LINKS[String(osmId)];
    const route = ROUTES.find(
      (r) => routeLangs(r).includes(lang) && (((r.osm_ids || []).includes(osmId) && (!areaCode || (r.towns || []).some((town) => town.area_code === areaCode))) || r.slug === (linked && linked.slug))
    );
    return route ? `.${routePath(route, lang)}.html` : "";
  }
  // Two different routes can share a code (D2), so the official name must match too.
  const route = ROUTES.find(
    (r) =>
      r.code &&
      r.code === code &&
      (!name || r.official_name === name) &&
      routeLangs(r).includes(lang) &&
      (!areaCode || (r.towns || []).some((town) => town.area_code === areaCode))
  );
  return route ? `.${routePath(route, lang)}.html` : "";
}

/** The published route page for OpenStreetMap relation ids ("osm-123"): its own records, or a link in _eu_registry.json. */
function routePageForRecords(ids, lang) {
  const pages = ROUTES.filter((r) => routeLangs(r).includes(lang));
  const own = pages.find((r) => (r.records || []).some((id) => ids.includes(id)));
  if (own) return own;
  const linked = ids.map((id) => EU_LINKS[String(id).replace(/^osm-/, "")]).find(Boolean);
  return linked ? pages.find((r) => r.slug === linked.slug) || null : null;
}

/**
 * One length per route: a route record that has a page (its own records, or a link in
 * _eu_registry.json) is as long as the page says, whether or not the page is published yet.
 */
function publishedPageForRecords(ids) {
  // Only pages that are published (in English): an unwritten page's line can still be a fragment
  // (tier 3), and a draft must not change what a live card says.
  const pages = ROUTES.filter((r) => r.text && r.text.en && r.text.en.status === "published");
  const own = pages.find((r) => (r.records || []).some((id) => ids.includes(id)));
  return own || ids.map((id) => EU_LINKS[String(id).replace(/^osm-/, "")]).filter(Boolean).map((l) => pages.find((r) => r.slug === l.slug)).find(Boolean) || null;
}

function pageLengthForRecords(ids) {
  const page = publishedPageForRecords(ids);
  return page && Number(page.km) ? Number(page.km) : null;
}

function signedRouteLlmsLines(origin) {
  return signedRoutePages()
    .filter((page) => page.townLang === "en")
    .map((page) => {
      const r = routeBySlug(page.signedRouteSlug);
      return `- [${r.code ? `${r.code}: ` : ""}${r.from} to ${r.to}](${origin}${page.path}): signed cycle route, ${r.km} km, about ${r.climb_m} m of climbing, through ${listAnd(r.towns.map((t) => t.name))}. Last checked ${r.checked}.`;
    });
}

module.exports = {
  ROUTES,
  signedRoutePages,
  injectSignedRoute,
  signedRouteSitemapDate,
  signedRouteStructuredNodes,
  signedRouteHref,
  signedRouteLlmsLines,
  routeCover,
  introPhotoIn,
  ownsSightPhoto,
  signedRouteOgSources,
  localRoute,
  // Shared with routes-places.js (the /tours list and the route ↔ town links).
  routeLangs,
  routePath,
  routePageForRecords,
  pageLengthForRecords,
  publishedPageForRecords,
};
