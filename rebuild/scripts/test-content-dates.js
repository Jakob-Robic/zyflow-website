/**
 * rebuild/content-dates.json and content-slices.json must match the pages. When they go stale
 * (page copy edited without `npm run dates:update`), a shallow clone (CI, Vercel) cannot date the
 * page and falls back to the build day: test-page-meta then fails with "took the boundary date",
 * which says nothing about the fix. These checks name the pages and the command.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { localeSliceHash, repositoryIsShallow, CONTENT_DATES_FILE, CONTENT_SLICES_FILE } = require("./build");
const { gitDatedPages, computeDates } = require("./content-dates");

const FIX = "Run `npm run dates:update` in a full clone and commit rebuild/content-dates.json and rebuild/content-slices.json.";
const LOCALES = path.join(__dirname, "..", "locales");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

test("content-slices.json matches each page's current locale copy (works in shallow clones too)", () => {
  const messages = { en: readJson(path.join(LOCALES, "en.json")), sl: readJson(path.join(LOCALES, "sl.json")) };
  const recorded = readJson(CONTENT_SLICES_FILE);
  const stale = gitDatedPages()
    .filter((page) => localeSliceHash(page, messages) !== recorded[page.id])
    .map((page) => page.id);
  assert.deepEqual(stale, [], `Page copy changed since the content dates were recorded: ${stale.join(", ")}. ${FIX}`);
});

test("content-dates.json matches git history (full clones only)", (t) => {
  if (repositoryIsShallow()) {
    t.skip("shallow clone: git history is cut off; the locale-copy check above still runs");
    return;
  }
  const { dates, slices } = computeDates();
  const recordedDates = readJson(CONTENT_DATES_FILE);
  const recordedSlices = readJson(CONTENT_SLICES_FILE);
  const ids = [...new Set([...Object.keys(dates), ...Object.keys(recordedDates), ...Object.keys(slices), ...Object.keys(recordedSlices)])];
  const stale = ids
    .filter((id) => dates[id] !== recordedDates[id] || slices[id] !== recordedSlices[id])
    .map((id) => `${id} (recorded ${recordedDates[id] || "none"}, git ${dates[id] || "none"})`);
  assert.deepEqual(stale, [], `Content dates are out of date: ${stale.join("; ")}. ${FIX}`);
});
