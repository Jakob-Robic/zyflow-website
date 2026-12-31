#!/usr/bin/env node
/**
 * Stitch HTML partials + inject locale strings → rebuild/dist/
 * Builds EN at dist/ and SL at dist/sl/, plus sitemap.xml / robots.txt.
 *
 * Include syntax: <!-- include:components/nav.html -->
 * Locale: data-i18n / data-i18n-html / data-i18n-attr="attr:key"
 *
 * Usage:
 *   node rebuild/scripts/build.js
 *   SITE_INDEX=true node rebuild/scripts/build.js
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  SITE_ORIGIN,
  LOCALES,
  DEFAULT_LOCALE,
  JOURNAL_IS_PUBLIC,
  GUIDES_ARE_PUBLIC,
  TOWNS_ARE_PUBLIC,
  PAGES,
  pageLocales,
  absoluteUrl,
  hrefForPage,
  localizedPath,
} = require("./pages");
const {
  renderAuthorPage,
  renderBlogHub,
  renderBlogPost,
  renderFeed,
  renderHomeJournal,
  renderStyleguide,
  rssHref,
  imageSources,
  ogSources,
  sitemapDate,
  structuredNodes,
  getCatalog,
} = require("./blog");
const {
  GUIDE_BASE,
  GUIDE_INDEX_PAGES,
  assertGuidesBuildable,
  guideImageSources,
  guideSitemapDate,
  guideStructuredNodes,
  renderGuide,
  renderGuidesIndex,
} = require("./guides");
const {
  injectTown,
  TOWN_BASE,
  countryHubPath,
  assertTownsBuildable,
  townSitemapDate,
  townStructuredNodes,
  townLlmsLines,
  townOgSources,
} = require("./towns");
const {
  injectSignedRoute,
  signedRouteSitemapDate,
  signedRouteStructuredNodes,
  signedRouteLlmsLines,
  signedRouteOgSources,
} = require("./signed-routes");
const {
  injectRegion,
  regionSitemapDate,
  regionStructuredNodes,
  regionLlmsLines,
} = require("./regions");
const { renderLegalMarkdown } = require("./legal-markdown");
// Routes ↔ Places (2026-11-18): /tours list + filters, breadcrumbs, route ↔ town links, slug checks.
const {
  assertPlaceSlugs,
  crumbsLd,
  entryBySlug,
  injectToursList,
  renderCrumbs,
  renderRouteCard,
  renderTownsOnRoute,
  routeCardTitle,
  routeCrumbs,
  routeEntriesFor,
} = require("./routes-places");
const { routeBySlug, ROUTES } = require("./routes");
const { versionAssets } = require("./version-assets");
const { appStoreUrlForLocale, assertAppStoreLinks, PLAY_STORE_URL, localizePlayLinks } = require("./store-links");
// Separate require from store-links (PR #28). Keep both lines if that branch lands first.
const {
  absoluteOgImage,
  collectMetaIssues,
  defaultOgPath,
  DEFAULT_OG_WIDTH,
  DEFAULT_OG_HEIGHT,
  DEFAULT_OG_TYPE,
  TOUR_OG_WIDTH,
  TOUR_OG_HEIGHT,
  TOUR_OG_TYPE,
  tourHasOwnOg,
  tourOgPath,
  ogImageAlt,
} = require("./page-meta");
const { bundleCss } = require("./bundle-css");
const { optimizeImages } = require("./optimize-images");

const ROOT = path.join(__dirname, "..");
// REBUILD_DIST lets tests build into a temp dir; Vercel uses the default.
const DIST = process.env.REBUILD_DIST
  ? path.resolve(process.env.REBUILD_DIST)
  : path.join(ROOT, "dist");
const PAGES_DIR = path.join(ROOT, "pages");
const LOCALES_DIR = path.join(ROOT, "locales");
const SITE_INDEX = process.env.SITE_INDEX === "true";
/**
 * Client MapTiler key for the tour maps (app base map, streets-v2). Set in
 * Vercel (Production + Preview). Unset → tour maps use the OpenFreeMap
 * fallback style. Restricted to Zyflow domains in MapTiler, never committed.
 */
const MAPTILER_KEY = readMapTilerKey();

function readMapTilerKey() {
  const key = (process.env.MAPTILER_KEY || "").trim();
  if (!key) return "";
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(key)) {
    console.warn("MAPTILER_KEY ignored — unexpected format");
    return "";
  }
  return key;
}

const OG_LOCALES = { en: "en_US", sl: "sl_SI", de: "de_DE" };

/**
 * Locales built only for pages that list them (German guides). Their JSON
 * holds a subset of en.json: chrome plus the strings those pages use.
 */
const PARTIAL_LOCALES = ["de"];

function read(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function rimrafContents(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    fs.rmSync(full, { recursive: true, force: true });
  }
}

function getByPath(obj, dotted) {
  return dotted.split(".").reduce((acc, key) => {
    if (acc == null) return undefined;
    const index = Number(key);
    if (Array.isArray(acc) && Number.isInteger(index) && String(index) === key) {
      return acc[index];
    }
    return acc[key];
  }, obj);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}

function flattenKeys(obj, prefix = "", out = []) {
  if (obj == null || typeof obj !== "object" || Array.isArray(obj)) {
    if (prefix) out.push(prefix);
    return out;
  }
  for (const [key, value] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${key}` : key;
    if (value != null && typeof value === "object" && !Array.isArray(value)) {
      flattenKeys(value, next, out);
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (item != null && typeof item === "object") {
          flattenKeys(item, `${next}.${i}`, out);
        } else {
          out.push(`${next}.${i}`);
        }
      });
    } else {
      out.push(next);
    }
  }
  return out;
}

function assertLocaleParity(messagesByLocale) {
  const base = messagesByLocale[DEFAULT_LOCALE];
  const baseKeys = new Set(flattenKeys(base));
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    const keys = new Set(flattenKeys(messagesByLocale[locale]));
    const missing = [...baseKeys].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !baseKeys.has(k));
    if (missing.length || extra.length) {
      const parts = [];
      if (missing.length) {
        parts.push(
          `missing in ${locale} (${missing.length}): ${missing.slice(0, 12).join(", ")}${
            missing.length > 12 ? "…" : ""
          }`
        );
      }
      if (extra.length) {
        parts.push(
          `extra in ${locale} (${extra.length}): ${extra.slice(0, 12).join(", ")}${
            extra.length > 12 ? "…" : ""
          }`
        );
      }
      throw new Error(`Locale key parity failed — ${parts.join("; ")}`);
    }
  }
}

/** A partial locale may only carry keys that en.json also has (no typos, no strays). */
function assertPartialLocale(locale, messages, base) {
  const baseKeys = new Set(flattenKeys(base));
  const extra = flattenKeys(messages).filter((key) => !baseKeys.has(key));
  if (extra.length) {
    throw new Error(
      `Locale ${locale}.json has keys en.json does not (${extra.length}): ${extra.slice(0, 12).join(", ")}`
    );
  }
}

/**
 * i18n keys used in built HTML that the page's locale does not define.
 * applyI18n leaves the template's English text in place when a key is
 * missing, so a partial locale (German) would silently show English.
 */
function missingI18nKeys(html, messages) {
  const keys = new Set();
  const single = /\sdata-i18n(?:-html|-aria-label|-placeholder|-label-close)?="([^"]+)"/g;
  let match;
  while ((match = single.exec(html))) keys.add(match[1]);
  const attrs = /\sdata-i18n-attr="([^"]+)"/g;
  while ((match = attrs.exec(html))) {
    for (const part of match[1].split(";")) {
      const colon = part.indexOf(":");
      if (colon > 0) keys.add(part.slice(colon + 1).trim());
    }
  }
  return [...keys].filter((key) => typeof getByPath(messages, key) !== "string").sort();
}

/**
 * Drop <!-- name:public --> or <!-- name:hidden --> blocks.
 * The kept side is unwrapped so flipping the flag restores the markup.
 * Markers must be balanced pairs and must not nest: an unclosed opener
 * would otherwise swallow every later block, including a whole <main>.
 * Any other journal:* comment is an unknown or malformed marker.
 * `source` is the template path included in the thrown error.
 */
function markerError(source, detail) {
  return new Error(source ? `${source}: ${detail}` : detail);
}

function applyToggleBlocks(html, name, enabled, source = "") {
  const commentRe = /<!--[\s\S]*?-->/g;
  const knownRe = new RegExp(`^<!--\\s*(/)?${name}:(public|hidden)\\s*-->$`);
  const unknownKindRe = new RegExp(`^<!--\\s*/?${name}:([^\\s]*)\\s*-->$`);
  const mentions = new RegExp(`${name}\\s*:`);
  const markers = [];
  let match;
  while ((match = commentRe.exec(html))) {
    const raw = match[0];
    if (!mentions.test(raw)) continue;
    const known = knownRe.exec(raw);
    if (!known) {
      const kind = unknownKindRe.exec(raw);
      const label =
        kind && kind[1] && kind[1] !== "public" && kind[1] !== "hidden"
          ? `Unknown ${name} marker ${raw}`
          : `Malformed ${name} marker ${raw}`;
      throw markerError(source, label);
    }
    markers.push({
      closing: Boolean(known[1]),
      kind: known[2],
      raw,
      start: match.index,
      end: match.index + raw.length,
    });
  }

  const stack = [];
  const pairs = [];
  for (const marker of markers) {
    if (!marker.closing) {
      if (stack.length) {
        const open = stack[stack.length - 1];
        throw markerError(
          source,
          `Nested ${marker.raw} inside ${open.raw}. Journal markers must not nest.`
        );
      }
      stack.push(marker);
      continue;
    }
    const open = stack.pop();
    if (!open || open.kind !== marker.kind) {
      throw markerError(source, `Unbalanced ${marker.raw} with no matching opener.`);
    }
    pairs.push({ open, close: marker });
  }
  if (stack.length) {
    const open = stack[stack.length - 1];
    throw markerError(source, `Unclosed ${open.raw} marker.`);
  }

  const keep = enabled ? "public" : "hidden";
  let out = html;
  for (const pair of pairs.sort((a, b) => b.open.start - a.open.start)) {
    const middle = pair.open.kind === keep ? out.slice(pair.open.end, pair.close.start) : "";
    out = out.slice(0, pair.open.start) + middle + out.slice(pair.close.end);
  }
  return out;
}

/**
 * End index (exclusive) of the element that opened at `from`, counting nested
 * tags of the same name. Comments are skipped. Returns -1 if unclosed.
 */
function matchingCloseEnd(html, from, tagName) {
  const lower = tagName.toLowerCase();
  let depth = 1;
  let i = from;
  while (i < html.length && depth > 0) {
    const lt = html.indexOf("<", i);
    if (lt === -1) return -1;
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("</", lt)) {
      const end = html.indexOf(">", lt);
      if (end === -1) return -1;
      const name = html.slice(lt + 2, end).trim().split(/\s+/)[0].toLowerCase();
      i = end + 1;
      if (name === lower) {
        depth -= 1;
        if (depth === 0) return i;
      }
      continue;
    }
    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const end = html.indexOf(">", lt);
      i = end === -1 ? html.length : end + 1;
      continue;
    }
    const end = findOpenTagEnd(html, lt);
    if (end === -1) return -1;
    const open = html.slice(lt, end + 1);
    const name = /^<([A-Za-z][\w:-]*)/.exec(open);
    const selfClosing = /\/\s*>$/.test(open);
    if (name && name[1].toLowerCase() === lower && !selfClosing) depth += 1;
    i = end + 1;
  }
  return depth === 0 ? i : -1;
}

function categoryOverrides() {
  const raw = process.env.ROUTE_CATEGORY_OVERRIDES || "";
  const overrides = new Map();
  if (!raw.trim()) return overrides;
  for (const part of raw.split(",")) {
    const [slug, category] = part.split("=").map((piece) => piece.trim());
    if (!slug || !category) {
      throw new Error(`Bad ROUTE_CATEGORY_OVERRIDES entry: ${part}`);
    }
    overrides.set(slug, category);
  }
  return overrides;
}

/** slug → category, with ROUTE_CATEGORY_OVERRIDES applied (test hook). */
function categoriesBySlug() {
  const overrides = categoryOverrides();
  const known = new Set(ROUTES.map((route) => route.slug));
  for (const slug of overrides.keys()) {
    if (!known.has(slug)) {
      throw new Error(`ROUTE_CATEGORY_OVERRIDES unknown slug: ${slug}`);
    }
  }
  return new Map(
    ROUTES.map((route) => [route.slug, overrides.get(route.slug) || route.category])
  );
}

function isTourCardOpenTag(openTag) {
  return /\bclass="[^"]*\btour-card\b/.test(openTag);
}

/**
 * Copy each tour card's data-category from ROUTES (matched by the card's
 * /tours/{slug} href). The card markup stays hand-authored; only the
 * category the filter reads is kept in step with the route record.
 */
function stampCardCategories(html, bySlug = categoriesBySlug()) {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<article", i);
    if (lt === -1) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt);
    const openEnd = findOpenTagEnd(html, lt);
    if (openEnd === -1) {
      out += html.slice(lt);
      break;
    }
    const open = html.slice(lt, openEnd + 1);
    if (!isTourCardOpenTag(open)) {
      out += open;
      i = openEnd + 1;
      continue;
    }
    const closeAt = matchingCloseEnd(html, openEnd + 1, "article");
    if (closeAt === -1) throw new Error("Unclosed tour-card <article>");
    let article = html.slice(lt, closeAt);
    const slug = article.match(
      /href="(?:\.\/|\/)?(?:sl\/)?tours\/([a-z0-9-]+)(?:\.html)?"/
    );
    if (slug && bySlug.has(slug[1])) {
      const category = bySlug.get(slug[1]);
      const tagEnd = article.indexOf(">");
      let tag = article.slice(0, tagEnd);
      if (/\bdata-category="/.test(tag)) {
        tag = tag.replace(/\bdata-category="[^"]*"/, `data-category="${category}"`);
      } else {
        tag += ` data-category="${category}"`;
      }
      article = tag + article.slice(tagEnd);
    }
    out += article;
    i = closeAt;
  }
  return out;
}

function collectCardCategories(html) {
  const categories = new Set();
  const re = /<article\b[^>]*>/gi;
  let match;
  while ((match = re.exec(html))) {
    const open = match[0];
    if (!isTourCardOpenTag(open)) continue;
    const category = /\bdata-category="([^"]+)"/.exec(open);
    if (category) categories.add(category[1]);
  }
  return categories;
}

/** Categories that have a tour card in the /tours grid (rendered from the route data) after stamping from ROUTES. */
function publishedCardCategories() {
  const grid = routeEntriesFor("en").map((entry) => renderRouteCard(entry, "en")).join("\n");
  return collectCardCategories(stampCardCategories(grid));
}

/**
 * Drop elements marked data-requires-category="…" unless the tours grid
 * renders a card in that category. Nested tags of the same name are counted
 * so an inner </a> cannot truncate the element.
 */
function stripUnpublishedCategories(html, published = publishedCardCategories()) {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt);
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      const to = end === -1 ? html.length : end + 3;
      out += html.slice(lt, to);
      i = to;
      continue;
    }
    if (html.startsWith("</", lt) || html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const end = html.indexOf(">", lt);
      const to = end === -1 ? html.length : end + 1;
      out += html.slice(lt, to);
      i = to;
      continue;
    }
    const openEnd = findOpenTagEnd(html, lt);
    if (openEnd === -1) {
      out += html.slice(lt);
      break;
    }
    const open = html.slice(lt, openEnd + 1);
    const name = /^<([A-Za-z][\w:-]*)/.exec(open);
    const category = /\sdata-requires-category="([^"]*)"/.exec(open);
    const selfClosing = /\/\s*>$/.test(open);
    if (!name || !category || published.has(category[1])) {
      out += open;
      i = openEnd + 1;
      continue;
    }
    if (selfClosing) {
      i = openEnd + 1;
      continue;
    }
    const closeAt = matchingCloseEnd(html, openEnd + 1, name[1]);
    if (closeAt === -1) {
      throw new Error(
        `Unclosed <${name[1]} data-requires-category="${category[1]}">`
      );
    }
    i = closeAt;
  }
  return out;
}

function applyPublicationFlags(html, source = "") {
  html = applyToggleBlocks(html, "journal", JOURNAL_IS_PUBLIC, source);
  html = applyToggleBlocks(html, "guides", GUIDES_ARE_PUBLIC, source);
  html = applyToggleBlocks(html, "towns", TOWNS_ARE_PUBLIC, source);
  html = stampCardCategories(html);
  html = stripUnpublishedCategories(html);
  return html;
}

function resolveIncludes(html, stack = []) {
  const pattern = /<!--\s*include:([^\s]+)\s*-->/g;
  return html.replace(pattern, (_, rel) => {
    const clean = rel.trim();
    if (stack.includes(clean)) {
      throw new Error(`Circular include: ${[...stack, clean].join(" → ")}`);
    }
    const filePath = path.join(ROOT, clean);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing include: ${clean}`);
    }
    const partial = read(filePath);
    // Reject a bad marker in this partial before it is inlined, so the
    // error names this file rather than the page that included it.
    applyToggleBlocks(partial, "journal", JOURNAL_IS_PUBLIC, clean);
    applyToggleBlocks(partial, "guides", GUIDES_ARE_PUBLIC, clean);
    applyToggleBlocks(partial, "towns", TOWNS_ARE_PUBLIC, clean);
    return resolveIncludes(partial, [...stack, clean]);
  });
}

