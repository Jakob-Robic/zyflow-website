/**
 * Single source of truth for rebuild routes, SEO, and locale output.
 */
const { BLOG_PAGES } = require("./blog");
const { GUIDE_PAGES } = require("./guides");
const { ROUTE_PAGES } = require("./routes");
const { townPages } = require("./towns");
const { signedRoutePages } = require("./signed-routes");
const { regionPages } = require("./regions");

const SITE_ORIGIN = process.env.SITE_ORIGIN || "https://www.zyflow.eu";
const LOCALES = ["en", "sl"];
const DEFAULT_LOCALE = "en";

/**
 * The journal hub is built for preview but kept out of the public site until launch.
 * Published posts and author pages are not built while this is false. Set it to true to:
 *   - build post and author pages and mark /blog indexable
 *   - drop the robots.txt Disallow for /blog
 *   - restore nav, footer, home journal, and "Read Journal" links
 *     (HTML marked <!-- journal:public --> / <!-- journal:hidden -->)
 * A process env JOURNAL_PUBLIC=true|false overrides this line for one build
 * (used by tests). The line itself stays the switch for a real launch.
 */
const JOURNAL_PUBLIC = true;

function journalIsPublic() {
  const override = process.env.JOURNAL_PUBLIC;
  if (override === "true" || override === "1") return true;
  if (override === "false" || override === "0") return false;
  return JOURNAL_PUBLIC;
}

const JOURNAL_IS_PUBLIC = journalIsPublic();

/**
 * Guides (/guides, /de/ratgeber, /sl/vodniki) stay off the live site until
 * real guides are written. While this is false:
 *   - no guide or guides index page is built
 *   - nothing is listed in the sitemap, and robots.txt disallows all three paths
 *   - the footer "Guides" link (<!-- guides:public -->) is dropped
 * Content in content/guides is still validated on every build.
 * Turning it on with no published guide fails the build.
 * A process env GUIDES_PUBLIC=true|false overrides this line for one build
 * (used by npm run guides:preview and tests). The line itself stays the
 * switch for a real launch.
 */
const GUIDES_PUBLIC = true;

function guidesArePublic() {
  const override = process.env.GUIDES_PUBLIC;
  if (override === "true" || override === "1") return true;
  if (override === "false" || override === "0") return false;
  return GUIDES_PUBLIC;
}

const GUIDES_ARE_PUBLIC = guidesArePublic();

/**
 * Town pages (/cycling/<town>, /sl/kolesarjenje/<town>): switched on for batch 1
 * on 2026-11-17 (Jakob: "deploy all of the pages"). While this is false no town
 * page is built or listed anywhere.
 * A process env TOWNS_PUBLIC=true|false overrides this line for one build
 * (local preview). The line itself stays the switch for a real launch.
 */
const TOWNS_PUBLIC = true;

function townsArePublic() {
  const override = process.env.TOWNS_PUBLIC;
  if (override === "true" || override === "1") return true;
  if (override === "false" || override === "0") return false;
  return TOWNS_PUBLIC;
}

const TOWNS_ARE_PUBLIC = townsArePublic();

/**
 * The help page for Zyflow in AI assistants (/ai, /sl/ai). Off until the assistants' server is
 * open to everyone: until then the address on the page answers nobody. While this is false the
 * page is not built or listed anywhere. AI_HELP_PUBLIC=true|false overrides it for one build
 * (local preview, tests). The line itself stays the switch for the launch.
 */
const AI_HELP_PUBLIC = false;

function aiHelpIsPublic() {
  const override = process.env.AI_HELP_PUBLIC;
  if (override === "true" || override === "1") return true;
  if (override === "false" || override === "0") return false;
  return AI_HELP_PUBLIC;
}

const AI_HELP_IS_PUBLIC = aiHelpIsPublic();

/** @typedef {{ id: string, file: string, out: string, path: string, indexable: boolean, locales?: string[], preloadHero?: boolean }} PageDef */

