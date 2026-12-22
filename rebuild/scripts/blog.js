/**
 * Journal posts: YAML frontmatter, validation, Markdown ::: blocks, pages.
 * Drafts are checked and then left out of the build. Published posts become pages.
 * Route maps and elevation profiles are a later change; a :::route-map block fails
 * the build so a post cannot ship without it.
 */
const fs = require("fs");
const path = require("path");
const YAML = require("yaml");
const { Marked, Renderer } = require("marked");
const { routeBySlug } = require("./routes");
const { descriptionIssues, titleIssues, languageIssues } = require("./page-meta");

const REPO = path.join(__dirname, "..", "..");
const ROUTES_ROOT = path.join(REPO, "content/featured-routes/featured");

const STATUSES = new Set(["draft", "published"]);
const TYPES = ["route-guide", "spot-list", "itinerary", "practical", "story"];
const HUB_LEVELS = ["pillar", "country", "region", "area", "guide"];
const HUB_RANK = { pillar: 0, country: 1, region: 2, area: 3, guide: 4 };
// These types are about a place, so they need a region. Tips may have none.
const PLACE_TYPES = new Set(["route-guide", "spot-list", "itinerary"]);
const ACTIVITIES = ["road", "gravel", "mtb", "e-bike", "ev"];
const LICENCES = [
  "own",
  "partner-permission",
  "guest-rider",
  "cc-by-2.0",
  "cc-by-3.0",
  "cc-by-4.0",
  "cc-by-sa-2.0",
  "cc-by-sa-2.5",
  "cc-by-sa-3.0",
  "cc-by-sa-4.0",
  "cc0",
  "pd",
];
const SOURCE_KINDS = [
  "ridden",
  "own-gpx",
  "own-photos",
  "notes",
  "partner",
  "municipality",
  "app-data",
  // A person checked each place: visited or phoned, with the date in the note.
  "checked",
  // Checked against named official sources (municipality, tourist board, operator,
  // government) and Zyflow data, with the date in the note.
  "desk-checked",
];
// Kinds that make a post publishable: we saw or asked ourselves, or a person checked
// the post against named official sources (desk-checked). Never invent facts:
// anything unchecked is written "not confirmed yet".
const FIRST_HAND_SOURCES = ["ridden", "own-gpx", "own-photos", "partner", "checked", "desk-checked"];
const FIRST_HAND_ERROR = "published posts need a checked source (ridden, own-gpx, own-photos, partner, checked or desk-checked)";
// <title>, og:title and twitter:title carry seoTitle as is: components/head.html
// adds no " · Zyflow" suffix, so the whole budget is the post's own text.
const MAX_SEO_TITLE = 56; // plus " | Zyflow" = 65, like every page
const RESERVED_SLUGS = new Set(["author", "rss"]);
const KEBAB = /^[a-z0-9-]+$/;
const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.jakob_robic.zyflowmobileapp";

const LICENCE_LABEL = {
  own: "blog.licence.own",
  "partner-permission": "blog.licence.partner",
  "guest-rider": "blog.licence.guest",
  "cc-by-2.0": "blog.licence.ccBy20",
  "cc-by-3.0": "blog.licence.ccBy30",
  "cc-by-4.0": "blog.licence.ccBy",
  "cc-by-sa-2.0": "blog.licence.ccBySa20",
  "cc-by-sa-2.5": "blog.licence.ccBySa25",
  "cc-by-sa-3.0": "blog.licence.ccBySa30",
  "cc-by-sa-4.0": "blog.licence.ccBySa",
  cc0: "blog.licence.cc0",
  pd: "blog.licence.pd",
};

// Default deed for each open licence; a hero can name a ported deed in licenceUrl.
const LICENCE_URL = {
  "cc-by-2.0": "https://creativecommons.org/licenses/by/2.0/",
  "cc-by-3.0": "https://creativecommons.org/licenses/by/3.0/",
  "cc-by-4.0": "https://creativecommons.org/licenses/by/4.0/",
  "cc-by-sa-2.0": "https://creativecommons.org/licenses/by-sa/2.0/",
  "cc-by-sa-2.5": "https://creativecommons.org/licenses/by-sa/2.5/",
  "cc-by-sa-3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
  "cc-by-sa-4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
  cc0: "https://creativecommons.org/publicdomain/zero/1.0/",
};

