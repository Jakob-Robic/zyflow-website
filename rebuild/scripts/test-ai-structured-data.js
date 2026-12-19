const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { PAGES } = require("./pages");
const {
  resolveSitemapLastmod,
  gitContentInfo,
  structuredData,
  faqFromSection,
  CONTENT_DATES_FILE,
} = require("./build");
const { gitDatedPages } = require("./content-dates");
const { tempDir } = require("./test-temp");

const messages = {
  en: JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", "en.json"), "utf8")),
  sl: JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", "sl.json"), "utf8")),
};
const page = (id) => PAGES.find((p) => p.id === id);
const graphOf = (data) => data["@graph"];
const node = (data, type) => graphOf(data).find((n) => n["@type"] === type);

const FAQ_HTML = `<section class="faq section" id="faq" data-section="home.faq">
  <div class="faq__item"><button class="faq__q" type="button"><span data-i18n="x">Is Zyflow free?</span><span class="motif"></span></button>
  <div class="faq__panel"><p class="faq__a">Yes &amp; it&#39;s on iOS and Android.</p></div></div>
  <div class="faq__item"><button class="faq__q" type="button"><span>Second?</span></button>
  <div class="faq__panel"><p class="faq__a">Answer two.</p></div></div>
</section><section data-section="other"><button class="faq__q">Not this</button><p class="faq__a">No</p></section>`;

test("FAQ JSON-LD is read from the rendered section only, text decoded", () => {
  assert.deepEqual(faqFromSection(FAQ_HTML, "home.faq"), [
    { q: "Is Zyflow free?", a: "Yes & it's on iOS and Android." },
    { q: "Second?", a: "Answer two." },
  ]);
  assert.deepEqual(faqFromSection(FAQ_HTML, "business.faq"), []);
});

test("home page describes the website, the free app and its FAQ", () => {
  for (const locale of ["en", "sl"]) {
    const data = structuredData(page("home"), locale, messages[locale], FAQ_HTML);
    const site = node(data, "WebSite");
    assert.ok(site, "WebSite node");
    assert.equal(site["@id"], "https://www.zyflow.eu/#website");
    const app = node(data, "MobileApplication");
    assert.ok(app, "MobileApplication node");
    assert.equal(app.operatingSystem, "iOS, Android");
    assert.equal(app.offers.price, "0");
    assert.ok(app.installUrl.some((u) => u.startsWith("https://apps.apple.com/si/app/zyflow/")));
    assert.ok(app.installUrl.some((u) => u.startsWith("https://play.google.com/store/apps/details?id=")));
    assert.ok(app.description, "app description from the page meta");
    const software = node(data, "SoftwareApplication");
    assert.ok(software, "SoftwareApplication node");
    assert.equal(software.isAccessibleForFree, true);
    assert.equal(software.operatingSystem, "iOS, Android");
    assert.equal(software.publisher["@id"], "https://www.zyflow.eu/#organization");
    assert.ok(software.installUrl.some((u) => u.startsWith("https://apps.apple.com/si/app/zyflow/")));
    assert.ok(software.installUrl.some((u) => u.startsWith("https://play.google.com/store/apps/details?id=")));
    assert.equal(software.aggregateRating, undefined);
    assert.equal(node(data, "FAQPage").mainEntity.length, 2);
  }
});

test("home page without a rendered FAQ section gets no FAQPage", () => {
  const data = structuredData(page("home"), "en", messages.en, "");
  assert.equal(node(data, "FAQPage"), undefined);
});

test("about, contact and business pages are typed", () => {
  assert.ok(node(structuredData(page("about"), "en", messages.en, ""), "AboutPage"));
  const contact = structuredData(page("contact"), "en", messages.en, "");
  assert.ok(node(contact, "ContactPage"));
  assert.deepEqual(
    node(contact, "ContactPage").contactPoint.map((item) => item.email),
    ["hello@zyflow.eu", "support@zyflow.eu"]
  );
  const business = structuredData(
    page("business"),
    "en",
    messages.en,
    FAQ_HTML.replace('data-section="home.faq"', 'data-section="business.faq"')
  );
  assert.equal(node(business, "FAQPage").mainEntity[0].name, "Is Zyflow free?");
});

