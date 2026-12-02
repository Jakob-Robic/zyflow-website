#!/usr/bin/env node
/**
 * Writes rebuild/content-dates.json: page id → the last commit date of the
 * page's source files, read from full git history.
 *
 * Why: Vercel builds from a shallow clone, where git cannot tell when a page
 * last changed. Without this file those pages ship with no <lastmod> in the
 * sitemap and no dateModified in JSON-LD. Pages whose data carries its own
 * date (towns, signed routes, guides, posts) are left out.
 *
 *   npm run dates:update           rewrite the file
 *   npm run dates:update -- --check exit 1 when the file is out of date
 *
 * Locale files count per page: only the page's own keys (build.js pageLocaleKeys), so a
 * locale edit for one page does not date them all. Their hashes go to content-slices.json.
 *
 * Run it in a full clone after changing a page; a page edited inside Vercel's
 * shallow window still gets its newer date from git (resolveSitemapLastmod).
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { PAGES } = require("./pages");
const {
  repositoryIsShallow,
  pageContentPaths,
  localeSliceHash,
  gitContentInfo,
  nativeLastmod,
  CONTENT_DATES_FILE,
  CONTENT_SLICES_FILE,
} = require("./build");

const REPO_ROOT = path.join(__dirname, "..", "..");
const git = (args) => execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** The locale files at every commit that touched them, newest first: [{ date, messages: { en, sl } }]. */
function localeHistory() {
  const commits = git(["log", "--format=%H %cs", "--", "rebuild/locales/en.json", "rebuild/locales/sl.json"])
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(" "));
  const read = (hash, lang) => {
    try {
      return JSON.parse(git(["show", `${hash}:rebuild/locales/${lang}.json`]));
    } catch {
      return {};
    }
  };
  return commits.map(([hash, date]) => ({ date, messages: { en: read(hash, "en"), sl: read(hash, "sl") } }));
}

/** When the page's locale copy took its current form: the oldest commit of the newest run with the current hash. */
function sliceDate(page, history, current) {
  let date = "";
  for (const entry of history) {
    if (localeSliceHash(page, entry.messages) !== current) break;
    date = entry.date;
  }
  return date;
}

/** Pages whose date comes from git, not from their own data. */
function gitDatedPages() {
  return PAGES.filter((page) => page.indexable && nativeLastmod(page, "en") === null);
}

/** Page dates (own files and own locale copy, whichever changed last) and the locale copy's hash per page. */
function computeDates() {
  const history = localeHistory();
  const head = history[0] ? history[0].messages : { en: {}, sl: {} };
  const dates = {};
  const slices = {};
  for (const page of gitDatedPages()) {
    const { date } = gitContentInfo(pageContentPaths(page));
    const hash = localeSliceHash(page, head);
    const copy = sliceDate(page, history, hash);
    const newest = [date, copy].filter(Boolean).sort().pop();
    if (newest) dates[page.id] = newest;
    slices[page.id] = hash;
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return { dates: sorted(dates), slices: sorted(slices) };
}

function main() {
  if (repositoryIsShallow()) {
    console.error("content-dates: this clone is shallow, so git dates are wrong. Run in a full clone.");
    process.exit(1);
  }
  const { dates, slices } = computeDates();
  const next = `${JSON.stringify(dates, null, 2)}\n`;
  const nextSlices = `${JSON.stringify(slices, null, 2)}\n`;
  const current = fs.existsSync(CONTENT_DATES_FILE) ? fs.readFileSync(CONTENT_DATES_FILE, "utf8") : "";
  const currentSlices = fs.existsSync(CONTENT_SLICES_FILE) ? fs.readFileSync(CONTENT_SLICES_FILE, "utf8") : "";
  if (process.argv.includes("--check")) {
    if (next !== current || nextSlices !== currentSlices) {
      console.error("content-dates.json is out of date: run npm run dates:update");
      process.exit(1);
    }
    console.log("content-dates.json is up to date");
    return;
  }
  fs.writeFileSync(CONTENT_DATES_FILE, next, "utf8");
  fs.writeFileSync(CONTENT_SLICES_FILE, nextSlices, "utf8");
  console.log(`wrote ${Object.keys(dates).length} page dates to rebuild/content-dates.json and their locale hashes to rebuild/content-slices.json`);
}

if (require.main === module) main();

module.exports = { gitDatedPages, computeDates };