function blogContentDir() {
  return process.env.BLOG_CONTENT || path.join(REPO, "content/blog");
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xml(value) {
  return esc(value);
}

function textAt(messages, key) {
  const value = String(key)
    .split(".")
    .reduce((obj, part) => (obj == null ? undefined : obj[part]), messages);
  return typeof value === "string" ? value : "";
}

function t(messages, key) {
  const value = textAt(messages, key);
  if (!value) throw new Error(`Missing blog string: ${key}`);
  return value;
}

function fill(messages, key, vars) {
  return t(messages, key).replace(/\{(\w+)\}/g, (_, name) =>
    vars[name] == null ? "" : String(vars[name])
  );
}

function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function todayIso(override) {
  if (override) return override;
  return new Date().toISOString().slice(0, 10);
}

function readingMinutes(body) {
  const words = String(body || "").trim();
  const count = words ? words.split(/\s+/).length : 0;
  return Math.max(1, Math.ceil(count / 200));
}

function formatDate(iso, locale) {
  const [year, month, day] = iso.split("-").map(Number);
  if (locale === "sl") return `${day}. ${month}. ${year}`;
  if (locale === "de") {
    const monate = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
    return `${day}. ${monate[month - 1]} ${year}`;
  }
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${months[month - 1]} ${year}`;
}

function listOf(taxonomy, group) {
  const value = taxonomy[group];
  return Array.isArray(value) ? value : [];
}

function labelOf(items, id, locale) {
  const found = items.find((item) => item && item.id === id);
  if (!found || !found.label) return id;
  return found.label[locale] || found.label.en || id;
}

function regionOf(taxonomy, id) {
  return listOf(taxonomy, "regions").find((region) => region && region.id === id) || null;
}

function countryOf(taxonomy, id) {
  return listOf(taxonomy, "countries").find((country) => country && country.id === id) || null;
}

/** The label for where a post is: its region, else its country, else nothing. */
function placeLabel(post, locale) {
  if (post.region) return labelOf(catalog.taxonomy.regions, post.region, locale);
  if (post.country) return labelOf(catalog.taxonomy.countries, post.country, locale);
  return "";
}

function resolveInside(dir, rel) {
  if (typeof rel !== "string" || !rel || rel.includes("..") || path.isAbsolute(rel)) return null;
  const root = path.resolve(dir);
  const abs = path.resolve(dir, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

function splitFrontmatter(raw) {
  const text = String(raw).replace(/^\uFEFF/, "");
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { error: "missing YAML frontmatter" };
  try {
    const data = YAML.parse(match[1]);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { error: "frontmatter must be a YAML object" };
    }
    return { data, body: match[2] };
  } catch (error) {
    return { error: `frontmatter YAML: ${error.message}` };
  }
}

function push(list, message) {
  if (!list.includes(message)) list.push(message);
}

function imageProblems(image, label, { dir, published }) {
  const problems = [];
  const src = image && image.src;
  if (!src) problems.push(`${label}: image src is required`);
  else if (!/^images\/[A-Za-z0-9._-]+$/.test(src)) {
    problems.push(`${label}: src must be a file under images/`);
  } else {
    const abs = resolveInside(dir, src);
    if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      problems.push(`${label}: image file does not exist (${src})`);
    }
  }
  if (!image || !String(image.alt || "").trim()) problems.push(`${label}: alt is required`);
  const credit = image ? String(image.credit || "").trim() : "";
  if (!credit) problems.push(`${label}: credit is required`);
  const licence = image && image.licence;
  if (!LICENCES.includes(licence)) {
    problems.push(`${label}: licence must be one of ${LICENCES.join(", ")}`);
  } else if (licence.startsWith("cc-") || licence === "cc0" || licence === "pd") {
    if (!String(image.sourceUrl || "").trim()) {
      problems.push(`${label}: sourceUrl is required for ${licence}`);
    }
    if (!/via Wikimedia Commons/i.test(credit)) {
      problems.push(`${label}: Wikimedia credit must include "via Wikimedia Commons"`);
    }
  } else if (licence === "partner-permission") {
    if (!String(image.permissionRef || "").trim()) {
      problems.push(`${label}: permissionRef is required for partner-permission`);
    }
    if (!/\(used with permission\)/i.test(credit)) {
      problems.push(`${label}: partner credit must include "(used with permission)"`);
    }
  } else if (licence === "guest-rider" && image.rightsConfirmed !== true) {
    problems.push(`${label}: guest-rider image needs rightsConfirmed: true`);
  }
  return problems;
}

function parseAttrs(input) {
  const attrs = {};
  const re = /([A-Za-z][\w-]*)\s*=\s*"([^"]*)"/g;
  let match;
  while ((match = re.exec(input))) attrs[match[1]] = match[2];
  return attrs;
}

function matchContainer(src) {
  if (!src.startsWith(":::")) return null;
  const newline = src.indexOf("\n");
  if (newline === -1) return null;
  const header = src.slice(3, newline);
  const nameMatch = /^([a-z0-9-]+)(.*)$/.exec(header);
  if (!nameMatch) return null;
  const rest = src.slice(newline + 1);
  const closeAt = rest.search(/\n:::[ \t]*(?:\n|$)/);
  const tight = /^:::[ \t]*(?:\n|$)/.exec(rest);
  let body = "";
  let raw;
  if (tight && (closeAt === -1 || tight.index === 0)) {
    raw = src.slice(0, newline + 1 + tight[0].length);
    body = "";
  } else if (closeAt !== -1) {
    body = rest.slice(0, closeAt);
    const close = /\n:::[ \t]*(?:\n|$)/.exec(rest.slice(closeAt));
    raw = src.slice(0, newline + 1 + closeAt + close[0].length);
  } else return null;
  const name = nameMatch[1];
  const headerRest = nameMatch[2].trim();
  return {
    raw,
    name,
    attrs: name === "tour-cards" ? {} : parseAttrs(headerRest),
    slugs: name === "tour-cards" ? headerRest.split(/\s+/).filter(Boolean) : [],
    body,
  };
}

function unclosedBlocks(markdown) {
  const problems = [];
  let open = null;
  const lines = String(markdown || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const openMatch = /^:::([a-z0-9-]+)\b/.exec(lines[i]);
    if (openMatch) {
      if (open) push(problems, `unclosed :::${open} before line ${i + 1}`);
      open = openMatch[1];
      continue;
    }
    if (/^:::[ \t]*$/.test(lines[i])) {
      if (!open) push(problems, `closing ::: without an opening block at line ${i + 1}`);
      open = null;
    }
  }
  if (open) push(problems, `unclosed :::${open}`);
  return problems;
}

function routeStatus(slug) {
  const file = path.join(ROUTES_ROOT, slug, "meta.txt");
  if (!fs.existsSync(file)) return "";
  const match = /^status:\s*(\S+)/m.exec(fs.readFileSync(file, "utf8"));
  return match ? match[1] : "";
}

function knownRoute(slug, label, problems) {
  try {
    routeBySlug(slug);
    return true;
  } catch (error) {
    push(problems, `${label}: ${error.message}`);
    return false;
  }
}

function walkTokens(tokens, visit, seen = new Set()) {
  for (const token of tokens || []) {
    if (!token || typeof token !== "object" || seen.has(token)) continue;
    seen.add(token);
    visit(token);
    for (const value of Object.values(token)) {
      if (!Array.isArray(value) || !value.length) continue;
      const objects = value.every((item) => item && typeof item === "object" && !Array.isArray(item));
      if (objects) walkTokens(value, visit, seen);
      else {
        for (const item of value) {
          if (Array.isArray(item)) walkTokens(item, visit, seen);
        }
      }
    }
  }
}

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  colon: ":",
  tab: "\t",
  newline: "\n",
  num: "#",
  semi: ";",
  nbsp: "\u00a0",
  ensp: "\u2002",
  emsp: "\u2003",
  emsp13: "\u2004",
  emsp14: "\u2005",
  numsp: "\u2007",
  puncsp: "\u2008",
  thinsp: "\u2009",
  hairsp: "\u200a",
  zwnj: "\u200c",
  zwj: "\u200d",
  lrm: "\u200e",
  rlm: "\u200f",
};

function decodeEntities(value) {
  return String(value).replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|([a-zA-Z][a-zA-Z0-9]*));?/gi,
    (all, hex, dec, name) => {
      if (hex || dec) {
        const code = Number.parseInt(hex || dec, hex ? 16 : 10);
        if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return "";
        try {
          return String.fromCodePoint(code);
        } catch {
          return "";
        }
      }
      if (!all.endsWith(";")) return all;
      if (name === "Tab") return "\t";
      if (name === "NewLine") return "\n";
      const ch = NAMED_ENTITIES[name.toLowerCase()];
      return ch == null ? all : ch;
    }
  );
}

function normalizeHref(raw) {
  let value = String(raw ?? "");
  for (let i = 0; i < 5; i++) {
    const next = decodeEntities(value);
    if (next === value) break;
    value = next;
  }
  return value.replace(/[\u0000-\u0020\u007f\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\ufeff\u3000]+/g, "");
}

function hrefProblem(raw) {
  const href = normalizeHref(raw);
  if (!href) return "empty URL is not allowed";
  if (href.startsWith("#")) return null;
  if (href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\")) return null;
  if (href.startsWith("./") || href.startsWith("../")) return null;
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(href);
  if (!match) {
    if (/^[%a-z0-9._~-][%a-z0-9._~/-]*$/i.test(href)) return null;
    return "URL is not allowed";
  }
  const scheme = `${match[1].toLowerCase()}:`;
  if (scheme === "https:" || scheme === "http:" || scheme === "mailto:" || scheme === "tel:") return null;
  return `URL scheme "${scheme}" is not allowed`;
}

function renderFacts(post, messages) {
  const facts = post.facts || {};
  const rows = [];
  const add = (key, value) => {
    if (value == null || value === "") return;
    rows.push(
      `<div class="post-facts__item"><dt>${esc(t(messages, `blog.facts.${key}`))}</dt><dd>${esc(value)}</dd></div>`
    );
  };
  add("ride", facts.exampleRide);
  const distance = post.lang === "sl" ? String(facts.distanceKm).replace(".", ",") : facts.distanceKm;
  if (facts.distanceKm != null && facts.distanceKm !== "") add("distance", `${distance} km`);
  if (facts.climbM != null && facts.climbM !== "") add("climb", `${facts.climbM} m`);
  add("difficulty", facts.difficulty);
  add("season", facts.bestSeason);
  add("eat", facts.eat);
  add("sleep", facts.sleep);
  add("charge", facts.charge);
  // A lone fact (a rules post's "Season: all year") is not worth a strip of its own.
  if (rows.length < 2) return "";
  return `<aside class="post-facts"><dl>${rows.join("")}</dl></aside>`;
}

function renderFigure({ src, alt, captionHtml, credit, licence, messages }) {
  const licenceLabel = t(messages, LICENCE_LABEL[licence] || "blog.licence.own");
  const caption = captionHtml ? `<span class="post-figure__caption">${captionHtml}</span>` : "";
  return `<figure class="post-figure">
  <img src="${esc(src)}" alt="${esc(alt)}" />
  <figcaption>${caption}<span class="post-figure__credit">${esc(credit === licenceLabel ? licenceLabel : `${credit} · ${licenceLabel}`)}</span></figcaption>
</figure>`;
}

function renderFaq(faqs, messages) {
  if (!faqs.length) return "";
  const items = faqs
    .map((faq, index) => {
      const open = index === 0;
      return `<div class="faq__item${open ? " is-open" : ""}">
  <button class="faq__q" type="button" aria-expanded="${open ? "true" : "false"}"><span>${esc(faq.q)}</span><span class="motif" aria-hidden="true"></span></button>
  <div class="faq__panel"><div class="faq__a">${faq.aHtml}</div></div>
</div>`;
    })
    .join("\n");
  const title = messages ? textAt(messages, "home.faq.title") : "";
  const heading = title ? `<h2 class="post-faq__title">${esc(title)}</h2>` : "";
  return `<section class="faq post-faq">${heading}<div class="faq__list">${items}</div></section>`;
}

function renderAppCta(messages) {
  return `<aside class="post-app">
  <p class="post-app__title">${esc(t(messages, "blog.appCta.title"))}</p>
  <div class="app-stage__ctas">
    <a class="btn btn--primary" href="{{appStoreUrl}}">${esc(t(messages, "blog.appCta.ios"))}</a>
    <a class="btn btn--secondary" href="${esc(PLAY_STORE_URL)}">${esc(t(messages, "blog.appCta.android"))}</a>
  </div>
</aside>`;
}

// The side card of the route and guide pages (.tour-aside), with the guides' copy.
function renderAppAside(messages) {
  const list = messages && messages.guides && messages.guides.cta && messages.guides.cta.items;
  const items = (Array.isArray(list) ? list : [])
    .map((item) => `<li><span class="motif" aria-hidden="true"></span><span>${esc(item)}</span></li>`)
    .join("");
  return `<aside class="tour-aside post-aside">
  <div class="tour-aside__card">
    <p class="tour-aside__title">${esc(t(messages, "guides.cta.title"))}</p>
    <ul class="tour-aside__list">${items}</ul>
    <div class="tour-aside__actions">
      <a class="btn btn--primary tour-aside__cta" href="{{appStoreUrl}}" data-app-modal-open>${esc(t(messages, "guides.cta.getApp"))}</a>
    </div>
    <p class="tour-aside__note">${esc(t(messages, "guides.cta.note"))}</p>
  </div>
</aside>`;
}

function authorVisible(author, locale) {
  const bioMarked = author.placeholder === true || (author.bio && author.bio.placeholder === true);
  const photoMarked = author.placeholder === true || (author.photo && author.photo.placeholder === true);
  const bio = !bioMarked && author.bio && author.bio[locale] ? author.bio[locale] : "";
  const photo = !photoMarked && author.photo && author.photo.src ? publicImage(AUTHOR_IMAGES, author.photo.src) : "";
  return { bio, photo };
}

function authorAvatar(photo) {
  if (photo) return `<img class="post-author__photo" src="${esc(photo)}" alt="" />`;
  return `<span class="post-author__mark" aria-hidden="true"><img class="nav__logo--light" src="./assets/design-system/logos/zyflow-mark.svg" alt="" width="48" height="48" /><img class="nav__logo--dark" src="./assets/design-system/logos/zyflow-mark-on-dark.svg" alt="" width="48" height="48" /></span>`;
}

function renderAuthorBox(author, locale, messages, href) {
  const { bio, photo } = authorVisible(author, locale);
  const role = (author.role && (author.role[locale] || author.role.en)) || "";
  const name = href
    ? `<a href="${esc(href)}">${esc(author.name)}</a>`
    : esc(author.name);
  const bioHtml = bio ? `<p class="post-author__bio">${esc(bio)}</p>` : "";
  return `<aside class="post-author">${authorAvatar(photo)}<div class="post-author__body"><p class="post-author__name">${name}</p><p class="post-author__role">${esc(role)}</p>${bioHtml}</div></aside>`;
}

// Writer photos live in _authors/images and are copied beside the post images. Post keys
// are kebab-case, so this folder name never meets one.
const AUTHOR_IMAGES = "_authors";

// Hero credit line. Open-licence photos link to their source page and licence deed.
function heroCredit(hero, licenceLabel) {
  if (hero.credit === licenceLabel) return esc(licenceLabel);
  const source = String(hero.sourceUrl || "").trim();
  const deed = String(hero.licenceUrl || "").trim() || LICENCE_URL[hero.licence] || "";
  const credit = source ? `<a href="${esc(source)}" rel="nofollow noopener">${esc(hero.credit)}</a>` : esc(hero.credit);
  const licence = deed ? `<a href="${esc(deed)}" rel="license nofollow noopener">${esc(licenceLabel)}</a>` : esc(licenceLabel);
  return `${credit} · ${licence}`;
}

// Square-cropped cards use the hero's optional square version (statement covers carry text).
function cardImage(post) {
  return publicImage(post.translationKey, (post.hero && post.hero.card) || post.hero.src);
}

// Statement covers sit on the page's own sand, so their frames get a hairline.
function coverClass(post) {
  return post.hero && post.hero.card ? " is-cover" : "";
}

function publicImage(translationKey, src) {
  return `./assets/images/blog/${translationKey}/${path.basename(src)}`;
}

function parseFaqBody(body, ctx) {
  const faqs = [];
  const chunks = String(body || "").split(/\n(?=### )/);
  for (const chunk of chunks) {
    const text = chunk.trim();
    if (!text) continue;
    if (!text.startsWith("### ")) {
      push(ctx.problems, ":::faq content must be ### questions");
      continue;
    }
    const newline = text.indexOf("\n");
    const question = (newline === -1 ? text.slice(4) : text.slice(4, newline)).trim();
    const answerMd = newline === -1 ? "" : text.slice(newline + 1).trim();
    if (!question || !answerMd) {
      push(ctx.problems, ":::faq question needs an answer");
      continue;
    }
    const answer = parseMarkdown(answerMd, ctx);
    faqs.push({
      q: question,
      aHtml: answer.html,
      aText: answerMd.replace(/[#>*_`[\]]/g, " ").replace(/\s+/g, " ").trim(),
    });
  }
  return faqs;
}

