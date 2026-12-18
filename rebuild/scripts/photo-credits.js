/**
 * The photo credits page (/legal-pages/photo-credits): every third-party photo shown on a
 * published country, town, region or route page, with its author, licence and source. Built at build time from
 * the same data the pages use, so it never goes stale. The page is linked only from the
 * Terms (section 14); photos carry no credit on the pages themselves.
 */
const towns = require("./towns");
const signed = require("./signed-routes");
const regions = require("./regions");

const TEXT = {
  en: {
    title: "Photo credits",
    lede: "Photos on our country, town, region and route pages that come from other photographers, with their licences.",
    intro:
      "Most of these photos come from Wikimedia Commons. Each is used under the licence named next to it; follow the link to see the original and its full licence terms.",
    towns: "Towns",
    countries: "Countries",
    regions: "Regions",
    routes: "Routes",
    guides: "Guides",
    photo: "Photo",
  },
  sl: {
    title: "Avtorji fotografij",
    lede: "Fotografije drugih avtorjev na naših straneh držav, krajev, regij in poti, z njihovimi licencami.",
    intro:
      "Večina teh fotografij je iz zbirke Wikimedia Commons. Vsaka je uporabljena pod licenco, navedeno ob njej; povezava vodi do izvirnika in celotnih licenčnih pogojev.",
    towns: "Kraji",
    countries: "Države",
    regions: "Regije",
    routes: "Poti",
    guides: "Vodniki",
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

/** A country's own photo: its hub's hero (it also shows on the country's card on the main hub). */
function countrySection(lang) {
  const out = [];
  for (const country of towns.abroadCountries()) {
    if (!towns.TOWNS.some((town) => town.country_id === country.id && towns.townLangs(town).includes(lang))) continue;
    const photo = towns.countryPhoto(country.id, lang);
    if (!photo || !photo.author) continue;
    const name = (country.names && (country.names[lang] || country.names.en)) || country.id;
    out.push(`### ${md(name)}\n\n${line(photo.caption || name, photo)}`);
  }
  return out;
}

/** A region's own hero photo (it also shows on the region's card). */
function regionSection(lang) {
  const out = [];
  for (const region of regions.REGIONS.filter((entry) => regions.regionLangs(entry).includes(lang))) {
    const photo = region.photos && region.photos.hero;
    if (!photo || !photo.author) continue;
    const name = (region.names && (region.names[lang] || region.names.en)) || region.slug;
    out.push(`### ${md(name)}\n\n${line((lang === "en" ? photo.caption : photo[`caption_${lang}`]) || photo.caption || name, photo)}`);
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
    // The route's own photo under the intro (its cover or a sight photo it owns).
    const intro = signed.introPhotoIn(route, lang);
    if (intro && intro.author) lines.push(line(intro.caption || written.name || route.official_name, intro));
    // Sight photos the route page shows (a sight photo a town page owns is a plain card here).
    for (const sight of route.sights || []) {
      if (signed.ownsSightPhoto(route, sight) && sight.image.author) lines.push(line((lang !== "en" && sight.local_name) || sight.name, sight.image));
    }
    const name = written.name || route.code || route.official_name;
    if (lines.length) out.push(`### ${md(name)}\n\n${unique(lines).join("\n")}`);
  }
  return out;
}

/** Guide photos (published guides in this language only). */
function guideSection(lang) {
  if (!require("./pages").GUIDES_ARE_PUBLIC) return [];
  const guides = require("./guides");
  const out = [];
  for (const guide of guides.publishedGuides(lang)) {
    const lines = guides
      .guidePhotos(guide)
      .filter((photo) => photo.author)
      .map((photo) => line(photo.caption || guide.question, photo));
    if (lines.length) out.push(`### ${md(guide.question)}\n\n${unique(lines).join("\n")}`);
  }
  return out;
}

/** The page as legal markdown (same format as rebuild/legal-src/*.md). */
function photoCreditsMarkdown(lang) {
  const t = TEXT[lang] || TEXT.en;
  const parts = [`# ${t.title}`, t.intro];
  const townParts = townSection(lang);
  const countryParts = countrySection(lang);
  const regionParts = regionSection(lang);
  const routeParts = routeSection(lang);
  if (townParts.length) parts.push(`## ${t.towns}`, ...townParts);
  if (countryParts.length) parts.push(`## ${t.countries}`, ...countryParts);
  if (regionParts.length) parts.push(`## ${t.regions}`, ...regionParts);
  if (routeParts.length) parts.push(`## ${t.routes}`, ...routeParts);
  const guideParts = guideSection(lang);
  if (guideParts.length) parts.push(`## ${t.guides}`, ...guideParts);
  return parts.join("\n\n") + "\n";
}

module.exports = { photoCreditsMarkdown, TEXT };
