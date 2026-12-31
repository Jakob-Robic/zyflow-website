const test = require("node:test");
const assert = require("node:assert/strict");
const { PAGES, pageLocales, hrefForPage } = require("./pages");
const { loadBlog } = require("./blog");
const { createRideLinks } = require("./ride-links");
const reading = require("./reading.json");
const places = require("./ride-links.json");

const layout = "<main><!-- RIDE_LINKS --></main>";
const escapeHtml = s => s.replaceAll("&", "&amp;");
const setup = (pages, posts) => createRideLinks({ pages, posts, pageLocales, hrefForPage, escapeHtml });

test("curated sources and targets exist in both languages and fit their slots", () => {
  const { posts, pages } = loadBlog(undefined, { today: "2026-12-29" });
  const targets = [...PAGES.filter(p => !p.blogKind), ...pages.map(p => ({ ...p, indexable: true }))];
  const render = setup(targets, posts);
  for (const locale of ["en", "sl"]) {
    const byId = new Map(targets.filter(p => pageLocales(p).includes(locale))
      .map(p => [p.id.replace(/-(en|sl)$/, ""), p]));
    for (const id of new Set([...Object.keys(places), ...Object.keys(reading)])) {
      const source = byId.get(id);
      assert.ok(source, id);
      const html = render(layout, source, locale);
      const stories = reading[id] || [];
      assert.ok(stories.length <= 3, id);
      const ids = [...(places[id] || []).map(([key]) => key), ...stories.map(k => "blog-post-" + k)];
      assert.equal(new Set(ids).size, ids.length);
      for (const target of ids) {
        const page = byId.get(target);
        assert.ok(page, target);
        const href = hrefForPage(page.path, locale);
        assert.ok(html.includes('href="' + href + '"'), id + " → " + href);
      }
    }
  }
});

test("hidden sections and scheduled articles do not produce links or empty blocks", () => {
  const render = setup([], []);
  assert.equal(render(layout, { id: "town-bled-en", indexable: true }, "en"), "<main></main>");
  const guide = layout.replace("<main>", '<main><p>Read more: <a href="/blog/example">Future</a>.</p><a href="/cycling/bled">Bled</a>');
  for (const prefix of ["Read more: ", "Preberi še: ", ""]) {
    assert.equal(render(guide.replace("Read more: ", prefix),
      { id: "guide-test-en", indexable: true, guideKind: "guide" }, "en"), "<main>Bled</main>");
  }
});

test("new article links follow release, author choice, locale and existing links", () => {
  const route = { id: "tour-example", routeSlug: "example", path: "/tours/example", indexable: true };
  const page = { id: "blog-post-example-en", path: "/blog/example", locales: ["en"], indexable: true };
  const post = { title: "Ride & return", translationKey: "example", datePublished: "2026-12-23",
    status: "published", lang: "en", relatedTours: ["example"], body: "[map](/tours/example)" };
  const render = setup([route, page], [post]);
  assert.match(render(layout, route, "en"), /href="\/blog\/example">Ride &amp; return/);
  assert.equal(render(layout, route, "sl"), "<main></main>");
  const linked = layout.replace("<main>", '<main><a href="/blog/example">Read</a>');
  assert.equal(render(linked, route, "en").match(/href=/g).length, 1);
  for (const patch of [{ status: "scheduled" }, { relatedTours: [] }, { body: "" }]) {
    assert.equal(setup([route, page], [{ ...post, ...patch }])(layout, route, "en"), "<main></main>");
  }
});