function renderContainer(block, ctx) {
  const { name } = block;
  if (name === "figure") {
    const image = {
      src: block.attrs.src || "",
      alt: block.attrs.alt || "",
      credit: block.attrs.credit || "",
      licence: block.attrs.licence || "",
      sourceUrl: block.attrs.source || "",
      permissionRef: block.attrs["permission-ref"] || "",
      rightsConfirmed: block.attrs["rights-confirmed"] === "true",
    };
    for (const problem of imageProblems(image, ":::figure", ctx)) push(ctx.problems, problem);
    const caption = block.body.trim() ? parseMarkdown(block.body.trim(), ctx).html : "";
    if (!ctx.messages) return "";
    return renderFigure({
      src: publicImage(ctx.translationKey, image.src || "image"),
      alt: image.alt,
      captionHtml: caption,
      credit: image.credit,
      licence: LICENCES.includes(image.licence) ? image.licence : "own",
      messages: ctx.messages,
    });
  }
  if (name === "facts") {
    ctx.factsMoved = true;
    return ctx.messages ? renderFacts(ctx.post, ctx.messages) : "";
  }
  if (name === "faq") {
    const faqs = parseFaqBody(block.body, ctx);
    ctx.faqs.push(...faqs);
    return ctx.messages ? renderFaq(faqs, ctx.messages) : "";
  }
  if (name === "tour-cards") {
    if (!block.slugs.length) push(ctx.problems, ":::tour-cards needs at least one route slug");
    const cards = [];
    for (const slug of block.slugs) {
      if (!knownRoute(slug, ":::tour-cards", ctx.problems)) continue;
      if (ctx.shownTours) ctx.shownTours.add(slug);
      if (ctx.renderTourCard) cards.push(ctx.renderTourCard(slug));
    }
    return cards.length ? `<div class="post-tours">${cards.join("\n")}</div>` : "";
  }
  if (name === "app-cta") {
    ctx.appInBody = true;
    // On a post the side card is the one app action; the block adds no second one.
    if (ctx.asideCta) return "";
    return ctx.messages ? renderAppCta(ctx.messages) : "";
  }
  if (name === "route-map") {
    const slug = block.attrs.tour || "";
    if (!slug) {
      push(ctx.problems, ":::route-map needs a tour");
      return "";
    }
    if (!knownRoute(slug, ":::route-map", ctx.problems)) return "";
    if (routeStatus(slug) === "raw") {
      push(ctx.problems, `:::route-map ${slug}: route file status is raw`);
      return "";
    }
    push(ctx.problems, `:::route-map ${slug}: the route map block is not built yet`);
    return "";
  }
  push(ctx.problems, `unknown block :::${name}`);
  return "";
}

function parseMarkdown(markdown, ctx) {
  const marked = new Marked();
  marked.use({
    gfm: true,
    renderer: {
      table(token) {
        const label = ctx.post?.lang === "sl" ? "Primerjava" : "Comparison";
        const table = Renderer.prototype.table.call(this, token);
        return `<div class="post-table" role="region" aria-label="${label}" tabindex="0">${table}</div>`;
      },
      html({ text }) {
        push(ctx.problems, "raw HTML is not allowed in the post body");
        return esc(text);
      },
      link(token) {
        // Links between posts are written as /blog/key:<translationKey>. They become
        // real links once the target is published in the same language, and plain
        // text until then, so a scheduled post never leaves a dead link.
        const keyLink = /^\/blog\/key:([a-z0-9-]+)$/.exec(String(token.href || ""));
        if (keyLink) {
          const inner = token.tokens ? this.parser.parseInline(token.tokens) : esc(token.text || "");
          const target = ctx.resolvePostKey ? ctx.resolvePostKey(keyLink[1]) : null;
          return target ? `<a href="./blog/${esc(target.slug)}.html">${inner}</a>` : inner;
        }
        const problem = hrefProblem(token.href);
        if (problem) {
          push(ctx.problems, problem);
          return esc(token.text || "");
        }
        const title = token.title ? ` title="${esc(token.title)}"` : "";
        const inner = token.tokens ? this.parser.parseInline(token.tokens) : esc(token.text || "");
        return `<a href="${esc(token.href)}"${title}>${inner}</a>`;
      },
      image(token) {
        push(ctx.problems, "bare images are not allowed; use a :::figure block");
        const problem = hrefProblem(token.href || "");
        if (problem) push(ctx.problems, problem);
        return "";
      },
    },
    extensions: [
      {
        name: "zyContainer",
        level: "block",
        start(src) {
          const index = src.indexOf(":::");
          return index >= 0 ? index : undefined;
        },
        tokenizer(src) {
          const block = matchContainer(src);
          if (!block) return undefined;
          return {
            type: "zyContainer",
            raw: block.raw,
            name: block.name,
            attrs: block.attrs,
            slugs: block.slugs,
            body: block.body,
          };
        },
        renderer(token) {
          return renderContainer(token, ctx);
        },
      },
    ],
  });
  const tokens = marked.lexer(String(markdown || ""));
  walkTokens(tokens, (token) => {
    if (token.type === "html") push(ctx.problems, "raw HTML is not allowed in the post body");
    if (token.type === "image") {
      push(ctx.problems, "bare images are not allowed; use a :::figure block");
    }
    if (token.type === "link" || token.type === "image" || token.href) {
      const problem = token.href ? hrefProblem(token.href) : null;
      if (problem) push(ctx.problems, problem);
    }
  });
  return { html: marked.parser(tokens) };
}

function hasTemplateToken(value) {
  let text = String(value ?? "");
  for (let i = 0; i < 5; i++) {
    const next = decodeEntities(text);
    if (next === text) break;
    text = next;
  }
  return text.includes("{{");
}

function walkText(value, visit) {
  if (typeof value === "string") visit(value);
  else if (Array.isArray(value)) for (const item of value) walkText(item, visit);
  else if (value && typeof value === "object") {
    for (const item of Object.values(value)) walkText(item, visit);
  }
}

function lintFrontMatter(data, problems) {
  walkText(data, (value) => {
    if (hasTemplateToken(value)) {
      push(problems, "template tokens {{...}} are not allowed in front matter");
    }
  });
}

function lintBody(post, problems) {
  // The app CTA helper inserts {{appStoreUrl}} into its own HTML. Post Markdown
  // and front matter must not: any {{...}} token, including {{appStoreUrl}} and
  // entity-encoded braces, is rejected so the store-link pass cannot rewrite it.
  if (hasTemplateToken(post.body)) {
    push(problems, "template tokens {{...}} are not allowed in the post body");
  }
  const ctx = {
    problems,
    dir: post.dir,
    translationKey: post.translationKey,
    post,
    faqs: [],
    messages: null,
    renderTourCard: null,
  };
  for (const problem of unclosedBlocks(post.body)) push(problems, problem);
  const parsed = parseMarkdown(post.body, ctx);
  if (hasTemplateToken(parsed.html)) {
    push(problems, "template tokens {{...}} are not allowed in the post body");
  }
}

function loadAuthors(dir, errors) {
  const authors = new Map();
  const folder = path.join(dir, "_authors");
  if (!fs.existsSync(folder)) {
    push(errors, "content/blog/_authors is missing");
    return authors;
  }
  for (const name of fs.readdirSync(folder)) {
    if (!name.endsWith(".yml") && !name.endsWith(".yaml")) continue;
    const id = name.replace(/\.ya?ml$/, "");
    let data;
    try {
      data = YAML.parse(fs.readFileSync(path.join(folder, name), "utf8"));
    } catch (error) {
      push(errors, `_authors/${name}: ${error.message}`);
      continue;
    }
    if (!data || typeof data !== "object") {
      push(errors, `_authors/${name}: must be a YAML object`);
      continue;
    }
    data.id = data.id || id;
    if (data.id !== id) push(errors, `_authors/${name}: id must match the file name`);
    const photoSrc = data.photo && data.photo.src;
    if (photoSrc) {
      if (!/^images\/[A-Za-z0-9._-]+$/.test(photoSrc)) {
        push(errors, `_authors/${name}: photo src must be a file under images/`);
      } else {
        const abs = resolveInside(folder, photoSrc);
        if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
          push(errors, `_authors/${name}: photo file does not exist (${photoSrc})`);
        }
      }
    }
    authors.set(data.id, data);
  }
  return authors;
}