function findOpenTagEnd(html, start) {
  let i = start + 1;
  let quote = null;
  while (i < html.length) {
    const c = html[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ">") {
      return i;
    }
    i += 1;
  }
  return -1;
}

function mapOpenTags(html, fn) {
  let out = "";
  let i = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      out += html.slice(i);
      break;
    }
    if (lt > i) out += html.slice(i, lt);
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      const to = end === -1 ? n : end + 3;
      out += html.slice(lt, to);
      i = to;
      continue;
    }
    const next = html[lt + 1];
    if (next === "/" || next === "!" || next === "?") {
      const gt = html.indexOf(">", lt + 2);
      const to = gt === -1 ? n : gt + 1;
      out += html.slice(lt, to);
      i = to;
      continue;
    }
    const gt = findOpenTagEnd(html, lt);
    if (gt === -1) {
      out += html.slice(lt);
      break;
    }
    out += fn(html.slice(lt, gt + 1));
    i = gt + 1;
  }
  return out;
}

function stripQuotedAttr(rest, name) {
  return rest.replace(new RegExp(`\\s${name}="[^"]*"`, "g"), "");
}

function rewriteI18nOpenTag(tagHtml, messages) {
  if (
    !tagHtml.includes("data-i18n-attr=") &&
    !tagHtml.includes("data-i18n-aria-label=")
  ) {
    return tagHtml;
  }
  const selfClose = /\/\s*>$/.test(tagHtml);
  const innerEnd = selfClose ? tagHtml.search(/\/\s*>$/) : tagHtml.length - 1;
  if (innerEnd < 1) return tagHtml;
  const inner = tagHtml.slice(1, innerEnd);
  const m = inner.match(/^([a-zA-Z][\w:-]*)([\s\S]*)$/);
  if (!m) return tagHtml;
  const tag = m[1];
  let rest = m[2];
  const assigned = [];

  const specMatch = rest.match(/\sdata-i18n-attr="([^"]+)"/);
  if (specMatch) {
    const spec = specMatch[1];
    const names = [];
    for (const part of spec.split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const colon = trimmed.indexOf(":");
      if (colon < 1) continue;
      const attr = trimmed.slice(0, colon).trim();
      const key = trimmed.slice(colon + 1).trim();
      if (!/^[a-zA-Z_][\w:-]*$/.test(attr)) continue;
      const value = getByPath(messages, key);
      if (typeof value !== "string") continue;
      names.push(attr);
      assigned.push(`${attr}="${escapeHtml(value)}"`);
    }
    rest = rest.replace(/\sdata-i18n-attr="[^"]*"/, "");
    for (const name of names) {
      rest = stripQuotedAttr(rest, name);
    }
    if (names.length) assigned.push(`data-i18n-attr="${spec}"`);
  }

  const ariaMatch = rest.match(/\sdata-i18n-aria-label="([^"]+)"/);
  if (ariaMatch) {
    const key = ariaMatch[1];
    const value = getByPath(messages, key);
    if (typeof value === "string") {
      rest = rest.replace(/\sdata-i18n-aria-label="[^"]*"/, "");
      rest = stripQuotedAttr(rest, "aria-label");
      assigned.unshift(
        `aria-label="${escapeHtml(value)}"`,
        `data-i18n-aria-label="${key}"`
      );
    }
  }

  if (!assigned.length) return tagHtml;
  rest = rest.replace(/\s+/g, " ").trim();
  const restBit = rest ? ` ${rest}` : "";
  const close = selfClose ? " /" : "";
  return `<${tag} ${assigned.join(" ")}${restBit}${close}>`;
}

function applyI18n(html, messages) {
  html = html.replace(
    /(<([a-zA-Z0-9-]+)([^>]*?)\sdata-i18n="([^"]+)"([^>]*)>)([\s\S]*?)(<\/\2>)/g,
    (match, open, _tag, _pre, key, _post, _inner, close) => {
      const value = getByPath(messages, key);
      if (value === undefined || value === null) return match;
      if (typeof value !== "string") return match;
      return `${open}${escapeHtml(value)}${close}`;
    }
  );

  html = html.replace(
    /(<([a-zA-Z0-9-]+)([^>]*?)\sdata-i18n-html="([^"]+)"([^>]*)>)([\s\S]*?)(<\/\2>)/g,
    (match, open, _tag, _pre, key, _post, _inner, close) => {
      const value = getByPath(messages, key);
      if (typeof value !== "string") return match;
      return `${open}${value}${close}`;
    }
  );

  html = mapOpenTags(html, (tagHtml) => rewriteI18nOpenTag(tagHtml, messages));

  html = html.replace(
    /\sdata-i18n-placeholder="([^"]+)"/g,
    (match, key) => {
      const value = getByPath(messages, key);
      if (typeof value !== "string") return match;
      return ` placeholder="${escapeHtml(value)}" data-i18n-placeholder="${key}"`;
    }
  );
  html = html.replace(
    /\sdata-i18n-label-close="([^"]+)"/g,
    (match, key) => {
      const value = getByPath(messages, key);
      if (typeof value !== "string") return match;
      return ` data-label-close="${escapeHtml(value)}"`;
    }
  );

  return html;
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

function pageById(id) {
  return PAGES.find((p) => p.id === id);
}

