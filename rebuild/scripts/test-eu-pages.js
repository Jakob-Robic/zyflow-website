/**
 * Wave 1 outside Slovenia (2026-11-30): town, route and region pages for Carinthia,
 * Friuli Venezia Giulia and Istria in English, German and Slovenian, under a country
 * level (/cycling/austria/villach, /de/radfahren/oesterreich/villach,
 * /sl/kolesarjenje/avstrija/beljak). Checks the texts (draft gate, no dashes, all three
 * languages), the addresses and the built pages of a preview with drafts.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const BUILD = path.join(__dirname, "build.js");
const CONTENT = path.join(__dirname, "..", "..", "content");
const REGISTRY = JSON.parse(fs.readFileSync(path.join(CONTENT, "towns/_eu_wave1.json"), "utf8"));
const ROUTES = JSON.parse(fs.readFileSync(path.join(CONTENT, "signed-routes/_eu_registry.json"), "utf8")).routes;
const REGIONS = JSON.parse(fs.readFileSync(path.join(CONTENT, "regions/_registry.json"), "utf8")).pages.filter((p) => p.country);
const LANGS = ["en", "de", "sl"];
const BASE = { en: "cycling", de: "de/radfahren", sl: "sl/kolesarjenje" };
const ROUTE_BASE = { en: "tours", de: "de/tours", sl: "sl/tours" };
const DASHES = /[–—]|\s-\s|\s-$|^-\s/;
// Batch 1, published by Jakob on 2026-11-30 ("publish batch 1"): English and Slovenian only.
// German stays a draft until a native read; everything else in wave 1 stays a draft.
const BATCH1 = {
  towns: ["villach", "klagenfurt", "velden", "poertschach", "millstatt", "finkenstein", "hermagor", "trieste", "grado", "tarvisio", "gorizia", "rovinj", "porec", "pula", "buje"],
  routes: ["drauradweg-r1", "fvg3-ciclovia-pedemontana", "eurovelo-9-istria", "fvg2-ciclovia-del-mare-adriatico", "gailtal-radweg-r3", "alpe-adria-radweg"],
  regions: ["carinthia", "friuli-venezia-giulia"],
};
const expected = (slug, lang) => ([...BATCH1.towns, ...BATCH1.routes, ...BATCH1.regions].includes(slug) && lang !== "de" ? "published" : "draft");

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Every string a reader sees in a text file (not the notes, not the keys). */
function pageStrings(value, key = "") {
  if (key.startsWith("_")) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((v) => pageStrings(v));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => pageStrings(v, k));
  return [];
}