function loadTaxonomy(dir, errors) {
  const file = path.join(dir, "_taxonomy.yml");
  if (!fs.existsSync(file)) {
    push(errors, "content/blog/_taxonomy.yml is missing");
    return { countries: [], regions: [], types: [], activities: [], tags: [] };
  }
  let data;
  try {
    data = YAML.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    push(errors, `_taxonomy.yml: ${error.message}`);
    return { countries: [], regions: [], types: [], activities: [], tags: [] };
  }
  const taxonomy = data && typeof data === "object" ? data : {};
  // Regions nest under countries; a top-level regions list (no country) still works.
  taxonomy.countries = listOf(taxonomy, "countries");
  taxonomy.regions = [
    ...listOf(taxonomy, "regions"),
    ...taxonomy.countries.flatMap((country) =>
      (Array.isArray(country.regions) ? country.regions : []).map((region) => ({ ...region, country: country.id }))
    ),
  ];
  taxonomy.types = listOf(taxonomy, "types");
  taxonomy.activities = listOf(taxonomy, "activities");
  taxonomy.tags = listOf(taxonomy, "tags");
  // Places share one id space, so a post's region or area can never mean two places.
  const seen = new Set();
  const places = [
    ...taxonomy.countries,
    ...taxonomy.regions,
    ...taxonomy.regions.flatMap((region) => (Array.isArray(region.areas) ? region.areas : [])),
  ];
  for (const place of places) {
    if (!place || !place.id) continue;
    if (seen.has(place.id)) push(errors, `_taxonomy.yml: place id ${place.id} is used twice`);
    seen.add(place.id);
  }
  const tagIds = new Set();
  for (const tag of taxonomy.tags) {
    if (tag && tagIds.has(tag.id)) push(errors, `_taxonomy.yml: tag ${tag.id} is used twice`);
    if (tag) tagIds.add(tag.id);
  }
  for (const type of TYPES) {
    if (!taxonomy.types.some((item) => item && item.id === type)) {
      push(errors, `_taxonomy.yml: missing type ${type}`);
    }
  }
  for (const activity of ACTIVITIES) {
    if (!taxonomy.activities.some((item) => item && item.id === activity)) {
      push(errors, `_taxonomy.yml: missing activity ${activity}`);
    }
  }
  return taxonomy;
}

function readPosts(dir, errors) {
  const posts = [];
  if (!fs.existsSync(dir)) {
    push(errors, "content/blog is missing");
    return posts;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
    for (const lang of ["en", "sl"]) {
      const file = path.join(dir, entry.name, `${lang}.md`);
      if (!fs.existsSync(file)) continue;
      const raw = fs.readFileSync(file, "utf8");
      const parsed = splitFrontmatter(raw);
      const where = `${entry.name}/${lang}.md`;
      if (parsed.error) {
        push(errors, `${where}: ${parsed.error}`);
        continue;
      }
      posts.push({
        folder: entry.name,
        lang,
        file: where,
        dir: path.join(dir, entry.name),
        raw,
        body: parsed.body,
        data: parsed.data,
      });
    }
  }
  return posts;
}

function normalizePost(entry, errors) {
  const data = entry.data;
  const where = entry.file;
  const fail = (message) => push(errors, `${where}: ${message}`);
  const post = {
    folder: entry.folder,
    lang: entry.lang,
    file: where,
    dir: entry.dir,
    raw: entry.raw,
    body: entry.body,
    status: data.status,
    translationKey: data.translationKey,
    slug: data.slug,
    title: typeof data.title === "string" ? data.title.trim() : "",
    seoTitle: typeof data.seoTitle === "string" ? data.seoTitle.trim() : "",
    description: typeof data.description === "string" ? data.description.trim() : "",
    datePublished: data.datePublished,
    dateUpdated: data.dateUpdated,
    author: data.author,
    type: data.type,
    hubLevel: data.hubLevel,
    parentHub: data.parentHub,
    country: data.country || "",
    region: data.region || "",
    area: data.area || "",
    activities: data.activities,
    tags: data.tags || [],
    hero: data.hero || {},
    relatedTours: data.relatedTours || [],
    relatedPosts: data.relatedPosts || [],
    facts: data.facts,
    sources: data.sources,
    aiAssisted: data.aiAssisted,
    howWeMade: typeof data.howWeMade === "string" ? data.howWeMade.trim() : "",
    ogImage: data.ogImage || "",
  };
  if (!STATUSES.has(post.status)) fail("status must be draft or published");
  if (typeof post.translationKey !== "string" || !KEBAB.test(post.translationKey)) {
    fail("translationKey must be kebab-case");
  } else if (post.translationKey !== entry.folder) {
    fail("translationKey must equal the folder name");
  }
  if (typeof post.slug !== "string" || !KEBAB.test(post.slug)) fail("slug must match ^[a-z0-9-]+$");
  else if (RESERVED_SLUGS.has(post.slug)) fail(`slug "${post.slug}" is reserved`);
  if (!post.title) fail("title is required");
  else for (const issue of titleIssues(entry.lang, post.title)) fail(`title ${issue}`);
  if (data.seoTitle != null && typeof data.seoTitle !== "string") fail("seoTitle must be text");
  else if (!post.seoTitle && [...String(post.title || "").normalize("NFC")].length > MAX_SEO_TITLE) fail(`title is longer than ${MAX_SEO_TITLE} characters; add a shorter seoTitle`);
  else if (post.seoTitle) {
    const length = [...post.seoTitle.normalize("NFC")].length;
    if (length > MAX_SEO_TITLE) fail(`seoTitle is longer than ${MAX_SEO_TITLE} characters (${length})`);
  }
  if (!post.description) fail("description is required");
  else for (const issue of descriptionIssues(entry.lang, post.description)) fail(`description ${issue}`);
  if (!isIsoDate(post.datePublished)) fail("datePublished must be YYYY-MM-DD");
  if (!isIsoDate(post.dateUpdated)) fail("dateUpdated must be YYYY-MM-DD");
  if (isIsoDate(post.datePublished) && isIsoDate(post.dateUpdated) && post.dateUpdated < post.datePublished) {
    fail("dateUpdated is before datePublished");
  }
  if (!TYPES.includes(post.type)) fail(`type must be one of ${TYPES.join(", ")}`);
  if (!HUB_LEVELS.includes(post.hubLevel)) fail(`hubLevel must be one of ${HUB_LEVELS.join(", ")}`);
  if (post.parentHub !== "blog" && (typeof post.parentHub !== "string" || !KEBAB.test(post.parentHub))) {
    fail("parentHub must be a translationKey or blog");
  }
  if (typeof post.author !== "string" || !post.author) fail("author is required");
  if (!Array.isArray(post.activities) || post.activities.length < 1) {
    fail("activities needs at least one value");
  } else {
    for (const activity of post.activities) {
      if (!ACTIVITIES.includes(activity)) fail(`unknown activity ${activity}`);
    }
  }
  if (!Array.isArray(post.tags)) fail("tags must be a list");
  else if (post.tags.length > 5) fail("tags cannot have more than 5 items");
  if (post.aiAssisted !== true && post.aiAssisted !== false) fail("aiAssisted must be true or false");
  if (post.aiAssisted === true && !post.howWeMade) fail("howWeMade is required when aiAssisted is true");
  if (!Array.isArray(post.relatedTours)) fail("relatedTours must be a list");
  if (!Array.isArray(post.relatedPosts)) fail("relatedPosts must be a list");
  const templateProblems = [];
  lintFrontMatter(data, templateProblems);
  for (const problem of templateProblems) fail(problem);
  post.readingMinutes = readingMinutes(post.body);
  post.heroFile = post.hero && post.hero.src ? resolveInside(post.dir, post.hero.src) : "";
  return post;
}