function rewriteAssetPaths(html) {
  return html
    .replace(/(href|src)="\.\/(assets|css|js)\//g, '$1="/$2/')
    .replace(/(href|src)="(assets|css|js)\//g, '$1="/$2/');
}

function rewriteInternalLinks(html, pageLocale) {
  // German exists only for guides: every other link from a German page goes
  // to the English site.
  const locale = LOCALES.includes(pageLocale) ? pageLocale : DEFAULT_LOCALE;
  // ./index.html or index.html → localized home
  html = html.replace(
    /\b(href)="(?:\.\/)?index\.html"/g,
    (_, attr) => `${attr}="${hrefForPage("/", locale)}"`
  );

  // ./about.html or ./blog/slug.html → clean URLs (preserve ?query and #hash)
  html = html.replace(
    /\b(href)="(?:\.\/)?((?:[a-z0-9-]+\/)*[a-z0-9-]+)\.html(\?[^"#]*)?(#[^"]*)?"/g,
    (match, attr, slugPath, query = "", hash = "") => {
      const outFile = `${slugPath}.html`;
      const page = PAGES.find(
        (p) => p.out === outFile || p.file === outFile || p.path === `/${slugPath}`
      );
      if (!page) return match;
      const localeForPage = pageLocales(page).includes(locale) ? locale : DEFAULT_LOCALE;
      return `${attr}="${hrefForPage(page.path, localeForPage)}${query || ""}${hash || ""}"`;
    }
  );

  return html;
}

/** A route card for "more routes" and the Journal: the same card as /tours (routes-places.js), without the filter data. */
function renderTourCard(slug) {
  routeBySlug(slug); // throws on an unknown slug, as before
  return renderRouteCard(entryBySlug(slug), DEFAULT_LOCALE, { attrs: false });
}

function injectBlog(html, page, locale, messages) {
  const options = { journalPublic: JOURNAL_IS_PUBLIC, renderTourCard };
  if (html.includes("<!-- BLOG_HUB -->")) {
    html = html.replace("<!-- BLOG_HUB -->", renderBlogHub(locale, messages, options));
  }
  if (html.includes("<!-- BLOG_POST -->")) {
    html = html.replace("<!-- BLOG_POST -->", renderBlogPost(page, locale, messages, options));
  }
  if (html.includes("<!-- BLOG_AUTHOR -->")) {
    html = html.replace("<!-- BLOG_AUTHOR -->", renderAuthorPage(page, locale, messages));
  }
  if (html.includes("<!-- HOME_JOURNAL -->")) {
    html = html.replace("<!-- HOME_JOURNAL -->", renderHomeJournal(locale, messages));
  }
  if (html.includes("<!-- BLOG_STYLEGUIDE -->")) {
    html = html.replace("<!-- BLOG_STYLEGUIDE -->", renderStyleguide(messages, options));
  }
  return html;
}

/** Guide and guides-index content, the per-page campaign, and the footer guides link. */
function injectGuides(html, page, locale, messages) {
  if (html.includes("<!-- GUIDE -->")) {
    html = html.replace("<!-- GUIDE -->", renderGuide(page, messages));
  }
  if (html.includes("<!-- GUIDES_INDEX -->")) {
    html = html.replace("<!-- GUIDES_INDEX -->", renderGuidesIndex(page, messages));
  }
  if (page.campaign) {
    // attribution.js reads these: the page campaign is used for store and
    // planner links only when the visitor arrived without a campaign.
    html = html.replace(
      /<body([^>]*)>/i,
      `<body$1 data-page-campaign="${escapeAttr(page.campaign)}" data-page-medium="guide">`
    );
  }
  // The towns hub in this language where it exists, otherwise the English one.
  const townsIndex = PAGES.some((p) => p.townHub && p.townLang === locale) ? TOWN_BASE[locale] : TOWN_BASE.en;
  return html
    .replaceAll("{{guidesIndex}}", GUIDE_BASE[locale] || GUIDE_BASE.en)
    .replaceAll("{{townsIndex}}", townsIndex)
    // A country's towns page in this language (homepage country cards); while a country
    // has no published town in this language, its routes on /tours instead.
    .replace(/\{\{countryHub:([a-z]+)\}\}/g, (_, id) =>
      countryHubPath(id, locale) || `${locale === "en" ? "" : `/${locale}`}/tours?country=${id}`
    );
}

function galleryAlt(route, index, locale, messages) {
  const alts = getByPath(messages, `routes.${route.slug}.galleryAlts`);
  if (Array.isArray(alts) && alts[index]) return alts[index];
  return "";
}

function galleryFigure(src, alt = "") {
  if (!src) return "";
  return `<figure class="tour-article__figure">
        <img src="${src}" alt="${escapeAttr(alt)}" />
      </figure>`;
}

/**
 * The photo under a described route's intro: its first gallery photo, its own (one photo, one
 * page; Jakob, 2026-11-30, confirmed 2026-12-01). Town photos are never borrowed (they belong
 * to their town page), so a route without a gallery keeps the slot empty.
 */
function tourIntroFigure(route, locale, messages) {
  return galleryFigure(route.gallery[0], galleryAlt(route, 0, locale, messages));
}

function renderTourMore(slug) {
  const route = routeBySlug(slug);
  const cards = route.related.map((relSlug) => renderTourCard(relSlug));

  return `<section class="tour-more section" data-section="tour.more">
  <div class="container">
    <div class="tour-more__head">
      <h2 class="tour-more__title" data-i18n="tour.more.title">more routes</h2>
      <a class="link link--arrow" href="./tours.html" data-i18n="tour.more.allLink">View all</a>
    </div>
    <div class="adventures__grid">
${cards.join("\n")}
    </div>
  </div>
</section>`;
}

/** Cache of simplified route geometry embedded in tour heroes (avoids runtime GPX fetch). */
const routeGeomCache = new Map();

function parseGpxCoords(xml) {
  const coords = [];
  const re = /<(?:trkpt|rtept)\s+([^>/]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const lat = /lat="([^"]+)"/.exec(attrs);
    const lon = /lon="([^"]+)"/.exec(attrs);
    if (!lat || !lon) continue;
    const la = parseFloat(lat[1]);
    const lo = parseFloat(lon[1]);
    if (Number.isFinite(la) && Number.isFinite(lo)) {
      coords.push([
        Math.round(lo * 1e5) / 1e5,
        Math.round(la * 1e5) / 1e5,
      ]);
    }
  }
  return coords;
}

function haversineM(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function simplifyCoords(coords, maxPoints = 360) {
  if (coords.length <= maxPoints) return coords;
  const out = [];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  return out;
}

function sampleStopsAlong(coords, count = 12) {
  if (coords.length <= count) {
    return coords.map((coordinates, i) => ({
      coordinates,
      kind: i === 0 ? "start" : i === coords.length - 1 ? "end" : "stop",
      name: "",
    }));
  }
  const seg = [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const d = haversineM(coords[i - 1], coords[i]);
    seg.push(d);
    total += d;
  }
  const out = [];
  for (let i = 0; i < count; i++) {
    const target = (total * i) / (count - 1 || 1);
    let acc = 0;
    let picked = coords[coords.length - 1];
    for (let j = 0; j < seg.length; j++) {
      if (acc + seg[j] >= target) {
        const t = seg[j] === 0 ? 0 : (target - acc) / seg[j];
        const a = coords[j];
        const b = coords[j + 1];
        picked = [
          Math.round((a[0] + (b[0] - a[0]) * t) * 1e5) / 1e5,
          Math.round((a[1] + (b[1] - a[1]) * t) * 1e5) / 1e5,
        ];
        break;
      }
      acc += seg[j];
    }
    out.push({
      coordinates: picked,
      kind: i === 0 ? "start" : i === count - 1 ? "end" : "stop",
      name: "",
    });
  }
  return out;
}

function getRouteGeometry(route) {
  if (routeGeomCache.has(route.slug)) return routeGeomCache.get(route.slug);
  const empty = { coords: [], stops: [] };
  if (!route.gpx) {
    routeGeomCache.set(route.slug, empty);
    return empty;
  }
  const gpxPath = path.join(ROOT, route.gpx.replace(/^\.\//, ""));
  if (!fs.existsSync(gpxPath)) {
    console.warn(`[build] missing GPX for ${route.slug}: ${gpxPath}`);
    routeGeomCache.set(route.slug, empty);
    return empty;
  }
  const raw = parseGpxCoords(read(gpxPath));
  const coords = simplifyCoords(raw, 360);
  const geom = { coords, stops: sampleStopsAlong(coords, 12) };
  routeGeomCache.set(route.slug, geom);
  return geom;
}

function injectTourContent(html, routeSlug, locale = DEFAULT_LOCALE, messages = {}) {
  const route = routeBySlug(routeSlug);
  let hero = read(path.join(ROOT, "sections/tour/hero.html"));
  let body = read(path.join(ROOT, "sections/tour/body.html"));

  const gpxHref = route.gpx ? route.gpx.replace(/^\.\//, "/") : "";
  const geom = getRouteGeometry(route);
  const routeJson =
    geom.coords.length >= 2
      ? JSON.stringify({ coords: geom.coords, stops: geom.stops })
      : "null";

  const replaceTokens = (tpl) =>
    tpl
      .replaceAll("__SLUG__", routeSlug)
      .replaceAll("__DEEP_LINK__", route.deepLink)
      .replaceAll("__COVER__", route.cover.replace(/^\.\//, "/"))
      .replaceAll("__GPX__", gpxHref)
      .replaceAll("__ROUTE_JSON__", routeJson)
      .replaceAll("__GALLERY_0__", tourIntroFigure(route, locale, messages))
      .replaceAll("__GALLERY_1__", galleryFigure(route.gallery[1], galleryAlt(route, 1, locale, messages)))
      .replaceAll("__GALLERY_2__", galleryFigure(route.gallery[2], galleryAlt(route, 2, locale, messages)));

  hero = replaceTokens(hero);
  body = replaceTokens(body);
  // Breadcrumb above the hero panel and the towns the route starts in or rides through (routes-places.js).
  const entry = entryBySlug(routeSlug);
  const title = messages?.tours?.cards?.[ROUTES.findIndex((r) => r.slug === routeSlug)]?.title || routeSlug;
  hero = hero.replace("__CRUMBS__", entry ? renderCrumbs(routeCrumbs(entry, locale, title), locale, "crumbs--hero") : "");
  const more = (entry ? renderTownsOnRoute(entry, locale) : "") + renderTourMore(routeSlug);

  if (
    !html.includes("<!-- TOUR_HERO -->") ||
    !html.includes("<!-- TOUR_BODY -->") ||
    !html.includes("<!-- TOUR_MORE -->")
  ) {
    throw new Error("tour.html must contain TOUR_HERO, TOUR_BODY, and TOUR_MORE placeholders");
  }

  return html
    .replace("<!-- TOUR_HERO -->", hero)
    .replace("<!-- TOUR_BODY -->", body)
    .replace("<!-- TOUR_MORE -->", more);
}

const LANG_LABELS = { en: "EN", de: "DE", sl: "SL" };

/** Language switch targets in display order. Guides add DE; every other page is EN · SL. */
function pageLangHrefs(page) {
  if (page.langSwitch) {
    return { ...page.langSwitch };
  }
  if (page.hreflang === false) {
    const locales = pageLocales(page);
    return {
      en: locales.includes("en") ? hrefForPage(page.path, "en") : hrefForPage("/blog", "en"),
      sl: locales.includes("sl") ? hrefForPage(page.path, "sl") : hrefForPage("/blog", "sl"),
    };
  }
  return {
    en: hrefForPage(page.path, "en"),
    sl: pageLocales(page).includes("sl")
      ? hrefForPage(page.path, "sl")
      : hrefForPage("/", "sl"),
  };
}

function injectLangSwitcher(html, page, locale) {
  const buttons = Object.entries(pageLangHrefs(page)).map(([lang, href]) => {
    const active = locale === lang;
    return `<a class="lang-switch__btn${active ? " is-active" : ""}" href="${href}" hreflang="${lang}" lang="${lang}" data-lang="${lang}"${active ? ' aria-current="true"' : ""}>${LANG_LABELS[lang] || lang.toUpperCase()}</a>`;
  });

  const switcher = `
      <div class="lang-switch" role="group" aria-label="Language">
        ${buttons.join("\n        ")}
      </div>`;

  if (html.includes("<!-- lang-switch -->")) {
    return html.replaceAll("<!-- lang-switch -->", switcher);
  }
  // Insert before first theme toggle if marker missing
  return html.replace(
    /(<div class="theme-toggle")/,
    `${switcher}\n      $1`
  );
}

const LANG_NATIVE_NAMES = { en: "English", sl: "Slovenščina", de: "Deutsch" };

/** Footer language select: globe + current language + chevron, opening the same page in the other languages. */
function injectFooterLang(html, page, locale, messages) {
  if (!html.includes("<!-- footer-lang -->")) return html;
  const nameFor = (lang) => LANG_NATIVE_NAMES[lang] || lang.toUpperCase();
  const label = getByPath(messages, "chrome.footer.language");
  const labelText = typeof label === "string" ? label : "Language";
  const items = Object.entries(pageLangHrefs(page)).map(([lang, href]) => {
    const active = locale === lang;
    return `<li><a class="footer__lang-option${active ? " is-active" : ""}" href="${href}" hreflang="${lang}" lang="${lang}" data-lang="${lang}"${active ? ' aria-current="true"' : ""}>${nameFor(lang)}</a></li>`;
  });
  const select = `<details class="footer__lang">
        <summary class="footer__lang-summary">
          <img class="footer__lang-globe" src="/assets/images/icons/globe.svg" width="18" height="18" alt="" aria-hidden="true" />
          <span class="footer__lang-current"><span class="visually-hidden">${escapeHtml(labelText)}: </span><span lang="${locale}">${nameFor(locale)}</span></span>
          <img class="footer__lang-chevron" src="/assets/images/icons/chevron-down.svg" width="24" height="24" alt="" aria-hidden="true" />
        </summary>
        <ul class="footer__lang-list" aria-label="${escapeHtml(labelText)}">
          ${items.join("\n          ")}
        </ul>
      </details>`;
  return html.replaceAll("<!-- footer-lang -->", select);
}

function plainPlace(place) {
  return String(place || "")
    .replace(/[→·]/g, ",")
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s{2,}/g, " ")
    .replace(/,\s*$/g, "")
    .trim();
}

function tourCoverAlt(locale, title, place) {
  const name = String(title || "").trim();
  const where = plainPlace(place);
  if (!name) return "";
  if (locale === "sl") {
    return where ? `${name}, kolesarska pot, ${where}` : `${name}, kolesarska pot`;
  }
  return where ? `${name}, cycling route, ${where}` : `${name}, cycling route`;
}

/** Descriptive alt on tour cover photos (hero fallback and cards), from the card name and place. */
function stampTourCoverAlts(html, locale, messages) {
  const cards = messages?.tours?.cards || [];
  const altBySlug = new Map();
  ROUTES.forEach((route, index) => {
    const card = cards[index];
    if (!card) return;
    const alt = tourCoverAlt(locale, card.title, card.place);
    if (alt) altBySlug.set(route.slug, alt);
  });
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = /\bsrc="([^"]+)"/.exec(tag);
    if (!src) return tag;
    const slug = src[1].match(/\/tours\/([a-z0-9-]+)\/cover\./);
    if (!slug) return tag;
    const alt = altBySlug.get(slug[1]);
    if (!alt) return tag;
    const current = /\balt="([^"]*)"/.exec(tag);
    if (current && current[1]) return tag;
    const escaped = escapeAttr(alt);
    if (current) return tag.replace(/\balt="[^"]*"/, `alt="${escaped}"`);
    return tag.replace(/<img\b/i, `<img alt="${escaped}"`);
  });
}

