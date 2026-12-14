"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { textCopy, missingText, textCopyPath, alternateLinkTag, plainWords } = require("./text-copy");

function page(main, head = "") {
  return `<!doctype html><html lang="en"><head>
<title>Cycling in Bled | Zyflow</title>
<meta name="description" content="Plan a ride from Bled.">
<link rel="canonical" href="https://www.zyflow.eu/cycling/bled">
<link rel="alternate" hreflang="en" href="https://www.zyflow.eu/cycling/bled">
<link rel="alternate" hreflang="sl" href="https://www.zyflow.eu/sl/kolesarjenje/bled">
<link rel="alternate" hreflang="x-default" href="https://www.zyflow.eu/cycling/bled">
${head}</head><body><header><a href="/">Zyflow</a></header><main>${main}</main><footer>Footer text</footer></body></html>`;
}

function body(markdown) {
  return markdown.replace(/^---\n[\s\S]*?\n---\n\n/, "");
}

test("front matter carries the page's own title, address, language, date and translation", () => {
  const md = textCopy(page("<h1>Bled</h1>"), { updated: "2026-11-17" });
  assert.match(md, /^---\ntitle: "Cycling in Bled \| Zyflow"\n/);
  assert.match(md, /\ndescription: "Plan a ride from Bled\."\n/);
  assert.match(md, /\nurl: https:\/\/www\.zyflow\.eu\/cycling\/bled\n/);
  assert.match(md, /\nlanguage: en\n/);
  assert.match(md, /\nupdated: 2026-11-17\n/);
  assert.match(md, /\ntranslations:\n {2}sl: https:\/\/www\.zyflow\.eu\/sl\/kolesarjenje\/bled\n---\n/);
  assert.equal(md.includes("x-default"), false);
});

test("only <main> is copied: no site header or footer", () => {
  const md = body(textCopy(page("<p>Hello</p>")));
  assert.equal(md, "Hello\n");
});

test("headings, paragraphs, lists and links", () => {
  const md = body(
    textCopy(
      page(`<section><h2>Routes</h2><p>Ride the <a href="/tours/blejcanka">Blejčanka</a> <strong>loop</strong>.</p>
        <ul><li>One</li><li>Two<ul><li>Inner</li></ul></li></ul><ol><li>First</li><li>Second</li></ol></section>`)
    )
  );
  assert.equal(
    md,
    "## Routes\n\nRide the [Blejčanka](https://www.zyflow.eu/tours/blejcanka) **loop**.\n\n- One\n- Two\n  - Inner\n\n1. First\n2. Second\n"
  );
});

test("card facts split by the motif mark read as one line with separators", () => {
  const md = body(
    textCopy(
      page(`<article><div><span>Kranj → Bled</span><span>Gorenjska</span></div><h3>Blejčanka</h3>
        <div class="meta"><span>79 km</span><span class="motif" aria-hidden="true"></span><span>944 m</span><span class="motif" aria-hidden="true"></span><span>Touring</span></div>
        <a class="cta" href="/tours/blejcanka"><span>View route</span> </a></article>`)
    )
  );
  assert.equal(
    md,
    "Kranj → Bled Gorenjska\n\n### Blejčanka\n\n79 km · 944 m · Touring\n\n[View route](https://www.zyflow.eu/tours/blejcanka)\n"
  );
});

test("breadcrumbs become one line", () => {
  const md = body(
    textCopy(
      page(`<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><span class="motif" aria-hidden="true"></span><a href="/cycling">Places</a></li><li><span class="motif" aria-hidden="true"></span><span>Bled</span></li></ol></nav>`)
    )
  );
  assert.equal(md, "[Home](https://www.zyflow.eu/) › [Places](https://www.zyflow.eu/cycling) › Bled\n");
});

test("FAQ questions inside buttons are kept; plain buttons, forms, photos and scripts are not", () => {
  const md = body(
    textCopy(
      page(`<div class="faq__item"><h3><button aria-expanded="false"><span>Where is water?</span><span class="motif" aria-hidden="true"></span></button></h3><div><p>At 28 points.</p></div></div>
        <button type="button">Show on map</button><form><label>Email</label><input name="email"></form>
        <figure><picture><img src="/a.jpg" alt="Lake"></picture><figcaption>Bled Castle.</figcaption></figure>
        <script type="application/ld+json">{"@type":"Thing"}</script><noscript><p>No script</p></noscript>`)
    )
  );
  assert.equal(md, "### Where is water?\n\nAt 28 points.\n\n*Bled Castle.*\n");
});

test("what a screen reader skips is skipped; screen-reader-only text is kept", () => {
  const md = body(
    textCopy(
      page(`<div aria-hidden="true"><p>Mock browser bar</p></div><p hidden>Thanks, sent.</p>
        <table class="visually-hidden"><caption>Day high per month</caption><tr><th>Month</th><th>High</th></tr><tr><td>May</td><td>19°</td></tr></table>`)
    )
  );
  assert.equal(md, "**Day high per month**\n\n| Month | High |\n| --- | --- |\n| May | 19° |\n");
});

test("a button that only scrolls the page is left out; other in-page links keep their text", () => {
  const md = body(textCopy(page(`<a class="btn btn--primary" href="#routes">See the routes</a><p><a href="#s1">1. The short answer</a></p>`)));
  assert.equal(md, "1. The short answer\n");
});