function validateRelations(posts, authors, taxonomy, errors, warnings, today) {
  const slugs = new Map();
  for (const post of posts) {
    const fail = (message) => push(errors, `${post.file}: ${message}`);
    const published = post.status === "published";
    const key = `${post.lang}:${post.slug}`;
    if (post.slug && slugs.has(key)) fail(`slug is already used by ${slugs.get(key)}`);
    else if (post.slug) slugs.set(key, post.file);
    // A published post dated in the future is scheduled: it is validated now and
    // built from its datePublished on (loadBlog marks it "scheduled" until then).
    const scheduled = published && isIsoDate(post.datePublished) && post.datePublished > today;
    if (isIsoDate(post.dateUpdated) && post.dateUpdated > today && !scheduled) fail("dateUpdated is in the future");
    for (const match of String(post.body || "").matchAll(/\]\(\/blog\/key:([a-z0-9-]+)\)/g)) {
      if (!posts.some((item) => item.translationKey === match[1] && item.lang === post.lang)) {
        fail(`linked post ${match[1]} does not exist in ${post.lang}`);
      }
    }
    const author = authors.get(post.author);
    if (!author) fail(`author ${post.author} does not exist`);
    else if (published) {
      const id = String(author.id || "").toLowerCase();
      const name = String(author.name || "").toLowerCase();
      if (id === "ai" || name === "ai" || /\bbot\b/.test(id) || /\bbot\b/.test(name)) {
        fail("author cannot be AI or a bot");
      }
      const bioMarked = author.placeholder === true || (author.bio && author.bio.placeholder === true);
      const photoMarked = author.placeholder === true || (author.photo && author.photo.placeholder === true);
      if (bioMarked || !(author.bio && author.bio[post.lang])) {
        push(warnings, `author ${author.id} (${post.lang}): bio is a placeholder or missing`);
      }
      if (photoMarked || !(author.photo && author.photo.src)) {
        push(warnings, `author ${author.id}: photo is a placeholder or missing`);
      }
    } else if (author) {
      const bioMarked = author.placeholder === true || (author.bio && author.bio.placeholder === true);
      const photoMarked = author.placeholder === true || (author.photo && author.photo.placeholder === true);
      if (bioMarked || photoMarked || !(author.bio && author.bio[post.lang]) || !(author.photo && author.photo.src)) {
        push(warnings, `author ${author.id}: bio or photo is a placeholder`);
      }
    }
    const region = post.region ? regionOf(taxonomy, post.region) : null;
    if (post.region && !region) fail(`region ${post.region} is not in the taxonomy`);
    if (!post.region && (PLACE_TYPES.has(post.type) || ["region", "area"].includes(post.hubLevel))) {
      fail(`region is required for ${PLACE_TYPES.has(post.type) ? post.type : `a ${post.hubLevel} hub`}`);
    }
    if (post.country && !countryOf(taxonomy, post.country)) fail(`country ${post.country} is not in the taxonomy`);
    if (region && region.country) {
      if (post.country && post.country !== region.country) {
        fail(`region ${post.region} is in ${region.country}, not ${post.country}`);
      }
      post.country = region.country;
    }
    if (post.hubLevel === "country" && !post.country) fail("country is required for a country hub");
    if (post.hubLevel === "area" && !post.area) fail("area is required for an area hub");
    if (post.area) {
      const areas = region && Array.isArray(region.areas) ? region.areas : [];
      if (!areas.some((area) => area && area.id === post.area)) {
        fail(`area ${post.area} is not in region ${post.region}`);
      }
    }
    for (const tag of post.tags || []) {
      if (!listOf(taxonomy, "tags").some((item) => item && item.id === tag)) {
        fail(`unknown tag ${tag}`);
      }
    }
    if (post.parentHub !== "blog") {
      const parent = posts.find((item) => item.translationKey === post.parentHub && item.lang === post.lang);
      if (!parent) fail(`parentHub ${post.parentHub} does not exist in ${post.lang}`);
      else {
        if (published && parent.status !== "published") {
          fail(`parentHub ${post.parentHub} is not published in ${post.lang}`);
        }
        if (HUB_RANK[parent.hubLevel] >= HUB_RANK[post.hubLevel]) {
          fail("parentHub must sit higher in the chain pillar > country > region > area > guide");
        }
      }
    }
    const seen = new Set();
    let cursor = post.translationKey;
    while (cursor && cursor !== "blog") {
      if (seen.has(cursor)) {
        fail("parentHub cycle");
        break;
      }
      seen.add(cursor);
      const node = posts.find((item) => item.translationKey === cursor && item.lang === post.lang);
      if (!node) break;
      cursor = node.parentHub;
    }
    for (const slug of post.relatedTours) {
      try {
        routeBySlug(slug);
      } catch (error) {
        fail(error.message);
      }
    }
    for (const key of post.relatedPosts) {
      if (!posts.some((item) => item.translationKey === key && item.lang === post.lang)) {
        fail(`related post ${key} does not exist in ${post.lang}`);
      }
    }
    for (const problem of imageProblems(
      {
        src: post.hero.src,
        alt: post.hero.alt,
        credit: post.hero.credit,
        licence: post.hero.licence,
        sourceUrl: post.hero.sourceUrl,
        permissionRef: post.hero.permissionRef,
        rightsConfirmed: post.hero.rightsConfirmed,
      },
      "hero",
      { dir: post.dir }
    )) {
      fail(problem);
    }
    if (post.hero && post.hero.card !== undefined) {
      const card = String(post.hero.card || "");
      const abs = /^images\/[A-Za-z0-9._-]+$/.test(card) ? resolveInside(post.dir, card) : "";
      if (!abs || !fs.existsSync(abs)) fail(`hero: card must be a file under images/ (${card})`);
    }
    if (post.ogImage) {
      const abs = resolveInside(post.dir, post.ogImage);
      if (!abs || !fs.existsSync(abs)) fail("ogImage file does not exist");
    }
    if (published) {
      const facts = post.facts;
      if (!facts || typeof facts !== "object" || Array.isArray(facts)) fail("facts is required");
      else if (post.type === "route-guide" || post.type === "itinerary") {
        // Climb, difficulty and season are shown when known; only the distance is required.
        for (const field of ["distanceKm"]) {
          if (facts[field] == null || facts[field] === "") fail(`facts.${field} is required`);
        }
      } else if (!facts.bestSeason && !facts.charge) {
        fail("facts needs bestSeason or charge");
      }
      if (!Array.isArray(post.sources) || post.sources.length < 1) fail("sources needs at least one entry");
      else {
        for (const source of post.sources) {
          if (!source || !SOURCE_KINDS.includes(source.kind)) {
            fail(`source kind must be one of ${SOURCE_KINDS.join(", ")}`);
          } else if (!String(source.note || "").trim()) fail("source note is required");
        }
        if (!post.sources.some((source) => source && FIRST_HAND_SOURCES.includes(source.kind))) {
          fail(FIRST_HAND_ERROR);
        }
      }
    }
    const bodyProblems = [];
    lintBody(post, bodyProblems);
    for (const problem of bodyProblems) fail(problem);
  }

  const keys = new Map();
  for (const post of posts) {
    const pair = keys.get(post.translationKey) || {};
    pair[post.lang] = post;
    keys.set(post.translationKey, pair);
  }
  for (const [key, pair] of keys) {
    if (!pair.en || !pair.sl) continue;
    if (pair.en.slug === pair.sl.slug) {
      push(errors, `${key}: Slovenian slug must differ from the English slug`);
    }
    if (pair.en.raw === pair.sl.raw) push(errors, `${key}: sl.md is identical to en.md`);
    const norm = (body) => body.replace(/\s+/g, " ").trim();
    if (norm(pair.en.body) === norm(pair.sl.body)) {
      push(errors, `${key}: Slovenian body matches the English body`);
    }
    if (pair.en.title === pair.sl.title) push(errors, `${key}: Slovenian title matches the English title`);
    if (pair.en.description === pair.sl.description) {
      push(errors, `${key}: Slovenian description matches the English description`);
    }
    const paragraphs = pair.sl.body
      .split(/\n\s*\n/)
      .map((part) => part.replace(/^#+\s+/gm, "").trim())
      .filter(Boolean)
      .slice(0, 3);
    const issues = languageIssues("sl", paragraphs.join("\n"));
    if (issues.length) push(warnings, `${key}: Slovenian body ${issues.join("; ")}`);
  }
}

function chainOf(post, posts) {
  const chain = [];
  const seen = new Set();
  let parentKey = post.parentHub;
  while (parentKey && parentKey !== "blog" && !seen.has(parentKey)) {
    seen.add(parentKey);
    const parent = posts.find(
      (item) =>
        item.translationKey === parentKey &&
        item.lang === post.lang &&
        item.status === "published"
    );
    if (!parent) break;
    chain.push(parent);
    parentKey = parent.parentHub;
  }
  chain.reverse();
  return chain;
}

function publishedIn(posts, lang) {
  return posts.filter((post) => post.lang === lang && post.status === "published");
}

function relatedFor(post, posts) {
  const same = publishedIn(posts, post.lang).filter((item) => item.translationKey !== post.translationKey);
  if (Array.isArray(post.relatedPosts) && post.relatedPosts.length) {
    return post.relatedPosts
      .map((key) => same.find((item) => item.translationKey === key))
      .filter(Boolean);
  }
  const ranked = same
    .map((item) => {
      let score = 0;
      if (item.parentHub && item.parentHub === post.parentHub) score += 100;
      if (item.region && item.region === post.region) score += 10;
      if (item.country && item.country === post.country) score += 3;
      const shared = (item.activities || []).filter((activity) =>
        (post.activities || []).includes(activity)
      ).length;
      const sharedTags = (item.tags || []).filter((tag) => (post.tags || []).includes(tag)).length;
      score += shared + sharedTags * 2;
      return { item, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.item.datePublished !== b.item.datePublished) {
        return a.item.datePublished < b.item.datePublished ? 1 : -1;
      }
      return a.item.translationKey < b.item.translationKey ? -1 : 1;
    });
  return ranked.slice(0, 3).map((entry) => entry.item);
}

function childrenOf(post, posts) {
  return publishedIn(posts, post.lang)
    .filter((item) => item.parentHub === post.translationKey)
    .sort((a, b) => (a.datePublished < b.datePublished ? 1 : -1));
}

function buildPages(posts) {
  const pages = [];
  const published = posts.filter((post) => post.status === "published");
  const byKey = new Map();
  for (const post of published) {
    if (!byKey.has(post.translationKey)) byKey.set(post.translationKey, {});
    byKey.get(post.translationKey)[post.lang] = post;
  }
  for (const post of published) {
    const pair = byKey.get(post.translationKey);
    const paired = Boolean(pair.en && pair.sl);
    const page = {
      id: `blog-post-${post.translationKey}-${post.lang}`,
      file: "blog-post.html",
      out: `blog/${post.slug}.html`,
      path: `/blog/${post.slug}`,
      locales: [post.lang],
      blogKind: "post",
      translationKey: post.translationKey,
      postLang: post.lang,
      dateUpdated: post.dateUpdated,
      seo: {
        title: `${post.seoTitle || post.title} | Zyflow`,
        description: post.description,
        ogImage: `/assets/images/og/blog/${post.translationKey}.jpg`,
        ogType: "article",
        published: post.datePublished,
        modified: post.dateUpdated,
      },
    };
    if (paired) {
      page.langSwitch = {
        en: `/blog/${pair.en.slug}`,
        sl: `/sl/blog/${pair.sl.slug}`,
      };
    } else {
      page.hreflang = false;
    }
    pages.push(page);
  }
  const authorLangs = new Map();
  for (const post of published) {
    if (!authorLangs.has(post.author)) authorLangs.set(post.author, new Set());
    authorLangs.get(post.author).add(post.lang);
  }
  for (const [authorId, langs] of authorLangs) {
    const list = [...langs];
    const page = {
      id: `blog-author-${authorId}`,
      file: "blog-author.html",
      out: `blog/author/${authorId}.html`,
      path: `/blog/author/${authorId}`,
      locales: list.includes("en") && list.includes("sl") ? ["en", "sl"] : list,
      blogKind: "author",
      authorId,
    };
    if (page.locales.length < 2) page.hreflang = false;
    pages.push(page);
  }
  return pages;
}

function loadBlog(dir = blogContentDir(), options = {}) {
  const errors = [];
  const warnings = [];
  const today = todayIso(options.today);
  const authors = loadAuthors(dir, errors);
  const taxonomy = loadTaxonomy(dir, errors);
  const entries = readPosts(dir, errors);
  const posts = entries.map((entry) => normalizePost(entry, errors));
  validateRelations(posts, authors, taxonomy, errors, warnings, today);
  for (const post of posts) {
    if (post.status === "published" && isIsoDate(post.datePublished) && post.datePublished > today) {
      post.status = "scheduled";
    }
  }
  const pages = errors.length ? [] : buildPages(posts);
  return { dir, posts, authors, taxonomy, errors, warnings, pages, today };
}

function validateBlog(dir, options = {}) {
  const catalog = loadBlog(dir, options);
  if (catalog.errors.length) {
    throw new Error(
      `Blog validation failed (${catalog.errors.length}):\n- ${catalog.errors.join("\n- ")}`
    );
  }
  return catalog;
}

const faqStore = new Map();

function rememberFaqs(post, faqs) {
  faqStore.set(`${post.lang}:${post.translationKey}`, faqs || []);
}

function faqsFor(post) {
  return faqStore.get(`${post.lang}:${post.translationKey}`) || [];
}

let catalog = loadBlog();
if (catalog.errors.length) {
  throw new Error(
    `Blog validation failed (${catalog.errors.length}):\n- ${catalog.errors.join("\n- ")}`
  );
}
for (const warning of catalog.warnings) console.warn(`blog: ${warning}`);

function getCatalog() {
  return catalog;
}

function reloadBlog() {
  catalog = loadBlog();
  if (catalog.errors.length) {
    throw new Error(
      `Blog validation failed (${catalog.errors.length}):\n- ${catalog.errors.join("\n- ")}`
    );
  }
  return catalog;
}

function postFor(page, locale) {
  const lang = page.postLang || locale;
  return catalog.posts.find(
    (post) => post.translationKey === page.translationKey && post.lang === lang && post.status === "published"
  );
}

function postsFor(locale, authorId) {
  return publishedIn(catalog.posts, locale)
    .filter((post) => !authorId || post.author === authorId)
    .sort((a, b) => (a.datePublished < b.datePublished ? 1 : a.datePublished > b.datePublished ? -1 : 0));
}

function cardData(post) {
  return `data-blog-card data-country="${esc(post.country)}" data-region="${esc(post.region)}" data-type="${esc(post.type)}" data-activities="${esc((post.activities || []).join(" "))}" data-tags="${esc((post.tags || []).join(" "))}"`;
}

// wide: the related-stories card, whose 16:10 picture takes the wide hero, not the square card.
function storyCard(post, messages, { wide = false } = {}) {
  const typeLabel = labelOf(catalog.taxonomy.types, post.type, post.lang);
  const where = placeLabel(post, post.lang);
  return `<article class="blog-story" ${cardData(post)}>
  <a class="blog-story__media${coverClass(post)}" href="./blog/${esc(post.slug)}.html"><img src="${esc(wide ? publicImage(post.translationKey, post.hero.src) : cardImage(post))}" alt="${esc(post.hero.alt)}" /></a>
  <div class="blog-story__body">
    <p class="blog-story__tag"><span class="motif" aria-hidden="true"></span><span>${esc(typeLabel)}</span></p>
    <h3 class="blog-story__title"><a href="./blog/${esc(post.slug)}.html">${esc(post.title)}</a></h3>
    <p class="blog-story__excerpt">${esc(post.description)}</p>
    <p class="blog-story__meta"><time datetime="${esc(post.datePublished)}">${esc(formatDate(post.datePublished, post.lang))}</time> · ${esc(fill(messages, "blog.readingTime", { n: post.readingMinutes }))}${where ? ` · ${esc(where)}` : ""}</p>
    <a class="link link--arrow link--small" href="./blog/${esc(post.slug)}.html">${esc(t(messages, "blog.readStory"))}</a>
  </div>
</article>`;
}

// The hub's card: the route card's look (recessed sand, 12px corners, picture on top), the whole
// card one link. It carries a type label, the title and one meta line, nothing else.
function hubCard(post, messages) {
  const typeLabel = labelOf(catalog.taxonomy.types, post.type, post.lang);
  const where = placeLabel(post, post.lang);
  const minutes = fill(messages, "blog.readingTime", { n: post.readingMinutes });
  return `<article class="blog-card" ${cardData(post)}>
  <a class="blog-card__link" href="./blog/${esc(post.slug)}.html">
    <div class="blog-card__media${coverClass(post)}"><img src="${esc(cardImage(post))}" alt="${esc(post.hero.alt)}" sizes="(max-width: 720px) 240px, 800px" loading="lazy" decoding="async" /></div>
    <div class="blog-card__body">
      <p class="blog-card__tag">${esc(typeLabel)}</p>
      <h3 class="blog-card__title">${esc(post.title)}</h3>
      <p class="blog-card__meta">${where ? `${esc(where)} · ` : ""}${esc(minutes)}</p>
    </div>
  </a>
</article>`;
}

// The topics a rider looks for; the posts keep all their tags, the filter offers these.
const TOPIC_FILTERS = ["cafes", "stays", "charging", "water", "repairs", "climbs", "family", "safety"];

const FILTER_ICON =
  '<svg class="fpop__icon" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="7" r="2.2" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="17" r="2.2" stroke="currentColor" stroke-width="2"/></svg>';

function renderFilterBar(messages, posts) {
  // Offer only values some post uses, so no button leads to an empty list.
  const used = (items, values) => items.filter((item) => item && values.has(item.id));
  const all = (pick) => new Set(posts.flatMap(pick));
  const countries = used(catalog.taxonomy.countries, all((post) => [post.country]));
  const regions = used(catalog.taxonomy.regions, all((post) => [post.region]));
  const tagsUsed = all((post) => post.tags || []);
  const topics = TOPIC_FILTERS.map((id) => catalog.taxonomy.tags.find((tag) => tag && tag.id === id)).filter(
    (tag) => tag && tagsUsed.has(tag.id)
  );
  // A group with one value filters nothing, so it waits until there is a second.
  const groups = [
    ["type", used(catalog.taxonomy.types, all((post) => [post.type])), "blog.filters.type"],
    countries.length > 1 ? ["country", countries, "blog.filters.country"] : null,
    regions.length > 1 ? ["region", regions, "blog.filters.region"] : null,
    ["act", used(catalog.taxonomy.activities, all((post) => post.activities || [])), "blog.filters.activity"],
    ["topic", topics, "blog.filters.topic"],
  ].filter((group) => group && group[1].length);
  const lang = messages.meta && messages.meta.locale === "sl" ? "sl" : "en";
  const chips = ([name, items]) =>
    [
      `<button type="button" class="blog-filters__btn is-active" data-blog-filter="${name}" data-value="all" aria-pressed="true">${esc(t(messages, "blog.filters.all"))}</button>`,
      ...items.map(
        (item) =>
          `<button type="button" class="blog-filters__btn" data-blog-filter="${name}" data-value="${esc(item.id)}" aria-pressed="false">${esc(labelOf(items, item.id, lang))}</button>`
      ),
    ].join("");
  // One row of chips stays in view (the kind of story); the other groups sit in the Filters popup.
  const lead = groups.find((group) => group[0] === "type") || groups[0];
  const rest = groups.filter((group) => group !== lead);
  const leadHtml = `<div class="blog-filters__links" role="group" aria-label="${esc(t(messages, lead[2]))}">${chips(lead)}</div>`;
  const show = (form) => esc(t(messages, `blog.filters.show.${form}`));
  const total = posts.length;
  const restHtml = rest.length
    ? `<div class="fpop" data-fpop data-show-one="${show("one")}" data-show-two="${show("two")}" data-show-few="${show("few")}" data-show-other="${show("other")}">
      <button type="button" class="fpop__btn" data-fpop-open aria-haspopup="dialog" aria-expanded="false" aria-controls="blog-filters-pop">${FILTER_ICON}<span>${esc(t(messages, "blog.filters.button"))}</span><span class="fpop__count" data-fpop-count hidden></span></button>
      <div class="fpop__scrim" data-fpop-scrim hidden></div>
      <div class="fpop__panel" id="blog-filters-pop" role="dialog" aria-labelledby="blog-filters-pop-title" data-fpop-panel hidden>
        <div class="fpop__head"><p class="fpop__title" id="blog-filters-pop-title">${esc(t(messages, "blog.filters.button"))}</p><button type="button" class="fpop__clear" data-fpop-clear>${esc(t(messages, "blog.filters.clear"))}</button></div>
        <div class="fpop__body"><div class="fpop__group fpop__group--lead" role="group" aria-label="${esc(t(messages, lead[2]))}"><p class="blog-filters__label">${esc(t(messages, lead[2]))}</p><div class="blog-filters__links">${chips(lead)}</div></div>${rest
          .map(
            (group) =>
              `<div class="fpop__group" role="group" aria-label="${esc(t(messages, group[2]))}"><p class="blog-filters__label">${esc(t(messages, group[2]))}</p><div class="blog-filters__links">${chips(group)}</div></div>`
          )
          .join("")}</div>
        <div class="fpop__foot"><button type="button" class="fpop__clear" data-fpop-clear>${esc(t(messages, "blog.filters.clear"))}</button><button type="button" class="fpop__show" data-fpop-show>${show("other").replace("{n}", String(total))}</button></div>
      </div>
    </div>`
    : "";
  return `<div class="blog-filters" data-blog-filters>${leadHtml}${restHtml}</div>`;
}

function filterLocale(messages) {
  return messages && messages.meta && messages.meta.locale === "sl" ? "sl" : "en";
}

function renderBlogHub(locale, messages, options = {}) {
  const posts = options.journalPublic ? postsFor(locale) : [];
  const featurePool = posts.filter((post) => ["pillar", "country", "region"].includes(post.hubLevel));
  // Until a hub post is published, the newest story takes the feature slot.
  const feature = featurePool[0] || posts[0] || null;
  const cards = posts.filter((post) => !feature || post.translationKey !== feature.translationKey);
  const featureHtml = feature
    ? `<article class="blog-feature" ${cardData(feature)}>
        <a class="blog-feature__media${coverClass(feature)}" href="./blog/${esc(feature.slug)}.html"><img src="${esc(cardImage(feature))}" alt="${esc(feature.hero.alt)}" /></a>
        <div class="blog-feature__body">
          <p class="blog-feature__tag"><span class="motif" aria-hidden="true"></span><span>${esc(labelOf(catalog.taxonomy.types, feature.type, locale))}</span></p>
          <h2 class="blog-feature__title"><a href="./blog/${esc(feature.slug)}.html">${esc(feature.title)}</a></h2>
          <p class="blog-feature__excerpt">${esc(feature.description)}</p>
          <a class="link link--arrow" href="./blog/${esc(feature.slug)}.html">${esc(t(messages, "blog.readStory"))}</a>
        </div>
      </article>`
    : "";
  // Hidden until the script has put the later stories away; without it every story stays in view.
  const more = cards.length
    ? `<p class="blog-more"><button type="button" class="btn btn--secondary" data-blog-more hidden>${esc(t(messages, "blog.showMore"))}</button></p>`
    : "";
  const empty = posts.length
    ? `<p class="blog-empty" data-blog-empty hidden>${esc(t(messages, "blog.empty"))}</p>`
    : `<p class="blog-empty">${esc(t(messages, "blog.comingSoon"))}${
        locale === "sl"
          ? ` <a class="link link--arrow" href="/blog">${esc(t(messages, "blog.comingSoonLink"))}</a>`
          : ""
      }</p>`;
  const rss =
    options.journalPublic && posts.length
      ? `<a class="link" href="${locale === "sl" ? "/sl/blog/rss.xml" : "/blog/rss.xml"}">${esc(t(messages, "blog.rss"))}</a>`
      : "";
  return `<section class="blog-hero section" data-section="blog.hero">
  <div class="blog-hero__glow" aria-hidden="true"><img src="./assets/images/home/map-contours-featured.svg" alt="" /></div>
  <div class="container">
    <div class="blog-hero__top">
      <div class="blog-hero__intro">
        <h1 class="blog-hero__title">${t(messages, "blog.hero.titleHtml")}</h1>
        <p class="blog-hero__lede">${esc(t(messages, "blog.hero.lede"))}</p>
      </div>
      ${featureHtml}
    </div>
    ${posts.length ? renderFilterBar({ ...messages, meta: { ...(messages.meta || {}), locale } }, posts) : ""}
    <div class="blog-cards" data-blog-grid>
      ${cards.map((post) => hubCard(post, messages)).join("\n")}
    </div>
    ${empty}
    ${more}
    <div class="blog-hub__foot">${rss}</div>
  </div>
</section>`;
}

function renderCrumbs(post, messages) {
  const home = textAt(messages, "chrome.nav.links.home") || "Home";
  const journal = textAt(messages, "chrome.nav.links.journal") || t(messages, "blog.journalName");
  const chain = chainOf(post, catalog.posts);
  const mark = `<span class="motif" aria-hidden="true"></span>`;
  const items = [
    `<li class="crumbs__item"><a href="./index.html">${esc(home)}</a></li>`,
    `<li class="crumbs__item">${mark}<a href="./blog.html">${esc(journal)}</a></li>`,
    ...chain.map(
      (item) => `<li class="crumbs__item">${mark}<a href="./blog/${esc(item.slug)}.html">${esc(item.title)}</a></li>`
    ),
    `<li class="crumbs__item">${mark}<span aria-current="page">${esc(post.title)}</span></li>`,
  ];
  return `<nav class="crumbs crumbs--hero post-crumbs" aria-label="Breadcrumb"><ol class="crumbs__list">${items.join("")}</ol></nav>`;
}

// A full-width band of story cards under a post: the network between stories.
function renderPostList(posts, messages, title, more) {
  if (!posts.length) return "";
  const link = more ? `<a class="link link--arrow" href="${esc(more.href)}">${esc(more.label)}</a>` : "";
  return `<section class="tour-more section post-more">
  <div class="container">
    <div class="tour-more__head"><h2 class="tour-more__title">${esc(title)}</h2>${link}</div>
    <div class="blog-grid">${posts.map((post) => storyCard(post, messages, { wide: true })).join("\n")}</div>
  </div>
</section>`;
}

function renderBlogPost(page, locale, messages, options = {}) {
  const post = postFor(page, locale);
  if (!post) throw new Error(`Missing published post for ${page.id}`);
  const ctx = {
    problems: [],
    dir: post.dir,
    translationKey: post.translationKey,
    post,
    faqs: [],
    messages,
    renderTourCard: options.renderTourCard,
    factsMoved: false,
    asideCta: true,
    shownTours: new Set(),
    resolvePostKey: (key) =>
      catalog.posts.find((item) => item.translationKey === key && item.lang === post.lang && item.status === "published") ||
      null,
  };
  const parsed = parseMarkdown(post.body, ctx);
  if (ctx.problems.length) {
    throw new Error(`${post.file}:\n- ${ctx.problems.join("\n- ")}`);
  }
  rememberFaqs(post, ctx.faqs);
  const author = catalog.authors.get(post.author);
  const typeLabel = labelOf(catalog.taxonomy.types, post.type, locale);
  const where = placeLabel(post, locale);
  const updated =
    post.dateUpdated > post.datePublished
      ? `<span>${esc(t(messages, "blog.updated"))} <time datetime="${esc(post.dateUpdated)}">${esc(formatDate(post.dateUpdated, locale))}</time></span>`
      : "";
  const facts = ctx.factsMoved ? "" : renderFacts(post, messages);
  // A route already shown as a card in the text is not repeated under the story.
  const tours = (post.relatedTours || [])
    .filter((slug) => !ctx.shownTours.has(slug))
    .map((slug) => (options.renderTourCard ? options.renderTourCard(slug) : ""))
    .filter(Boolean);
  const tourBlock = tours.length
    ? `<section class="tour-more section post-more">
  <div class="container">
    <div class="tour-more__head"><h2 class="tour-more__title">${esc(t(messages, "blog.relatedTours"))}</h2><a class="link link--arrow" href="./tours.html">${esc(t(messages, "tour.more.allLink"))}</a></div>
    <div class="adventures__grid">${tours.join("\n")}</div>
  </div>
</section>`
    : "";
  const parent = chainOf(post, catalog.posts).slice(-1)[0];
  const upName = parent ? parent.title : textAt(messages, "chrome.nav.links.journal") || "Journal";
  const upHref = parent ? `./blog/${parent.slug}.html` : "./blog.html";
  const up = { href: upHref, label: fill(messages, "blog.moreIn", { name: upName }) };
  const heroLicence = t(messages, LICENCE_LABEL[post.hero.licence] || "blog.licence.own");
  const related = relatedFor(post, catalog.posts);
  const children = childrenOf(post, catalog.posts);
  const eyebrow = [typeLabel, where].filter(Boolean).map(esc).join(" · ");
  const byline = author
    ? `<a class="post-byline__author" href="./blog/author/${esc(author.id)}.html">${esc(author.name)}</a>`
    : "";
  return `<article class="post">
  <section class="tour-hero section post-top">
    <div class="container">
      ${renderCrumbs(post, messages)}
      <div class="tour-hero__panel">
        <header class="tour-hero__copy">
          <div>
            <p class="tour-hero__eyebrow">${eyebrow}</p>
            <h1 class="tour-hero__title">${esc(post.title)}</h1>
            <p class="tour-hero__lede">${esc(post.description)}</p>
          </div>
          <p class="article__meta post-byline">
            ${byline}
            <time datetime="${esc(post.datePublished)}">${esc(formatDate(post.datePublished, locale))}</time>
            ${updated}
            <span>${esc(fill(messages, "blog.readingTime", { n: post.readingMinutes }))}</span>
          </p>
        </header>
        <figure class="post-hero${/(^|\/)cover-[a-z]{2}\.jpg$/.test(post.hero.src) ? " post-hero--cover" : ""}">
          <div class="tour-hero__media"><img src="${esc(publicImage(post.translationKey, post.hero.src))}" alt="${esc(post.hero.alt)}" /></div>
          <figcaption class="post-figure__credit">${heroCredit(post.hero, heroLicence)}</figcaption>
        </figure>
      </div>
      ${facts}
    </div>
  </section>
  <section class="tour-body post-body">
    <div class="container tour-body__layout">
      <div class="post-main">
        <div class="article__body">${parsed.html}</div>
        <!-- RIDE_LINKS -->
        <div class="post-end">${author ? renderAuthorBox(author, locale, messages, `./blog/author/${author.id}.html`) : ""}</div>
      </div>
      ${renderAppAside(messages)}
    </div>
  </section>
  ${renderPostList(children, messages, t(messages, "blog.inThisGuide"))}
  ${renderPostList(related, messages, t(messages, "blog.relatedPosts"), up)}
  ${tourBlock}
</article>`;
}

function renderAuthorPage(page, locale, messages) {
  const author = catalog.authors.get(page.authorId);
  if (!author) throw new Error(`Missing author ${page.authorId}`);
  const posts = postsFor(locale, page.authorId);
  const { bio, photo } = authorVisible(author, locale);
  const role = (author.role && (author.role[locale] || author.role.en)) || "";
  const bioHtml = bio ? `<p class="tour-hero__lede">${esc(bio)}</p>` : "";
  const home = textAt(messages, "chrome.nav.links.home") || "Home";
  const journal = textAt(messages, "chrome.nav.links.journal") || t(messages, "blog.journalName");
  const mark = `<span class="motif" aria-hidden="true"></span>`;
  return `<article class="post post--author">
  <section class="tour-hero section post-top">
    <div class="container">
      <nav class="crumbs crumbs--hero post-crumbs" aria-label="Breadcrumb"><ol class="crumbs__list"><li class="crumbs__item"><a href="./index.html">${esc(home)}</a></li><li class="crumbs__item">${mark}<a href="./blog.html">${esc(journal)}</a></li><li class="crumbs__item">${mark}<span aria-current="page">${esc(author.name)}</span></li></ol></nav>
      <header class="post-author post-author--page">${authorAvatar(photo)}<div class="post-author__body"><p class="tour-hero__eyebrow">${esc(role)}</p><h1 class="tour-hero__title">${esc(author.name)}</h1>${bioHtml}</div></header>
    </div>
  </section>
  ${renderPostList(posts, messages, t(messages, "blog.authorStories"))}
</article>`;
}

function renderHomeJournal(locale, messages) {
  const posts = postsFor(locale).slice(0, 2);
  if (!posts.length) return "";
  const cards = posts
    .map((post, index) => {
      const divider = index ? `<div class="journal__divider" aria-hidden="true"></div>` : "";
      const typeLabel = labelOf(catalog.taxonomy.types, post.type, locale);
      return `${divider}<article class="journal__story">
        <img class="${coverClass(post).trim()}" src="${esc(cardImage(post))}" alt="${esc(post.hero.alt)}" />
        <div class="journal__story-body">
          <div class="journal__tag"><span class="motif" aria-hidden="true"></span><span>${esc(typeLabel)}</span></div>
          <h3><a href="./blog/${esc(post.slug)}.html">${esc(post.title)}</a></h3>
          <p>${esc(post.description)}</p>
          <a class="link link--arrow link--small" href="./blog/${esc(post.slug)}.html">${esc(t(messages, "blog.readStory"))}</a>
        </div>
      </article>`;
    })
    .join("\n");
  return `<section class="journal section" data-section="home.journal">
  <div class="container">
    <div class="journal__inner">
      <div class="journal__cta-col">
        <h2>${t(messages, "home.journal.titleHtml")}</h2>
        <a class="btn btn--primary" href="./blog.html">${esc(t(messages, "home.journal.cta"))}</a>
      </div>
      <div class="journal__list">${cards}</div>
    </div>
  </div>
</section>`;
}

function renderStyleguide(messages, options = {}) {
  const sample = {
    lang: "en",
    facts: {
      distanceKm: 26,
      climbM: 900,
      difficulty: "intermediate",
      bestSeason: "Apr–Oct",
      eat: "Dom pod Storžičem",
      charge: "Cafés in Tržič",
    },
    howWeMade: "Ridden, then drafted with AI help from the rider's notes, then checked by the author.",
    hero: { licence: "own" },
  };
  const author = {
    id: "jakob-robic",
    name: "Jakob Robič",
    role: { en: "Founder" },
    bio: { en: "Writes the Zyflow journal from the rides." },
    photo: { src: "./assets/images/home/journal-1.jpg" },
  };
  const card = options.renderTourCard ? options.renderTourCard("blejcanka") : "";
  return `<section class="sg__section" aria-labelledby="sg-blog">
  <h2 class="sg__section-title" id="sg-blog">Blog</h2>
  <p class="sg__section-desc">Journal components, rendered by the same helpers as the posts.</p>
  ${renderCrumbs({ title: "Prelaz Ljubelj by bike", lang: "en", parentHub: "blog", translationKey: "sample" }, messages)}
  ${renderFacts(sample, messages)}
  ${renderFigure({
    src: "./assets/images/home/journal-1.jpg",
    alt: "E-bike charging at a café",
    captionHtml: "<p>A stop with a socket.</p>",
    credit: "Zyflow",
    licence: "own",
    messages,
  })}
  <div class="adventures__grid">${card}</div>
  ${renderFaq([{ q: "Where do I charge?", aHtml: "<p>Look for a café socket before the climb.</p>", aText: "" }], messages)}
  <div class="post-end">${renderAuthorBox(author, "en", messages, "/blog/author/jakob-robic")}</div>
  ${renderAppCta(messages)}
</section>`;
}

function breadcrumbNodes(post, locale, messages, absolute) {
  const home = textAt(messages, "chrome.nav.links.home") || "Home";
  const journal = textAt(messages, "chrome.nav.links.journal") || "Journal";
  const items = [
    { name: home, item: absolute("/", locale) },
    { name: journal, item: absolute("/blog", locale) },
  ];
  for (const crumb of chainOf(post, catalog.posts)) {
    items.push({ name: crumb.title, item: absolute(`/blog/${crumb.slug}`, locale) });
  }
  items.push({ name: post.title, item: absolute(`/blog/${post.slug}`, locale) });
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.item,
    })),
  };
}