test("tours listing and B2B subpages carry CollectionPage or BreadcrumbList", () => {
  const tours = structuredData(page("tours"), "en", messages.en, "");
  assert.ok(node(tours, "CollectionPage"));
  assert.ok(node(tours, "ItemList").itemListElement.length > 0);
  assert.deepEqual(
    node(tours, "BreadcrumbList").itemListElement.map((item) => item.name),
    ["Home", "Routes"]
  );
  const stays = structuredData(page("business-stays"), "sl", messages.sl, "");
  assert.deepEqual(
    node(stays, "BreadcrumbList").itemListElement.map((item) => item.name),
    ["Domov", "Za podjetja", "Nastanitve"]
  );
});

test("curated route pages link a dated WebPage to their TouristTrip", () => {
  const tour = PAGES.find((p) => p.routeSlug === "blejcanka");
  const data = structuredData(tour, "en", messages.en, "");
  const trip = node(data, "TouristTrip");
  const webPage = node(data, "WebPage");
  assert.equal(webPage.about["@id"], trip["@id"]);
  assert.match(webPage.dateModified || "", /^\d{4}-\d{2}-\d{2}$/);
});

test("shallow builds take the recorded date, or a newer real git date, never the boundary", () => {
  const base = { shallow: true, buildDate: "2026-11-29" };
  // Untrusted git date by default on a shallow clone: the recorded date wins, nothing → empty.
  assert.equal(resolveSitemapLastmod({ ...base, gitDate: "2026-11-28", recordedDate: "2026-11-01" }), "2026-11-01");
  assert.equal(resolveSitemapLastmod({ ...base, gitDate: "2026-11-28" }), "");
  assert.equal(
    resolveSitemapLastmod({ ...base, gitDate: "2026-11-28", gitDateIsBoundary: true, recordedDate: "2026-11-01" }),
    "2026-11-01"
  );
  assert.equal(
    resolveSitemapLastmod({ ...base, gitDate: "2026-11-28", gitDateIsBoundary: false, recordedDate: "2026-11-01" }),
    "2026-11-28"
  );
  assert.equal(
    resolveSitemapLastmod({ ...base, gitDate: "2026-10-01", gitDateIsBoundary: false, recordedDate: "2026-11-01" }),
    "2026-11-01"
  );
  assert.equal(resolveSitemapLastmod({ shallow: false, gitDate: "", recordedDate: "2026-11-01", buildDate: "x" }), "2026-11-01");
});

test("gitContentInfo flags a file whose last commit is the shallow boundary", () => {
  const root = tempDir("zyflow-dates-");
  const repo = path.join(root, "repo");
  const shallow = path.join(root, "shallow");
  const git = (cwd, args, env = {}) =>
    execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...env }, stdio: "pipe" });
  fs.mkdirSync(repo);
  git(repo, ["init", "-b", "main"]);
  git(repo, ["config", "user.email", "qa@example.com"]);
  git(repo, ["config", "user.name", "QA"]);
  const commit = (file, text, date) => {
    fs.writeFileSync(path.join(repo, file), text);
    git(repo, ["add", file]);
    git(repo, ["commit", "-m", file], { GIT_AUTHOR_DATE: `${date}T12:00:00`, GIT_COMMITTER_DATE: `${date}T12:00:00` });
  };
  commit("old.txt", "1", "2020-01-15");
  commit("other.txt", "1", "2024-06-01");
  commit("new.txt", "1", "2025-03-03");
  git(root, ["clone", "--depth", "2", "--no-local", repo, shallow]);
  try {
    assert.deepEqual(gitContentInfo(["new.txt"], shallow), { date: "2025-03-03", boundary: false });
    const old = gitContentInfo(["old.txt"], shallow);
    assert.equal(old.boundary, true, "old.txt's history is cut at the boundary commit");
    assert.notEqual(old.date, "2020-01-15");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("content-dates.json has a date for every page dated from git", () => {
  const recorded = JSON.parse(fs.readFileSync(CONTENT_DATES_FILE, "utf8"));
  const missing = gitDatedPages()
    .map((p) => p.id)
    .filter((id) => !/^\d{4}-\d{2}-\d{2}$/.test(recorded[id] || ""));
  assert.deepEqual(missing, [], "run npm run dates:update in a full clone");
});
