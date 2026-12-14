/**
 * Guides: one rider question per page, answered at the top.
 *
 * Content lives in content/guides/<key>/{en,de,sl}.md. Any language may be
 * missing. URLs (slugs are per language):
 *   EN /guides/<slug>        index /guides
 *   DE /de/ratgeber/<slug>   index /de/ratgeber
 *   SL /sl/vodniki/<slug>    index /sl/vodniki
 * Guide pages and their indexes are the only German pages on the site. The
 * chrome on them is German, but links to other pages go to the English site.
 *
 * Built only while GUIDES_PUBLIC (pages.js) is true. Content is validated on
 * every build either way, so a broken guide fails CI before launch.
 * GUIDES_CONTENT points the build at another folder (preview and tests).
 *
 * Page shape, enforced here:
 *   question (H1, 7 words at most) → short answer (question + answer under
 *   100 words) → data block (dated rows with sources, or a map image with a
 *   credit) → body → App Store / Google Play + "Open in the planner" →
 *   "Checked on" date → sources → related guides. 600 words at most.
 */
const fs = require("fs");
const path = require("path");
const { Marked } = require("marked");
const {
  splitFrontmatter,
  isIsoDate,
  formatDate,
  hrefProblem,
  hasTemplateToken,
  walkTokens,
} = require("./blog");
const { descriptionIssues, titleIssues, languageIssues } = require("./page-meta");
const { PLAY_STORE_URL } = require("./store-links");

const REPO = path.join(__dirname, "..", "..");
const FIXTURE_DIR = path.join(__dirname, "fixtures", "guides");

/** Order is the language switch order: EN · DE · SL. */
const GUIDE_LANGS = ["en", "de", "sl"];
const GUIDE_BASE = { en: "/guides", de: "/de/ratgeber", sl: "/sl/vodniki" };
const STATUSES = new Set(["draft", "published"]);
const MAX_HEADLINE_WORDS = 7;
const MAX_ANSWER_WORDS = 100;
const MAX_PAGE_WORDS = 600;
const MAX_SEO_TITLE = 60;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PLANNER_ORIGIN = "https://navigate.zyflow.eu";
const UTM_SOURCE = "zyflow.eu";
const UTM_MEDIUM = "guide";
const ALLOWED_KEYS = new Set([
  "status",
  "slug",
  "question",
  "seoTitle",
  "description",
  "answer",
  "checked",
  "data",
  "sources",
  "related",
  "planner",
  "fixture",
]);

/**
 * Positioning rules from the brand book. Zyflow is where you stop, not how
 * you get there, so guides never pitch it as a Komoot alternative or a
 * navigation app.
 */
const BANNED_PHRASES = [
  {
    re: /komoot[\s-]*alternativ\p{L}*|alternativ\p{L}*\s+(?:to|zu|za|von)\s+komoot/iu,
    why: 'do not call Zyflow a "Komoot alternative"',
  },
  {
    re: /navigation(?:s)?[\s-]*apps?\b|navi[\s-]*apps?\b|navigacijsk\p{L}*\s+aplikacij\p{L}*/iu,
    why: 'do not call Zyflow a "navigation app"; say what it finds (stops, places, chargers)',
  },
];

/** Pictographs, but not © ® ™ (map credits use ©). */
const EMOJI_RE = /(?![©®™])\p{Extended_Pictographic}/u;