function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function organizationLd() {
  return {
    "@type": "Organization",
    "@id": `${SITE_ORIGIN}/#organization`,
    name: "Zyflow",
    legalName: "HERKO d.o.o.",
    url: SITE_ORIGIN,
    email: "support@zyflow.eu",
    logo: `${SITE_ORIGIN}/assets/design-system/logos/png/zyflow-mark-512-transparent.png`,
    sameAs: [
      "https://www.linkedin.com/company/zy-flow/",
      "https://www.instagram.com/zyflow_app/",
    ],
  };
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function plainText(fragment) {
  return decodeEntities(fragment.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/**
 * Questions and answers exactly as rendered in a page's FAQ section
 * (data-section="home.faq" etc.), so the JSON-LD never says more than the page.
 */
function faqFromSection(html, sectionId) {
  const start = html.search(new RegExp(`<section\\b[^>]*data-section="${sectionId.replace(/\./g, "\\.")}"`));
  if (start < 0) return [];
  const end = html.indexOf("</section>", start);
  const section = html.slice(start, end < 0 ? undefined : end);
  const items = [];
  const re = /<button[^>]*class="faq__q"[^>]*>([\s\S]*?)<\/button>[\s\S]*?<p[^>]*class="faq__a"[^>]*>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(section))) {
    const q = plainText(m[1]);
    const a = plainText(m[2]);
    if (q && a) items.push({ q, a });
  }
  return items;
}

/** The business pages and the data-section of the questions each one carries (FAQPage structured data). */
const BUSINESS_FAQ_SECTIONS = {
  business: "business.faq",
  "business-stays": "businessStays.faq",
  "business-places": "businessPlaces.faq",
  "business-destinations": "businessDestinations.faq",
  "business-faq": "businessFaq.faq",
  "business-pricing": "businessPricing.faq",
};

function faqPageLd(url, items) {
  if (!items.length) return null;
  return {
    "@type": "FAQPage",
    "@id": `${url}#faq`,
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

function webPageLd(page, locale, messages, type = "WebPage", extra = {}) {
  const url = absoluteUrl(page.path, locale);
  const meta = getByPath(messages, `meta.pages.${page.id}`) || {};
  const node = {
    "@type": type,
    "@id": `${url}#webpage`,
    url,
    name: String(meta.title || "Zyflow").replace(/ \| Zyflow$/, ""),
    inLanguage: locale,
    isPartOf: { "@id": `${SITE_ORIGIN}/#website` },
    publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    ...extra,
  };
  if (meta.description) node.description = meta.description;
  const modified = pageLastmod(page, locale);
  if (modified) node.dateModified = modified;
  return node;
}

/** The site itself and the app, on the home page: what AI answers about "Zyflow" start from. */
function homeLd(page, locale, messages) {
  const description = getByPath(messages, "meta.pages.home.description") || "";
  const stores = [appStoreUrlForLocale(locale), PLAY_STORE_URL];
  return [
    {
      "@type": "WebSite",
      "@id": `${SITE_ORIGIN}/#website`,
      url: `${SITE_ORIGIN}/`,
      name: "Zyflow",
      inLanguage: LOCALES,
      publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    },
    {
      "@type": "MobileApplication",
      "@id": `${SITE_ORIGIN}/#app`,
      name: "Zyflow",
      ...(description ? { description } : {}),
      url: absoluteUrl(page.path, locale),
      operatingSystem: "iOS, Android",
      applicationCategory: "TravelApplication",
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
      installUrl: stores,
      publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_ORIGIN}/#software`,
      name: "Zyflow",
      ...(description ? { description } : {}),
      url: absoluteUrl(page.path, locale),
      operatingSystem: "iOS, Android",
      applicationCategory: "TravelApplication",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
      installUrl: stores,
      downloadUrl: stores,
      publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    },
  ];
}

function homePath(locale) {
  return locale === DEFAULT_LOCALE ? "/" : `/${locale}`;
}

function businessSectionCrumbs(page, locale, messages) {
  if (page.id === "business-pricing") {
    return [
      { name: getByPath(messages, "chrome.nav.links.home") || "Home", path: homePath(locale) },
      { name: getByPath(messages, "chrome.nav.links.business") || "For businesses", path: localizedPath("/business", locale) },
      { name: getByPath(messages, "businessStays.hero.crumb") || "Stays", path: localizedPath("/business/stays", locale) },
      { name: getByPath(messages, "businessPricing.head.crumb") || "Prices", path: localizedPath(page.path, locale, page), current: true },
    ];
  }
  const section =
    page.id === "business-stays"
      ? getByPath(messages, "businessStays.hero.crumb")
      : page.id === "business-places"
        ? getByPath(messages, "businessPlaces.hero.label")
        : getByPath(messages, "businessDestinations.hero.label");
  return [
    { name: getByPath(messages, "chrome.nav.links.home") || "Home", path: homePath(locale) },
    { name: getByPath(messages, "chrome.nav.links.business") || "For businesses", path: localizedPath("/business", locale) },
    { name: section || page.id, path: localizedPath(page.path, locale, page), current: true },
  ];
}

function toursCollectionNodes(page, locale, messages) {
  const url = absoluteUrl(page.path, locale);
  const entries = routeEntriesFor(locale);
  return [
    crumbsLd(
      [
        { name: getByPath(messages, "chrome.nav.links.home") || "Home", path: homePath(locale) },
        { name: getByPath(messages, "chrome.nav.links.tours") || "Routes", path: localizedPath("/tours", locale), current: true },
      ],
      SITE_ORIGIN,
      `${url}#breadcrumb`
    ),
    webPageLd(page, locale, messages, "CollectionPage", { mainEntity: { "@id": `${url}#routes` } }),
    {
      "@type": "ItemList",
      "@id": `${url}#routes`,
      numberOfItems: entries.length,
      itemListElement: entries.map((entry, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: routeCardTitle(entry, locale),
        url: absoluteUrl(`/tours/${entry.slug}`, locale),
      })),
    },
  ];
}

function structuredData(page, locale, messages, html = "") {
  const graph = [organizationLd()];
  if (page.id === "home") {
    const url = absoluteUrl(page.path, locale);
    graph.push(...homeLd(page, locale, messages));
    graph.push(webPageLd(page, locale, messages, "WebPage", { about: { "@id": `${SITE_ORIGIN}/#software` } }));
    const faq = faqPageLd(url, faqFromSection(html, "home.faq"));
    if (faq) graph.push(faq);
    return { "@context": "https://schema.org", "@graph": graph };
  }
  if (page.id === "about") {
    graph.push(webPageLd(page, locale, messages, "AboutPage", { about: { "@id": `${SITE_ORIGIN}/#organization` } }));
    return { "@context": "https://schema.org", "@graph": graph };
  }
  if (BUSINESS_FAQ_SECTIONS[page.id]) {
    if (page.id === "business-stays" || page.id === "business-places" || page.id === "business-destinations" || page.id === "business-pricing") {
      graph.push(crumbsLd(businessSectionCrumbs(page, locale, messages), SITE_ORIGIN, `${absoluteUrl(page.path, locale)}#breadcrumb`));
    }
    graph.push(webPageLd(page, locale, messages));
    const faq = faqPageLd(absoluteUrl(page.path, locale), faqFromSection(html, BUSINESS_FAQ_SECTIONS[page.id]));
    if (faq) graph.push(faq);
    return { "@context": "https://schema.org", "@graph": graph };
  }
  if (page.id === "ai-help") {
    const crumbs = [
      { name: getByPath(messages, "chrome.nav.links.home") || "Home", path: homePath(locale) },
      { name: getByPath(messages, "aiHelp.crumb") || "AI assistants", path: localizedPath(page.path, locale, page), current: true },
    ];
    graph.push(crumbsLd(crumbs, SITE_ORIGIN, `${absoluteUrl(page.path, locale)}#breadcrumb`));
    graph.push(webPageLd(page, locale, messages));
    return { "@context": "https://schema.org", "@graph": graph };
  }
  if (page.id === "contact") {
    const contact = webPageLd(page, locale, messages, "ContactPage");
    contact.contactPoint = [
      {
        "@type": "ContactPoint",
        email: "hello@zyflow.eu",
        contactType: "sales",
        description: getByPath(messages, "contact.hero.emailNote") || "Listings, partnerships and press",
      },
      {
        "@type": "ContactPoint",
        email: "support@zyflow.eu",
        contactType: "customer support",
        description: getByPath(messages, "contact.hero.supportNote") || "App help and account support",
      },
    ];
    graph.push(contact);
    return { "@context": "https://schema.org", "@graph": graph };
  }
  if (page.id === "tours") {
    graph.push(...toursCollectionNodes(page, locale, messages));
    return { "@context": "https://schema.org", "@graph": graph };
  }
  const guideNodes = guideStructuredNodes(
    page,
    messages,
    SITE_ORIGIN,
    absoluteOgImage(SITE_ORIGIN, "", defaultOgPath(locale))
  );
  if (guideNodes) {
    graph.push(...guideNodes);
    return { "@context": "https://schema.org", "@graph": graph };
  }
  const townNodes =
    townStructuredNodes(page, SITE_ORIGIN) || signedRouteStructuredNodes(page, SITE_ORIGIN) || regionStructuredNodes(page, SITE_ORIGIN);
  if (townNodes) {
    graph.push(...townNodes);
    return { "@context": "https://schema.org", "@graph": graph };
  }
  const blogNodes = structuredNodes(page, locale, messages, absoluteUrl, SITE_ORIGIN, {
    journalPublic: JOURNAL_IS_PUBLIC,
  });
  if (blogNodes) {
    graph.push(...blogNodes);
    return { "@context": "https://schema.org", "@graph": graph };
  }
  if (!page.routeSlug) {
    return { "@context": "https://schema.org", "@graph": graph };
  }
  const route = routeBySlug(page.routeSlug);
  const index = ROUTES.findIndex((item) => item.slug === page.routeSlug);
  const card = messages?.tours?.cards?.[index] || {};
  const description = getByPath(messages, `meta.pages.${page.id}.description`) || "";
  const canonical = absoluteUrl(page.path, locale);
  const name = card.title || page.routeSlug;
  // Same levels as the visible breadcrumb; levels without a public page (country, region) are left out.
  const crumbEntry = entryBySlug(page.routeSlug);
  if (crumbEntry) graph.push(crumbsLd(routeCrumbs(crumbEntry, locale, name), SITE_ORIGIN));
  const routePage = webPageLd(page, locale, messages, "WebPage", { about: { "@id": `${canonical}#route` } });
  routePage.name = name;
  if (description) routePage.description = description;
  graph.push(routePage);
  const trip = {
    "@type": "TouristTrip",
    "@id": `${canonical}#route`,
    name,
    description,
    url: canonical,
    image: absoluteOgImage(SITE_ORIGIN, route.cover),
    provider: { "@id": `${SITE_ORIGIN}/#organization` },
  };
  const touristType = getByPath(messages, `routes.${page.routeSlug}.crumbType`);
  if (touristType) trip.touristType = touristType;
  if (card.place) {
    trip.itinerary = { "@type": "Place", name: card.place };
    if (card.region) {
      trip.itinerary.containedInPlace = { "@type": "Place", name: card.region };
    }
  }
  graph.push(trip);
  return { "@context": "https://schema.org", "@graph": graph };
}

function buildHead(page, locale, messages) {
  const meta = getByPath(messages, `meta.pages.${page.id}`) || {};
  const routeTitle = page.routeSlug
    ? getByPath(messages, `routes.${page.routeSlug}.metaTitle`)
    : "";
  let title =
    (page.seo && page.seo.title) ||
    routeTitle ||
    meta.title ||
    getByPath(messages, "meta.brand") ||
    "Zyflow";
  let description =
    (page.seo && page.seo.description) ||
    meta.description ||
    "Smart navigation for cyclists and e-bike riders.";
  if (page.blogKind === "author") {
    const author = getCatalog().authors.get(page.authorId);
    if (author) {
      title = locale === "sl" ? `${author.name} in kolesarski vodniki | Zyflow` : `Cycling guides by ${author.name} | Zyflow`;
      const template = getByPath(messages, "blog.authorDescription") || "";
      description = template
        ? template.replace("{name}", author.name)
        : description;
    }
  }
  const alwaysNoIndex = !page.indexable;
  const robots = alwaysNoIndex || !SITE_INDEX ? "noindex, nofollow" : "index, follow";
  const canonical = absoluteUrl(page.path, locale);
  const usePostOg = Boolean(page.seo && page.seo.ogImage);
  const useTourOg = Boolean(page.routeSlug && tourHasOwnOg(page.routeSlug));
  const ogImage = absoluteOgImage(
    SITE_ORIGIN,
    usePostOg ? page.seo.ogImage : useTourOg ? tourOgPath(page.routeSlug) : "",
    defaultOgPath(locale)
  );
  const ogImageWidth = usePostOg || useTourOg ? TOUR_OG_WIDTH : DEFAULT_OG_WIDTH;
  const ogImageHeight = usePostOg || useTourOg ? TOUR_OG_HEIGHT : DEFAULT_OG_HEIGHT;
  const ogImageType = usePostOg || useTourOg ? TOUR_OG_TYPE : DEFAULT_OG_TYPE;
  const ogAlt = ogImageAlt(locale, usePostOg || useTourOg ? title : "");
  const ogType = (page.seo && page.seo.ogType) || "website";
  const articleMeta =
    page.seo && page.seo.published
      ? `<meta property="article:published_time" content="${escapeAttr(page.seo.published)}" />\n<meta property="article:modified_time" content="${escapeAttr(page.seo.modified || page.seo.published)}" />`
      : "";
  const extraHead = page.id === "blog" ? rssHref(locale, JOURNAL_IS_PUBLIC) : "";
  const ogLocale = OG_LOCALES[locale] || "en_US";

  const localesForPage = pageLocales(page);
  let hreflang = "";
  let ogLocaleAlts = "";
  if (page.hreflang !== false) {
    const hrefs = pageAlternateHrefs(page);
    const hreflangLangs = Object.keys(hrefs);
    const defaultHref = hrefs[DEFAULT_LOCALE] || hrefs[hreflangLangs[0]];
    hreflang = hreflangLangs
      .map((lang) => `<link rel="alternate" hreflang="${lang}" href="${hrefs[lang]}" />`)
      .concat([`<link rel="alternate" hreflang="x-default" href="${defaultHref}" />`])
      .join("\n");

    const ogLangs = page.alternates ? Object.keys(page.alternates) : localesForPage;
    ogLocaleAlts = ogLangs
      .filter((lang) => lang !== locale)
      .map(
        (lang) =>
          `<meta property="og:locale:alternate" content="${OG_LOCALES[lang] || lang}" />`
      )
      .join("\n");
  }

  const preloads = [
    `<link rel="preload" href="/assets/design-system/fonts/DMSans.woff2" as="font" type="font/woff2" crossorigin />`,
    `<link rel="preload" href="/assets/design-system/fonts/Tanker-Regular.woff2" as="font" type="font/woff2" crossorigin />`,
  ];
  if (page.preloadHero) {
    preloads.push(
      `<link rel="preload" href="/assets/images/home/hero.jpg" as="image" fetchpriority="high" />`
    );
  }
  if (page.routeSlug || page.townSlug || page.signedRouteSlug || page.regionSlug) {
    const tileOrigin = MAPTILER_KEY
      ? "https://api.maptiler.com"
      : "https://tiles.openfreemap.org";
    preloads.push(
      `<link rel="preconnect" href="${tileOrigin}" crossorigin />`,
      `<link rel="dns-prefetch" href="${tileOrigin}" />`,
      // Phones load the map when it nears the viewport (js/tour-map.js), so the
      // library is preloaded only where the map is on the first screen.
      `<link rel="preload" href="/assets/vendor/maplibre-gl/maplibre-gl.js" as="script" media="(min-width: 600px)" />`,
      `<link rel="preload" href="/assets/vendor/maplibre-gl/maplibre-gl.css" as="style" media="(min-width: 600px)" />`,
      `<link rel="modulepreload" href="/assets/design-system/map/map-kit.js" />`,
      `<link rel="preload" href="/assets/design-system/map/map-kit.css" as="style" />`
    );
    if (!MAPTILER_KEY) {
      preloads.push(
        `<link rel="preload" href="https://tiles.openfreemap.org/styles/liberty" as="fetch" crossorigin media="(min-width: 600px)" />`
      );
    }
  }

  let head = read(path.join(ROOT, "components/head.html"));
  // Resolve theme-boot include inside head
  head = resolveIncludes(head);

  const themeColor = "#f9f8f4";
  const replacements = {
    title: escapeHtml(title),
    description: escapeAttr(description),
    robots,
    canonical: escapeAttr(canonical),
    hreflang,
    ogImage: escapeAttr(ogImage),
    ogImageWidth: String(ogImageWidth),
    ogImageHeight: String(ogImageHeight),
    ogImageType: escapeAttr(ogImageType),
    ogImageAlt: escapeAttr(ogAlt),
    ogType: escapeAttr(ogType),
    ogLocale,
    ogLocaleAlts,
    articleMeta,
    extraHead,
    themeColor,
    preloads: preloads.join("\n"),
  };

  return head.replace(/\{\{(\w+)\}\}/g, (_, key) =>
    replacements[key] != null ? replacements[key] : ""
  );
}

function injectDocumentHead(html, page, locale, messages) {
  const headInner = `${buildHead(page, locale, messages)}
<script type="application/ld+json">${jsonForScript(structuredData(page, locale, messages, html))}</script>`;
  html = html.replace(/<html([^>]*)lang="[^"]*"([^>]*)>/i, `<html$1lang="${locale}"$2>`);
  html = html.replace(/<html(?![^>]*lang=)/i, `<html lang="${locale}"`);

  if (/<!--\s*include:components\/head\.html\s*-->/.test(html)) {
    // Already resolved by resolveIncludes — look for head markers
  }

  // Replace entire <head>...</head> content when page uses head include stub,
  // or replace placeholder block.
  if (html.includes("<!-- rebuild-head -->")) {
    return html.replace("<!-- rebuild-head -->", headInner);
  }

  return html.replace(/<head[^>]*>[\s\S]*?<\/head>/i, `<head>\n${headInner}\n  </head>`);
}

/** hreflang targets. Guides list only the languages they exist in (page.alternates). */
function pageAlternateHrefs(page) {
  if (page.alternates) {
    return Object.fromEntries(
      Object.entries(page.alternates).map(([lang, href]) => [lang, `${SITE_ORIGIN}${href}`])
    );
  }
  if (page.langSwitch) {
    return {
      en: `${SITE_ORIGIN}${page.langSwitch.en}`,
      sl: `${SITE_ORIGIN}${page.langSwitch.sl}`,
    };
  }
  return Object.fromEntries(
    pageLocales(page).map((lang) => [lang, absoluteUrl(page.path, lang)])
  );
}

const REPO_ROOT = path.join(ROOT, "..");
const gitDateCache = new Map();

/**
 * True when this checkout cannot see history behind HEAD.
 * `git log` still succeeds on a shallow clone and returns the boundary
 * commit's date, which is not the content date. A failed git command is
 * treated the same way so we do not invent a date.
 */
function repositoryIsShallow(cwd = REPO_ROOT) {
  try {
    const out = execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    }).trim();
    return out !== "false";
  } catch {
    return true;
  }
}

