/**
 * The photo under the intro (Jakob, 2026-11-30: "always place an image here so we have an image
 * here as well on all routes and pages"): every published town page, signed route page and
 * described route page shows a figure under its intro text, beside the "In <town>" / "This route
 * includes" card, and no page shows one photo twice. Builds the live site into a temp dist.
 * Run from test-signed-routes.js (required there), so package.json stays as it is.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const BUILD = path.join(__dirname, "build.js");
const towns = require("./towns");
const signed = require("./signed-routes");
const { ROUTES: DESCRIBED } = require("./routes");

/**
 * Pages allowed to keep the slot empty, with the reason. A town with no photo of its own and no
 * sight photo, or a route with no gallery, no town photo and no sight photo, belongs here.
 * 2026-11-30: the Tržič network routes have no gallery photos and ride through no town that has
 * a page (Tržič, Jezersko and Naklo have none yet); a Tržič town page or gallery photos from
 * Visit Tržič (the source already cleared for their covers) would fill them.
 */
const NO_GALLERY_NO_TOWN = "no gallery photo and no town page on the route (Tržič network)";
const NO_PHOTO = new Map(
  ["k11-planine-pod-kosuto", "k16-trzic-jezersko", "k21-dom-pod-storzicem", "k35-prelaz-ljubelj", "k51-udin-borst", "k52-pot-treh-zvonov", "k53-kriva-jelka", "k55-gozd-udin-borst"]
    .flatMap((slug) => [[`/tours/${slug}`, NO_GALLERY_NO_TOWN], [`/sl/tours/${slug}`, NO_GALLERY_NO_TOWN]])
);

let dist;
function built() {
  if (!dist) {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), "zyflow-intro-photos-"));
    execFileSync(process.execPath, [BUILD], {
      env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_PUBLIC: "true", TOWNS_DRAFTS: "", SITE_INDEX: "true" },
      stdio: "pipe",
    });
  }
  return dist;
}

/** Every published page with an intro, as [page path, file in dist]. */
function pages() {
  const out = [];
  for (const town of towns.TOWNS) {
    for (const lang of towns.townLangs(town)) {
      const p = towns.townPath(town, lang);
      out.push([p, `${p.slice(1)}.html`]);
    }
  }
  for (const route of signed.ROUTES) {
    for (const lang of signed.routeLangs(route)) {
      const p = signed.routePath(route, lang);
      out.push([p, `${p.slice(1)}.html`]);
    }
  }
  for (const route of DESCRIBED) {
    for (const prefix of ["", "sl/"]) out.push([`/${prefix}tours/${route.slug}`, `${prefix}tours/${route.slug}.html`]);
  }
  return out;
}

/** The images of a page's main content, one entry per picture or image (the optimiser's content hash). */
function mainImages(html) {
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"))
    // The hero card's small thumbnail repeats the first body photo by design (the home page's hero card).
    .replace(/<aside class="hero__card">[\s\S]*?<\/aside>/, "");
  const key = (element) => {
    const ids = [...element.matchAll(/\/assets\/images\/opt\/([0-9a-f]+)\//g)].map((m) => m[1]);
    const raw = [...element.matchAll(/src="([^"]+\.(?:jpe?g|png|webp|avif))"/g)].map((m) => m[1]);
    return ids[0] || raw[0] || "";
  };
  const all = (main.match(/<picture[\s\S]*?<\/picture>|<img\b[^>]*>/g) || []).map(key).filter(Boolean);
  // The town photos placed as figures (figureHtml); a described route's own gallery photos are not checked.
  const figures = (main.match(/<figure class="tour-article__figure town-figure"[\s\S]*?<\/figure>/g) || []).map(key).filter(Boolean);
  return { all, figures };
}

test("every published town and route page has a photo under its intro", () => {
  const missing = [];
  for (const [pagePath, file] of pages()) {
    if (NO_PHOTO.has(pagePath)) continue;
    const html = fs.readFileSync(path.join(built(), file), "utf8");
    const start = html.search(/class="(?:town-intro__text|tour-article__intro)"/);
    const aside = html.indexOf('<aside class="tour-aside">', start);
    assert.ok(start > 0 && aside > start, `${pagePath}: intro and aside found`);
    // Right under the intro: before the aside (town and signed route pages) or the first heading (described routes).
    const heading = html.indexOf("<h2", start);
    const slot = html.slice(start, heading > start ? Math.min(heading, aside) : aside);
    if (!/<figure class="tour-article__figure/.test(slot)) missing.push(pagePath);
  }
  assert.deepEqual(missing, [], "add a photo (photos.json), or list the page in NO_PHOTO with the reason");
});

test("no page shows a figure's photo twice (intro and between sections)", () => {
  // Older repeats between cards (a route card's cover that is also a sight photo) and a described
  // route's gallery photo that is also a related route's cover are outside this check (2026-11-30).
  const repeats = [];
  for (const [pagePath, file] of pages()) {
    const { all, figures } = mainImages(fs.readFileSync(path.join(built(), file), "utf8"));
    for (const hash of figures) {
      if (all.filter((h) => h === hash).length > 1) repeats.push(`${pagePath}: ${hash}`);
    }
  }
  assert.deepEqual(repeats, []);
});

test("a town's photos are not used twice across towns", () => {
  const where = new Map();
  const twice = [];
  for (const town of towns.TOWNS.filter((entry) => towns.townLangs(entry).length)) {
    for (const photo of town.photos) {
      if (where.has(photo.source)) twice.push(`${photo.source}: ${where.get(photo.source)} and ${town.slug}`);
      where.set(photo.source, town.slug);
    }
  }
  assert.deepEqual(twice, []);
});
