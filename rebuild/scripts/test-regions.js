/**
 * Region and area pages (/cycling/<region>, /sl/kolesarjenje/<region>): content checks on the
 * hand-written texts, address checks against town pages, and the draft gate.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { tempDir } = require("./test-temp");

const BUILD = path.join(__dirname, "build.js");
const ROOT = path.join(__dirname, "..", "..");
const REGIONS_DIR = path.join(ROOT, "content", "regions");
const TOWNS_DIR = path.join(ROOT, "content", "towns");
const DASHES = /[‒–—―]| - /;

const registry = JSON.parse(fs.readFileSync(path.join(REGIONS_DIR, "_registry.json"), "utf8")).pages;
const regions = registry
  .filter((entry) => fs.existsSync(path.join(REGIONS_DIR, entry.slug, "data.json")))
  .map((entry) => {
    const text = {};
    for (const lang of ["en", "sl"]) {
      const file = path.join(REGIONS_DIR, entry.slug, `text.${lang}.json`);
      if (fs.existsSync(file)) text[lang] = JSON.parse(fs.readFileSync(file, "utf8"));
    }
    return { entry, data: JSON.parse(fs.readFileSync(path.join(REGIONS_DIR, entry.slug, "data.json"), "utf8")), text };
  });
const written = regions.filter((r) => Object.keys(r.text).length);
const townSlugs = fs
  .readdirSync(TOWNS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
  .map((d) => d.name);

function pageStrings(text) {
  const out = [];
  const walk = (value, key) => {
    if (key && (key.startsWith("_") || ["hero", "thumb", "order", "href", "icon", "sight", "status"].includes(key))) return;
    if (typeof value === "string") out.push(value);
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  walk(text);
  return out;
}

test("every registry page has data, and slugs are unique", () => {
  const slugs = registry.map((e) => e.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const entry of registry) assert.ok(fs.existsSync(path.join(REGIONS_DIR, entry.slug, "data.json")), `${entry.slug}: data.json exists`);
});

test("region addresses never collide with town addresses", () => {
  for (const { entry } of regions) {
    for (const slug of [entry.slug, ...Object.values(entry.slugs || {})]) {
      assert.ok(!townSlugs.includes(slug), `${slug} is also a town page`);
    }
  }
});

for (const region of written) {
  test(`${region.entry.slug}: both languages, valid status, no dashes`, () => {
    assert.ok(region.text.en, "English text exists");
    assert.ok(region.text.sl, "Slovenian text exists");
    for (const [lang, text] of Object.entries(region.text)) {
      assert.ok(["draft", "published"].includes(text.status), `${lang}: status is draft or published`);
      for (const line of pageStrings(text)) assert.doesNotMatch(line, DASHES, `${lang}: no dash in "${line.slice(0, 80)}"`);
    }
  });
}

test("meta descriptions of region pages stay within 160 characters", () => {
  const prev = process.env.TOWNS_DRAFTS;
  process.env.TOWNS_DRAFTS = "true";
  for (const key of Object.keys(require.cache)) if (/rebuild\/scripts\/(towns|signed-routes|regions|routes-places)\.js$/.test(key)) delete require.cache[key];
  const { regionPages } = require("./regions");
  const pages = regionPages();
  assert.ok(pages.length >= registry.length, "every region builds in a preview");
  for (const page of pages) assert.ok(page.seo.description.length <= 160, `${page.path}: ${page.seo.description.length} characters`);
  if (prev === undefined) delete process.env.TOWNS_DRAFTS;
  else process.env.TOWNS_DRAFTS = prev;
});

test("draft region pages are not built for the live site", () => {
  const dist = tempDir("zyflow-regions-dist-");
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_DRAFTS: "", SITE_INDEX: "" },
    stdio: "pipe",
  });
  for (const region of regions) {
    for (const lang of ["en", "sl"]) {
      const text = region.text[lang];
      const slug = (region.entry.slugs && region.entry.slugs[lang]) || region.entry.slug;
      // Regions outside Slovenia sit under their country (cycling/austria/carinthia).
      const country = region.data && region.data.country_slugs ? region.data.country_slugs[lang] : "";
      const file = path.join(dist, lang === "en" ? "cycling" : "sl/kolesarjenje", country, `${slug}.html`);
      assert.equal(fs.existsSync(file), Boolean(text && text.status === "published"), `${lang} ${region.entry.slug}: built only when published`);
    }
  }
});