function structuredNodes(page, locale, messages, absolute, origin, options = {}) {
  if (page.blogKind === "post") {
    const post = postFor(page, locale);
    if (!post) return [];
    const author = catalog.authors.get(post.author);
    const authorUrl = author ? absolute(`/blog/author/${author.id}`, locale) : undefined;
    const nodes = [
      {
        "@type": "Article",
        headline: post.title,
        description: post.description,
        image: `${origin}${page.seo.ogImage}`,
        datePublished: post.datePublished,
        dateModified: post.dateUpdated,
        inLanguage: locale,
        mainEntityOfPage: absolute(page.path, locale),
        author: {
          "@type": "Person",
          name: author ? author.name : post.author,
          ...(authorUrl ? { url: authorUrl } : {}),
        },
        publisher: { "@id": `${origin}/#organization` },
      },
      breadcrumbNodes(post, locale, messages, absolute),
    ];
    const faqs = faqsFor(post);
    if (faqs.length) {
      nodes.push({
        "@type": "FAQPage",
        mainEntity: faqs.map((faq) => ({
          "@type": "Question",
          name: faq.q,
          acceptedAnswer: { "@type": "Answer", text: faq.aText },
        })),
      });
    }
    return nodes;
  }
  if (page.id === "blog") {
    const posts = options.journalPublic ? postsFor(locale) : [];
    return [
      {
        "@type": "Blog",
        name: textAt(messages, "meta.pages.blog.title") || "Zyflow Journal",
        description: textAt(messages, "meta.pages.blog.description") || "",
        url: absolute("/blog", locale),
        inLanguage: locale,
        publisher: { "@id": `${origin}/#organization` },
      },
      {
        "@type": "ItemList",
        itemListElement: posts.map((post, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: post.title,
          url: absolute(`/blog/${post.slug}`, locale),
        })),
      },
    ];
  }
  if (page.blogKind === "author") {
    const author = catalog.authors.get(page.authorId);
    if (!author) return [];
    const { bio, photo } = authorVisible(author, locale);
    const role = (author.role && (author.role[locale] || author.role.en)) || "";
    const node = {
      "@type": "Person",
      name: author.name,
      url: absolute(page.path, locale),
      jobTitle: role,
    };
    if (bio) node.description = bio;
    if (photo) node.image = photo;
    return [node];
  }
  return null;
}

