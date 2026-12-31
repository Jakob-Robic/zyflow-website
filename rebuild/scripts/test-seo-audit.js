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
  assert.equal(titleOf(read("index.html")), "Free cycling app for routes and bike stops | Zyflow");
  assert.equal(titleOf(read("press.html")), "Press and investors | Zyflow");
  assert.equal(h1Of(read("press.html")), "Zyflow press kit for bike-friendly places");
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
  assert.match(intro(1), /^V X je 1 označena kolesarska pot\./);
  assert.match(intro(2), /^V X sta 2 označeni kolesarski poti\./);
  assert.match(intro(3), /^V X so 3 označene kolesarske poti\./);
  assert.match(intro(5), /^V X je 5 označenih kolesarskih poti\./);
  // Water: every point near a route, and some of them.
  const water = (w, near) => sl.water({ counts: { routes: 1, water: w }, water_near_route: near, name: "X", slug: "x", sl_loc: "v X" });
  assert.equal(water(1, 1), "Edina javna točka s pitno vodo v X je manj kot 150 m od označene poti.");
  assert.equal(water(2, 2), "Obe javni točki s pitno vodo v X sta manj kot 150 m od označene poti.");
  assert.match(water(3, 3), /^Vse 3 javne točke s pitno vodo v X so manj kot 150 m/);
  assert.match(water(5, 5), /^Vseh 5 javnih točk s pitno vodo v X je manj kot 150 m/);
  for (const [w, near, verb] of [[9, 1, "je"], [9, 2, "sta"], [9, 3, "so"], [9, 5, "je"]]) {
    assert.match(water(w, near), new RegExp(`(^${near} od ${w} javnih točk s pitno vodo v X ${verb} |, ${near} od njih ${verb} )manj kot 150 m`));
  }
  // The routes answer: "med 2 označenima potema", "med 5 označenimi potmi".
  const routesAnswer = (n) => sl.faq({ counts: { routes: n, water: 0 }, routes: Array.from({ length: n }, (_, i) => ({ name: `Pot ${i}`, code: "" })), repair: [], name: "X", slug: "x", sl_loc: "v X" })[0].a;
  assert.match(routesAnswer(1), /^Ena označena pot: /);
  assert.match(routesAnswer(2), /^Izbiraš lahko med 2 označenima potema: /);
  assert.match(routesAnswer(5), /^Izbiraš lahko med 5 označenimi potmi: /);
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

/* ---------- M. Template sentences: story style, no dashes, nothing left unfilled ---------- */

/** Town, signed route, region and country pages: the pages whose sentences come from templates. */
const generatedPages = () =>
  indexable().filter(({ html }) => /data-section="(?:town|towns|signed-route|region)\.(?:hero|body)"/.test(html));
/**
 * The visible text of <main>, one string per text node, so a double space inside a sentence shows.
 * Photo authors are left out: a credit quotes the author as the licence asks ("Lichtbildstelle - Wien").
 */
const textNodes = (html) =>
  ((html.match(/<main[\s\S]*<\/main>/) || [""])[0])
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/(?:Photo|Foto|Fotografija): <a [^>]*>[^<]*<\/a>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .split(/<[^>]+>/)
    .map((s) => decode(s).replace(/\n\s*/g, " ").trim())
    .filter(Boolean);

test("generated page text has no dashes and no unfilled placeholders, in EN and SL", () => {
  const pages = generatedPages();
  const langs = new Set(pages.map(({ rel }) => (rel.startsWith("sl/") ? "sl" : "en")));
  assert.deepEqual([...langs].sort(), ["en", "sl"]);
  // Every kind is covered: towns, signed routes, regions, country hubs, in both languages.
  for (const rel of ["cycling/bled.html", "sl/kolesarjenje/bled.html", "tours/drava-cycle-route.html", "sl/tours/drava-cycle-route.html", "cycling/gorenjska.html", "sl/kolesarjenje/gorenjska.html", "cycling/austria.html", "sl/kolesarjenje/avstrija.html"]) {
    assert.ok(pages.some((p) => p.rel === rel), `${rel} is checked`);
  }
  const UNFILLED = /\bundefined\b|\bNaN\b|\{\{|\}\}|\bnull\b|\[object Object\]/;
  for (const { rel, html } of pages) {
    const description = decode((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "");
    const faq = [];
    for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)) {
      const data = JSON.parse(json);
      for (const node of data["@graph"] || [data]) if (node["@type"] === "FAQPage") for (const q of node.mainEntity) faq.push(q.name, q.acceptedAnswer.text);
    }
    for (const text of [...textNodes(html), description, ...faq]) {
      assert.ok(!DASH.test(text), `${rel}: dash in "${text}"`);
      assert.ok(!UNFILLED.test(text), `${rel}: unfilled placeholder in "${text}"`);
      assert.ok(!/\S {2,}\S/.test(text), `${rel}: double space in "${text}"`);
    }
  }
});

