/**
 * Signed route pages (/tours/<route>, /sl/tours/<route>): content checks on every
 * written text file, and the draft gate. Content checks read the files directly;
 * the gate test builds into a temp dist like test-towns.js.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { tempDir } = require("./test-temp");

const BUILD = path.join(__dirname, "build.js");
const ROUTES_DIR = path.join(__dirname, "..", "..", "content", "signed-routes");
const DASHES = /[‒–—―]| - /;

const routes = fs
  .readdirSync(ROUTES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(ROUTES_DIR, entry.name, "data.json")))
  .map((entry) => {
    const dir = path.join(ROUTES_DIR, entry.name);
    const text = {};
    for (const lang of ["en", "sl"]) {
      const file = path.join(dir, `text.${lang}.json`);
      if (fs.existsSync(file)) text[lang] = JSON.parse(fs.readFileSync(file, "utf8"));
    }
    return { slug: entry.name, data: JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8")), text };
  });
const written = routes.filter((r) => Object.keys(r.text).length);

/** All page strings of a text file (bodies, titles, place lines), without keys starting with "_". */
function pageStrings(text) {
  const out = [];
  const walk = (value, key) => {
    if (key && key.startsWith("_")) return;
    if (typeof value === "string") out.push(value);
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  walk(text);
  return out;
}

test("there are written route pages to check", () => {
  assert.ok(written.length > 0);
});

for (const route of written) {
  test(`${route.slug}: both languages, valid status, no dashes`, () => {
    assert.ok(route.text.en, "English text exists");
    assert.ok(route.text.sl, "Slovenian text exists");
    for (const [lang, text] of Object.entries(route.text)) {
      assert.ok(["draft", "published"].includes(text.status), `${lang}: status is draft or published`);
      for (const line of pageStrings(text)) assert.doesNotMatch(line, DASHES, `${lang}: no dash in "${line.slice(0, 80)}"`);
    }
    if (route.text.sl.status === "published") assert.ok(route.text.sl.from_gen && route.text.sl.to_gen, "Slovenian ends have genitive forms");
  });

  test(`${route.slug}: place lines belong to picked places`, () => {
    const ids = ["stays", "food", "sights"].flatMap((group) => route.data[group].map((p) => String(p.id)));
    for (const [lang, text] of Object.entries(route.text)) {
      for (const key of Object.keys(text.places || {}).filter((k) => !k.startsWith("_"))) {
        assert.ok(ids.some((id) => id.startsWith(key)), `${lang}: place line ${key} has a pick in data.json`);
      }
    }
  });
}

test("meta descriptions of route pages stay within 160 characters", () => {
  const prev = process.env.TOWNS_DRAFTS;
  process.env.TOWNS_DRAFTS = "true";
  // Fresh module state: signed-routes.js reads TOWNS_DRAFTS through towns.js when loaded.
  for (const key of Object.keys(require.cache)) if (/rebuild\/scripts\/(towns|signed-routes)\.js$/.test(key)) delete require.cache[key];
  const { signedRoutePages } = require("./signed-routes");
  for (const page of signedRoutePages()) {
    assert.ok(page.seo.description.length <= 160, `${page.path}: ${page.seo.description.length} characters`);
  }
  if (prev === undefined) delete process.env.TOWNS_DRAFTS;
  else process.env.TOWNS_DRAFTS = prev;
});

test("draft route pages are not built for the live site", () => {
  const dist = tempDir("zyflow-routes-dist-");
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_DRAFTS: "", SITE_INDEX: "" },
    stdio: "pipe",
  });
  for (const route of written) {
    for (const [lang, text] of Object.entries(route.text)) {
      const file = path.join(dist, lang === "en" ? "tours" : "sl/tours", `${route.slug}.html`);
      assert.equal(fs.existsSync(file), text.status === "published", `${lang} ${route.slug}: built only when published`);
    }
  }
});

