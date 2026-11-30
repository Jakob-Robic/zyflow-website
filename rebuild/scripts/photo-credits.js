/**
 * The photo credits page (/legal-pages/photo-credits): every third-party photo shown on a
 * published town or route page, with its author, licence and source. Built at build time from
 * the same data the pages use, so it never goes stale. The page is linked only from the
 * Terms (section 14); photos carry no credit on the pages themselves.
 */
const towns = require("./towns");
const signed = require("./signed-routes");

const TEXT = {
  en: {
    title: "Photo credits",
    lede: "Photos on our town and route pages that come from other photographers, with their licences.",
    intro:
      "Most of these photos come from Wikimedia Commons. Each is used under the licence named next to it; follow the link to see the original and its full licence terms.",
    towns: "Towns",
    routes: "Routes",
    photo: "Photo",
  },
  sl: {
    title: "Avtorji fotografij",
    lede: "Fotografije drugih avtorjev na naših straneh krajev in poti, z njihovimi licencami.",
    intro:
      "Večina teh fotografij je iz zbirke Wikimedia Commons. Vsaka je uporabljena pod licenco, navedeno ob njej; povezava vodi do izvirnika in celotnih licenčnih pogojev.",
    towns: "Kraji",
    routes: "Poti",
    photo: "Fotografija",
  },
};

const md = (value) => String(value == null ? "" : value).replace(/([\\[\]*_`])/g, "\\$1");

function line(subject, image) {
  const author = image.source ? `[${md(image.author)}](${image.source})` : md(image.author);
  const licence = image.licence_url ? `[${md(image.licence)}](${image.licence_url})` : md(image.licence);
  return `- ${md(String(subject).replace(/\.\s*$/, ""))}: ${author}, ${licence}`;
}

function unique(lines) {
  return [...new Set(lines)];
}

function townSection(lang) {
  const out = [];
  for (const town of towns.TOWNS.filter((entry) => towns.townLangs(entry).includes(lang))) {
    const lines = [];
    for (const photo of town.photos || []) {
      if (photo.author) lines.push(line(photo[`caption_${lang}`] || photo.caption || town.name, photo));
    }
    for (const sight of town.sights || []) {
      if (sight.image && sight.image.author) lines.push(line((lang !== "en" && sight.local_name) || sight.name, sight.image));
    }
    if (lines.length) out.push(`### ${md(town.name)}\n\n${unique(lines).join("\n")}`);
  }
  return out;
}

function routeSection(lang) {
  const out = [];
  for (const route of signed.ROUTES.filter((entry) => signed.routeLangs(entry).includes(lang))) {
    const written = route.text[lang] || {};
    const lines = [];
    // The cover (route cards, share image); a map cover is our own drawing and needs no credit.
    const cover = signed.routeCover(route);
    if (cover && cover.author) lines.push(line(cover[`caption_${lang}`] || cover.caption || written.name || route.official_name, cover));
    // Towns along the route show their town page's hero photo.
    for (const stop of route.towns || []) {
      const town = towns.TOWNS.find((entry) => (entry.area_code || entry.slug) === stop.area_code && towns.townLangs(entry).includes(lang));
      const photo = town && town.heroPhoto;
      if (photo && photo.author) lines.push(line(photo[`caption_${lang}`] || photo.caption || town.name, photo));
    }
    // The town photo under the intro.
    const intro = signed.introPhotoIn(route, lang);
    if (intro && intro.author) lines.push(line(intro.caption || written.name || route.official_name, intro));
    for (const sight of route.sights || []) {
      if (sight.image && sight.image.author) lines.push(line((lang !== "en" && sight.local_name) || sight.name, sight.image));
    }
    const name = written.name || route.code || route.official_name;
    if (lines.length) out.push(`### ${md(name)}\n\n${unique(lines).join("\n")}`);
  }
  return out;
}

/** The page as legal markdown (same format as rebuild/legal-src/*.md). */
function photoCreditsMarkdown(lang) {
  const t = TEXT[lang] || TEXT.en;
  const parts = [`# ${t.title}`, t.intro];
  const townParts = townSection(lang);
  const routeParts = routeSection(lang);
  if (townParts.length) parts.push(`## ${t.towns}`, ...townParts);
  if (routeParts.length) parts.push(`## ${t.routes}`, ...routeParts);
  return parts.join("\n\n") + "\n";
}

module.exports = { photoCreditsMarkdown, TEXT };
