"use strict";

/**
 * One cookie answer for all Zyflow sites: the block in components/head.html
 * between "cookie-answer:start" and "cookie-answer:end". The tests run that
 * exact block against a pretend browser, so they check the code that ships.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const head = fs.readFileSync(path.join(ROOT, "components/head.html"), "utf8");
const config = fs.readFileSync(path.join(ROOT, "js/cookieconsent-config.js"), "utf8");

function block() {
  const start = head.indexOf("/* cookie-answer:start");
  const end = head.indexOf("/* cookie-answer:end */");
  assert.ok(start !== -1 && end > start, "head.html must keep the cookie-answer block");
  return head.slice(start, end);
}

/** Values come from another realm (vm), so compare them as JSON. */
const same = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));
const cookie = (value) => "cc_cookie=" + encodeURIComponent(JSON.stringify(value));
const OLD = { categories: ["necessary", "analytics", "advertisement"], revision: 1 };
const NEW = { categories: ["necessary"], revision: 2 };

/** A pretend browser: `jar` is what document.cookie returns, `writes` what was set. */
function browser(hostname, jar) {
  const writes = [];
  const document = {};
  Object.defineProperty(document, "cookie", {
    get: () => jar,
    set: (value) => writes.push(value),
  });
  const window = { location: { hostname } };
  vm.runInNewContext(block(), { window, document });
  return { api: window.ZyflowCookieAnswer, writes };
}

test("the shared domain is used only on zyflow.eu hosts", () => {
  const { api } = browser("www.zyflow.eu", "");
  for (const host of ["zyflow.eu", "www.zyflow.eu", "app.zyflow.eu", "navigate.zyflow.eu", "WWW.ZYFLOW.EU"]) {
    assert.equal(api.domainFor(host), ".zyflow.eu", host);
  }
  for (const host of [
    "localhost",
    "127.0.0.1",
    "zyflow-website-git-feat.vercel.app",
    "notzyflow.eu",
    "zyflow.eu.example.com",
    "",
  ]) {
    assert.equal(api.domainFor(host), "", host);
  }
});

test("only an answer with the current revision is used", () => {
  const { api } = browser("www.zyflow.eu", "");
  assert.equal(api.revision, 2);
  same(api.pick(""), { answer: null, stale: false });
  same(api.pick("a=1; " + cookie(OLD)), { answer: null, stale: true });
  same(api.pick(cookie(NEW) + "; b=2"), { answer: NEW, stale: false });
  // An old answer listed first must not win.
  same(api.pick(cookie(OLD) + "; " + cookie(NEW)), { answer: NEW, stale: true });
  same(api.pick(cookie(NEW) + "; " + cookie(OLD)), { answer: NEW, stale: true });
  // A value that cannot be read counts as old.
  same(api.pick("cc_cookie=%7Bbroken"), { answer: null, stale: true });
  same(api.pick("cc_cookie=1"), { answer: null, stale: true });
  // Another cookie whose name only ends the same way is left alone.
  same(api.pick("xcc_cookie=1"), { answer: null, stale: false });
});

test("an old answer is removed where the old setup saved it, a current one is kept", () => {
  // Old answer only, on www: clear without a domain, for this host, and for the shared domain.
  let b = browser("www.zyflow.eu", cookie(OLD));
  assert.equal(b.api.migrate(), null);
  same(b.writes, [
    "cc_cookie=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "cc_cookie=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=www.zyflow.eu",
    "cc_cookie=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=.zyflow.eu",
  ]);

  // Old and current together: the shared cookie is never cleared.
  b = browser("navigate.zyflow.eu", cookie(OLD) + "; " + cookie(NEW));
  same(b.api.migrate(), NEW);
  same(b.writes, [
    "cc_cookie=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "cc_cookie=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=navigate.zyflow.eu",
  ]);

  // Current answer only: nothing is written.
  b = browser("app.zyflow.eu", cookie(NEW));
  same(b.api.migrate(), NEW);
  same(b.writes, []);

  // No cookie at all: nothing is written.
  b = browser("www.zyflow.eu", "other=1");
  assert.equal(b.api.migrate(), null);
  same(b.writes, []);

  // The bare zyflow.eu host: "domain=zyflow.eu" is the shared cookie itself.
  same(b.api.staleTargets("zyflow.eu", true), [""]);
  same(b.api.staleTargets("zyflow.eu", false), ["", ".zyflow.eu"]);

  // Localhost and previews: no shared domain is ever touched.
  b = browser("localhost", cookie(OLD));
  assert.equal(b.api.migrate(), null);
  same(b.writes, ["cc_cookie=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT"]);
  same(b.api.staleTargets("site-abc.vercel.app", false), ["", "site-abc.vercel.app"]);
});

