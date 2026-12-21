/**
 * One photo, one page (Jakob, 2026-11-30, confirmed 2026-12-01: "Yes, give each route its own
 * photo"). Every content photo belongs to exactly one page. The English and Slovenian versions of
 * a page count as one page.
 *
 * How a photo is counted, per place it appears in a page's <main>:
 *   - brand chrome (the app banner and its phone, store badges, EU co-funding logos, the social
 *     video strip): ignored;
 *   - a card or tile (article.tour-card, a.cat-card, a.hero__slide, a region's mosaic tile) whose
 *     link goes to another page of ours: the photo belongs to the page it links to (a route's
 *     cover on its route card, a town's hero on its town card, a town's sight on a region tile);
 *   - anything else (hero, intro figure, figure between sections, sight card, gallery, mosaic):
 *     content, and the photo belongs to the page it is on.
 * A photo is keyed by its source (the Commons page credited in content/) where it has one, else
 * by the image optimiser's content hash (/assets/images/opt/<hash>/).
 * A photo fails when it belongs to more than one page (photos shared only among the company
 * pages in BRAND_PAGES are the brand's own photography and allowed).
 *
 * Builds the live site into a temp dist (as test-intro-photos.js does); set PHOTO_REUSE_DIST to
 * check an existing build instead. `node rebuild/scripts/test-photo-reuse.js --report <dist>`
 * prints every shared photo without running the test.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const cheerio = require("cheerio");
const { tempDir } = require("./test-temp");

const BUILD = path.join(__dirname, "build.js");
const REPO = path.join(__dirname, "..", "..");

/** Site-wide chrome inside <main>: the same on every page, not a page's content (the app banner, store badges, EU logos, the social video strip). */
const CHROME = ".app-banner, .phone, .store-badge, .eu-logos, .social__videos";
/** Cards and tiles: a photo inside one of these that links to another page of ours stands for that page. */
const CARD = "article.tour-card, a.cat-card, a.hero__slide, figure.region-mosaic__cell, article.blog-story, article.blog-card, article.blog-feature, article.journal__story";
/**
 * The company pages share the brand's own photography (riders on alpine roads), chosen with the
 * designer; they are not town or route content. A photo shown only on these pages is allowed.
 */
const BRAND_PAGES = new Set(["/", "/about", "/business", "/press"]);
/** Pages that only list or credit photos, never show them as content. */
const SKIP = new Set(["/legal-pages/photo-credits", "/sl/legal-pages/photo-credits", "/styleguide", "/404"]);

function htmlFiles(dist) {
  const out = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "assets" && entry.name !== "css" && entry.name !== "js") walk(file);
      } else if (entry.name.endsWith(".html")) out.push(file);
    }
  })(dist);
  return out.sort();
}

const pathOf = (url) => {
  const p = String(url || "").replace(/^https?:\/\/[^/]+/, "").replace(/^\.\//, "/").replace(/[?#].*$/, "").replace(/\.html$/, "").replace(/\/index$/, "/");
  return p === "" ? "/" : p.startsWith("/") ? p : `/${p}`;
};

/**
 * The Wikimedia Commons page (or other source) of every credited photo file in content/, by the
 * optimiser's content hash (sha256 of the file, first 12 hex). Two crops of one Commons photo (a
 * route cover cut from a sight photo) are different files but one photo.
 */
let sources = null;
function sourceByHash() {
  if (sources) return sources;
  sources = new Map();
  const visit = (value) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    if (typeof value.src === "string" && typeof value.source === "string" && value.src.startsWith("./assets/images/")) {
      const file = path.join(REPO, "rebuild", value.src.slice(2));
      if (fs.existsSync(file)) sources.set(require("crypto").createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 12), value.source);
    }
    Object.values(value).forEach(visit);
  };
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith(".json")) visit(JSON.parse(fs.readFileSync(file, "utf8")));
    }
  })(path.join(REPO, "content"));
  return sources;
}

/** The photo's key: its source (Commons page) where content/ credits it, else the optimiser's content hash, else the raw file. */
function photoKey($, el) {
  const html = $.html(el);
  if (/\.svg"/.test(html) && !/\.(?:jpe?g|png|webp|avif)"/.test(html)) return ""; // drawings and logos, not photos
  const hash = html.match(/\/assets\/images\/opt\/([0-9a-f]+)\//);
  if (hash) return sourceByHash().get(hash[1]) || hash[1];
  const raw = html.match(/src="([^"]+\.(?:jpe?g|png|webp|avif))"/);
  if (raw && raw[1].includes("/assets/design-system/")) return ""; // the design system's map pins and logos: icons, not photos
  return raw ? raw[1] : "";
}

/**
 * Reads a built dist: { owners: Map<photo key, Map<page, [where]>> }, where page is the English
 * (or x-default) address of the page the photo belongs to, and where lists "<file>: content" or
 * "<file>: card" for each sighting.
 */
