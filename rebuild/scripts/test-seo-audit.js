/**
 * The SEO audit of 30 November 2026: place names in Slovenian, no dashes in titles and
 * headlines, one title form ("X | Zyflow"), short titles, breadcrumbs that match and link,
 * sitemap dates, Slovenian number agreement, localized alts and store links, share images
 * and recased place names. One production build, checked page by page.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const BUILD = path.join(__dirname, "build.js");
const names = require("./place-names");
const towns = require("./towns");
const signed = require("./signed-routes");
const { tempDir } = require("./test-temp");

let dist;
test.before(() => {
  dist = tempDir("zyflow-seo-");
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, SITE_INDEX: "true", TOWNS_DRAFTS: "" },
    stdio: "pipe",
  });
});
test.after(() => fs.rmSync(dist, { recursive: true, force: true }));

const read = (rel) => fs.readFileSync(path.join(dist, rel), "utf8");
function htmlFiles(dir = dist, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !["assets", "css", "js", "images", "fonts"].includes(entry.name)) htmlFiles(full, out);
    else if (entry.name.endsWith(".html")) out.push(full);
  }
  return out;
}
const indexable = () =>
  htmlFiles()
    .map((file) => ({ rel: path.relative(dist, file), html: fs.readFileSync(file, "utf8") }))
    .filter(({ html }) => !/name="robots" content="noindex/.test(html));
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const titleOf = (html) => decode((html.match(/<title>([^<]*)<\/title>/) || [])[1] || "");
const ogTitleOf = (html) => decode((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || "");
const h1Of = (html) => decode(((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || "").replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
/** Visible text of <main>, without scripts and tags. */
const mainText = (html) =>
  decode(((html.match(/<main[\s\S]*<\/main>/) || [""])[0]).replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " | ")).replace(/\s+/g, " ");
const DASH = /[‒–—―]|\s-\s/;
const words = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/* ---------- A. Slovenian place names, both route ends ---------- */

test("place names: Slovenian exonyms, genitives and one name per place", () => {
  assert.equal(names.slSpan("Gorizia", "Villach"), "od Gorice do Beljaka");
  assert.equal(names.slSpan("Oberdrauburg", "Lavamünd"), "od kraja Oberdrauburg do Labota");
  assert.equal(names.slSpan("Muggia", "Trieste"), "od Milj do Trsta");
  for (const [native, sl] of [
    ["Völkermarkt", "Velikovec"],
    ["Ferlach", "Borovlje"],
    ["Pontebba", "Tablja"],
    ["Cormons", "Krmin"],
    ["Gradisca d'Isonzo", "Gradišče ob Soči"],
    ["Hermagor-Pressegger See", "Šmohor"],
    ["Pula", "Pulj"],
    ["Ossiach", "Ossiach"],
  ]) {
    assert.equal(names.placeName(native, "sl"), sl, native);
  }
  assert.ok(names.samePlace("Hermagor", "Hermagor-Pressegger See", "en"));
  assert.ok(names.samePlace("Gorica", "Gorizia", "sl"));
  assert.equal(names.placeName("Hoče-Slivnica", "sl"), "Hoče-Slivnica");
});

test("town route cards name both ends in the page's language, and a ride to itself is a loop", () => {
  const gorica = mainText(read("sl/kolesarjenje/italija/gorica.html"));
  assert.match(gorica, /Od Gradišča ob Soči do Gorice/);
  assert.match(gorica, /Krožna pot z izhodiščem v Gorici/);
  assert.doesNotMatch(gorica, /kraja Gorizia|kraja Gorica|kraja Cormons/);
  const hermagor = mainText(read("cycling/austria/hermagor.html"));
  assert.match(hermagor, /A loop from Hermagor/);
  assert.doesNotMatch(hermagor, /to Hermagor-Pressegger See/);
  // No "kraja X" on a Slovenian page where X has a Slovenian name with a genitive on file.
  const slNames = [...new Set(names.nativeNamesWithSlovenian().values())].filter((sl) => names.slGenitive(sl));
  for (const file of htmlFiles(path.join(dist, "sl"))) {
    const text = mainText(fs.readFileSync(file, "utf8"));
    for (const sl of slNames) assert.ok(!text.includes(`kraja ${sl}`), `${path.relative(dist, file)}: "kraja ${sl}"`);
  }
});