test("the early reader and the library use the shared helper", () => {
  // The reader in head.html no longer takes the first cc_cookie it finds.
  assert.doesNotMatch(head, /document\.cookie\.match\(/);
  assert.match(head, /window\.ZyflowCookieAnswer\.migrate\(\)/);
  assert.ok(
    head.indexOf("/* cookie-answer:end */") < head.indexOf("/* saved-answer:start"),
    "the helper exists before the saved answer is read"
  );
  assert.match(config, /revision: cookieAnswer\.revision/);
  assert.match(config, /name: cookieAnswer\.name/);
  assert.match(config, /cookieAnswer\.domainFor\(location\.hostname\)/);
  assert.ok(
    config.indexOf("cookieAnswer.migrate()") < config.indexOf("CookieConsent.run("),
    "old answers are removed before the library reads the cookie"
  );
  // One category list on every site.
  for (const name of ["necessary", "analytics", "advertisement"]) {
    assert.match(config, new RegExp(`= "${name}";`));
  }
});

/** Runs the head's Tag Manager and saved-answer blocks with a given cookie answer. */
function openPage(answer) {
  const cut = (from, to) => head.slice(head.indexOf(from), head.indexOf(to));
  const requested = [];
  const document = {
    cookie: answer ? cookie(answer) : "",
    createElement: () => ({}),
    head: { appendChild: (el) => requested.push(el) },
  };
  const window = { location: { hostname: "www.zyflow.eu" }, dataLayer: [] };
  const code = [
    block(),
    cut("/* tag-manager:start", "/* tag-manager:end */"),
    "function gtag() { window.dataLayer.push(arguments); }",
    cut("/* saved-answer:start", "/* saved-answer:end */"),
  ].join("\n");
  vm.runInNewContext(code, { window, document });
  return { window, requested };
}

test("Tag Manager is requested only after a Yes", () => {
  assert.equal(openPage(null).requested.length, 0, "no answer yet");
  assert.equal(openPage({ categories: ["necessary"], revision: 2 }).requested.length, 0, "No");
  assert.equal(openPage(OLD).requested.length, 0, "an old answer");

  for (const yes of ["analytics", "advertisement"]) {
    const { window, requested } = openPage({ categories: ["necessary", yes], revision: 2 });
    assert.equal(requested.length, 1, yes);
    assert.match(requested[0].src, /^https:\/\/www\.googletagmanager\.com\/gtm\.js\?id=GTM-/);
    // The answer goes into the queue before Tag Manager starts.
    assert.equal(window.dataLayer[0][0], "consent");
    assert.equal(window.dataLayer[1].event, "gtm.js");
    window.ZyflowTagManager.load();
    assert.equal(requested.length, 1, "never loaded twice");
  }
});

test("no page asks for Tag Manager without JavaScript, where nobody can answer", () => {
  assert.doesNotMatch(head, /googletagmanager\.com\/ns\.html/);
  assert.ok(!fs.existsSync(path.join(ROOT, "components/gtm-noscript.html")));
});

test("clicks made before a Yes are not kept for later", () => {
  const events = fs.readFileSync(path.join(ROOT, "js/analytics-events.js"), "utf8");
  const stored = new Map();
  const window = { location: { search: "?oppref=click-1", hostname: "www.zyflow.eu" } };
  const context = {
    window,
    URLSearchParams,
    sessionStorage: {
      getItem: (k) => stored.get(k) ?? null,
      setItem: (k, v) => stored.set(k, v),
      removeItem: (k) => stored.delete(k),
    },
    document: { readyState: "loading", addEventListener() {}, querySelectorAll: () => [] },
  };
  vm.runInNewContext(events, context);
  let allowed = false;
  window.ZyflowTagManager = { isRequested: () => allowed };

  window.ZyflowAnalytics.pushContactSubmit({ topic: "x" });
  assert.equal((window.dataLayer || []).length, 0);
  assert.equal(stored.size, 0, "the ad click is not stored before a Yes");

  allowed = true;
  window.ZyflowAnalytics.pushContactSubmit({ topic: "x" });
  assert.equal(window.dataLayer.length, 1);
  assert.equal(window.dataLayer[0].oppref, "", "analytics alone does not share the ad click");

  window.ZyflowAnalytics.setAdConsent(true);
  assert.equal(stored.get("zyflow_oppref"), "click-1");
  window.ZyflowAnalytics.setAdConsent(false);
  assert.equal(stored.size, 0);
});

test("Google Analytics is switched off by a No or a withdrawal, and on again by a new Yes", () => {
  const start = config.indexOf("function switchGa4()");
  const update = config.indexOf("function updateGtagConsent()");
  assert.ok(start !== -1 && update > start);
  let granted = false;
  const window = { ZYFLOW_ANALYTICS: { ga4MeasurementId: "G-TEST" } };
  const context = vm.createContext({ window, analyticsGranted: () => granted });
  vm.runInContext(config.slice(start, update), context);
  for (const yes of [false, true, false, true]) {
    granted = yes;
    vm.runInContext("switchGa4()", context);
    assert.equal(window["ga-disable-G-TEST"], !yes);
  }

  // Google Analytics must be off before it hears about the withdrawal.
  const body = config.slice(update);
  assert.ok(body.indexOf("switchGa4();") < body.indexOf('gtag("consent", "update"'));
  // The switch uses the same ID as the tag; the ID file loads before the banner.
  const boot = fs.readFileSync(path.join(ROOT, "components/analytics-boot.html"), "utf8");
  const ids = (head + boot).indexOf("analytics-config.js");
  assert.ok(ids !== -1 && ids < (head + boot).indexOf("cookieconsent-config.js"));
});

test("Meta is never told to go on after a withdrawal: it would send the clicks it kept", () => {
  assert.match(config, /window\.fbq\("consent", "revoke"\)/);
  assert.doesNotMatch(config, /fbq\([^)]*"grant"/);
});

test("PostHog alone sends the page view, so each page counts once", () => {
  const boot = fs.readFileSync(path.join(ROOT, "js/posthog-boot.js"), "utf8");
  assert.match(boot, /capture_pageview: true/);
  assert.doesNotMatch(boot, /capture\(\s*["']\$pageview["']/);
});