function analyse(dist) {
  const pages = htmlFiles(dist).map((file) => {
    const $ = cheerio.load(fs.readFileSync(file, "utf8"));
    const rel = `/${path.relative(dist, file).replace(/\\/g, "/")}`;
    const alt = (lang) => $(`link[rel="alternate"][hreflang="${lang}"]`).attr("href");
    const self = pathOf($('link[rel="canonical"]').attr("href") || rel);
    const group = pathOf(alt("en") || alt("x-default") || self);
    const aliases = [self, pathOf(rel), ...$('link[rel="alternate"]').map((i, a) => pathOf($(a).attr("href"))).get()];
    return { file: rel, $, self, group, aliases };
  });
  // Every address of a page (any language) → the page.
  const groupOf = new Map();
  for (const page of pages) for (const alias of page.aliases) if (!groupOf.has(alias)) groupOf.set(alias, page.group);

  const owners = new Map();
  const add = (key, owner, where) => {
    if (!owners.has(key)) owners.set(key, new Map());
    const byPage = owners.get(key);
    if (!byPage.has(owner)) byPage.set(owner, []);
    byPage.get(owner).push(where);
  };
  for (const page of pages) {
    if (SKIP.has(page.self) || SKIP.has(pathOf(page.file))) continue;
    const { $ } = page;
    $("main picture, main img").each((i, el) => {
      if (el.tagName === "img" && $(el).parent().is("picture")) return; // counted with its picture
      if ($(el).closest(CHROME).length) return;
      const key = photoKey($, el);
      if (!key || /\.svg$/.test(key)) return;
      const card = $(el).closest(CARD);
      if (card.length) {
        const links = (card.is("a[href]") ? card : card.find("a[href]"))
          .map((j, a) => $(a).attr("href"))
          .get()
          .filter((href) => href && !/^(https?:)?\/\//.test(href) && !href.startsWith("#") && !href.includes("{{"))
          .map(pathOf)
          .map((p) => groupOf.get(p) || p)
          .filter((p) => p !== page.group);
        if (links.length) return add(key, links[0], `${page.file}: card`);
      }
      add(key, page.group, `${page.file}: content`);
    });
  }
  return { owners };
}

/** Photos that belong to more than one page: [{ key, pages: [[page, [where]]] }]. */
function shared(dist) {
  const { owners } = analyse(dist);
  return [...owners]
    .filter(([, byPage]) => byPage.size > 1 && ![...byPage.keys()].every((page) => BRAND_PAGES.has(page)))
    .map(([key, byPage]) => ({ key, pages: [...byPage] }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function report(list) {
  return list
    .map(({ key, pages }) => `${key}\n${pages.map(([page, where]) => `  ${page}\n${[...new Set(where)].map((w) => `    ${w}`).join("\n")}`).join("\n")}`)
    .join("\n");
}

let dist;
function built() {
  if (process.env.PHOTO_REUSE_DIST) return process.env.PHOTO_REUSE_DIST;
  if (!dist) {
    dist = tempDir("zyflow-photo-reuse-");
    execFileSync(process.execPath, [BUILD], {
      env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", TOWNS_PUBLIC: "true", TOWNS_DRAFTS: "", SITE_INDEX: "true" },
      stdio: "pipe",
    });
  }
  return dist;
}

if (require.main === module && process.argv[2] === "--report") {
  const list = shared(process.argv[3] || path.join(__dirname, "..", "dist"));
  console.log(report(list) || "No photo belongs to more than one page.");
  console.log(`\n${list.length} shared photo(s)`);
} else {
  const test = require("node:test");
  const assert = require("node:assert/strict");

  test("the owner and card rules read a card's link and ignore chrome", () => {
    const tmp = tempDir("zyflow-photo-reuse-unit-");
    const page = (file, en, body) => {
      fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, file),
        `<html><head><link rel="canonical" href="https://www.zyflow.eu${pathOf(file)}" /><link rel="alternate" hreflang="en" href="https://www.zyflow.eu${en}" /></head><body><main>${body}</main></body></html>`
      );
    };
    const pic = (hash) => `<picture><img src="/assets/images/opt/${hash}/fallback.jpg" /></picture>`;
    page("tours/a.html", "/tours/a", `<figure>${pic("aaa")}</figure>`);
    page("sl/tours/a.html", "/tours/a", `<figure>${pic("aaa")}</figure>`);
    page("cycling/x.html", "/cycling/x", `<article class="tour-card">${pic("aaa")}<a href="/sl/tours/a">Go</a></article><figure>${pic("xxx")}</figure>`);
    page("tours/b.html", "/tours/b", `<section class="app-banner">${pic("xxx")}</section><article class="tour-card">${pic("bbb")}</article>`);
    page("cycling/y.html", "/cycling/y", `<figure>${pic("bbb")}</figure><article class="tour-card">${pic("ccc")}<a href="/tours/a">a</a></article><article class="tour-card">${pic("ccc")}<a href="/tours/b">b</a></article>`);
    const list = shared(tmp);
    assert.deepEqual(
      list.map((x) => [x.key, x.pages.map(([p]) => p).sort()]),
      [
        ["bbb", ["/cycling/y", "/tours/b"]], // a sight card without a link is content
        ["ccc", ["/tours/a", "/tours/b"]], // one photo as the cover of two routes
      ]
    );
  });

  test("every content photo belongs to exactly one page", () => {
    const list = shared(built());
    assert.equal(list.length, 0, `Photos on more than one page (owner per sighting):\n${report(list)}`);
  });
}

module.exports = { analyse, shared, report };