/**
 * Sitemap lastmod. Empty on a shallow clone (omit the element): the
 * boundary commit date is wrong, and a single build date is not a content
 * date either. A full clone uses the latest source commit, or the build
 * date when git has no matching history.
 */
function resolveSitemapLastmod({
  shallow,
  gitDate,
  buildDate,
  recordedDate = "",
  gitDateIsBoundary = shallow,
}) {
  if (shallow) {
    // Vercel builds from a shallow clone. rebuild/content-dates.json holds each
    // page's date from full history (npm run dates:update); a commit inside the
    // shallow window is a real date too, so the newer of the two wins. The
    // boundary commit's date is never used: it is the clone's cut-off, not an edit.
    const real = gitDateIsBoundary ? "" : gitDate || "";
    return real > recordedDate ? real : recordedDate;
  }
  return gitDate || recordedDate || buildDate || "";
}

/** Commits a shallow clone was cut at. Their dates are the cut-off, not an edit to the file. */
let shallowBoundaryCache = null;
function shallowBoundaryCommits(cwd = REPO_ROOT) {
  if (shallowBoundaryCache && cwd === REPO_ROOT) return shallowBoundaryCache;
  let commits = new Set();
  try {
    const rel = execFileSync("git", ["rev-parse", "--git-path", "shallow"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    }).trim();
    const file = path.resolve(cwd, rel);
    if (fs.existsSync(file)) {
      commits = new Set(fs.readFileSync(file, "utf8").split(/\s+/).filter(Boolean));
    }
  } catch {
    commits = new Set();
  }
  if (cwd === REPO_ROOT) shallowBoundaryCache = commits;
  return commits;
}