test("a card wrapped in one link keeps its text and says where it leads", () => {
  const md = body(textCopy(page(`<a href="/legal-pages/terms"><h3>Terms</h3><p>The rules.</p></a>`)));
  assert.equal(md, "### Terms\n\nThe rules.\n\n<https://www.zyflow.eu/legal-pages/terms>\n");
});

test("missingText is empty for a complete copy and names what a broken copy lost", () => {
  const html = page(`<h1>Bled</h1><p>Pick a <em>valley</em> at the lake.</p><div aria-hidden="true">decoration</div>`);
  const md = textCopy(html);
  assert.deepEqual(missingText(html, md), []);
  assert.deepEqual(missingText(html, md.replace("at the lake.", "")), ["at the lake."]);
});

test("a page without <main> is an error, not an empty copy", () => {
  assert.throws(() => textCopy("<html><head></head><body><p>x</p></body></html>"), /no <main>/);
});

test("copy address: the page address plus .md; the home page is /index.md", () => {
  assert.equal(textCopyPath("/cycling/bled"), "/cycling/bled.md");
  assert.equal(textCopyPath("/"), "/index.md");
  assert.equal(textCopyPath(""), "/index.md");
  assert.equal(textCopyPath("/sl"), "/sl.md");
  assert.equal(textCopyPath("/sl/"), "/sl.md");
  assert.equal(textCopyPath("/tours/blejcanka?x=1"), "/tours/blejcanka.md");
  assert.equal(
    alternateLinkTag("https://www.zyflow.eu/cycling/bled.md"),
    '<link rel="alternate" type="text/markdown" href="https://www.zyflow.eu/cycling/bled.md" />'
  );
});

test("plainWords drops markdown marks and link targets", () => {
  assert.equal(plainWords("## Ride the [Blejčanka](https://x.y/z) **loop** ."), "Ride the Blejčanka loop.");
});

test("a carousel slide hidden until its turn is kept; other hidden content is not", () => {
  const md = body(textCopy(page(`
    <a class="slide" href="/tours/blejcanka"><h3>Blejčanka</h3><p>79 km</p></a>
    <a class="slide" href="/tours/locanka" aria-hidden="true" tabindex="-1"><h3>Ločanka</h3><p>64 km</p></a>
    <section aria-hidden="true"><a href="/video">Decorative video wall</a></section>
    <a href="#top" aria-hidden="true">Back to top</a>`)));
  assert.match(md, /### Blejčanka\n\n79 km\n\n<https:\/\/www\.zyflow\.eu\/tours\/blejcanka>/);
  assert.match(md, /### Ločanka\n\n64 km\n\n<https:\/\/www\.zyflow\.eu\/tours\/locanka>/);
  assert.equal(md.includes("Decorative"), false);
  assert.equal(md.includes("Back to top"), false);
});

test("a chart column says its label, and the chart its title, instead of loose bar values", () => {
  const html = page(`<ol aria-label="Average day high and wet days per month in Bled">
    <li aria-label="January: 5° day high, 10 wet days"><span aria-hidden="true"><strong>January</strong><span>5° day high</span></span><span>5°</span><span><span>Jan</span><span>J</span></span></li>
    <li aria-label="February: 7° day high, 9 wet days"><span>7°</span><span><span>Feb</span><span>F</span></span></li>
  </ol>
  <ul aria-label="Nearby"><li aria-label="Open the Bled page"><a href="/cycling/bled">Bled</a></li></ul>`);
  const md = textCopy(html);
  assert.match(md, /\*\*Average day high and wet days per month in Bled\*\*\n\n1\. January: 5° day high, 10 wet days\n2\. February: 7° day high, 9 wet days\n/);
  assert.equal(/Jan J|Feb F/.test(md), false);
  // An item with a link keeps its own text and link.
  assert.match(md, /- \[Bled\]\(https:\/\/www\.zyflow\.eu\/cycling\/bled\)/);
  assert.deepEqual(missingText(html, md), []);
  assert.deepEqual(missingText(html, md.replace("10 wet days", "")), ["January: 5° day high, 10 wet days"]);
});

test("a logo shown as a bare image gives its name; photos stay out", () => {
  const md = body(textCopy(page(`
    <div class="trust__item"><img src="/assets/images/partners/mapzs.svg" alt="Mapzs" /><p>Regional maps and route data</p></div>
    <picture><source srcset="a.avif"><img src="a.jpg" alt="Two cyclists on a mountain trail"></picture>
    <img src="/deco.svg" alt="">`)));
  assert.match(md, /Mapzs\n\nRegional maps and route data/);
  assert.equal(md.includes("Two cyclists"), false);
});

test("an FAQ question that is a bare button stands as a heading above its answer", () => {
  const md = body(textCopy(page(`<h2>Common questions</h2><div class="faq__item">
    <button class="faq__q" type="button" aria-expanded="true"><span>What is Zyflow?</span><span class="motif" aria-hidden="true"></span></button>
    <div class="faq__panel"><p>A free app for finding bike-friendly places.</p></div></div>`)));
  assert.match(md, /## Common questions\n\n### What is Zyflow\?\n\nA free app for finding bike-friendly places\./);
});
