/**
 * Town pages (/cycling/<town>) and their hub: the TOWNS_PUBLIC switch, the draft
 * gate, and what every built town page must contain. The build tests run build.js
 * into a temp dist like test-guides.js, on the real content in content/towns.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { tempDir } = require("./test-temp");

const BUILD = path.join(__dirname, "build.js");
const TOWNS_DIR = path.join(__dirname, "..", "..", "content", "towns");

function buildDist(env) {
  const dist = tempDir("zyflow-towns-dist-");
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_PUBLIC: "false", TOWNS_DRAFTS: "", SITE_INDEX: "", JOURNAL_PUBLIC: "false", ...env },
    stdio: "pipe",
  });
  return dist;
}

function buildFails(env) {
  const dist = tempDir("zyflow-towns-fail-");
  const result = spawnSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_PUBLIC: "false", TOWNS_DRAFTS: "", SITE_INDEX: "", JOURNAL_PUBLIC: "false", ...env },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0, "build was expected to fail");
  return `${result.stdout}\n${result.stderr}`;
}

function read(dist, rel) {
  return fs.readFileSync(path.join(dist, rel), "utf8");
}

/** Visible text of a page: no scripts, styles or tags. */
function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

const towns = fs
  .readdirSync(TOWNS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_") && fs.existsSync(path.join(TOWNS_DIR, entry.name, "data.json")))
  .map((entry) => ({ slug: entry.name, data: JSON.parse(fs.readFileSync(path.join(TOWNS_DIR, entry.name, "data.json"), "utf8")) }));

const BASE = { en: "cycling", de: "de/radfahren", sl: "sl/kolesarjenje" };
/** A town page's file in dist: towns outside Slovenia sit under their country (cycling/austria/villach.html). */
function townFile(data, lang = "en") {
  const country = data.country_slugs ? `${data.country_slugs[lang]}/` : "";
  return `${BASE[lang]}/${country}${(data.slugs && data.slugs[lang]) || data.slug}.html`;
}

test("switch off: no town pages, no footer link, crawlers kept out", () => {
  const dist = buildDist({});
  assert.equal(fs.existsSync(path.join(dist, "cycling")), false, "no /cycling pages while TOWNS_PUBLIC is off");
  assert.equal(fs.existsSync(path.join(dist, "cycling.html")), false, "no hub while TOWNS_PUBLIC is off");
  assert.doesNotMatch(read(dist, "index.html"), /href="[^"]*\/cycling"/, "footer must not link the hub");
  assert.match(read(dist, "robots.txt"), /Disallow: \/cycling/);
  assert.doesNotMatch(read(dist, "sitemap.xml"), /\/cycling/);
});

test("switch on without drafts fails while no town is published", () => {
  const published = towns.some(({ slug }) => {
    const file = path.join(TOWNS_DIR, slug, "text.en.json");
    return fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8")).status === "published";
  });
  if (published) return; // once a town is published this case no longer applies
  buildFails({ TOWNS_PUBLIC: "true" });
});

test("production build: published towns indexed, in the sitemap, hub linked", () => {
  const dist = buildDist({ TOWNS_PUBLIC: "true", SITE_INDEX: "true" });
  const published = towns.filter(({ slug }) => {
    const file = path.join(TOWNS_DIR, slug, "text.en.json");
    return fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8")).status === "published";
  });
  for (const { slug, data } of published) {
    const html = read(dist, townFile(data));
    assert.match(html, /<meta name="robots" content="index, follow"/, `${slug} indexable`);
    assert.match(read(dist, "sitemap.xml"), new RegExp(`/${townFile(data).replace(/\.html$/, "")}<`), `${slug} in sitemap`);
  }
  if (published.length) {
    assert.doesNotMatch(read(dist, "robots.txt"), /Disallow: \/cycling/);
    assert.match(read(dist, "index.html"), /href="[^"]*\/cycling"/, "footer links the hub");
  }
});

test("drafts are never indexed", () => {
  const out = buildFails({ TOWNS_PUBLIC: "true", TOWNS_DRAFTS: "true", SITE_INDEX: "true" });
  assert.match(out, /draft/i);
});

test("town texts give a route the same length as its card and its published page", () => {
  const signed = require("./signed-routes");
  for (const { slug, data } of towns) {
    for (const lang of ["en", "sl"]) {
      const file = path.join(TOWNS_DIR, slug, `text.${lang}.json`);
      if (!fs.existsSync(file)) continue;
      const text = JSON.parse(fs.readFileSync(file, "utf8"));
      const words = [text.intro, ...["routes", "stays", "food", "practical", "sights"].map((k) => text[k] && text[k].body)].filter(Boolean).join(" ");
      for (const route of data.routes) {
        const page = signed.pageLengthForRecords([String(route.id)]);
        if (!page || page === route.length_km) continue;
        const key = route.code || route.name;
        for (const sentence of words.split(/(?<=[.?!])\s/).filter((x) => x.includes(key))) {
          assert.doesNotMatch(sentence, new RegExp(`\\b${route.length_km} km`), `${slug} ${lang}: ${key} is ${page} km on its page, the text says ${route.length_km}`);
        }
      }
    }
  }
});

test("every town page builds whole (preview with drafts)", async (t) => {
  const dist = buildDist({ TOWNS_PUBLIC: "true", TOWNS_DRAFTS: "true" });
  const hub = read(dist, "cycling.html");

  await t.test("hub lists every town and never says 0 or 1 routes", () => {
    // Slovenian towns on the main hub; a town abroad on its country's hub (cycling/austria).
    for (const { slug, data } of towns) {
      const page = data.country_slugs ? read(dist, `cycling/${data.country_slugs.en}.html`) : hub;
      assert.match(page, new RegExp(`/${townFile(data).replace(/\.html$/, "")}"`), `hub misses ${slug}`);
    }
    assert.doesNotMatch(visibleText(hub), /\b0 routes\b|\b1 routes\b/);
  });

  for (const { slug, data } of towns) {
    await t.test(slug, () => {
      const html = read(dist, townFile(data));
      const text = visibleText(html);
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, "exactly one h1");
      assert.doesNotMatch(html, /<!-- TOWN_[A-Z]+ -->/, "every template marker replaced");
      assert.doesNotMatch(text, /\bundefined\b|\bNaN\b|\[object Object\]/, "no broken values in the text");
      assert.match(html, /<link rel="canonical" href="https:\/\/www\.zyflow\.eu\/cycling\//);
      assert.match(html, /<meta name="robots" content="noindex, nofollow"/, "previews are not indexed");

      // Structured data parses.
      for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        assert.doesNotThrow(() => JSON.parse(json), "JSON-LD must parse");
      }

      // A town without signed routes says nothing about them.
      // (The nearby-towns cards describe other towns, so they are left out of this check.)
      const own = visibleText(html.replace(/<div class="town-block" id="nearby"[\s\S]*?<\/section>/, "</section>"));
      if (!data.routes.length) assert.doesNotMatch(own, /signed (cycle )?routes?/i, "no route claims without routes");
      assert.match(html, /id="nearby"/, "a nearby-towns row");
      assert.match(html, /class="crumbs[^"]*"[\s\S]{0,400}href="\/cycling"/, "breadcrumb back to the hub");
      if (data.routes.length) assert.match(html, /id="routes"/, "a routes section when the town has routes");

      // The route list keeps rides: 15 km or longer, or a national or international route of any
      // length (Jakob, 2026-11-30). Shorter local routes are counted in "more in the app" only.
      const rail = (html.match(/<div class="town-block" id="routes"[\s\S]*?(?=<div class="town-block" id="(?:stays|food)"|<figure)/) || [""])[0];
      for (const m of rail.matchAll(/(Local|Regional|Marked|Signed) route, (\d+) km</g)) {
        assert.ok(Number(m[2]) >= 15, `a ${m[2]} km ${m[1].toLowerCase()} route in the route list`);
      }
      const more = Number((rail.match(/(\d+) more signed routes? in the app/) || [0, 0])[1]);
      assert.doesNotMatch(rail, /with its own signs|z lastnimi oznakami|mit eigener Beschilderung/, "no filler line on route cards");
      const shortLocal = data.routes.filter((r) => r.length_km < 15 && !["International route", "National route"].includes(r.level));
      assert.ok(more >= shortLocal.length, `the ${shortLocal.length} short local routes are counted in the more link (says ${more})`);

      // Route cards: the big figure is the route's own length, the stretch in town a small note
      // (Jakob, 2026-11-30); never "12 km · in Poreč" as the figure.
      for (const card of rail.match(/<article class="tour-card town-place"[\s\S]*?<\/article>/g) || []) {
        const value = Number(((card.match(/tour-card__price">([\d,]+) km/) || [])[1] || "").replace(/,/g, ""));
        const inside = Number((card.match(/(\d+) km in /) || [])[1]);
        assert.ok(value && inside && value >= inside, `card figure is the route length (${value}), not the ${inside} km in town`);
        assert.doesNotMatch(card, /tour-card__price">[^<]*<span> · in /, "no km-in-town as the card figure");
        const name = ((card.match(/tour-card__name">([^<]+)</) || [])[1] || "").replace(/^[A-Z0-9 /.-]+ · /, "");
        const words = name.match(/[A-Za-zÀ-ž]{2,}/g) || [];
        assert.ok(words.length <= 3 || words.some((w) => w !== w.toUpperCase()), `all-caps route name: ${name}`);
        assert.doesNotMatch(card, /\b(?:From|to) (?:Grad|Općina|Opcina|Comune di|Občina|Gemeinde|Marktgemeinde|Stadt) /, "administrative prefix in a route end");
      }
      for (const card of (rail.match(/<article class="tour-card town-place"[\s\S]*?<\/article>/g) || []).filter((c) => /Parenzana/.test(c) && /From /.test(c))) {
        assert.match(card, /From Muggia to Poreč/, "Parenzana reads Muggia to Poreč, as on its page");
      }

      // The map is on the page exactly once.
      assert.equal((html.match(/data-tour-map/g) || []).length, 1, "one map");

      // Share image: the town's own crop, and the file exists.
      const og = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || "";
      if (og.includes("/og/towns/")) {
        assert.ok(fs.existsSync(path.join(dist, new URL(og).pathname)), `missing share image ${og}`);
      }

      // A Slovenian page, where the town has a Slovenian text: whole, and no English left.
      if (fs.existsSync(path.join(TOWNS_DIR, slug, "text.sl.json"))) {
        const sl = read(dist, townFile(data, "sl"));
        const main = visibleText(sl.slice(sl.indexOf("<main"), sl.indexOf("</main>")));
        assert.equal((sl.match(/<h1[\s>]/g) || []).length, 1, "sl: exactly one h1");
        assert.match(sl, /<html[^>]* lang="sl"/, "sl: page language");
        assert.doesNotMatch(main, /\bundefined\b|\bNaN\b/, "sl: no broken values");
        for (const english of ["Places to stay", "Website", "from route", "Every day", "Common questions", "Get the app", "View route", "National route", "Local route", "in total", "Photo:"]) {
          assert.ok(!main.includes(english), `sl: English left on the page: "${english}"`);
        }
        assert.match(html, /hreflang="sl"/, "en page links its Slovenian version");
      }

      // The hero photo is not shown a second time further down.
      const hero = (html.match(/<section class="hero section town-hero"[\s\S]*?<\/section>/) || [])[0];
      if (hero) {
        const heroImg = (hero.match(/\/assets\/images\/opt\/([0-9a-f]+)\//) || [])[1];
        if (heroImg) {
          const rest = html.slice(html.indexOf(hero) + hero.length);
          assert.doesNotMatch(rest, new RegExp(`/opt/${heroImg}/`), "hero photo repeated below");
        }
      }
    });
  }
});