/**
 * Last commit of the page's source files: its date, and whether that commit is
 * a shallow-clone boundary (so the date is not trustworthy). Empty date when
 * git has no matching history.
 */
function gitContentInfo(relPaths, cwd = REPO_ROOT) {
  const key = `${cwd}\0${relPaths.join("\0")}`;
  if (gitDateCache.has(key)) return gitDateCache.get(key);
  let info = { date: "", boundary: false };
  try {
    const out = execFileSync(
      "git",
      ["log", "-1", "--format=%H %cs", "--", ...relPaths],
      {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 8000,
      }
    ).trim();
    const [hash, date] = out.split(" ");
    if (/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
      info = { date, boundary: shallowBoundaryCommits(cwd).has(hash) };
    }
  } catch {
    info = { date: "", boundary: false };
  }
  gitDateCache.set(key, info);
  return info;
}

const CONTENT_DATES_FILE = path.join(ROOT, "content-dates.json");
let contentDatesCache = null;
/** Page id → last content date from full git history (written by npm run dates:update). */
function recordedContentDates() {
  if (contentDatesCache) return contentDatesCache;
  try {
    contentDatesCache = JSON.parse(fs.readFileSync(CONTENT_DATES_FILE, "utf8"));
  } catch {
    contentDatesCache = {};
  }
  return contentDatesCache;
}

/**
 * A date the page's own data carries (town/route "last checked", guide or post
 * dates). null when the page has none and its date comes from git.
 */
function nativeLastmod(page, locale) {
  const town = townSitemapDate(page);
  if (town !== null) return town;
  const signed = signedRouteSitemapDate(page);
  if (signed !== null) return signed;
  const region = regionSitemapDate(page);
  if (region !== null) return region;
  const guide = guideSitemapDate(page);
  if (guide !== null) return guide;
  return sitemapDate(page, locale);
}

let buildShallow = null;
const buildToday = new Date().toISOString().slice(0, 10);
/** The page's last content date: sitemap lastmod and JSON-LD dateModified. Empty when unknown. */
function pageLastmod(page, locale) {
  const native = nativeLastmod(page, locale);
  if (native !== null) return native;
  if (buildShallow === null) buildShallow = repositoryIsShallow();
  const git = gitContentInfo(pageContentPaths(page));
  const recordedDate = recordedContentDates()[page.id] || "";
  const resolved = resolveSitemapLastmod({
    shallow: buildShallow,
    gitDate: git.date,
    gitDateIsBoundary: buildShallow && (git.boundary || !git.date),
    buildDate: buildToday,
    recordedDate,
  });
  return latest(resolved, localeSliceDate(page, recordedDate));
}

const latest = (...dates) => dates.filter(Boolean).sort().pop() || "";

/**
 * The page's own copy in the locale files: its meta entry and its section, not the whole file,
 * so a locale edit for one page does not date every page (Jakob, 2026-11-30 SEO audit).
 */
const LOCALE_FILES = ["rebuild/locales/en.json", "rebuild/locales/sl.json"];
const SECTION_KEYS = {
  home: ["home", "alts"],
  about: ["about"],
  tours: ["tours"],
  contact: ["contact"],
  "ai-help": ["aiHelp"],
  business: ["business"],
  "business-stays": ["businessStays", "business.final"],
  "business-places": ["businessPlaces", "business.final"],
  "business-destinations": ["businessDestinations"],
  "business-faq": ["businessFaq", "business.final"],
  "business-pricing": ["businessPricing"],
  press: ["press"],
  legal: ["legal"],
};
function pageLocaleKeys(page) {
  const keys = [`meta.pages.${page.id}`];
  if (page.routeSlug) keys.push(`routes.${page.routeSlug}`, "tour");
  keys.push(...(SECTION_KEYS[page.id] || []));
  if (String(page.id).startsWith("legal-pages")) keys.push("legal");
  return keys;
}

/** A short hash of the page's locale keys in English and Slovenian; messages are { en, sl } parsed locale files. */
function localeSliceHash(page, messages) {
  const slice = ["en", "sl"].map((lang) => pageLocaleKeys(page).map((key) => getByPath(messages[lang] || {}, key) ?? null));
  return require("crypto").createHash("sha1").update(JSON.stringify(slice)).digest("hex").slice(0, 16);
}