function sitemapDate(page, locale) {
  if (page.blogKind === "post") return page.dateUpdated || "";
  if (page.id === "blog" || page.blogKind === "author") {
    const posts = postsFor(locale, page.authorId);
    let newest = "";
    for (const post of posts) {
      if (post.dateUpdated > newest) newest = post.dateUpdated;
    }
    return newest;
  }
  return null;
}

function renderFeed(locale, origin, hrefFor, options = {}) {
  const posts = options.includeItems === false ? [] : postsFor(locale).slice(0, 20);
  const title = locale === "sl" ? "Zyflow Dnevnik" : "Zyflow Journal";
  const link = `${origin}${locale === "sl" ? "/sl/blog" : "/blog"}`;
  const items = posts
    .map((post) => {
      const url = `${origin}${hrefFor(post)}`;
      const pub = new Date(`${post.datePublished}T00:00:00Z`).toUTCString();
      return `<item>
  <title>${xml(post.title)}</title>
  <link>${xml(url)}</link>
  <guid isPermaLink="true">${xml(url)}</guid>
  <pubDate>${xml(pub)}</pubDate>
  <description>${xml(post.description)}</description>
</item>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>${xml(title)}</title>
  <link>${xml(link)}</link>
  <description>${xml(title)}</description>
  <language>${locale}</language>
${items}
</channel>
</rss>
`;
}

function imageSources() {
  const seen = new Set();
  const sources = [];
  for (const post of catalog.posts) {
    if (seen.has(post.translationKey)) continue;
    seen.add(post.translationKey);
    sources.push({
      key: post.translationKey,
      dir: path.join(post.dir, "images"),
    });
  }
  sources.push({ key: AUTHOR_IMAGES, dir: path.join(catalog.dir, "_authors", "images") });
  return sources;
}

function ogSources() {
  const keys = new Set();
  const sources = [];
  for (const post of catalog.posts) {
    if (post.status !== "published" || keys.has(post.translationKey)) continue;
    keys.add(post.translationKey);
    const pair = catalog.posts.filter(
      (item) => item.translationKey === post.translationKey && item.status === "published"
    );
    const chosen = pair.find((item) => item.lang === "en") || pair[0];
    const file = chosen.ogImage
      ? resolveInside(chosen.dir, chosen.ogImage)
      : chosen.heroFile;
    sources.push({ key: post.translationKey, file });
  }
  return sources;
}

function rssHref(locale, journalPublic) {
  if (!journalPublic || !postsFor(locale).length) return "";
  const href = locale === "sl" ? "/sl/blog/rss.xml" : "/blog/rss.xml";
  const title = locale === "sl" ? "Zyflow Dnevnik" : "Zyflow Journal";
  return `<link rel="alternate" type="application/rss+xml" title="${esc(title)}" href="${href}" />`;
}

module.exports = {
  ACTIVITIES,
  HUB_LEVELS,
  PLACE_TYPES,
  LICENCES,
  SOURCE_KINDS,
  FIRST_HAND_SOURCES,
  TYPES,
  BLOG_PAGES: catalog.pages,
  authorVisible,
  blogContentDir,
  childrenOf,
  faqsFor,
  formatDate,
  getCatalog,
  hasTemplateToken,
  hrefProblem,
  isIsoDate,
  splitFrontmatter,
  walkTokens,
  imageSources,
  loadBlog,
  ogSources,
  postsFor,
  readingMinutes,
  relatedFor,
  reloadBlog,
  renderAuthorPage,
  renderBlogHub,
  renderBlogPost,
  renderFeed,
  renderHomeJournal,
  renderStyleguide,
  rssHref,
  sitemapDate,
  structuredNodes,
  validateBlog,
};
