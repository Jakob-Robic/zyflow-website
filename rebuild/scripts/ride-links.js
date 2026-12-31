const routes = require("./ride-links.json");
const reading = require("./reading.json");
const assigned = new Set(Object.values(reading).flat());
// These three already have in-paragraph links in the road rules guides.
const inlineOnly = new Set(["riding-forest-roads-allowed", "cycling-rules-slovenia", "bike-rack-warning-sign-needed"]);

// Registry IDs, not URL slugs: Slovenian towns, guides and posts have their own paths.
function key(page) {
  return page.id.replace(/-(en|sl)$/, "");
}

function createRideLinks({ pages, pageLocales, hrefForPage, posts, escapeHtml }) {
  const catalogs = new Map();
  for (const locale of ["en", "sl"]) {
    const urls = new Map();
    for (const page of pages) {
      if (page.indexable && pageLocales(page).includes(locale)) {
        urls.set(key(page), hrefForPage(page.path, locale));
      }
    }
    const titles = new Map(posts.filter(p => p.status === "published" && p.lang === locale)
      .map(p => [p.translationKey, p.title]));
    // For new stories, only infer a primary route when the author has both
    // selected it and linked to its map in the copy. Never displace a selection.
    const recommendations = new Map(Object.entries(reading).map(([id, keys]) => [id, [...keys]]));
    const ordered = posts.filter(p => p.lang === locale && p.status === "published")
      .sort((a, b) => a.datePublished.localeCompare(b.datePublished) || a.translationKey.localeCompare(b.translationKey));
    for (const post of ordered) {
      if (assigned.has(post.translationKey) || inlineOnly.has(post.translationKey)) continue;
      for (const slug of post.relatedTours || []) {
        const parent = "tour-" + slug;
        const url = urls.get(parent);
        if (!url || !post.body.includes("](" + url + ")")) continue;
        const keys = recommendations.get(parent) || [];
        if (keys.length >= 3) continue;
        recommendations.set(parent, [...keys, post.translationKey]);
        break;
      }
    }
    catalogs.set(locale, { urls, titles, recommendations, publicPaths: new Set(urls.values()) });
  }

  return function render(html, page, locale) {
    const marker = "<!-- RIDE_LINKS -->";
    if (!html.includes(marker)) return html;
    const catalog = catalogs.get(locale);
    if (!catalog || !page.indexable) return html.replace(marker, "");
    const { urls, titles, recommendations, publicPaths } = catalog;
    const id = key(page);
    const sl = locale === "sl";

    // A guide must remain readable with the Journal or destinations switched off.
    if (page.guideKind === "guide") {
      html = html.replace(/<p>(?:(?:Read more|Preberi še): )?<a href="(\/(?:sl\/)?blog\/[^"]+)">[^<]+<\/a>\.<\/p>/g,
        (paragraph, path) => publicPaths.has(path) ? paragraph : "");
      html = html.replace(/<a href="(\/(?:sl\/)?(?:blog|cycling|kolesarjenje|tours)\/[^"]+)">([^<]+)<\/a>/g,
        (a, path, text) => publicPaths.has(path) ? a : text);
    }
    const main = html.split("<main>")[1]?.split("</main>")[0] || "";
    const used = new Set([urls.get(id)]);
    for (const match of main.matchAll(/<a\b[^>]*\bhref="([^"?#]+)"/g)) used.add(match[1]);
    const links = [];
    function add(target, label) {
      const url = urls.get(target);
      if (!url || !label || used.has(url)) return;
      used.add(url);
      links.push(`<li><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></li>`);
    }
    for (const [target, enLabel, slLabel] of routes[id] || []) {
      add(target, sl ? slLabel : enLabel);
    }
    // Preserve editorial order as scheduled posts go live. Never display future titles.
    for (const story of recommendations.get(id) || []) {
      add("blog-post-" + story, titles.get(story));
    }
    if (!links.length) return html.replace(marker, "");

    let heading = sl ? "Načrtuj izlet" : "Plan your ride";
    if (page.routeSlug || page.signedRouteSlug) heading = sl ? "Preden greš na pot" : "Before you ride";
    if (page.blogKind || page.guideKind || id.startsWith("business")) heading = sl ? "Preberi še" : "Further reading";
    if (page.translationKey === "kranjska-gora-villach") heading = sl ? "Izhodišče in izleti iz Beljaka" : "Starting point and optional rides from Villach";
    const compact = id === "home" || page.blogKind;
    const block = `<section class="ride-links${compact ? " ride-links--compact" : " container"}">
      <h2>${heading}</h2><ul>${links.join("")}</ul>
    </section>`;
    return html.replace(marker, () => block);
  };
}

module.exports = { createRideLinks };