let currentLocaleMessages = null;
function localeMessagesNow() {
  if (!currentLocaleMessages) {
    currentLocaleMessages = Object.fromEntries(
      ["en", "sl"].map((lang) => [lang, JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${lang}.json`), "utf8"))])
    );
  }
  return currentLocaleMessages;
}

const CONTENT_SLICES_FILE = path.join(ROOT, "content-slices.json");
let contentSlicesCache = null;
/** Page id → hash of its locale keys when content-dates.json was written (npm run dates:update). */
function recordedContentSlices() {
  if (contentSlicesCache) return contentSlicesCache;
  try {
    contentSlicesCache = JSON.parse(fs.readFileSync(CONTENT_SLICES_FILE, "utf8"));
  } catch {
    contentSlicesCache = {};
  }
  return contentSlicesCache;
}

/**
 * The date the page's locale copy last changed. When the copy is the one recorded with
 * content-dates.json, its date is already in the recorded date; when it changed since, the
 * locale files' last real commit (not a shallow clone's boundary), else the build day.
 */
function localeSliceDate(page, recordedDate) {
  if (localeSliceHash(page, localeMessagesNow()) === recordedContentSlices()[page.id]) return recordedDate;
  const git = gitContentInfo(LOCALE_FILES);
  const shallow = buildShallow === null ? repositoryIsShallow() : buildShallow;
  return git.date && !(shallow && git.boundary) ? git.date : buildToday;
}

/** Files a page's own content lives in (the locale files are dated per page, by localeSliceDate). */
function pageContentPaths(page) {
  if (page.routeSlug) {
    return [`content/featured-routes/featured/${page.routeSlug}`, "rebuild/scripts/routes.js"];
  }
  const rels = [`rebuild/pages/${page.file}`];
  if (page.townSlug) {
    return [`content/towns/${page.townSlug}`, "rebuild/scripts/towns.js", `rebuild/pages/${page.file}`];
  }
  if (page.townHub) {
    return ["content/towns", "rebuild/scripts/towns.js", `rebuild/pages/${page.file}`];
  }
  if (page.regionSlug) {
    return [`content/regions/${page.regionSlug}`, "content/towns", "content/signed-routes", "rebuild/scripts/regions.js", `rebuild/pages/${page.file}`];
  }
  if (page.signedRouteSlug) {
    return [`content/signed-routes/${page.signedRouteSlug}`, "rebuild/scripts/signed-routes.js", `rebuild/pages/${page.file}`];
  }
  if (page.guideKind) {
    const own = page.guideLang === "de" ? ["rebuild/locales/de.json"] : [];
    return [`rebuild/pages/${page.file}`, "content/guides", ...LOCALE_FILES, ...own];
  }
  if (page.blogKind === "post" && page.translationKey) {
    return [`content/blog/${page.translationKey}`, ...LOCALE_FILES];
  }
  if (page.generatedLegal) {
    rels.push("content/towns", "content/signed-routes", "rebuild/scripts/photo-credits.js");
  } else if (page.legalDoc) {
    rels.push(
      `rebuild/legal-src/${page.legalDoc}.en.md`,
      `rebuild/legal-src/${page.legalDoc}.sl.md`
    );
  } else if (page.id === "legal") {
    rels.push("rebuild/legal-src");
  }
  const section = {
    home: "home",
    about: "about",
    tours: "tours",
    tour: "tour",
    business: "business",
    "business-stays": "business-stays",
    "business-places": "business-places",
    contact: "contact",
    press: "press",
    blog: "journal",
  }[page.id];
  if (section) rels.push(`rebuild/sections/${section}`);
  else if (String(page.id).startsWith("legal")) rels.push("rebuild/sections/legal");
  return rels;
}

function writeSeoFiles() {
  // TODO(routes-places, 2026-11-18): one sitemap.xml for now. When a second country goes
  // public, split per country (sitemap-slovenia.xml, …) behind a sitemap index: town pages
  // know their country (townPlace in routes-places.js) and routes carry entry.country.
  // Keep every <loc> URL as it is; only the file they are listed in changes.
  const indexable = PAGES.filter((p) => p.indexable);

  const urls = [];
  for (const page of indexable) {
    for (const locale of pageLocales(page)) {
      const lastmod = pageLastmod(page, locale);
      const lastmodTag = lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : "";
      const loc = absoluteUrl(page.path, locale);
      let alternates = "";
      if (page.hreflang !== false) {
        const hrefs = pageAlternateHrefs(page);
        const langs = Object.keys(hrefs);
        const defaultHref = hrefs[DEFAULT_LOCALE] || hrefs[langs[0]];
        alternates = langs
          .map(
            (lang) =>
              `    <xhtml:link rel="alternate" hreflang="${lang}" href="${hrefs[lang]}" />`
          )
          .concat([
            `    <xhtml:link rel="alternate" hreflang="x-default" href="${defaultHref}" />`,
          ])
          .join("\n");
      }
      urls.push(`  <url>
    <loc>${loc}</loc>
${lastmodTag}${alternates}
  </url>`);
    }
  }

  for (const locale of LOCALES) {
    const feed = renderFeed(
      locale,
      SITE_ORIGIN,
      (post) => hrefForPage(`/blog/${post.slug}`, post.lang),
      { includeItems: JOURNAL_IS_PUBLIC }
    );
    const feedDir = locale === DEFAULT_LOCALE ? path.join(DIST, "blog") : path.join(DIST, locale, "blog");
    ensureDir(feedDir);
    fs.writeFileSync(path.join(feedDir, "rss.xml"), feed, "utf8");
  }

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join("\n")}
</urlset>
`;

  const disallow = ["Disallow: /styleguide", "Disallow: /sl/styleguide"];
  if (!JOURNAL_IS_PUBLIC) {
    disallow.push("Disallow: /blog", "Disallow: /sl/blog");
  }
  if (!GUIDES_ARE_PUBLIC) {
    disallow.push(...Object.values(GUIDE_BASE).map((base) => `Disallow: ${base}`));
  }
  if (!TOWNS_ARE_PUBLIC) {
    disallow.push(...Object.values(TOWN_BASE).map((base) => `Disallow: ${base}`));
  }

  // llms.txt: a plain-text map of the site for AI assistants. An emerging
  // convention with no confirmed crawler support; cheap to keep accurate
  // because it is generated from the same page list as the sitemap.
  const urlFor = (pagePath) => `${SITE_ORIGIN}${pagePath}`;
  const has = (pagePath) => indexable.some((p) => p.path === pagePath);
  const llms = [
    "# Zyflow",
    "",
    "> Zyflow is a cycling place guide and a free app for iOS and Android. It shows bike-friendly places (places to stay, coffee stops, restaurants, e-bike chargers, water points and bike repair) and cycling routes. Site languages: English and Slovenian.",
    "",
    "Place and route data is based on OpenStreetMap (© OpenStreetMap contributors) and each place's own website. Town pages state the date their data was last checked.",
  ];
  const townLines = TOWNS_ARE_PUBLIC ? townLlmsLines(SITE_ORIGIN) : [];
  if (townLines.length) {
    llms.push(
      "",
      "## Cycling by town",
      "One page per town: signed cycle routes through it, selected places to stay and eat with their distance from the nearest route, water, repair and e-bike charging, sights, and common questions.",
      `- [All towns](${urlFor(TOWN_BASE.en)})`,
      ...townLines
    );
  }
  const regionLines = TOWNS_ARE_PUBLIC ? regionLlmsLines(SITE_ORIGIN) : [];
  if (regionLines.length) {
    llms.push("", "## Cycling by region", "One page per region and riding area: signed routes on one map, towns to base yourself in, places to stay on a route and the best months to ride.", ...regionLines);
  }
  const routePages = indexable.filter((p) => p.routeSlug);
  const signedLines = TOWNS_ARE_PUBLIC ? signedRouteLlmsLines(SITE_ORIGIN) : [];
  if (has("/tours")) {
    llms.push("", "## Routes", `- [All cycling routes](${urlFor("/tours")}): described routes with distance, climb and map.`);
    const enRoutes = JSON.parse(read(path.join(LOCALES_DIR, "en.json"))).routes || {};
    for (const p of routePages) {
      const copy = enRoutes[p.routeSlug] || {};
      const name = (copy.metaTitle || p.routeSlug).replace(/ \| Zyflow$/, "");
      llms.push(`- [${name}](${urlFor(p.path)})${copy.metaDescription ? `: ${copy.metaDescription}` : ""}`);
    }
  }
  if (signedLines.length) {
    llms.push("", "## Signed cycle routes", "National, regional and local signed routes, each with its length, climb, the towns it passes and the stops along it.", ...signedLines);
  }
  llms.push("", "## About");
  for (const [pagePath, label] of [["/about", "About Zyflow"], ["/ai", "Zyflow in ChatGPT and Claude"], ["/business", "For businesses"], ["/business/stays", "For hotels, hostels and campsites"], ["/press", "Press"], ["/contact", "Contact"]]) {
    if (has(pagePath)) llms.push(`- [${label}](${urlFor(pagePath)})`);
  }
  llms.push("", "## Optional", `- [Slovenian site](${SITE_ORIGIN}/sl)`, "");
  fs.writeFileSync(path.join(DIST, "llms.txt"), llms.join("\n"), "utf8");
  console.log("built llms.txt");

  const robots = `User-agent: *
Allow: /
${disallow.join("\n")}

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;

  fs.writeFileSync(path.join(DIST, "sitemap.xml"), sitemap, "utf8");
  fs.writeFileSync(path.join(DIST, "robots.txt"), robots, "utf8");
  console.log("built sitemap.xml");
  console.log("built robots.txt");
}

function injectAnalyticsBoot(html) {
  const noscript = resolveIncludes(
    "<!-- include:components/gtm-noscript.html -->"
  );
  const boot = resolveIncludes(
    "<!-- include:components/analytics-boot.html -->"
  );

  if (!html.includes("googletagmanager.com/ns.html")) {
    html = html.replace(/<body([^>]*)>/i, `<body$1>\n${noscript}`);
  }
  if (!html.includes("cookieconsent-config.js")) {
    html = html.replace(/<\/body>/i, `${boot}\n  </body>`);
  }
  return html;
}

function injectTurnstileSiteKey() {
  const key = (process.env.TURNSTILE_SITE_KEY || "").trim();
  if (!key) return;
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(key)) {
    console.warn("TURNSTILE_SITE_KEY ignored — unexpected format");
    return;
  }
  const file = path.join(DIST, "js", "analytics-config.js");
  if (!fs.existsSync(file)) return;
  const src = read(file);
  const next = src.replace(
    /turnstileSiteKey:\s*""/,
    `turnstileSiteKey: ${JSON.stringify(key)}`
  );
  if (next === src) {
    console.warn("TURNSTILE_SITE_KEY set but analytics-config.js was not updated");
    return;
  }
  fs.writeFileSync(file, next, "utf8");
  console.log("injected TURNSTILE_SITE_KEY into analytics-config.js");
}

function injectSentryConfig() {
  const dsn = (process.env.SENTRY_DSN || "").trim();
  if (!dsn) {
    console.warn("SENTRY_DSN not set — the site reports no errors to Sentry");
    return;
  }
  if (!/^https:\/\/[a-f0-9]{32}@o\d+\.ingest\.(de\.)?sentry\.io\/\d+$/.test(dsn)) {
    console.warn("SENTRY_DSN ignored — unexpected format");
    return;
  }
  const environment = /^[a-z]{1,20}$/.test(process.env.VERCEL_ENV || "") ? process.env.VERCEL_ENV : "development";
  const release = /^[a-f0-9]{7,40}$/.test(process.env.VERCEL_GIT_COMMIT_SHA || "") ? process.env.VERCEL_GIT_COMMIT_SHA : "";
  const file = path.join(DIST, "js", "analytics-config.js");
  if (!fs.existsSync(file)) return;
  const src = read(file);
  const next = src
    .replace(/sentryDsn:\s*""/, `sentryDsn: ${JSON.stringify(dsn)}`)
    .replace(/sentryEnvironment:\s*""/, `sentryEnvironment: ${JSON.stringify(environment)}`)
    .replace(/sentryRelease:\s*""/, `sentryRelease: ${JSON.stringify(release)}`);
  if (next === src) {
    console.warn("SENTRY_DSN set but analytics-config.js was not updated");
    return;
  }
  fs.writeFileSync(file, next, "utf8");
  console.log(`injected Sentry config (${environment}) into analytics-config.js`);
}

/** The map scripts that carry a MAPTILER_KEY placeholder: tour maps, and the example map on /business/stays. */
const MAPTILER_SCRIPTS = ["tour-map.js", "business-map.js"];

function injectMapTilerKey() {
  if (!MAPTILER_KEY) {
    console.warn(
      "MAPTILER_KEY not set — tour maps use the OpenFreeMap fallback base map"
    );
    return;
  }
  for (const name of MAPTILER_SCRIPTS) {
    const file = path.join(DIST, "js", name);
    if (!fs.existsSync(file)) continue;
    const src = read(file);
    const next = src.replace(
      /const MAPTILER_KEY = "";/,
      `const MAPTILER_KEY = ${JSON.stringify(MAPTILER_KEY)};`
    );
    if (next === src) {
      console.warn(`MAPTILER_KEY set but ${name} was not updated`);
      continue;
    }
    fs.writeFileSync(file, next, "utf8");
    console.log(`injected MAPTILER_KEY into js/${name}`);
  }
}

/**
 * The web planner that "Open in Zyflow" (js/open-app.js) forwards computers to.
 * PLANNER_ORIGIN overrides https://navigate.zyflow.eu, e.g. a local planner for testing.
 */
function injectPlannerOrigin() {
  const origin = (process.env.PLANNER_ORIGIN || "").trim().replace(/\/+$/, "");
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch (_e) {
    parsed = null;
  }
  if (!parsed || !/^https?:$/.test(parsed.protocol) || parsed.origin !== origin) {
    console.warn("PLANNER_ORIGIN ignored — expected an origin like https://navigate.zyflow.eu");
    return;
  }
  const file = path.join(DIST, "js", "open-app.js");
  if (!fs.existsSync(file)) return;
  const src = read(file);
  const next = src.replace(
    /var PLANNER_ORIGIN = "https:\/\/navigate\.zyflow\.eu";/,
    `var PLANNER_ORIGIN = ${JSON.stringify(origin)};`
  );
  if (next === src) {
    console.warn("PLANNER_ORIGIN set but open-app.js was not updated");
    return;
  }
  fs.writeFileSync(file, next, "utf8");
  console.log(`injected PLANNER_ORIGIN=${origin} into js/open-app.js`);
}

function copyCookieConsentAssets() {
  const pkgDist = path.join(
    ROOT,
    "..",
    "node_modules",
    "vanilla-cookieconsent",
    "dist"
  );
  const cssSrc = path.join(pkgDist, "cookieconsent.css");
  const esmSrc = path.join(pkgDist, "cookieconsent.esm.js");
  if (!fs.existsSync(cssSrc) || !fs.existsSync(esmSrc)) {
    throw new Error(
      "vanilla-cookieconsent not found — run npm install in the repo root"
    );
  }
  fs.copyFileSync(cssSrc, path.join(DIST, "css", "cookieconsent.css"));
  fs.copyFileSync(esmSrc, path.join(DIST, "js", "cookieconsent.esm.js"));
}

function injectLegalDocument(html, page, locale) {
  if (!page.legalDoc) return html;
  const sourcePath = path.join(ROOT, "legal-src", `${page.legalDoc}.${locale}.md`);
  if (!page.generatedLegal && !fs.existsSync(sourcePath)) {
    throw new Error(`Missing legal source: legal-src/${page.legalDoc}.${locale}.md`);
  }
  const source = page.generatedLegal ? require("./photo-credits").photoCreditsMarkdown(locale) : read(sourcePath);
  const rendered = renderLegalMarkdown(source, {
    locale,
    dropUnpublishedDeletion: Boolean(page.dropUnpublishedDeletion),
  });
  const title = rendered.meta.title || "";
  const lede = rendered.meta.lede || "";
  const date = rendered.meta.date || "";

  html = html.replace(/\sdata-legal=""/g, ` data-legal="${page.legalKey || page.legalDoc}"`);
  html = html.replace(
    /<span data-legal-date><\/span>/,
    date ? `<span>${escapeHtml(date)}</span>` : ""
  );
  html = html.replace(
    /<h1 class="legal-doc__title" data-legal-title><\/h1>/,
    title ? `<h1 class="legal-doc__title">${escapeHtml(title)}</h1>` : ""
  );
  html = html.replace(
    /<p class="legal-doc__lede" data-legal-lede hidden><\/p>/,
    lede ? `<p class="legal-doc__lede">${escapeHtml(lede)}</p>` : ""
  );
  html = html.replace("<!-- LEGAL_TOC -->", rendered.toc);
  html = html.replace("<!-- LEGAL_BODY -->", rendered.html);
  return html;
}

function injectAppStoreUrl(html, locale) {
  return localizePlayLinks(html.replaceAll("{{appStoreUrl}}", appStoreUrlForLocale(locale)), locale);
}

function injectRedirectTarget(html, page, locale) {
  if (!page.redirectTo) return html;
  const dest = page.redirectTo.startsWith("/")
    ? hrefForPage(page.redirectTo, locale)
    : page.redirectTo;
  return html.replaceAll("{{redirectTo}}", dest);
}

const { createRideLinks } = require("./ride-links");
const renderRideLinks = createRideLinks({
  pages: PAGES, pageLocales, hrefForPage, posts: getCatalog().posts, escapeHtml,
});

function buildPage(page, locale, messages) {
  const sourcePath = path.join(PAGES_DIR, page.file);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Missing page file: ${page.file}`);
  }
  const pageRel = path.relative(ROOT, sourcePath);
  let html = read(sourcePath);
  applyToggleBlocks(html, "journal", JOURNAL_IS_PUBLIC, pageRel);
  applyToggleBlocks(html, "guides", GUIDES_ARE_PUBLIC, pageRel);
  if (page.routeSlug) {
    html = injectTourContent(html, page.routeSlug, locale, messages);
  }
  html = injectTown(html, page);
  html = injectSignedRoute(html, page);
  html = injectRegion(html, page);
  html = resolveIncludes(html);
  html = injectToursList(html, locale);
  html = applyPublicationFlags(html, pageRel);
  // <!-- sl-only:public --> blocks stay on Slovenian pages only (EU project notice).
  html = applyToggleBlocks(html, "sl-only", locale === "sl", pageRel);
  html = injectBlog(html, page, locale, messages);
  html = injectGuides(html, page, locale, messages);
  html = injectLegalDocument(html, page, locale);
  html = injectRedirectTarget(html, page, locale);
  html = applyI18n(html, messages);
  html = stampTourCoverAlts(html, locale, messages);
  html = rewriteAssetPaths(html);
  html = rewriteInternalLinks(html, locale);
  html = renderRideLinks(html, page, locale);
  html = injectLangSwitcher(html, page, locale);
  html = injectFooterLang(html, page, locale, messages);
  html = injectDocumentHead(html, page, locale, messages);
  html = injectAnalyticsBoot(html);
  html = injectAppStoreUrl(html, locale);

  // Ensure body knows locale for CSS/JS if needed
  if (!/\sdata-locale=/.test(html)) {
    html = html.replace(/<body([^>]*)>/i, `<body$1 data-locale="${locale}">`);
  } else {
    html = html.replace(/\sdata-locale="[^"]*"/, ` data-locale="${locale}"`);
  }

  if (page.guideKind || PARTIAL_LOCALES.includes(locale)) {
    const missing = missingI18nKeys(html, messages);
    if (missing.length) {
      throw new Error(
        `${page.path} (${locale}) uses strings missing from ${locale}.json: ${missing.join(", ")}`
      );
    }
  }

  const outDir =
    locale === DEFAULT_LOCALE || page.localePrefix === false
      ? DIST
      : path.join(DIST, locale);
  ensureDir(outDir);
  const outFile = path.join(outDir, page.out);
  ensureDir(path.dirname(outFile));
  fs.writeFileSync(outFile, html, "utf8");
  const label = path.relative(DIST, outFile);
  console.log(`built ${label}`);
}

function assertIndexablePages() {
  const hrefRe = /\shref="([^"]*)"/g;
  const problems = [];
  const commuteLive = publishedCardCategories().has("commute");

  function hrefProblems(rel, html) {
    const visible = html.replace(/<!--[\s\S]*?-->/g, "");
    const found = [];
    hrefRe.lastIndex = 0;
    let match;
    while ((match = hrefRe.exec(visible))) {
      const href = match[1];
      const pathOnly = href.split(/[?#]/)[0];
      if (
        !JOURNAL_IS_PUBLIC &&
        (/(^|\/)blog$/.test(pathOnly) || /(^|\/)blog\//.test(pathOnly))
      ) {
        found.push(`${rel} links to hidden journal ${href}`);
      }
      if (
        !GUIDES_ARE_PUBLIC &&
        Object.values(GUIDE_BASE).some(
          (base) => pathOnly === base || pathOnly.startsWith(`${base}/`)
        )
      ) {
        found.push(`${rel} links to hidden guides ${href}`);
      }
      if (/(^|\/)tour$/.test(pathOnly)) {
        found.push(`${rel} links to legacy /tour ${href}`);
      }
      if (!commuteLive && /(?:^|[?&])type=commute(?:&|$)/.test(href)) {
        found.push(`${rel} links to empty commute filter ${href}`);
      }
    }
    return found;
  }

  for (const page of PAGES) {
    if (!page.indexable) continue;
    for (const locale of pageLocales(page)) {
      const outDir =
        locale === DEFAULT_LOCALE || page.localePrefix === false
          ? DIST
          : path.join(DIST, locale);
      const file = path.join(outDir, page.out);
      problems.push(...hrefProblems(path.relative(DIST, file), read(file)));
    }
  }

  const robots = read(path.join(DIST, "robots.txt"));
  const sitemap = read(path.join(DIST, "sitemap.xml"));
  if (!JOURNAL_IS_PUBLIC) {
    if (!robots.includes("Disallow: /blog")) {
      problems.push("robots.txt does not disallow /blog while journal is hidden");
    }
    if (sitemap.includes("/blog")) {
      problems.push("sitemap.xml lists /blog while journal is hidden");
    }
  } else {
    const home = read(path.join(DIST, "index.html"));
    if (!home.includes('href="/blog"')) {
      problems.push("index.html is missing /blog links while journal is public");
    }
    if (!home.includes('data-i18n="home.features.items.2.link"')) {
      problems.push("home feature card did not restore the Read Journal link");
    }
    if (!sitemap.includes("/blog")) {
      problems.push("sitemap.xml is missing /blog while journal is public");
    }
    if (/Disallow:\s*\/blog\b/.test(robots)) {
      problems.push("robots.txt still disallows /blog while journal is public");
    }
  }
  if (!GUIDES_ARE_PUBLIC) {
    for (const base of Object.values(GUIDE_BASE)) {
      if (!robots.includes(`Disallow: ${base}\n`)) {
        problems.push(`robots.txt does not disallow ${base} while guides are hidden`);
      }
      if (sitemap.includes(`${SITE_ORIGIN}${base}`)) {
        problems.push(`sitemap.xml lists ${base} while guides are hidden`);
      }
      if (fs.existsSync(path.join(DIST, `${base.slice(1)}.html`))) {
        problems.push(`${base} was built while guides are hidden`);
      }
    }
  } else if (Object.values(GUIDE_BASE).some((base) => robots.includes(`Disallow: ${base}\n`))) {
    problems.push("robots.txt still disallows guides while they are public");
  }
  if (commuteLive) {
    const tours = read(path.join(DIST, "tours.html"));
    if (!/class="tour-card"[^>]*data-category="commute"/.test(tours) &&
        !/data-category="commute"[^>]*class="tour-card"/.test(tours)) {
      problems.push("commute is published but tours.html has no commute card");
    }
  }

  if (problems.length) {
    throw new Error(
      `Public pages still point at hidden or empty targets:\n${problems.join("\n")}`
    );
  }

  // Journal stays buildable so flipping JOURNAL_PUBLIC does not require new templates.
  const blog = path.join(DIST, "blog.html");
  if (!fs.existsSync(blog)) {
    throw new Error("Journal page was not built (expected dist/blog.html)");
  }
}

function copyBlogImages() {
  for (const source of imageSources()) {
    if (!fs.existsSync(source.dir)) continue;
    copyDir(source.dir, path.join(DIST, "assets/images/blog", source.key));
  }
  if (!GUIDES_ARE_PUBLIC) return;
  for (const source of guideImageSources()) {
    if (!fs.existsSync(source.dir)) continue;
    copyDir(source.dir, path.join(DIST, "assets/images/guides", source.key));
  }
}

async function writeBlogOgImages() {
  const jobs = ogSources();
  if (!jobs.length) return;
  const sharp = require("sharp");
  for (const source of jobs) {
    if (!source.file || !fs.existsSync(source.file)) {
      throw new Error(`Missing image for blog OG crop ${source.key}`);
    }
    const dest = path.join(DIST, "assets/images/og/blog", `${source.key}.jpg`);
    ensureDir(path.dirname(dest));
    await sharp(source.file)
      .resize(TOUR_OG_WIDTH, TOUR_OG_HEIGHT, { fit: "cover", position: "centre" })
      .jpeg({ quality: 82 })
      .toFile(dest);
  }
}

async function writeTownOgImages() {
  if (!TOWNS_ARE_PUBLIC) return;
  const sharp = require("sharp");
  for (const source of townOgSources()) {
    const file = path.join(ROOT, source.file);
    if (!fs.existsSync(file)) throw new Error(`Missing image for town OG crop ${source.slug}: ${source.file}`);
    const dest = path.join(DIST, "assets/images/og/towns", `${source.slug}.jpg`);
    ensureDir(path.dirname(dest));
    await sharp(file).resize(TOUR_OG_WIDTH, TOUR_OG_HEIGHT, { fit: "cover", position: "centre" }).jpeg({ quality: 82 }).toFile(dest);
  }
  // Region pages share their hero photo.
  for (const source of require("./regions").regionOgSources()) {
    const file = path.join(ROOT, source.file);
    if (!fs.existsSync(file)) throw new Error(`Missing image for region OG crop ${source.slug}: ${source.file}`);
    const dest = path.join(DIST, "assets/images/og/regions", `${source.slug}.jpg`);
    ensureDir(path.dirname(dest));
    await sharp(file).resize(TOUR_OG_WIDTH, TOUR_OG_HEIGHT, { fit: "cover", position: "centre" }).jpeg({ quality: 82 }).toFile(dest);
  }
  // Signed route pages share their cover (photo or map of the line).
  for (const source of signedRouteOgSources()) {
    const file = path.join(ROOT, source.file);
    if (!fs.existsSync(file)) throw new Error(`Missing cover for route OG crop ${source.slug}: ${source.file}`);
    const dest = path.join(DIST, "assets/images/og/signed-routes", `${source.slug}.jpg`);
    ensureDir(path.dirname(dest));
    await sharp(file).flatten({ background: "#f0eee6" }).resize(TOUR_OG_WIDTH, TOUR_OG_HEIGHT, { fit: "cover", position: "centre" }).jpeg({ quality: 82 }).toFile(dest);
  }
}

async function build() {
  const messagesByLocale = {};
  for (const locale of LOCALES) {
    const localePath = path.join(LOCALES_DIR, `${locale}.json`);
    if (!fs.existsSync(localePath)) {
      console.error(`Locale not found: ${localePath}`);
      process.exit(1);
    }
    messagesByLocale[locale] = JSON.parse(read(localePath));
  }

  assertLocaleParity(messagesByLocale);
  for (const locale of PARTIAL_LOCALES) {
    const localePath = path.join(LOCALES_DIR, `${locale}.json`);
    messagesByLocale[locale] = JSON.parse(read(localePath));
    assertPartialLocale(locale, messagesByLocale[locale], messagesByLocale[DEFAULT_LOCALE]);
  }
  assertGuidesBuildable({ guidesPublic: GUIDES_ARE_PUBLIC, siteIndex: SITE_INDEX });
  assertTownsBuildable({ townsPublic: TOWNS_ARE_PUBLIC, siteIndex: SITE_INDEX });
  // Slug rules for new countries: no duplicate town or route slug, per language (routes-places.js).
  assertPlaceSlugs();

  // Guides index meta is checked even while guides are hidden.
  const metaPages = GUIDES_ARE_PUBLIC ? PAGES : [...PAGES, ...GUIDE_INDEX_PAGES];
  const metaIssues = collectMetaIssues(messagesByLocale, metaPages, pageLocales);
  if (metaIssues.length) {
    for (const line of metaIssues) console.warn(`meta: ${line}`);
    throw new Error(`Meta descriptions failed checks (${metaIssues.length})`);
  }

  ensureDir(DIST);
  rimrafContents(DIST);

  copyDir(path.join(ROOT, "assets"), path.join(DIST, "assets"));
  copyBlogImages();
  copyDir(path.join(ROOT, "css"), path.join(DIST, "css"));
  copyDir(path.join(ROOT, "js"), path.join(DIST, "js"));
  // Universal / app link association files, served at /.well-known/ (headers in vercel.json).
  copyDir(path.join(ROOT, "well-known"), path.join(DIST, ".well-known"));
  // Files that must sit at the site root, e.g. search-engine verification (BingSiteAuth.xml).
  copyDir(path.join(ROOT, "root-files"), DIST);
  copyCookieConsentAssets();
  injectTurnstileSiteKey();
  injectSentryConfig();
  injectMapTilerKey();
  injectPlannerOrigin();

  for (const locale of [...LOCALES, ...PARTIAL_LOCALES]) {
    const messages = messagesByLocale[locale];
    for (const page of PAGES) {
      if (!pageLocales(page).includes(locale)) continue;
      buildPage(page, locale, messages);
    }
  }

  writeSeoFiles();
  assertIndexablePages();

  // One stylesheet instead of the @import chain (render-blocking).
  bundleCss(DIST);
  await writeBlogOgImages();
  await writeTownOgImages();
  // AVIF/WebP srcsets + simplified contour SVGs. Runs before versioning so
  // the JS/CSS ?v= pass still sees the final HTML.
  await optimizeImages(DIST);

  // Must run last: hashes the final bytes (after key injection) and rewrites
  // every /js, /css and /assets JS/CSS reference to ?v=<hash> so the immutable
  // Cache-Control in vercel.json can never pin a stale file.
  const versions = versionAssets(DIST);
  console.log(`versioned ${versions.size} JS/CSS assets`);
  assertAppStoreLinks(DIST);

  console.log(
    `\nRebuild complete → ${path.relative(process.cwd(), DIST)} (locales=${LOCALES.join(
      ","
    )}, index=${SITE_INDEX ? "on" : "off"})`
  );
}

if (require.main === module) {
  build().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  applyToggleBlocks,
  missingI18nKeys,
  stripUnpublishedCategories,
  stampCardCategories,
  collectCardCategories,
  publishedCardCategories,
  categoriesBySlug,
  repositoryIsShallow,
  resolveSitemapLastmod,
  pageContentPaths,
  pageLocaleKeys,
  localeSliceHash,
  gitContentInfo,
  nativeLastmod,
  structuredData,
  faqFromSection,
  CONTENT_DATES_FILE,
  CONTENT_SLICES_FILE,
};