function guidesContentDir() {
  return process.env.GUIDES_CONTENT || path.join(REPO, "content/guides");
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function textAt(messages, key) {
  const value = String(key)
    .split(".")
    .reduce((obj, part) => (obj == null ? undefined : obj[part]), messages);
  return typeof value === "string" ? value : "";
}

function t(messages, key) {
  const value = textAt(messages, key);
  if (!value) throw new Error(`Missing guides string: ${key}`);
  return value;
}

function fill(messages, key, vars) {
  return t(messages, key).replace(/\{(\w+)\}/g, (_, name) =>
    vars[name] == null ? "" : String(vars[name])
  );
}

function todayIso(override) {
  return override || new Date().toISOString().slice(0, 10);
}

/** Words as a reader counts them: "70 km" is two, "e-bike" is one. */
function countWords(text) {
  return (String(text || "").match(/[\p{L}\p{N}][\p{L}\p{N}'’.,:/-]*/gu) || []).length;
}

/** Markdown to the words a reader sees. Link targets and syntax do not count. */
function markdownWords(markdown) {
  const plain = String(markdown || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/<[^>]+>/g, " ")
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+[.)]|>)[ \t]+/gm, " ")
    .replace(/[*_`~|]/g, " ");
  return countWords(plain);
}

function guidePath(lang, slug) {
  return `${GUIDE_BASE[lang]}/${slug}`;
}

function outFor(pagePath) {
  return `${pagePath.replace(/^\//, "")}.html`;
}

function campaignFor(key) {
  return `guide-${key}`;
}

/**
 * Same deep-link contract as the tour pages (login?next=/route/<slug>), plus
 * this guide's UTMs. attribution.js swaps in the visitor's own campaign.
 */
function plannerUrl(guide) {
  const utms = `utm_source=${UTM_SOURCE}&utm_medium=${UTM_MEDIUM}&utm_campaign=${campaignFor(guide.key)}`;
  return guide.planner
    ? `${PLANNER_ORIGIN}/login?next=${guide.planner}&${utms}`
    : `${PLANNER_ORIGIN}/?${utms}`;
}

function push(list, message) {
  if (!list.includes(message)) list.push(message);
}

function isHttpUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function resolveInside(dir, rel) {
  if (typeof rel !== "string" || !rel || rel.includes("..") || path.isAbsolute(rel)) return null;
  const root = path.resolve(dir);
  const abs = path.resolve(dir, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

function dateProblem(value, label, today, { required }) {
  if (value == null || value === "") return required ? `${label} is required` : null;
  // YAML reads 2026-11-07 as a Date. Accept it and keep the ISO string.
  const iso = value instanceof Date ? value.toISOString().slice(0, 10) : value;
  if (!isIsoDate(iso)) return `${label} must be a date like 2026-11-07`;
  if (iso > today) return `${label} ${iso} is in the future`;
  return null;
}

function isoOf(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value == null ? "" : String(value);
}

function brandProblems(text, label) {
  const problems = [];
  const value = String(text || "");
  if (EMOJI_RE.test(value)) problems.push(`${label}: no emoji (brand rule)`);
  for (const rule of BANNED_PHRASES) {
    if (rule.re.test(value)) problems.push(`${label}: ${rule.why}`);
  }
  return problems;
}

function readGuides(dir, errors) {
  if (!fs.existsSync(dir)) return [];
  const entries = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
    const key = entry.name;
    const guideDir = path.join(dir, key);
    if (!KEBAB.test(key)) {
      errors.push(`${key}: folder name must be lowercase kebab-case`);
      continue;
    }
    for (const file of fs.readdirSync(guideDir)) {
      if (!file.endsWith(".md")) continue;
      const lang = file.slice(0, -3);
      if (!GUIDE_LANGS.includes(lang)) {
        errors.push(`${key}/${file}: guides are written in ${GUIDE_LANGS.join(", ")} only`);
        continue;
      }
      const full = path.join(guideDir, file);
      entries.push({ key, lang, dir: guideDir, file: path.relative(REPO, full), raw: fs.readFileSync(full, "utf8") });
    }
  }
  return entries.sort((a, b) =>
    a.key === b.key ? GUIDE_LANGS.indexOf(a.lang) - GUIDE_LANGS.indexOf(b.lang) : a.key < b.key ? -1 : 1
  );
}

function normalizeRows(rows, where, today, problems) {
  if (!Array.isArray(rows)) {
    problems.push(`${where}: data.rows must be a list`);
    return [];
  }
  return rows.map((row, index) => {
    const label = `data.rows[${index}]`;
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      problems.push(`${where}: ${label} must be an object`);
      return null;
    }
    for (const field of ["label", "value", "source"]) {
      if (row[field] == null || String(row[field]).trim() === "") {
        problems.push(`${where}: ${label}.${field} is required`);
      }
    }
    const date = dateProblem(row.asOf, `${label}.asOf`, today, { required: true });
    if (date) problems.push(`${where}: ${date}`);
    if (row.url != null && !isHttpUrl(row.url)) {
      problems.push(`${where}: ${label}.url must be an http(s) link`);
    }
    return {
      label: String(row.label ?? "").trim(),
      value: String(row.value ?? "").trim(),
      source: String(row.source ?? "").trim(),
      url: row.url ? String(row.url) : "",
      asOf: isoOf(row.asOf),
    };
  }).filter(Boolean);
}

function normalizeMap(map, entry, where, today, problems) {
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    problems.push(`${where}: data.map must be an object`);
    return null;
  }
  for (const field of ["src", "alt", "credit"]) {
    if (!map[field] || !String(map[field]).trim()) {
      problems.push(`${where}: data.map.${field} is required`);
    }
  }
  const date = dateProblem(map.asOf, "data.map.asOf", today, { required: true });
  if (date) problems.push(`${where}: ${date}`);
  let file = null;
  if (map.src) {
    file = resolveInside(entry.dir, map.src);
    if (!file || !String(map.src).startsWith("images/")) {
      problems.push(`${where}: data.map.src must be a file under images/ in the guide folder`);
      file = null;
    } else if (!fs.existsSync(file)) {
      problems.push(`${where}: data.map.src ${map.src} does not exist`);
      file = null;
    }
  }
  return {
    src: map.src ? `/assets/images/guides/${entry.key}/${String(map.src).replace(/^images\//, "")}` : "",
    alt: String(map.alt || "").trim(),
    credit: String(map.credit || "").trim(),
    asOf: isoOf(map.asOf),
    file,
  };
}

function normalizeSources(sources, where, today, problems) {
  if (sources == null) return [];
  if (!Array.isArray(sources)) {
    problems.push(`${where}: sources must be a list`);
    return [];
  }
  return sources.map((source, index) => {
    const label = `sources[${index}]`;
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      problems.push(`${where}: ${label} must have a title and a url`);
      return null;
    }
    if (!source.title || !String(source.title).trim()) {
      problems.push(`${where}: ${label}.title is required`);
    }
    if (!isHttpUrl(source.url)) problems.push(`${where}: ${label}.url must be an http(s) link`);
    const date = dateProblem(source.accessed, `${label}.accessed`, today, { required: false });
    if (date) problems.push(`${where}: ${date}`);
    return {
      title: String(source.title || "").trim(),
      url: String(source.url || ""),
      accessed: isoOf(source.accessed),
    };
  }).filter(Boolean);
}

/** Renders the body once to collect problems; the real render happens per page. */
function renderMarkdown(markdown, problems) {
  const marked = new Marked();
  marked.use({
    gfm: true,
    renderer: {
      html({ text }) {
        push(problems, "raw HTML is not allowed in the guide body");
        return esc(text);
      },
      heading({ tokens, depth }) {
        if (depth === 1) {
          push(problems, "the question is the only H1; use ## for sections");
        }
        const level = Math.min(Math.max(depth, 2), 4);
        return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
      },
      link(token) {
        const problem = hrefProblem(token.href);
        if (problem) {
          push(problems, problem);
          return esc(token.text || "");
        }
        const inner = token.tokens ? this.parser.parseInline(token.tokens) : esc(token.text || "");
        const external = /^https?:/i.test(token.href);
        const rel = external ? ' rel="noopener"' : "";
        return `<a href="${esc(token.href)}"${rel}>${inner}</a>`;
      },
      image() {
        push(problems, "images are not allowed in the guide body; use data.map");
        return "";
      },
    },
  });
  const tokens = marked.lexer(String(markdown || ""));
  walkTokens(tokens, (token) => {
    if (token.type === "html") push(problems, "raw HTML is not allowed in the guide body");
    if (token.type === "image") push(problems, "images are not allowed in the guide body; use data.map");
  });
  return marked.parser(tokens);
}

function normalizeGuide(entry, errors, today) {
  const where = entry.file;
  const parsed = splitFrontmatter(entry.raw);
  if (parsed.error) {
    errors.push(`${where}: ${parsed.error}`);
    return null;
  }
  const data = parsed.data;
  const problems = [];
  for (const key of Object.keys(data)) {
    if (!ALLOWED_KEYS.has(key)) problems.push(`${where}: unknown field "${key}"`);
  }
  if (!STATUSES.has(data.status)) problems.push(`${where}: status must be draft or published`);
  const published = data.status === "published";
  if (typeof data.slug !== "string" || !KEBAB.test(data.slug)) {
    problems.push(`${where}: slug must be lowercase kebab-case`);
  }

  const question = String(data.question || "").trim();
  const answer = String(data.answer || "").replace(/\s+/g, " ").trim();
  const description = String(data.description || "").trim();
  const seoTitle = data.seoTitle == null ? "" : String(data.seoTitle).trim();
  if (!question) problems.push(`${where}: question is required`);
  if (countWords(question) > MAX_HEADLINE_WORDS) {
    problems.push(
      `${where}: question has ${countWords(question)} words; headlines are ${MAX_HEADLINE_WORDS} words at most (put longer search wording in seoTitle)`
    );
  }
  if (!answer) problems.push(`${where}: answer is required`);
  const answerWords = countWords(question) + countWords(answer);
  if (answerWords > MAX_ANSWER_WORDS) {
    problems.push(
      `${where}: question and answer have ${answerWords} words; the answer must land within the first ${MAX_ANSWER_WORDS}`
    );
  }
  if ([...seoTitle].length > MAX_SEO_TITLE) {
    problems.push(`${where}: seoTitle is ${[...seoTitle].length} characters; keep it to ${MAX_SEO_TITLE}`);
  }
  for (const issue of titleIssues(entry.lang, seoTitle || question)) {
    problems.push(`${where}: title ${issue}`);
  }
  for (const issue of descriptionIssues(entry.lang, description)) {
    problems.push(`${where}: description ${issue}`);
  }
  for (const issue of languageIssues(entry.lang, answer)) {
    problems.push(`${where}: answer ${issue}`);
  }

  const checkedProblem = dateProblem(data.checked, "checked", today, { required: published });
  if (checkedProblem) problems.push(`${where}: ${checkedProblem}`);

  let rows = [];
  let map = null;
  if (data.data != null) {
    if (typeof data.data !== "object" || Array.isArray(data.data)) {
      problems.push(`${where}: data must have rows or a map`);
    } else {
      for (const key of Object.keys(data.data)) {
        if (key !== "rows" && key !== "map") problems.push(`${where}: unknown data field "${key}"`);
      }
      if (data.data.rows != null) rows = normalizeRows(data.data.rows, where, today, problems);
      if (data.data.map != null) map = normalizeMap(data.data.map, entry, where, today, problems);
    }
  }
  if (published && !rows.length && !map) {
    problems.push(`${where}: published guides need a data block (data.rows or data.map)`);
  }

  const sources = normalizeSources(data.sources, where, today, problems);
  if (published && !sources.length) problems.push(`${where}: published guides need at least one source`);

  let related = [];
  if (data.related != null) {
    if (!Array.isArray(data.related) || data.related.some((key) => typeof key !== "string" || !KEBAB.test(key))) {
      problems.push(`${where}: related must be a list of guide folder names`);
    } else {
      related = [...new Set(data.related)];
    }
  }

  let planner = "";
  if (data.planner != null) {
    if (typeof data.planner !== "string" || !/^\/[a-z0-9/_-]*$/.test(data.planner)) {
      problems.push(`${where}: planner must be a planner path like /route/kamnicanka`);
    } else {
      planner = data.planner;
    }
  }
  if (data.fixture != null && typeof data.fixture !== "boolean") {
    problems.push(`${where}: fixture must be true or false`);
  }

  const body = String(parsed.body || "");
  const textFields = { question, answer, description, seoTitle, body };
  for (const [label, value] of Object.entries(textFields)) {
    for (const problem of brandProblems(value, label)) problems.push(`${where}: ${problem}`);
  }
  for (const row of rows) {
    for (const problem of brandProblems(`${row.label} ${row.value} ${row.source}`, "data.rows")) {
      problems.push(`${where}: ${problem}`);
    }
  }
  const tokenFields = [question, answer, description, seoTitle, body, JSON.stringify(data.data || {}), JSON.stringify(data.sources || [])];
  if (tokenFields.some((value) => hasTemplateToken(value))) {
    problems.push(`${where}: template tokens {{...}} are not allowed in guides`);
  }

  const bodyProblems = [];
  renderMarkdown(body, bodyProblems);
  for (const problem of bodyProblems) problems.push(`${where}: ${problem}`);

  const dataWords = rows.reduce((sum, row) => sum + countWords(`${row.label} ${row.value}`), 0);
  const words = countWords(question) + countWords(answer) + dataWords + markdownWords(body);
  if (words > MAX_PAGE_WORDS) {
    problems.push(`${where}: ${words} words; guides are ${MAX_PAGE_WORDS} words at most`);
  }

  errors.push(...problems);
  return {
    key: entry.key,
    lang: entry.lang,
    dir: entry.dir,
    file: entry.file,
    status: data.status,
    slug: data.slug,
    question,
    answer,
    description,
    seoTitle,
    checked: isoOf(data.checked),
    rows,
    map,
    sources,
    related,
    planner,
    fixture: data.fixture === true,
    body,
    words,
  };
}

function validateRelations(guides, errors) {
  const keys = new Set(guides.map((guide) => guide.key));
  const slugs = new Map();
  for (const guide of guides) {
    const slugKey = `${guide.lang}:${guide.slug}`;
    if (slugs.has(slugKey)) {
      errors.push(`${guide.file}: slug "${guide.slug}" is also used by ${slugs.get(slugKey)}`);
    } else {
      slugs.set(slugKey, guide.file);
    }
    for (const key of guide.related) {
      if (key === guide.key) errors.push(`${guide.file}: a guide cannot be related to itself`);
      else if (!keys.has(key)) errors.push(`${guide.file}: related guide "${key}" does not exist`);
    }
  }
}

function sortGuides(list) {
  return [...list].sort((a, b) =>
    a.checked === b.checked ? a.question.localeCompare(b.question, a.lang) : a.checked < b.checked ? 1 : -1
  );
}

function indexPages(published) {
  const withGuides = new Set(published.map((guide) => guide.lang));
  const alternates = Object.fromEntries(
    GUIDE_LANGS.filter((lang) => withGuides.has(lang)).map((lang) => [lang, GUIDE_BASE[lang]])
  );
  return GUIDE_LANGS.map((lang) => {
    const page = {
      id: "guides",
      file: "guides.html",
      out: outFor(GUIDE_BASE[lang]),
      path: GUIDE_BASE[lang],
      locales: [lang],
      localePrefix: false,
      // An index with no guides yet is built so the language switch has a
      // target, but it stays out of search and the sitemap.
      indexable: withGuides.has(lang),
      guideKind: "index",
      guideLang: lang,
      campaign: "guides",
      langSwitch: { ...GUIDE_BASE },
    };
    if (withGuides.has(lang)) page.alternates = alternates;
    else page.hreflang = false;
    return page;
  });
}

function buildPages(guides) {
  const published = guides.filter((guide) => guide.status === "published");
  const pages = indexPages(published);
  const byKey = new Map();
  for (const guide of published) {
    if (!byKey.has(guide.key)) byKey.set(guide.key, {});
    byKey.get(guide.key)[guide.lang] = guide;
  }
  for (const guide of published) {
    const set = byKey.get(guide.key);
    const pagePath = guidePath(guide.lang, guide.slug);
    pages.push({
      id: `guide-${guide.key}-${guide.lang}`,
      file: "guide.html",
      out: outFor(pagePath),
      path: pagePath,
      locales: [guide.lang],
      localePrefix: false,
      indexable: true,
      guideKind: "guide",
      guideKey: guide.key,
      guideLang: guide.lang,
      campaign: campaignFor(guide.key),
      dateUpdated: guide.checked,
      // The switch always offers EN · DE · SL. A language this guide is not
      // written in goes to that language's guides index.
      langSwitch: Object.fromEntries(
        GUIDE_LANGS.map((lang) => [lang, set[lang] ? guidePath(lang, set[lang].slug) : GUIDE_BASE[lang]])
      ),
      // hreflang lists only the languages the guide exists in.
      alternates: Object.fromEntries(
        GUIDE_LANGS.filter((lang) => set[lang]).map((lang) => [lang, guidePath(lang, set[lang].slug)])
      ),
      seo: {
        title: guide.seoTitle || guide.question,
        description: guide.description,
        ogType: "article",
      },
    });
  }
  return pages;
}

function loadGuides(dir = guidesContentDir(), options = {}) {
  const errors = [];
  const today = todayIso(options.today);
  const entries = readGuides(dir, errors);
  const guides = entries.map((entry) => normalizeGuide(entry, errors, today)).filter(Boolean);
  validateRelations(guides, errors);
  const pages = errors.length ? [] : buildPages(guides);
  return { dir, guides, errors, pages, today };
}

function validationError(catalog) {
  return new Error(
    `Guides validation failed (${catalog.errors.length}):\n- ${catalog.errors.join("\n- ")}`
  );
}

let catalog = loadGuides();
if (catalog.errors.length) throw validationError(catalog);

function getGuideCatalog() {
  return catalog;
}

function publishedGuides(lang) {
  return sortGuides(
    catalog.guides.filter((guide) => guide.status === "published" && (!lang || guide.lang === lang))
  );
}

function guideFor(page) {
  return catalog.guides.find(
    (guide) => guide.key === page.guideKey && guide.lang === page.guideLang && guide.status === "published"
  );
}

/**
 * Refuse states that must never reach the live site: a public flag with no
 * published guide, and the preview fixture in a production build.
 */
function assertGuidesBuildable({ guidesPublic, siteIndex }) {
  if (guidesPublic && !publishedGuides().length) {
    throw new Error(
      "GUIDES_PUBLIC is on but there is no published guide. Publish one in content/guides first."
    );
  }
  if (siteIndex) {
    const fixtures = catalog.guides.filter((guide) => guide.fixture);
    if (fixtures.length) {
      throw new Error(
        `Production build refuses fixture guides: ${fixtures.map((guide) => guide.file).join(", ")}`
      );
    }
  }
}

function renderCrumbs(lang, messages, current) {
  const home = textAt(messages, "chrome.nav.links.home") || "Home";
  const items = [
    `<li><a href="./index.html">${esc(home)}</a></li>`,
    current
      ? `<li><a href="${GUIDE_BASE[lang]}">${esc(t(messages, "guides.name"))}</a></li>`
      : `<li aria-current="page">${esc(t(messages, "guides.name"))}</li>`,
  ];
  if (current) items.push(`<li aria-current="page">${esc(current)}</li>`);
  return `<nav class="post-crumbs" aria-label="Breadcrumb"><ol>${items.join("")}</ol></nav>`;
}

/**
 * A row whose label and value both list the same number of " / " parts
 * ("day high May / Jun / Sep" → "21.4 / 24.6 / 21.6 °C") is shown as one
 * number per part with its own caption. Nothing is added: the captions are
 * the words on either side of each slash in the label, and a unit on the
 * last value is repeated on the others.
 */
function splitRow(row) {
  const values = row.value.split(" / ").map((part) => part.trim());
  const heads = row.label.split(" / ").map((part) => part.trim());
  if (values.length < 2 || values.length !== heads.length) return null;
  const before = heads[0].split(/\s+/);
  const after = heads[heads.length - 1].split(/\s+/);
  heads[0] = before.pop();
  heads[heads.length - 1] = after.shift();
  const label = [before.join(" "), after.join(" ")].filter(Boolean).join(" ");
  if (!label || heads.some((head) => !head)) return null;
  const unitMatch = values[values.length - 1].match(/^([\d.,]+)\s*(\D+)$/);
  const unit = unitMatch && values.slice(0, -1).every((value) => /^[\d.,]+$/.test(value)) ? unitMatch[2] : "";
  if (unit) values[values.length - 1] = unitMatch[1];
  return { label, cells: values.map((value, index) => ({ value, head: heads[index] })), unit };
}

/**
 * Columns for the fact tiles on a wide screen, so every row of tiles is full:
 * 4 or 3 across, and the first tiles span two columns when the count does not
 * divide evenly.
 */
function factGrid(count) {
  if (count <= 4) return { cols: Math.max(count, 1), wide: 0 };
  const options = [4, 3].map((cols) => ({ cols, wide: (cols - (count % cols)) % cols }));
  return options[1].wide < options[0].wide ? options[1] : options[0];
}

/** Values up to this length are set large, like the stat tiles on a route page. */
const SHORT_VALUE = 16;

function renderDataBlock(guide, lang, messages) {
  const parts = [];
  if (guide.rows.length) {
    const grid = factGrid(guide.rows.length);
    const items = guide.rows
      .map((row, index) => {
        // Sources are listed once at the end of the page, not on every tile.
        // A tile only carries a date when it differs from the page's "Checked on".
        const note =
          row.asOf && row.asOf !== guide.checked
            ? `<dd class="guide-fact__source">${esc(fill(messages, "guides.asOf", { date: formatDate(row.asOf, lang) }))}</dd>`
            : "";
        const split = splitRow(row);
        const classes = ["tour-meta__box", "guide-fact"];
        if (index === 0) classes.push("tour-meta__box--accent");
        if (index < grid.wide) classes.push("guide-fact--wide");
        if (!split && row.value.length > SHORT_VALUE) classes.push("guide-fact--long");
        const value = split
          ? `<dd class="tour-meta__value guide-fact__split">${split.cells
              .map(
                (cell) =>
                  `<span class="guide-fact__cell"><span class="guide-fact__num">${esc(cell.value)}${
                    split.unit ? `<span class="guide-fact__unit">${esc(split.unit)}</span>` : ""
                  }</span><span class="guide-fact__head">${esc(cell.head)}</span></span>`
              )
              .join("")}</dd>`
          : `<dd class="tour-meta__value">${esc(row.value)}</dd>`;
        return `<div class="${classes.join(" ")}"><dt class="tour-meta__label"><span class="motif" aria-hidden="true"></span><span>${esc(split ? split.label : row.label)}</span></dt>${value}${note}</div>`;
      })
      .join("");
    const odd = guide.rows.length % 2 ? " guide-facts--odd" : "";
    parts.push(`<dl class="tour-meta guide-facts guide-facts--cols-${grid.cols}${odd}">${items}</dl>`);
  }
  if (guide.map) {
    const credit = fill(messages, "guides.mapCredit", {
      credit: guide.map.credit,
      date: formatDate(guide.map.asOf, lang),
    });
    parts.push(`<figure class="post-figure guide-data__map">
  <img src="${esc(guide.map.src)}" alt="${esc(guide.map.alt)}" />
  <figcaption><span class="post-figure__credit">${esc(credit)}</span></figcaption>
</figure>`);
  }
  if (!parts.length) return "";
  return `<section class="guide-data" aria-label="${esc(t(messages, "guides.dataLabel"))}">${parts.join("\n")}</section>`;
}

/**
 * One main CTA: the app, on both stores. The planner is the quieter second
 * path. Sits in the route page's side card, with the "Checked on" date as its note.
 */
function renderCta(guide, lang, messages) {
  return `<aside class="tour-aside guide-aside">
  <div class="tour-aside__card">
    <div class="post-app guide-cta">
      <p class="tour-aside__title">${esc(t(messages, "guides.cta.title"))}</p>
      <div class="tour-aside__actions">
        <a class="btn btn--primary tour-aside__cta" href="{{appStoreUrl}}">${esc(t(messages, "guides.cta.ios"))}</a>
        <a class="btn btn--secondary tour-aside__cta" href="${esc(PLAY_STORE_URL)}">${esc(t(messages, "guides.cta.android"))}</a>
      </div>
      <p class="guide-cta__planner"><a class="link link--arrow" href="${esc(plannerUrl(guide))}" data-planner-link>${esc(t(messages, "guides.cta.planner"))}</a></p>
    </div>
    <p class="guide__checked">${esc(t(messages, "guides.checked"))} <time datetime="${esc(guide.checked)}">${esc(formatDate(guide.checked, lang))}</time></p>
  </div>
</aside>`;
}

function renderSources(guide, lang, messages) {
  if (!guide.sources.length) return "";
  const items = guide.sources
    .map((source) => {
      // "accessed" is only printed when it differs from the page's "Checked on" date.
      const accessed =
        source.accessed && source.accessed !== guide.checked
          ? `<span class="guide-sources__date">${esc(fill(messages, "guides.accessed", { date: formatDate(source.accessed, lang) }))}</span>`
          : "";
      return `<li><a href="${esc(source.url)}" rel="noopener">${esc(source.title)}</a>${accessed}</li>`;
    })
    .join("");
  // Folded away: the reader gets the answer, the checker opens the list.
  return `<details class="guide-sources"><summary>${esc(fill(messages, "guides.sourcesCount", { count: String(guide.sources.length) }))}</summary><ol>${items}</ol></details>`;
}

/** Related guides in the same language. A related guide missing in this language is skipped. */
function relatedGuides(guide) {
  return guide.related
    .map((key) =>
      catalog.guides.find(
        (item) => item.key === key && item.lang === guide.lang && item.status === "published"
      )
    )
    .filter(Boolean);
}

function renderRelated(guide, messages) {
  const related = relatedGuides(guide);
  if (!related.length) return "";
  const items = related
    .map((item) => `<li class="route-towns__item"><a class="route-towns__link" href="${guidePath(item.lang, item.slug)}">${esc(item.question)}</a></li>`)
    .join("");
  return `<section class="guide-related">
  <div class="container">
    <h2 class="route-towns__title">${esc(t(messages, "guides.related"))}</h2>
    <ul class="route-towns__list">${items}</ul>
  </div>
</section>`;
}

function renderFixtureNote(guide, messages) {
  if (!guide.fixture) return "";
  return `<p class="guide-fixture" role="note">${esc(t(messages, "guides.fixtureNote"))}</p>`;
}

const photoCache = new Map();

/**
 * The guide's photos (content/guides/<key>/photos.json, chosen on Wikimedia
 * Commons, one page only): photo 1 is the hero, the rest sit between sections.
 * Captions and alt text per language; credits are on the photo credits page.
 */
function guidePhotos(guide) {
  const cacheKey = `${guide.key}:${guide.lang}`;
  if (photoCache.has(cacheKey)) return photoCache.get(cacheKey);
  const file = path.join(guide.dir, "photos.json");
  let photos = [];
  if (fs.existsSync(file)) {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    photos = (data.photos || []).map((photo) => {
      if (!fs.existsSync(path.join(guide.dir, "images", photo.file))) {
        throw new Error(`${path.relative(REPO, file)}: missing image ${photo.file}`);
      }
      const pick = (field) => (field && (field[guide.lang] || field.en)) || "";
      return {
        ...photo,
        src: `./assets/images/guides/${guide.key}/${photo.file}`,
        caption: pick(photo.caption),
        alt: pick(photo.alt) || pick(photo.caption),
      };
    });
  }
  photoCache.set(cacheKey, photos);
  return photos;
}

function guideFigure(photo) {
  if (!photo) return "";
  return `<figure class="tour-article__figure town-figure guide-figure">
        <img src="${esc(photo.src)}" alt="${esc(photo.alt)}" loading="lazy" decoding="async" />
        ${photo.caption ? `<figcaption class="town-figure__caption">${esc(photo.caption)}</figcaption>` : ""}
      </figure>`;
}

/**
 * Photos between sections: the second photo before the second heading, the
 * third before the last one (or after the text when there are fewer headings).
 */
function bodyWithPhotos(html, photos) {
  const extra = photos.slice(1);
  if (!extra.length) return html;
  const parts = html.split(/(?=<h2[\s>])/);
  const heads = parts.length - (parts[0].startsWith("<h2") ? 0 : 1);
  const first = parts[0].startsWith("<h2") ? 0 : 1;
  const slots = [first + 1, first + heads - 1].filter((slot, i, all) => slot > first && slot < parts.length && all.indexOf(slot) === i);
  const out = [];
  let used = 0;
  parts.forEach((part, index) => {
    if (slots.includes(index) && used < extra.length) out.push(guideFigure(extra[used++]));
    out.push(part);
  });
  while (used < extra.length) out.push(guideFigure(extra[used++]));
  return out.join("");
}

/** The home page's photo hero (as on town pages): the question on the scrim, a glass card with the check. */
function renderPhotoHero(guide, photo, lang, messages) {
  const facts = guide.rows.length;
  const title = facts ? fill(messages, "guides.card.facts", { count: String(facts) }) : t(messages, "guides.name");
  return `<section class="hero section town-hero guide-photo-hero">
  ${require("./routes-places").renderCrumbs(
    [
      { name: textAt(messages, "chrome.nav.links.home") || "Home", home: true, path: "/" },
      { name: t(messages, "guides.name"), href: GUIDE_BASE[lang], path: GUIDE_BASE[lang] },
      { name: guide.question, current: true },
    ],
    lang,
    "crumbs--photo"
  )}
  <div class="hero__frame">
    <div class="hero__media">
      <img src="${esc(photo.src)}" alt="${esc(photo.alt)}" fetchpriority="high" />
      <div class="hero__scrim"></div>
    </div>
    <div class="hero__content">
      <div class="hero__head">
        <p class="hero__h1">${esc(t(messages, "guides.name"))}</p>
        <h1 class="hero__title guide-photo-hero__q">${esc(guide.question)}</h1>
      </div>
      <p class="hero__sub">${esc(guide.description)}</p>
    </div>
    <aside class="hero__card">
      <div class="hero__card-body">
        <div class="hero__card-label"><span class="motif" aria-hidden="true"></span><span>${esc(t(messages, "guides.checked"))} ${esc(formatDate(guide.checked, lang))}</span></div>
        <div>
          <p class="hero__card-title">${esc(title)}</p>
          <p class="hero__card-date">${esc(fill(messages, "guides.card.sources", { count: String(guide.sources.length) }))}</p>
        </div>
      </div>
    </aside>
  </div>
  ${photo.caption ? `<p class="town-hero__credit">${esc(photo.caption)}</p>` : ""}
</section>`;
}

/**
 * Laid out like a route page (tour.css): type-led hero, fact tiles, then the
 * reading column with the side card. The sections sit directly in <main>, so
 * the last one clears the footer's torn edge (home.css).
 */
function renderGuide(page, messages) {
  const guide = guideFor(page);
  if (!guide) throw new Error(`Missing published guide for ${page.id}`);
  const lang = guide.lang;
  const problems = [];
  const bodyHtml = renderMarkdown(guide.body, problems);
  if (problems.length) throw new Error(`${guide.file}:\n- ${problems.join("\n- ")}`);
  const photos = guidePhotos(guide);
  const top = photos[0]
    ? `${renderPhotoHero(guide, photos[0], lang, messages)}
<section class="tour-hero guide-hero guide-hero--after-photo" id="answer">
  <div class="container">
    ${renderFixtureNote(guide, messages)}
    <p class="guide__answer guide__answer--lede">${esc(guide.answer)}</p>
    ${renderDataBlock(guide, lang, messages)}
  </div>
</section>`
    : `<section class="tour-hero guide-hero">
  <div class="container">
    ${renderFixtureNote(guide, messages)}
    ${renderCrumbs(lang, messages, guide.question)}
    <header class="guide-hero__copy">
      <h1 class="article__title">${esc(guide.question)}</h1>
      <p class="guide__answer">${esc(guide.answer)}</p>
    </header>
    ${renderDataBlock(guide, lang, messages)}
  </div>
</section>`;
  return `${top}
<section class="tour-body guide-body">
  <div class="container tour-body__layout guide-body__layout">
    <div class="tour-article guide-body__text">
      <div class="article__body">${bodyWithPhotos(bodyHtml, photos)}</div>
    </div>
    ${renderCta(guide, lang, messages)}
    <div class="tour-article guide-body__refs">
      ${renderSources(guide, lang, messages)}
    </div>
  </div>
</section>
${renderRelated(guide, messages)}`;
}

function renderGuidesIndex(page, messages) {
  const lang = page.guideLang;
  const guides = publishedGuides(lang);
  const list = guides.length
    ? `<ul class="guides-list${guides.length % 2 ? " guides-list--odd" : ""}">${guides
        .map(
          (guide) => `<li class="guides-list__item"><a class="guides-list__link tour-meta__box" href="${guidePath(lang, guide.slug)}"><span class="guides-list__q">${esc(guide.question)}</span><span class="guides-list__a">${esc(guide.answer)}</span></a></li>`
        )
        .join("")}</ul>`
    : `<p class="guides-index__empty">${esc(t(messages, "guides.index.empty"))} <a class="link link--arrow" href="${GUIDE_BASE.en}">${esc(t(messages, "guides.index.emptyLink"))}</a></p>`;
  return `<section class="tour-hero guide-hero guides-index">
  <div class="container">
    ${renderCrumbs(lang, messages, "")}
    <header class="guide-hero__copy">
      <h1 class="article__title">${esc(t(messages, "guides.index.title"))}</h1>
      <p class="article__lede">${esc(t(messages, "guides.index.lede"))}</p>
    </header>
    ${list}
  </div>
</section>`;
}

function breadcrumbNode(items) {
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

function guideStructuredNodes(page, messages, origin, ogImage) {
  if (!page.guideKind) return null;
  const lang = page.guideLang;
  const home = { name: textAt(messages, "chrome.nav.links.home") || "Home", item: `${origin}/` };
  const index = { name: textAt(messages, "guides.name") || "Guides", item: `${origin}${GUIDE_BASE[lang]}` };
  if (page.guideKind === "index") {
    return [
      {
        "@type": "CollectionPage",
        name: textAt(messages, "meta.pages.guides.title") || "Zyflow Guides",
        description: textAt(messages, "meta.pages.guides.description") || "",
        url: index.item,
        inLanguage: lang,
        publisher: { "@id": `${origin}/#organization` },
        mainEntity: {
          "@type": "ItemList",
          itemListElement: publishedGuides(lang).map((guide, position) => ({
            "@type": "ListItem",
            position: position + 1,
            name: guide.question,
            url: `${origin}${guidePath(lang, guide.slug)}`,
          })),
        },
      },
      breadcrumbNode([home, index]),
    ];
  }
  const guide = guideFor(page);
  if (!guide) return [];
  const url = `${origin}${page.path}`;
  return [
    {
      "@type": "Article",
      headline: guide.question,
      description: guide.description,
      image: ogImage,
      dateModified: guide.checked,
      inLanguage: lang,
      mainEntityOfPage: url,
      author: { "@id": `${origin}/#organization` },
      publisher: { "@id": `${origin}/#organization` },
    },
    breadcrumbNode([home, index, { name: guide.question, item: url }]),
  ];
}

/** Newest checked date in this index, or the guide's own checked date. */
function guideSitemapDate(page) {
  if (page.guideKind === "guide") return page.dateUpdated || "";
  if (page.guideKind === "index") {
    return publishedGuides(page.guideLang).reduce(
      (newest, guide) => (guide.checked > newest ? guide.checked : newest),
      ""
    );
  }
  return null;
}

function guideImageSources() {
  const seen = new Set();
  const sources = [];
  for (const guide of catalog.guides) {
    if (seen.has(guide.key)) continue;
    seen.add(guide.key);
    sources.push({ key: guide.key, dir: path.join(guide.dir, "images") });
  }
  return sources;
}

module.exports = {
  FIXTURE_DIR,
  GUIDE_BASE,
  GUIDE_LANGS,
  GUIDE_PAGES: catalog.pages,
  GUIDE_INDEX_PAGES: indexPages([]),
  MAX_ANSWER_WORDS,
  MAX_HEADLINE_WORDS,
  MAX_PAGE_WORDS,
  UTM_MEDIUM,
  assertGuidesBuildable,
  campaignFor,
  countWords,
  getGuideCatalog,
  guideImageSources,
  guideSitemapDate,
  guideStructuredNodes,
  guidesContentDir,
  loadGuides,
  plannerUrl,
  publishedGuides,
  renderGuide,
  renderGuidesIndex,
  guidePhotos,
};