/** photos.json next to data.json: the cover and chosen sight photos (route_photos.py or a person). */
const REBUILD = path.join(__dirname, "..");
const photosOf = (route) => {
  const file = path.join(ROUTES_DIR, route.slug, "photos.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
};
const credited = (image, what) => {
  for (const key of ["author", "licence", "source"]) assert.ok(String(image[key] || "").trim(), `${what}: ${key}`);
  assert.match(image.source, /^https:\/\//, `${what}: source is a link`);
  assert.doesNotMatch(image.licence, /fair use|non-free|all rights/i, `${what}: free licence`);
};

for (const route of routes.filter((r) => Object.values(r.text).some((t) => t.status === "published"))) {
  test(`${route.slug}: published route has a cover (photo with credit, or map) whose file exists`, () => {
    const cover = photosOf(route).cover;
    assert.ok(cover, "photos.json has a cover");
    assert.ok(["photo", "map"].includes(cover.kind), "cover kind is photo or map");
    assert.ok(fs.existsSync(path.join(REBUILD, cover.src.replace(/^\.\//, ""))), `${cover.src} exists`);
    if (cover.kind === "photo") credited(cover, "cover");
  });
}

for (const route of routes) {
  test(`${route.slug}: chosen sight photos belong to sights, are credited and exist`, () => {
    const chosen = photosOf(route).sights || {};
    for (const [key, image] of Object.entries(chosen)) {
      if (key.startsWith("_") || image === null) continue;
      assert.ok(route.data.sights.some((s) => String(s.id).startsWith(key)), `${key} is a sight of the route`);
      credited(image, key);
      assert.ok(fs.existsSync(path.join(REBUILD, image.src.replace(/^\.\//, ""))), `${image.src} exists`);
    }
  });
}

test("no route cover is the hero photo of a town it passes (that town page shows the route's card)", () => {
  const TOWNS_DIR = path.join(__dirname, "..", "..", "content", "towns");
  const heroes = {};
  for (const slug of fs.readdirSync(TOWNS_DIR)) {
    const photosFile = path.join(TOWNS_DIR, slug, "photos.json");
    const dataFile = path.join(TOWNS_DIR, slug, "data.json");
    if (!fs.existsSync(photosFile) || !fs.existsSync(dataFile)) continue;
    const photos = JSON.parse(fs.readFileSync(photosFile, "utf8"));
    const hero = (photos.photos || []).find((p) => p.src === photos.hero) || (photos.photos || [])[0];
    if (hero) heroes[JSON.parse(fs.readFileSync(dataFile, "utf8")).area_code || slug] = hero.source;
  }
  for (const route of routes) {
    const cover = photosOf(route).cover;
    if (!cover || !cover.source) continue;
    for (const town of route.data.towns || []) {
      assert.notEqual(cover.source, heroes[town.area_code], `${route.slug}: cover is the hero of ${town.area_code}`);
    }
  }
});

const CARD_RATIO = 411 / 279;

test("card photos on published town and route pages are big enough to stay crisp at 2x (800 x 540, no panoramas)", async () => {
  const sharp = require("sharp");
  const towns = require("./towns");
  const signed = require("./signed-routes");
  const photos = new Map();
  const add = (image, where) => {
    if (image && image.src && !/\.png$/.test(image.src)) photos.set(image.src, where);
  };
  for (const town of towns.TOWNS.filter((entry) => towns.townLangs(entry).length)) {
    add(town.heroPhoto, `${town.slug} hero`);
    // The photos under the intro and between sections (figures as wide as a card or wider).
    for (const photo of town.bodyPhotos || []) add(photo, `${town.slug}: ${photo.caption}`);
    for (const sight of town.sights || []) add(sight.image, `${town.slug}: ${sight.name}`);
  }
  for (const route of signed.ROUTES.filter((entry) => signed.routeLangs(entry).length)) {
    add(signed.routeCover(route), `${route.slug} cover`);
    for (const sight of route.sights || []) add(sight.image, `${route.slug}: ${sight.name}`);
  }
  const weak = [];
  for (const [src, where] of photos) {
    const { width, height } = await sharp(path.join(REBUILD, src.replace(/^\.\//, ""))).metadata();
    // What a card (about 411 x 279 CSS px) keeps after its cover crop, at 2x.
    const keptW = Math.min(width, height * CARD_RATIO);
    const keptH = Math.min(height, width / CARD_RATIO);
    if (keptW < 800 || keptH < 540 || width / height > 2) weak.push(`${where}: ${width}x${height} (${src})`);
  }
  assert.deepEqual(weak, [], "replace, upscale from Commons (upgrade_photos.py) or drop these");
});

// The photo under the intro on town and route pages (tests kept in their own file).
require("./test-intro-photos");