function visibleMain(html) {
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  return main
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

const townFile = (data, lang) => `${BASE[lang]}/${data.country_slugs[lang]}/${data.slugs[lang]}.html`;

test("wave 1 has its 35 towns, 3 regions and route pages, each with data", () => {
  assert.equal(REGISTRY.towns.length, 35);
  assert.equal(REGIONS.length, 3);
  for (const town of REGISTRY.towns) assert.ok(fs.existsSync(path.join(CONTENT, "towns", town.slugs.en, "data.json")), `${town.slugs.en}: data.json`);
  for (const route of ROUTES) assert.ok(fs.existsSync(path.join(CONTENT, "signed-routes", route.slug, "data.json")), `${route.slug}: data.json`);
  for (const region of REGIONS) assert.ok(fs.existsSync(path.join(CONTENT, "regions", region.slug, "data.json")), `${region.slug}: data.json`);
});

test("every wave 1 text exists in three languages, has its batch status and no dash", () => {
  const folders = [
    ...REGISTRY.towns.map((t) => path.join(CONTENT, "towns", t.slugs.en)),
    ...ROUTES.map((r) => path.join(CONTENT, "signed-routes", r.slug)),
    ...REGIONS.map((r) => path.join(CONTENT, "regions", r.slug)),
  ];
  for (const folder of folders) {
    for (const lang of LANGS) {
      const file = path.join(folder, `text.${lang}.json`);
      assert.ok(fs.existsSync(file), `${path.basename(folder)}: text.${lang}.json`);
      const text = readJson(file);
      assert.equal(text.status, expected(path.basename(folder), lang), `${path.basename(folder)} ${lang}: status`);
      for (const line of pageStrings(text)) assert.doesNotMatch(line, DASHES, `${path.basename(folder)} ${lang}: dash in "${line.slice(0, 80)}"`);
    }
  }
});

test("town addresses: unique per country and language, Slovenian towns unchanged", () => {
  for (const lang of LANGS) {
    const seen = new Set();
    for (const town of REGISTRY.towns) {
      const data = readJson(path.join(CONTENT, "towns", town.slugs.en, "data.json"));
      const key = townFile(data, lang);
      assert.ok(!seen.has(key), `${key} used twice`);
      seen.add(key);
      assert.equal(data.slugs[lang], town.slugs[lang]);
    }
  }
  for (const slug of ["bled", "koper", "kranjska-gora"]) {
    const data = readJson(path.join(CONTENT, "towns", slug, "data.json"));
    assert.equal(data.country_slugs, undefined, `${slug} stays at /cycling/${slug}`);
  }
});

test("one length per route: km inside never exceeds it, page routes use the page's length, texts agree", () => {
  const pages = new Map();
  const registry = readJson(path.join(CONTENT, "signed-routes/_eu_registry.json"));
  for (const entry of registry.routes) {
    const data = readJson(path.join(CONTENT, "signed-routes", entry.slug, "data.json"));
    for (const id of entry.osm_ids) pages.set(id, data);
  }
  for (const town of REGISTRY.towns) {
    const data = readJson(path.join(CONTENT, "towns", town.slugs.en, "data.json"));
    for (const route of data.routes) {
      assert.ok(route.km_inside <= route.length_km, `${town.slugs.en}: ${route.name} has ${route.km_inside} km inside but is ${route.length_km} km long`);
      const page = pages.get(route.osm_id);
      if (page) assert.equal(route.length_km, page.km, `${town.slugs.en}: ${route.name} is ${page.km} km on its page`);
    }
    const lengths = new Set(data.routes.map((r) => r.length_km));
    const num = (x) => Number(String(x).replace(/[.,]/g, ""));
    const said = {
      en: [...readJson(path.join(CONTENT, "towns", town.slugs.en, "text.en.json")).routes.body.matchAll(/of its ([\d,]+) km/g)].map((m) => num(m[1])),
      de: [...readJson(path.join(CONTENT, "towns", town.slugs.en, "text.de.json")).routes.body.matchAll(/Von den ([\d.]+) km/g)].map((m) => num(m[1])),
      sl: [...readJson(path.join(CONTENT, "towns", town.slugs.en, "text.sl.json")).routes.body.matchAll(/Od ([\d.]+) km/g)].map((m) => num(m[1])),
    };
    for (const [lang, values] of Object.entries(said)) {
      for (const km of values) assert.ok(lengths.has(km), `${town.slugs.en} ${lang}: the text says ${km} km, no route card has that length`);
    }
  }
  for (const region of REGIONS) {
    for (const route of readJson(path.join(CONTENT, "regions", region.slug, "data.json")).routes) {
      assert.ok(route.km_inside <= route.length_km, `${region.slug}: ${route.name} ${route.km_inside} km inside, ${route.length_km} km long`);
    }
  }
});

test("live build: batch 1 in English and Slovenian, no German, no other wave 1 page", () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "zyflow-eu-live-"));
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_PUBLIC: "true", TOWNS_DRAFTS: "", SITE_INDEX: "true" },
    stdio: "pipe",
  });
  const sitemap = fs.readFileSync(path.join(dist, "sitemap.xml"), "utf8");
  assert.equal(fs.existsSync(path.join(dist, "de/radfahren")), false, "no German town pages");
  assert.equal(fs.existsSync(path.join(dist, "de/tours")), false, "no German route pages");
  assert.doesNotMatch(sitemap, /\/de\/(radfahren|tours)/);
  for (const town of REGISTRY.towns) {
    const data = readJson(path.join(CONTENT, "towns", town.slugs.en, "data.json"));
    for (const lang of ["en", "sl"]) {
      const live = expected(town.slugs.en, lang) === "published";
      const file = townFile(data, lang);
      assert.equal(fs.existsSync(path.join(dist, file)), live, `${lang} ${town.slugs.en}: built only when published`);
      if (live) {
        assert.match(fs.readFileSync(path.join(dist, file), "utf8"), /<meta name="robots" content="index, follow"/, `${file} indexable`);
        assert.ok(sitemap.includes(`/${file.replace(/\.html$/, "")}<`), `${file} in the sitemap`);
      }
    }
  }
  for (const route of ROUTES) {
    for (const lang of ["en", "sl"]) {
      const live = expected(route.slug, lang) === "published";
      assert.equal(fs.existsSync(path.join(dist, ROUTE_BASE[lang], `${route.slug}.html`)), live, `${lang} ${route.slug}: built only when published`);
    }
  }
  for (const region of REGIONS) {
    const data = readJson(path.join(CONTENT, "regions", region.slug, "data.json"));
    for (const lang of ["en", "sl"]) {
      const slug = (region.slugs && region.slugs[lang]) || region.slug;
      const live = expected(region.slug, lang) === "published";
      assert.equal(fs.existsSync(path.join(dist, BASE[lang], data.country_slugs[lang], `${slug}.html`)), live, `${lang} ${region.slug}: built only when published`);
    }
  }
  assert.ok(fs.existsSync(path.join(dist, "cycling/bled.html")), "published Slovenian town still built at its address");
});