/* ---------- B. Slovenian pages abroad use the Slovenian name everywhere ---------- */

test("Slovenian route pages use one name map for stops, km per town, place rows and water", () => {
  const native = names.nativeNamesWithSlovenian();
  for (const route of signed.ROUTES.filter((r) => signed.routeLangs(r).includes("sl"))) {
    const local = signed.localRoute(route, "sl");
    const placeTowns = [...local.towns.map((t) => t.name), ...local.stays.map((p) => p.town), ...local.food.map((p) => p.town), ...local.sights.map((p) => p.town), ...local.service.map((p) => p.town), ...Object.keys(local.water_by_town)];
    for (const name of placeTowns.filter(Boolean)) assert.ok(!native.has(name), `${route.slug}: ${name} should read ${native.get(name)}`);
  }
  const nativeNames = [...native.keys()].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const marked = new RegExp(`(?:kraja|Skozi|občino) (?:${nativeNames})(?![\\p{L}-])|(?<![\\p{L}'’-]|(?:di|del|della|am|an) )(?:${nativeNames}) (?:·|\\(\\d)|(?<![\\p{L}'’-]|(?:di|del|della|am|an) )(?:${nativeNames}), \\d+\\. km|\\((?:${nativeNames})\\)|(?<![\\p{L}'’-]|(?:di|del|della|am|an) )(?:${nativeNames}) \\d+(?:,| in)`, "u");
  for (const rel of ["sl/tours/eurovelo-9-istria.html", "sl/tours/drauradweg-r1.html", "sl/tours/gailtal-radweg-r3.html", "sl/tours/fvg2-ciclovia-del-mare-adriatico.html", "sl/tours/alpe-adria-radweg.html", "sl/kolesarjenje/avstrija/bekstanj.html", "sl/kolesarjenje/italija/furlanija-julijska-krajina.html"]) {
    const hit = mainText(read(rel)).match(marked);
    assert.equal(hit, null, `${rel}: ${hit && hit[0]}`);
  }
  assert.match(mainText(read("sl/tours/eurovelo-9-istria.html")), /Pulj · 125\. km/);
});

/* ---------- C, D, E. Titles and headlines ---------- */

test("no dash in any title, og:title or H1; every title reads 'X | Zyflow' in about 60 characters; H1s keep to 7 words", () => {
  const pages = indexable();
  assert.ok(pages.length > 150);
  for (const { rel, html } of pages) {
    const title = titleOf(html);
    for (const [what, value] of [["title", title], ["og:title", ogTitleOf(html)], ["H1", h1Of(html)]]) {
      assert.ok(!DASH.test(value), `${rel} ${what}: ${value}`);
    }
    assert.match(title, / \| Zyflow$/, `${rel}: ${title}`);
    assert.ok(title.length <= 65, `${rel}: ${title.length} characters: ${title}`);
    assert.ok(words(h1Of(html)) <= 7, `${rel} H1: ${h1Of(html)}`);
  }
  assert.equal(titleOf(read("index.html")), "Bike-friendly stays, cafés and chargers | Zyflow");
  assert.equal(titleOf(read("press.html")), "Press and investors | Zyflow");
  assert.equal(h1Of(read("press.html")), "zyflow at a glance");
  assert.match(h1Of(read("legal-pages/privacy-policy.html")), /^Zyflow privacy policy$/);
});

/* ---------- F. Breadcrumbs ---------- */