/** @type {PageDef[]} */
const PAGES = [
  {
    id: "home",
    file: "home.html",
    out: "index.html",
    path: "/",
    indexable: true,
    preloadHero: true,
  },
  {
    id: "about",
    file: "about.html",
    out: "about.html",
    path: "/about",
    indexable: true,
  },
  {
    id: "tours",
    file: "tours.html",
    out: "tours.html",
    path: "/tours",
    indexable: true,
  },
  {
    id: "tour",
    file: "tour.html",
    out: "tour.html",
    path: "/tour",
    // Legacy single-tour URL — redirect to /tours in vercel.json
    indexable: false,
  },
  ...ROUTE_PAGES,
  {
    id: "blog",
    file: "blog.html",
    out: "blog.html",
    path: "/blog",
    indexable: JOURNAL_IS_PUBLIC,
  },
  ...(JOURNAL_IS_PUBLIC ? BLOG_PAGES.map((page) => ({ ...page, indexable: true })) : []),
  ...(GUIDES_ARE_PUBLIC ? GUIDE_PAGES : []),
  ...(AI_HELP_IS_PUBLIC
    ? [{ id: "ai-help", file: "ai-help.html", out: "ai.html", path: "/ai", indexable: true }]
    : []),
  {
    id: "contact",
    file: "contact.html",
    out: "contact.html",
    path: "/contact",
    indexable: true,
  },
  {
    id: "business",
    file: "business.html",
    out: "business.html",
    path: "/business",
    indexable: true,
  },
  {
    id: "business-stays",
    file: "business-stays.html",
    out: "business/stays.html",
    path: "/business/stays",
    indexable: true,
  },
  {
    id: "business-pricing",
    file: "business-pricing.html",
    out: "business/stays/pricing.html",
    path: "/business/stays/pricing",
    indexable: true,
  },
  {
    id: "business-places",
    file: "business-places.html",
    out: "business/places.html",
    path: "/business/places",
    indexable: true,
  },
  {
    id: "business-destinations",
    file: "business-destinations.html",
    out: "business/destinations.html",
    path: "/business/destinations",
    indexable: true,
  },
  {
    id: "business-faq",
    file: "business-faq.html",
    out: "business/faq.html",
    path: "/business/faq",
    indexable: true,
  },
  {
    id: "press",
    file: "press.html",
    out: "press.html",
    path: "/press",
    indexable: true,
  },
  {
    id: "legal",
    file: "legal.html",
    out: "legal.html",
    path: "/legal",
    indexable: true,
  },
  {
    id: "legal-pages-privacy-policy",
    file: "legal-doc.html",
    out: "legal-pages/privacy-policy.html",
    path: "/legal-pages/privacy-policy",
    indexable: true,
    legalDoc: "privacy-policy",
    legalKey: "privacy",
  },
  {
    id: "legal-pages-terms",
    file: "legal-doc.html",
    out: "legal-pages/terms.html",
    path: "/legal-pages/terms",
    indexable: true,
    legalDoc: "terms",
    legalKey: "terms",
  },
  {
    id: "legal-pages-cookie-policy",
    file: "legal-doc.html",
    out: "legal-pages/cookie-policy.html",
    path: "/legal-pages/cookie-policy",
    indexable: true,
    legalDoc: "cookie-policy",
    legalKey: "cookies",
  },
  {
    id: "legal-pages-photo-credits",
    file: "legal-doc.html",
    out: "legal-pages/photo-credits.html",
    path: "/legal-pages/photo-credits",
    indexable: true,
    // Built from the town and route data (photo-credits.js), not from legal-src; linked from the Terms.
    legalDoc: "photo-credits",
    legalKey: "terms",
    generatedLegal: true,
  },
  {
    id: "legal-pages-impressum",
    file: "legal-doc.html",
    out: "legal-pages/impressum.html",
    path: "/legal-pages/impressum",
    indexable: true,
    legalDoc: "impressum",
    legalKey: "impressum",
  },
  {
    id: "legal-pages-business-privacy",
    file: "legal-doc.html",
    out: "legal-pages/business-privacy.html",
    path: "/legal-pages/business-privacy",
    indexable: true,
    legalDoc: "business-privacy",
    legalKey: "terms",
  },
  {
    id: "legal-pages-business-dpa",
    file: "legal-doc.html",
    out: "legal-pages/business-dpa.html",
    path: "/legal-pages/business-dpa",
    indexable: true,
    legalDoc: "business-dpa",
    legalKey: "terms",
  },
  {
    id: "legal-pages-delete-account",
    file: "legal-doc.html",
    out: "legal-pages/delete-account.html",
    path: "/legal-pages/delete-account",
    indexable: true,
    locales: ["en"],
    legalDoc: "account-deletion",
    legalKey: "deletion",
    dropUnpublishedDeletion: true,
    langSwitch: {
      en: "/legal-pages/delete-account",
      sl: "/legal-pages/izbris-racuna",
    },
  },
  {
    id: "legal-pages-izbris-racuna",
    file: "legal-doc.html",
    out: "legal-pages/izbris-racuna.html",
    path: "/legal-pages/izbris-racuna",
    indexable: true,
    locales: ["sl"],
    localePrefix: false,
    legalDoc: "account-deletion",
    legalKey: "deletion",
    dropUnpublishedDeletion: true,
    langSwitch: {
      en: "/legal-pages/delete-account",
      sl: "/legal-pages/izbris-racuna",
    },
  },
  {
    // EU co-funded project notice (LEADER / EKSRP). Slovenian only, by the funding rules.
    id: "e-plus-destinacije",
    file: "legal-doc.html",
    out: "e-plus-destinacije.html",
    path: "/e-plus-destinacije",
    indexable: true,
    locales: ["sl"],
    localePrefix: false,
    legalDoc: "e-plus-destinacije",
    legalKey: "e-plus",
    alternates: { sl: "/e-plus-destinacije" },
    langSwitch: { en: "/", sl: "/e-plus-destinacije" },
  },
  {
    id: "legal-privacy",
    file: "legal-redirect.html",
    out: "legal-privacy.html",
    path: "/legal-privacy",
    indexable: false,
    redirectTo: "/legal-pages/privacy-policy",
  },
  {
    id: "legal-cookies",
    file: "legal-redirect.html",
    out: "legal-cookies.html",
    path: "/legal-cookies",
    indexable: false,
    redirectTo: "/legal-pages/cookie-policy",
  },
  {
    id: "legal-terms",
    file: "legal-redirect.html",
    out: "legal-terms.html",
    path: "/legal-terms",
    indexable: false,
    redirectTo: "/legal-pages/terms",
  },
  {
    // "Open in Zyflow" landing for /o/place/:id and /o/route/:id when the app is not
    // installed (rewritten in vercel.json): open the app or get it, with the business
    // that sent the rider carried into the store link.
    id: "open",
    file: "open.html",
    out: "open.html",
    path: "/open",
    indexable: false,
  },
  {
    // The page around a ride planned in an AI assistant (/r/<id>, api/shared-route.js).
    // As built it is the "link expired" page. English only: so is the assistants' server.
    id: "sharedRoute",
    file: "shared-route.html",
    out: "shared-route.html",
    path: "/shared-route",
    indexable: false,
    locales: ["en"],
  },
  {
    id: "404",
    file: "404.html",
    out: "404.html",
    path: "/404",
    indexable: false,
  },
  {
    id: "styleguide",
    file: "styleguide.html",
    out: "styleguide.html",
    path: "/styleguide",
    indexable: false,
    locales: ["en"],
  },
];

