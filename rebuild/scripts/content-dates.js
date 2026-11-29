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
 * Run it in a full clone after changing a page; a page edited inside Vercel's
 * shallow window still gets its newer date from git (resolveSitemapLastmod).
 */
const fs = require("fs");
const { PAGES } = require("./pages");
const {
  repositoryIsShallow,
  pageContentPaths,
  gitContentInfo,
  nativeLastmod,
  CONTENT_DATES_FILE,
} = require("./build");

/** Pages whose date comes from git, not from their own data. */
function gitDatedPages() {
  return PAGES.filter((page) => page.indexable && nativeLastmod(page, "en") === null);
}

function computeDates() {
  const dates = {};
  for (const page of gitDatedPages()) {
    const { date } = gitContentInfo(pageContentPaths(page));
    if (date) dates[page.id] = date;
  }
  return Object.fromEntries(Object.entries(dates).sort(([a], [b]) => a.localeCompare(b)));
}

function main() {
  if (repositoryIsShallow()) {
    console.error("content-dates: this clone is shallow, so git dates are wrong. Run in a full clone.");
    process.exit(1);
  }
  const next = `${JSON.stringify(computeDates(), null, 2)}\n`;
  const current = fs.existsSync(CONTENT_DATES_FILE) ? fs.readFileSync(CONTENT_DATES_FILE, "utf8") : "";
  if (process.argv.includes("--check")) {
    if (next !== current) {
      console.error("content-dates.json is out of date: run npm run dates:update");
      process.exit(1);
    }
    console.log("content-dates.json is up to date");
    return;
  }
  fs.writeFileSync(CONTENT_DATES_FILE, next, "utf8");
  console.log(`wrote ${Object.keys(JSON.parse(next)).length} page dates to rebuild/content-dates.json`);
}

if (require.main === module) main();

module.exports = { gitDatedPages, computeDates };
