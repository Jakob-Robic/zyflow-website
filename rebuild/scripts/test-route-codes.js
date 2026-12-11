/**
 * Route names, not route codes (Jakob, 2026-12-11: "no normal user searches for D2"). Pages name
 * a route by its real name or by where it goes; network codes (D2, G7, LG-1, R4, FVG 3, EV9,
 * K16) are not in titles, meta descriptions, headings or page text. The code may stay in one
 * place: the route page's signs box (".tour-meta__value", labelled as the code on the signs)
 * and the publisher line of a featured tour ("Visit Tržič · K16"). Structured data keeps the
 * official names.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const BUILD = path.join(__dirname, "build.js");
const { riderName, hasCode } = require("./route-names");
const { tempDir } = require("./test-temp");

let dist;
test.before(() => {
  dist = tempDir("zyflow-codes-");
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, SITE_INDEX: "true", TOWNS_DRAFTS: "" },
    stdio: "pipe",
  });
});
test.after(() => fs.rmSync(dist, { recursive: true, force: true }));

function htmlFiles(dir = dist, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !["assets", "css", "js", "images", "fonts"].includes(entry.name)) htmlFiles(full, out);
    else if (entry.name.endsWith(".html")) out.push(full);
  }
  return out;
}
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** The code as a whole word in visible text: "D2", "G 7", "LG-1", "FVG 3", "EV9", "K16", "R4A". */
const CODE = /(?<![\p{L}\p{N}.\/-])(?:FVG ?\d+[a-z]?|LAS-\d+|LG ?-?\d+|EV ?\d{1,2}|K\d{1,2}a?|[DGLR] ?-?\d{1,3}[A-K]?)(?![\p{L}\p{N}])/u;

function visible(html) {
  return decode(
    html
      .replace(/<head[\s\S]*?<\/head>/, " ")
      .replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<style[\s\S]*?<\/style>/g, " ")
      // The allowed places: the signs box and the publisher line of a featured tour.
      .replace(/<p class="tour-meta__value">[^<]*<\/p>/g, " ")
      .replace(/<[^>]*data-i18n="routes\.[^"]+\.asideNote"[^>]*>[^<]*</g, " <")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ");
}

test("rider names: codes become names or places", () => {
  assert.equal(riderName({ code: "D2", name: "Rateče–Jesenice–Kranj–Ljubljana" }, "en"), "Sava Cycle Route");
  assert.equal(riderName({ code: "D2", name: "Savska kolesarska pot" }, "sl"), "Savska kolesarska pot");
  assert.equal(riderName({ code: "D8", name: "Ptuj–Polčane" }, "en"), "Spa Cycle Route");
  assert.equal(riderName({ code: "G7", name: "Kranj–Cerklje na Gorenjskem–Kamnik" }, "en"), "Kranj to Kamnik");
  assert.equal(riderName({ code: "G7", name: "Kranj–Cerklje na Gorenjskem–Kamnik" }, "sl"), "od Kranja do Kamnika");
  assert.equal(riderName({ code: "R1", name: "Drauradweg R1" }, "en"), "Drauradweg");
  assert.equal(riderName({ code: "FVG 3", name: "FVG 3 Ciclovia Pedemontana" }, "sl"), "Ciclovia Pedemontana");
  assert.equal(riderName({ code: "EV8", name: "EuroVelo 8 – Mediterranean Route, Croatian part" }, "en"), "EuroVelo 8, Mediterranean Route");
  assert.equal(riderName({ code: "K13", name: "The challenge of Istria" }, "sl"), "Čez Istro za zahtevne");
  assert.equal(riderName({ code: "L364", name: null }, "en"), "");
  for (const name of ["Sava Cycle Route", "od Kranja do Kamnika", "EuroVelo 8, Mediterranean Route"]) assert.equal(hasCode(name), false, name);
});

test("no route codes in titles, meta descriptions, headings or page text", () => {
  const bad = [];
  for (const file of htmlFiles()) {
    const html = fs.readFileSync(file, "utf8");
    if (/name="robots" content="noindex/.test(html)) continue;
    const rel = path.relative(dist, file);
    const title = decode((html.match(/<title>([^<]*)<\/title>/) || [])[1] || "");
    const desc = decode((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "");
    const og = decode((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || "");
    for (const [where, text] of [["title", title], ["description", desc], ["og:title", og], ["text", visible(html)]]) {
      const m = text.match(CODE);
      if (m) bad.push(`${rel} ${where}: "${text.slice(Math.max(0, m.index - 40), m.index + 40)}"`);
    }
  }
  assert.deepEqual(bad.slice(0, 40), [], `${bad.length} pages show a route code`);
});