test("FAQ answers on town and route pages match their JSON-LD and do not repeat the page's own paragraphs", () => {
  for (const { rel, html } of generatedPages()) {
    const visible = [...html.matchAll(/<p class="faq__a">([^<]*)<\/p>/g)].map((m) => decode(m[1]));
    if (!visible.length) continue;
    const ld = [];
    for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)) {
      const data = JSON.parse(json);
      for (const node of data["@graph"] || [data]) if (node["@type"] === "FAQPage") ld.push(...node.mainEntity.map((q) => q.acceptedAnswer.text));
    }
    assert.deepEqual(ld, visible, `${rel}: FAQPage JSON-LD matches the visible answers`);
    const paragraphs = [...html.matchAll(/<p class="(?:town-lead[^"]*|town-intro__text|hero__sub|tour-hero__lede)">([^<]*)<\/p>/g)].map((m) => decode(m[1]));
    const sentences = new Set(paragraphs.flatMap((p) => p.match(/[^.!?]+[.!?]/g) || []).map((s) => s.trim()).filter((s) => s.length > 40));
    for (const answer of visible) {
      for (const sentence of (answer.match(/[^.!?]+[.!?]/g) || []).map((s) => s.trim())) {
        assert.ok(!sentences.has(sentence), `${rel}: FAQ repeats "${sentence}"`);
      }
    }
  }
});

test("the hero subline does not repeat the intro's first sentence", () => {
  for (const { rel, html } of generatedPages()) {
    const sub = decode((html.match(/<p class="hero__sub">([^<]*)<\/p>/) || [])[1] || "");
    const intro = decode((html.match(/<p class="town-intro__text">([^<]*)<\/p>/) || [])[1] || "");
    if (!sub || !intro) continue;
    const first = (intro.match(/[^.!?]+[.!?]/) || [""])[0].trim();
    assert.ok(!first || !sub.includes(first), `${rel}: hero repeats "${first}"`);
  }
});

test("template wordings vary by page and stay the same for the same page", () => {
  const { variant } = towns.parts;
  const options = ["a", "b", "c"];
  assert.equal(variant("bled:nearby", options), variant("bled:nearby", options));
  const picked = new Set(TOWN_SLUGS_FOR_VARIANTS.map((slug) => variant(`${slug}:nearby`, options)));
  assert.ok(picked.size > 1, "neighbouring towns do not all read the same");
  // Built pages: the "Towns nearby" lead does not open the same way on every town.
  const openings = new Set(
    generatedPages()
      .filter(({ rel }) => !rel.startsWith("sl/"))
      .map(({ html }) => (html.match(/<div class="town-block" id="nearby"[\s\S]*?<p class="town-lead">([^<]*)<\/p>/) || [])[1])
      .filter(Boolean)
      .map((lead) => lead.split(" ").slice(0, 3).join(" "))
  );
  assert.ok(openings.size > 1, `nearby leads open: ${[...openings].join(" | ")}`);
});
const TOWN_SLUGS_FOR_VARIANTS = ["bled", "bohinj", "radovljica", "kranjska-gora", "tolmin", "kobarid", "bovec", "koper", "piran", "izola"];

/* ---------- N. Meta lengths that read whole in search results (Bing flags short ones) ---------- */