// Town pages and the signed route pages they link to go public together.
if (TOWNS_ARE_PUBLIC) PAGES.push(...townPages(), ...signedRoutePages(), ...regionPages());

function pageLocales(page) {
  return page.locales || LOCALES;
}

function localizedPath(pagePath, locale, page) {
  if (page && page.localePrefix === false) return pagePath;
  if (locale === DEFAULT_LOCALE) return pagePath;
  if (pagePath === "/") return `/${locale}`;
  return `/${locale}${pagePath}`;
}

function pageForPath(pagePath) {
  return PAGES.find((p) => p.path === pagePath);
}

function absoluteUrl(pagePath, locale) {
  const page = pageForPath(pagePath);
  const p = localizedPath(pagePath, locale, page);
  return p === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${p}`;
}

function hrefForPage(pagePath, locale) {
  // Clean URLs for production / serve.py; keep trailing-slash-free.
  const page = pageForPath(pagePath);
  return localizedPath(pagePath, locale, page);
}

module.exports = {
  SITE_ORIGIN,
  LOCALES,
  DEFAULT_LOCALE,
  JOURNAL_PUBLIC,
  JOURNAL_IS_PUBLIC,
  journalIsPublic,
  GUIDES_PUBLIC,
  GUIDES_ARE_PUBLIC,
  guidesArePublic,
  TOWNS_PUBLIC,
  TOWNS_ARE_PUBLIC,
  AI_HELP_PUBLIC,
  AI_HELP_IS_PUBLIC,
  PAGES,
  pageLocales,
  localizedPath,
  absoluteUrl,
  hrefForPage,
};