const ldCrumbs = (html) => {
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)) {
    const data = JSON.parse(json);
    const nodes = data["@graph"] || [data];
    const list = nodes.find((n) => n["@type"] === "BreadcrumbList");
    if (list) return list.itemListElement;
  }
  return [];
};
const visibleCrumbs = (html) => [...((html.match(/<nav class="crumbs[\s\S]*?<\/nav>/) || [""])[0]).matchAll(/<(?:a href="([^"]*)"|span[^>]*)>([^<]*)</g)].map((m) => ({ href: m[1] || "", name: decode(m[2]).trim() })).filter((c) => c.name);

test("hub breadcrumbs: this language's home and the names of the visible crumbs", () => {
  const hub = ldCrumbs(read("sl/kolesarjenje.html"));
  assert.match(hub[0].item, /\/sl$/);
  assert.equal(hub[0].name, "Domov");
  assert.equal(hub[1].name, "Kraji");
  const country = read("sl/kolesarjenje/avstrija.html");
  assert.deepEqual(ldCrumbs(country).map((c) => c.name), visibleCrumbs(country).map((c) => c.name));
});

test("route breadcrumbs link the region page, in both languages and in JSON-LD", () => {
  for (const [rel, region] of [
    ["tours/k43-dobrca.html", "/cycling/gorenjska"],
    ["sl/tours/k43-dobrca.html", "/sl/kolesarjenje/gorenjska"],
    ["tours/drauradweg-r1.html", "/cycling/austria/carinthia"],
    ["sl/tours/fvg3-ciclovia-pedemontana.html", "/sl/kolesarjenje/italija/furlanija-julijska-krajina"],
  ]) {
    const html = read(rel);
    assert.ok(visibleCrumbs(html).some((c) => c.href.replace(/\.html$/, "").endsWith(region)), `${rel}: visible crumb to ${region}`);
    assert.ok(ldCrumbs(html).some((c) => String(c.item).endsWith(region)), `${rel}: JSON-LD crumb to ${region}`);
  }
  const bovec = read("cycling/bovec.html");
  assert.ok(visibleCrumbs(bovec).some((c) => c.href.replace(/\.html$/, "").endsWith("/cycling/julian-alps")), "Bovec links the Julian Alps");
});

/* ---------- G. Sitemap dates ---------- */

test("the town hubs' sitemap date includes regions and country hubs", () => {
  const sitemap = read("sitemap.xml");
  const lastmod = (loc) => (sitemap.match(new RegExp(`<loc>[^<]*${loc}</loc>\\s*(?:<xhtml:link[^>]*>\\s*)*<lastmod>([^<]+)</lastmod>`)) || [])[1];
  const newest = [...towns.TOWNS.map((t) => t.checked), ...require("./regions").builtRegions("en").map((r) => r.checked)].sort().pop();
  assert.ok(lastmod("/cycling") >= newest, `/cycling ${lastmod("/cycling")} < ${newest}`);
});

test("a page's locale copy is dated by its own keys, not the whole locale file", () => {
  const { localeSliceHash } = require("./build");
  const { PAGES } = require("./pages");
  const home = PAGES.find((p) => p.id === "home");
  const base = { en: { meta: { pages: { home: { title: "A" }, about: { title: "B" } } }, home: { x: 1 }, about: { y: 1 } }, sl: {} };
  const aboutEdit = JSON.parse(JSON.stringify(base));
  aboutEdit.en.about.y = 2;
  aboutEdit.en.meta.pages.about.title = "C";
  const homeEdit = JSON.parse(JSON.stringify(base));
  homeEdit.en.home.x = 2;
  assert.equal(localeSliceHash(home, base), localeSliceHash(home, aboutEdit));
  assert.notEqual(localeSliceHash(home, base), localeSliceHash(home, homeEdit));
});

/* ---------- H. Slovenian number agreement ---------- */

test("Slovenian town counts agree with their number (1, 2, 3, 5)", () => {
  const sl = towns.parts.TEXT.sl;
  const card = (n) => sl.heroCard({ counts: { routes: n, stays: n, food: n, water: n } }).join(" / ");
  assert.equal(card(1), "1 pot · 1 nastanitev / 1 lokal · 1 točka s pitno vodo");
  assert.equal(card(2), "2 poti · 2 nastanitvi / 2 lokala · 2 točki s pitno vodo");
  assert.equal(card(3), "3 poti · 3 nastanitve / 3 lokali · 3 točke s pitno vodo");
  assert.equal(card(5), "5 poti · 5 nastanitev / 5 lokalov · 5 točk s pitno vodo");
  const intro = (n) => sl.intro({ counts: { routes: n, stays: n, food: n, water: n }, name: "X", slug: "x", sl_loc: "v X" });
  assert.match(intro(1), /V X je 1 označena kolesarska pot\..* 1 restavracijo ali kavarno /);
  assert.match(intro(2), /V X sta 2 označeni kolesarski poti\..* 2 restavraciji ali kavarni /);
  assert.match(intro(3), /V X so 3 označene kolesarske poti\..* 3 restavracije ali kavarne /);
  assert.match(intro(5), /V X je 5 označenih kolesarskih poti\..* 5 restavracij in kavarn /);
});

/* ---------- I. Alts in the page's language ---------- */

test("Slovenian pages carry no English alt text from the locale's alts", () => {
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", "en.json"), "utf8")).alts;
  const sl = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", "sl.json"), "utf8")).alts;
  const english = Object.keys(en).filter((k) => sl[k] && sl[k] !== en[k]).map((k) => en[k]);
  for (const file of htmlFiles(path.join(dist, "sl"))) {
    const html = fs.readFileSync(file, "utf8");
    for (const [, alt] of html.matchAll(/\salt="([^"]+)"/g)) {
      assert.ok(!english.includes(decode(alt)), `${path.relative(dist, file)}: alt "${alt}"`);
    }
  }
});

/* ---------- J. Links ---------- */

test("links: https on legal pages, Slovenian privacy policy and store links in Slovenian", () => {
  for (const { rel, html } of indexable()) {
    assert.ok(!/href="http:\/\/(?:www\.)?zyflow\.eu/.test(html), `${rel}: http link to zyflow.eu`);
    if (!rel.startsWith("sl/")) continue;
    if (rel.includes("legal")) assert.ok(!/<a [^>]*href="https:\/\/www\.zyflow\.eu\/legal-pages\/privacy-policy"/.test(html), `${rel}: English privacy policy`);
    for (const [, href] of html.matchAll(/href="(https:\/\/apps\.apple\.com[^"]*)"/g)) assert.match(href, /[?&]l=sl/, `${rel}: ${href}`);
    for (const [, href] of html.matchAll(/href="(https:\/\/play\.google\.com[^"]*)"/g)) assert.match(href, /[?&]hl=sl/, `${rel}: ${href}`);
  }
});

/* ---------- K. Share images ---------- */

test("region pages and K53 share their own picture", () => {
  const og = (html) => (html.match(/<meta property="og:image" content="([^"]*)"/) || [])[1];
  for (const rel of ["cycling/gorenjska.html", "cycling/julian-alps.html", "cycling/austria/carinthia.html", "cycling/italy/friuli-venezia-giulia.html", "sl/kolesarjenje/gorenjska.html", "sl/kolesarjenje/julijske-alpe.html", "sl/kolesarjenje/avstrija/avstrijska-koroska.html", "sl/kolesarjenje/italija/furlanija-julijska-krajina.html"]) {
    const image = og(read(rel));
    assert.match(image, /\/assets\/images\/og\/regions\/[a-z-]+\.jpg$/, rel);
    assert.ok(fs.existsSync(path.join(dist, image.replace(/^https?:\/\/[^/]+\//, ""))), `${rel}: ${image} exists`);
  }
  assert.match(og(read("tours/k53-kriva-jelka.html")), /\/og\/tours\/k53-kriva-jelka\.jpg$/);
});

/* ---------- L. Place names in normal case ---------- */

test("place names written in capitals read in normal case, acronyms and legal forms stay", () => {
  assert.equal(names.tidyPlaceName("MONTE ZARO"), "Monte Zaro");
  assert.equal(names.tidyPlaceName("PIZZERIA&GRILL KRAPEK"), "Pizzeria&Grill Krapek");
  assert.equal(names.tidyPlaceName("PANORAMA, METKA GUTSCHI s.p."), "Panorama, Metka Gutschi s.p.");
  assert.equal(names.tidyPlaceName("BBQ HOUSE"), "BBQ House");
  assert.equal(names.tidyPlaceName("Hotel B&B Trieste"), "Hotel B&B Trieste");
  assert.equal(names.tidyPlaceName("Sunrose 7 - Heritage Boutique Hotel"), "Sunrose 7, Heritage Boutique Hotel");
  const drava = read("tours/drava-cycle-route.html");
  assert.ok(!drava.includes("GRILL KRAPEK") && drava.includes("Pizzeria&amp;Grill Krapek"));
  assert.ok(!read("cycling/croatia/pula.html").includes("MONTE ZARO"));
});