test("titles of 35 characters or more and descriptions of 110 to 160 on town, route, region, country, tour and legal pages", () => {
  const scope = /^(?:sl\/)?(?:cycling|kolesarjenje|tours|legal-pages)\/|^(?:sl\/)?(?:cycling|kolesarjenje|legal)\.html$/;
  const checked = indexable().filter(({ rel }) => scope.test(rel));
  assert.ok(checked.length > 150);
  for (const { rel, html } of checked) {
    const title = titleOf(html);
    const description = decode((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "");
    assert.ok(title.length >= 35, `${rel}: title ${title.length} characters: ${title}`);
    assert.ok(description.length >= 110 && description.length <= 160, `${rel}: description ${description.length} characters: ${description}`);
  }
});

test("contextual links resolve to public same-language pages and both legal hubs are reachable", () => {
  const pages = new Map(indexable().map(({ html }) => {
    const url = new URL(html.match(/<link rel="canonical" href="([^"]+)"/)[1]);
    return [url.pathname, { html, lang: html.match(/<html lang="([^"]+)"/)[1] }];
  }));
  const linkedStories = new Set();
  for (const [source, { html, lang }] of pages) {
    assert.ok(!html.includes("<!-- RIDE_LINKS -->"), source);
    const main = html.split("<main>")[1]?.split("</main>")[0] || "";
    const block = main.match(/<section class="ride-links[^"]*">([\s\S]*?)<\/section>/)?.[1];
    if (block) {
      assert.match(block, /<a href="[^"]+">[^<]+<\/a>/);
      for (const [, href] of block.matchAll(/<a href="([^"]+)"/g)) {
        assert.notEqual(source, href);
        assert.equal(pages.get(href)?.lang, lang, source + " → " + href);
        assert.equal(main.split('href="' + href + '"').length, 2, source + " → " + href);
        if (!source.includes("/blog/")) linkedStories.add(href);
      }
    }
    if (/^\/(guides|sl\/vodniki)\//.test(source)) {
      for (const [, href] of main.matchAll(/<a href="(\/[^"]*\/blog\/[^"]+|\/blog\/[^"]+)"/g)) {
        assert.equal(pages.get(href)?.lang, lang, source + " → " + href);
        linkedStories.add(href);
      }
    }
  }
  for (const prefix of ["", "/sl"]) {
    const home = pages.get(prefix || "/").html;
    assert.ok(home.includes('href="' + prefix + '/legal"'));
    assert.match(home, /class="ride-links ride-links--compact"/);
  }
  const { getCatalog } = require("./blog");
  for (const post of getCatalog().posts) {
    if (post.status !== "published" || post.datePublished > "2026-12-28") continue;
    const url = (post.lang === "sl" ? "/sl" : "") + "/blog/" + post.slug;
    assert.ok(linkedStories.has(url), "No contextual link to " + url);
  }
});

test("Journal comparisons identify the sample ride and keep K21 consistent", () => {
  for (const [prefix, slug, label, climb] of [
    ["", "kranjska-gora-cycling", "Example ride", "dom-pod-storzicem-by-bike"],
    ["sl/", "kolesarske-poti-kranjska-gora", "Primer ture", "dom-pod-storzicem-s-kolesom"],
  ]) {
    const comparison = read(prefix + "blog/" + slug + ".html");
    assert.ok(comparison.includes("<dt>" + label + "</dt>"));
    assert.ok(comparison.includes('class="post-table"') && comparison.includes("<table>"));
    const article = read(prefix + "blog/" + climb + ".html");
    assert.ok(article.includes("visit-trzic.com/sl/poti/kolesarske-poti/k21-dom-pod-storzicem"));
    assert.ok(article.includes("<dd>650 m</dd>"));
  }
});

test("every search result has distinct copy and town descriptions lead with local rides", () => {
  const titles = new Map();
  const descriptions = new Map();
  for (const { rel, html } of indexable()) {
    const title = titleOf(html);
    const description = decode(html.match(/<meta name="description" content="([^"]*)"/)[1]);
    for (const [seen, value] of [[titles, title], [descriptions, description]]) {
      assert.ok(!seen.has(value), `${rel} repeats ${seen.get(value)}: ${value}`);
      seen.set(value, rel);
    }
    if (/^(?:sl\/)?(?:cycling|kolesarjenje)\//.test(rel)) {
      assert.doesNotMatch(description, /(?:Checked|Preverjeno) \d/i, rel);
    }
  }
  assert.match(titleOf(read("cycling/bled.html")), /Bled.*Bohinj/);
  assert.match(titleOf(read("sl/kolesarjenje/bled.html")), /na Bledu/);
});
