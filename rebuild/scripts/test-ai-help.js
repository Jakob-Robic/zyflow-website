/**
 * The help page for Zyflow in AI assistants (/ai, /sl/ai): off by default, and complete in both
 * languages when it is on.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const cheerio = require("cheerio");
const { tempDir } = require("./test-temp");

const BUILD = path.join(__dirname, "build.js");
const ORIGIN = "https://www.zyflow.eu";

const pageIds = (flag) => {
  const env = { ...process.env };
  delete env.AI_HELP_PUBLIC;
  if (flag) env.AI_HELP_PUBLIC = flag;
  const code = `console.log(JSON.stringify(require(${JSON.stringify(path.join(__dirname, "pages.js"))}).PAGES.map((p) => p.id)))`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env, encoding: "utf8", maxBuffer: 1e8 }));
};

test("the page exists only while it is switched on", () => {
  const { AI_HELP_PUBLIC } = require("./pages");
  assert.equal(pageIds("").includes("ai-help"), AI_HELP_PUBLIC);
  assert.equal(pageIds("false").includes("ai-help"), false);
  assert.equal(pageIds("true").includes("ai-help"), true);
});

test("on: both languages, links, copy buttons, sitemap and llms.txt", () => {
  const dist = tempDir("zyflow-ai-help-dist-");
  execFileSync(process.execPath, [BUILD], {
    env: { ...process.env, REBUILD_DIST: dist, MAPTILER_KEY: "", AI_HELP_PUBLIC: "true", SITE_INDEX: "true" },
    stdio: "pipe",
  });
  const read = (rel) => fs.readFileSync(path.join(dist, rel), "utf8");
  const texts = {};
  for (const [lang, rel, url] of [["en", "ai.html", `${ORIGIN}/ai`], ["sl", "sl/ai.html", `${ORIGIN}/sl/ai`]]) {
    const html = read(rel);
    const $ = cheerio.load(html);
    assert.equal($("link[rel=canonical]").attr("href"), url);
    assert.equal($("h1").length, 1);
    assert.match(html, /"@type":\s*"BreadcrumbList"/);

    // Every Copy button has a text to copy, and the address is the public one, never a test address.
    const rows = $("[data-ai-copy]").map((_, el) => $(el).closest("[data-ai-row]").find("[data-ai-text]").text().trim()).get();
    assert.equal(rows.length, 5);
    assert.ok(rows.every(Boolean));
    assert.equal(rows[4], "https://mcp.zyflow.eu/mcp");
    assert.deepEqual([...new Set(html.match(/https:\/\/mcp\.zyflow\.eu[^"'<\s]*/g))], ["https://mcp.zyflow.eu/mcp"]);

    // Links to a place on this page, and to the privacy section, arrive somewhere.
    $("main a[href^='#']").each((_, a) => assert.equal($($(a).attr("href")).length, 1, $(a).attr("href")));
    const [file, id] = $("[data-i18n='aiHelp.answers.privacy']").attr("href").split("#");
    assert.equal(cheerio.load(read(`${file.replace(/^\//, "")}.html`))(`[id="${id}"]`).length, 1, `${file}#${id}`);

    // The switch: one assistant picked, its steps shown.
    assert.equal($("[data-ai-pick][aria-pressed=true]").attr("data-ai-pick"), $("[data-ai-steps]:not([hidden])").attr("data-ai-steps"));
    texts[lang] = $("main [data-i18n], main [data-i18n-html]").map((_, el) => $(el).text().trim()).get();
    assert.match(read("sitemap.xml"), new RegExp(`<loc>${url}</loc>`));
  }
  assert.match(read("llms.txt"), /\[Zyflow in ChatGPT and Claude\]\(https:\/\/www\.zyflow\.eu\/ai\)/);

  // Nothing on the Slovenian page was left in English, apart from names.
  assert.equal(texts.en.length, texts.sl.length);
  assert.deepEqual(texts.en.filter((text, i) => text === texts.sl[i]), []);
});