test("preview: town, route, region and country pages in three languages", async (t) => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "zyflow-eu-preview-"));
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_PUBLIC: "true", TOWNS_DRAFTS: "true", SITE_INDEX: "" },
    stdio: "pipe",
  });
  const read = (rel) => fs.readFileSync(path.join(dist, rel), "utf8");
  const english = ["Places to stay", "Common questions", "Get the app", "View route", "National route", "Local route", "Regional route", "International route", "Signed route", "in total", "Hours on their website", "signed routes in"];

  for (const town of REGISTRY.towns) {
    await t.test(town.slugs.en, () => {
      const data = readJson(path.join(CONTENT, "towns", town.slugs.en, "data.json"));
      for (const lang of LANGS) {
        const html = read(townFile(data, lang));
        const text = visibleMain(html);
        assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${lang}: one h1`);
        assert.match(html, new RegExp(`<html[^>]* lang="${lang}"`), `${lang}: page language`);
        assert.doesNotMatch(text, /\bundefined\b|\bNaN\b|\[object Object\]/, `${lang}: no broken values`);
        assert.doesNotMatch(html, /<!-- TOWN_[A-Z]+ -->/, `${lang}: every marker replaced`);
        for (const other of LANGS) assert.match(html, new RegExp(`hreflang="${other}"`), `${lang}: links its ${other} version`);
        assert.match(html, /data-lang="de"/, `${lang}: the language switch offers German`);
        assert.ok(text.includes(data.country_names[lang]), `${lang}: names the country ${data.country_names[lang]}`);
        assert.ok(!/\bSlovenia\b|\bSlowenien\b/.test(text.split(/Towns nearby|Orte in der Nähe|Kraji v bližini/)[0].replace(/Slovenija Camino/g, "")), `${lang}: no Slovenia claim above the nearby towns`);
        if (lang !== "en") for (const word of english) assert.ok(!text.includes(word), `${lang}: English left: "${word}"`);
        assert.equal((html.match(/data-tour-map/g) || []).length, 1, `${lang}: one map`);
      }
    });
  }

  await t.test("route rails abroad: no route under 15 km, cards with real facts, route cards with a cover", () => {
    for (const town of REGISTRY.towns) {
      const data = readJson(path.join(CONTENT, "towns", town.slugs.en, "data.json"));
      const html = read(townFile(data, "en"));
      const rail = (html.match(/<div class="town-block" id="routes"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/) || [""])[0];
      for (const m of rail.matchAll(/route, (\d+) km</g)) assert.ok(Number(m[1]) >= 15, `${town.slugs.en}: a ${m[1]} km route in the rail`);
      assert.doesNotMatch(rail, /with its own signs/, `${town.slugs.en}: filler line on a route card`);
      const here = (html.match(/id="routes-here"[\s\S]*?town-rail__nav/) || [""])[0];
      assert.doesNotMatch(here, /tour-card__media--plain/, `${town.slugs.en}: a route card without a cover`);
    }
  });

  await t.test("country hubs list their towns", () => {
    for (const [cc, country] of Object.entries(REGISTRY.countries)) {
      for (const lang of LANGS) {
        const hub = read(`${BASE[lang]}/${country.slugs[lang]}.html`);
        for (const town of REGISTRY.towns.filter((x) => x.id.startsWith(cc))) {
          assert.match(hub, new RegExp(`/${BASE[lang]}/${country.slugs[lang]}/${town.slugs[lang]}"`), `${lang} ${cc} hub lists ${town.slugs.en}`);
        }
      }
    }
    assert.match(read("cycling.html"), /href="\/cycling\/austria"/, "main hub links the Austrian hub");
  });

  await t.test("route pages", () => {
    for (const route of ROUTES) {
      for (const lang of LANGS) {
        const html = read(`${ROUTE_BASE[lang]}/${route.slug}.html`);
        const text = visibleMain(html);
        assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${route.slug} ${lang}: one h1`);
        assert.doesNotMatch(text, /\bundefined\b|\bNaN\b|\bin None\b/, `${route.slug} ${lang}: no broken values`);
        if (lang !== "en") for (const word of english) assert.ok(!text.includes(word), `${route.slug} ${lang}: English left: "${word}"`);
      }
    }
    // Buje links the live Parenzana page rather than a copy of it.
    assert.match(read("cycling/croatia/buje.html"), /href="\/tours\/parenzana"/);
  });

  await t.test("region pages", () => {
    for (const region of REGIONS) {
      const data = readJson(path.join(CONTENT, "regions", region.slug, "data.json"));
      for (const lang of LANGS) {
        const slug = (region.slugs && region.slugs[lang]) || region.slug;
        const html = read(`${BASE[lang]}/${data.country_slugs[lang]}/${slug}.html`);
        const text = visibleMain(html);
        assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${region.slug} ${lang}: one h1`);
        assert.ok(text.includes(data.country_names[lang]), `${region.slug} ${lang}: names its country`);
        assert.doesNotMatch(text, /\bundefined\b|\bNaN\b/, `${region.slug} ${lang}: no broken values`);
        if (lang !== "en") for (const word of english) assert.ok(!text.includes(word), `${region.slug} ${lang}: English left: "${word}"`);
      }
    }
  });
});
