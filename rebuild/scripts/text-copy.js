"use strict";

/**
 * Text copies: a markdown copy of a built page, for AI assistants and crawlers.
 *
 * The copy is made from the finished HTML of the page (its <main>), never from
 * a second template, so it cannot say anything the page does not say. What a
 * screen reader skips, the copy skips: decoration, mock-ups, icons, hidden
 * blocks. What is only for screen readers (the data table behind a chart, the
 * label that names a chart column or a logo) is kept. Photos, maps, forms and
 * plain buttons are left out.
 *
 * Two things a screen reader skips are kept, because the copy has no moving
 * parts: a link that is hidden only until its turn (carousel slides), and the
 * name of a logo shown as a bare image.
 *
 * build.js writes one copy per indexable page next to the site (see
 * textCopyFile) and fails the build when a copy is missing text of its page
 * (missingText). The middleware serves the copies (api/_lib/ai-text.js).
 */

const cheerio = require("cheerio");

/** Elements that never reach the copy, with everything inside them. */
const DROPPED_TAGS = new Set([
  "script", "style", "svg", "noscript", "template", "img", "picture", "source", "video", "audio",
  "iframe", "canvas", "map", "object", "embed", "form", "input", "select", "textarea", "label",
  "dialog", "head", "link", "meta",
]);

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "details", "dd", "div", "dl", "dt", "fieldset",
  "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main",
  "nav", "ol", "p", "pre", "section", "summary", "table", "ul", "caption", "thead", "tbody", "tfoot",
  "tr", "td", "th",
]);

const HEADING = /^h([1-6])$/;
/** The small mark the pages put between two facts ("79 km · 944 m"). */
const SEPARATOR = " · ";

function isElement(node) {
  return node && node.type === "tag";
}

function classList(node) {
  return String((node.attribs && node.attribs.class) || "").split(/\s+/).filter(Boolean);
}

function isSeparator(node) {
  return isElement(node) && classList(node).includes("motif");
}

/** A button that opens a panel carries the panel's heading (FAQ questions). Other buttons are controls. */
function isContentButton(node) {
  if (node.name !== "button") return false;
  if (node.attribs && node.attribs["aria-expanded"] != null) return true;
  for (let up = node.parent; up; up = up.parent) {
    if (isElement(up) && HEADING.test(up.name)) return true;
  }
  return false;
}

/** A real destination: a link to a page, not a jump within this one. */
function isPageLink(node) {
  const href = String((node.attribs && node.attribs.href) || "");
  return node.name === "a" && href !== "" && !href.startsWith("#");
}

/**
 * A logo or mark that stands for a name: an image with alt text that is not a
 * photo. The pages wrap every photo and screenshot in <picture>; a bare <img>
 * is a partner or funder logo.
 */
function isNamedImage(node) {
  if (node.name !== "img") return false;
  if (!String((node.attribs && node.attribs.alt) || "").trim()) return false;
  return !(node.parent && node.parent.name === "picture");
}

/** The label that replaces an item's visual pieces (a chart column: "January: 5° day high, 10 wet days"). */
function itemLabel(node) {
  if (node.name !== "li") return "";
  const label = String((node.attribs && node.attribs["aria-label"]) || "").trim();
  if (!label) return "";
  const hasLink = (parent) => (parent.children || []).some((child) => isElement(child) && (child.name === "a" || hasLink(child)));
  return hasLink(node) ? "" : label;
}

function isDropped(node) {
  if (!isElement(node)) return node.type !== "text";
  if (isNamedImage(node)) return false;
  if (DROPPED_TAGS.has(node.name)) return true;
  const attribs = node.attribs || {};
  if (attribs.hidden != null) return true;
  // Hidden from screen readers. A hidden link to a page is a carousel slide waiting for its turn: kept.
  if (attribs["aria-hidden"] === "true" && !isPageLink(node)) return true;
  if (node.name === "button" && !isContentButton(node)) return true;
  // "See the routes": a button that only scrolls down the same page.
  if (node.name === "a" && String(attribs.href || "").startsWith("#") && classList(node).includes("btn")) return true;
  return false;
}

function squash(text) {
  return String(text).replace(/\s+/g, " ");
}

/** Tidy one line: single spaces, no doubled or dangling separators. */
function tidy(text) {
  return squash(text)
    .replace(/(?:\s*·\s*){2,}/g, SEPARATOR)
    .replace(/^\s*·\s*/, "")
    .replace(/\s*·\s*$/, "")
    .replace(/\s+([,.;:!?])(?=\s|$)/g, "$1")
    .trim();
}

function absoluteHref(href, base) {
  if (!href || href.startsWith("#")) return "";
  if (/^(?:javascript|data):/i.test(href)) return "";
  try {
    return new URL(href, base).href;
  } catch {
    return "";
  }
}

function hasBlockChild(node) {
  return (node.children || []).some(
    (child) => isElement(child) && !isDropped(child) && !isSeparator(child) && (BLOCK_TAGS.has(child.name) || hasBlockChild(child))
  );
}

/** Inline text of a node's children. Neighbouring elements with nothing between them get a space. */
function inlineChildren(node, ctx) {
  let out = "";
  let previousWasElement = false;
  for (const child of node.children || []) {
    if (child.type === "text") {
      out += squash(child.data);
      previousWasElement = false;
      continue;
    }
    if (isSeparator(child)) {
      out += SEPARATOR;
      previousWasElement = false;
      continue;
    }
    if (isDropped(child)) continue;
    const piece = inlineNode(child, ctx);
    if (!piece) continue;
    if (previousWasElement && !/\s$/.test(out) && !/^\s/.test(piece)) out += " ";
    out += piece;
    previousWasElement = true;
  }
  return out;
}

function inlineNode(node, ctx) {
  const name = node.name;
  if (name === "br") return " ";
  if (name === "img") return tidy(node.attribs.alt);
  const inner = inlineChildren(node, ctx);
  const text = tidy(inner);
  if (!text) return BLOCK_TAGS.has(name) ? " " : "";
  if (name === "a") {
    const href = absoluteHref(node.attribs && node.attribs.href, ctx.base);
    return href ? `[${text}](${href})` : text;
  }
  if (name === "strong" || name === "b") return `**${text}**`;
  if (name === "em" || name === "i") return `*${text}*`;
  if (name === "code") return `\`${text}\``;
  // A block inside a line (a <div> in a card row) reads as its own phrase.
  if (BLOCK_TAGS.has(name)) return ` ${text} `;
  return inner;
}

function tableBlock(node, ctx) {
  const $ = ctx.$;
  const blocks = [];
  const caption = tidy($(node).children("caption").text());
  if (caption) blocks.push(`**${caption}**`);
  const rows = [];
  $(node).find("tr").each((_, tr) => {
    const cells = [];
    $(tr).children("th, td").each((__, cell) => {
      cells.push(tidy(inlineChildren(cell, ctx)).replace(/\|/g, "\\|"));
    });
    if (cells.length) rows.push(cells);
  });
  if (!rows.length) return blocks;
  const width = Math.max(...rows.map((row) => row.length));
  const line = (cells) => `| ${Array.from({ length: width }, (_, i) => cells[i] || "").join(" | ")} |`;
  const lines = [line(rows[0]), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`];
  for (const row of rows.slice(1)) lines.push(line(row));
  blocks.push(lines.join("\n"));
  return blocks;
}

function listBlock(node, ctx, depth) {
  const ordered = node.name === "ol";
  const lines = [];
  let number = 1;
  for (const item of node.children || []) {
    if (!isElement(item) || item.name !== "li" || isDropped(item)) continue;
    const nested = [];
    const own = { ...item, children: (item.children || []).filter((child) => {
      if (isElement(child) && (child.name === "ul" || child.name === "ol")) {
        nested.push(child);
        return false;
      }
      return true;
    }) };
    const text = tidy(itemLabel(item) || inlineChildren(own, ctx));
    if (text) lines.push(`${"  ".repeat(depth)}${ordered ? `${number++}.` : "-"} ${text}`);
    for (const sub of nested) lines.push(...listBlock(sub, ctx, depth + 1));
  }
  return lines;
}

function isBreadcrumb(node) {
  if (node.name !== "nav") return false;
  const label = String((node.attribs && node.attribs["aria-label"]) || "").toLowerCase();
  return classList(node).includes("crumbs") || label.includes("breadcrumb");
}

/** Blocks (paragraphs, headings, lists, tables) of one node, in page order. */
function blocksOf(node, ctx) {
  if (isDropped(node) || isSeparator(node)) return [];
  const name = node.name;
  const heading = HEADING.exec(name);
  if (heading) {
    const text = tidy(inlineChildren(node, ctx));
    return text ? [`${"#".repeat(Number(heading[1]))} ${text}`] : [];
  }
  if (name === "hr") return ["---"];
  if (name === "table") return tableBlock(node, ctx);
  if (name === "ul" || name === "ol") {
    const lines = listBlock(node, ctx, 0);
    if (!lines.length) return [];
    // A list that carries its own title ("Average day high and wet days per month in Bled").
    const label = tidy((node.attribs && node.attribs["aria-label"]) || "");
    return label ? [`**${label}**`, lines.join("\n")] : [lines.join("\n")];
  }
  if (isBreadcrumb(node)) {
    const crumbs = [];
    ctx.$(node).find("li").each((_, li) => {
      const text = tidy(inlineChildren(li, ctx));
      if (text) crumbs.push(text);
    });
    return crumbs.length ? [crumbs.join(" › ")] : [];
  }
  if (name === "button") {
    const text = tidy(inlineChildren(node, ctx));
    return text ? [`### ${text}`] : [];
  }
  if (name === "figcaption") {
    const text = tidy(inlineChildren(node, ctx));
    return text ? [`*${text}*`] : [];
  }
  if (name === "blockquote") {
    return childBlocks(node, ctx).map((block) => block.split("\n").map((line) => `> ${line}`).join("\n"));
  }
  if (name === "dt") {
    const text = tidy(inlineChildren(node, ctx));
    return text ? [`**${text}**`] : [];
  }
  if (name === "a" && hasBlockChild(node)) {
    // A whole card wrapped in a link: its text first, then where it leads.
    const blocks = childBlocks(node, ctx);
    const href = absoluteHref(node.attribs && node.attribs.href, ctx.base);
    if (blocks.length && href) blocks.push(`<${href}>`);
    return blocks;
  }
  if (!hasBlockChild(node)) {
    const text = tidy(BLOCK_TAGS.has(name) ? inlineChildren(node, ctx) : inlineNode(node, ctx));
    return text ? [text] : [];
  }
  return childBlocks(node, ctx);
}

/** Children as blocks; loose text and inline elements between blocks become a paragraph. */
function childBlocks(node, ctx) {
  const blocks = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const text = tidy(inlineChildren({ children: run }, ctx));
    if (text) blocks.push(text);
    run = [];
  };
  for (const child of node.children || []) {
    if (child.type === "text" || isSeparator(child)) {
      run.push(child);
      continue;
    }
    if (isDropped(child)) continue;
    // A question that opens its answer stands on its own line, as a heading.
    if (BLOCK_TAGS.has(child.name) || child.name === "button" || hasBlockChild(child)) {
      flush();
      blocks.push(...blocksOf(child, ctx));
    } else {
      run.push(child);
    }
  }
  flush();
  return blocks;
}

function yamlValue(value) {
  return JSON.stringify(String(value));
}

/** Facts read from the page's own <head>. */
function pageFacts($) {
  const canonical = $('head link[rel="canonical"]').attr("href") || "";
  const translations = {};
  $('head link[rel="alternate"][hreflang]').each((_, el) => {
    const lang = $(el).attr("hreflang");
    const href = $(el).attr("href");
    if (!lang || !href || lang === "x-default" || href === canonical) return;
    translations[lang] = href;
  });
  return {
    title: tidy($("head title").first().text()),
    description: tidy($('head meta[name="description"]').attr("content") || ""),
    url: canonical,
    language: $("html").attr("lang") || "",
    translations,
  };
}

/**
 * The markdown copy of one built page.
 * @param {string} html finished page HTML
 * @param {{ updated?: string }} [options] updated: the page's last content date (YYYY-MM-DD)
 */
function textCopy(html, options = {}) {
  const $ = cheerio.load(html);
  const facts = pageFacts($);
  const main = $("main").get(0);
  if (!main) throw new Error(`text copy: page has no <main>${facts.url ? ` (${facts.url})` : ""}`);
  const ctx = { $, base: facts.url || "https://www.zyflow.eu/" };
  const blocks = [];
  for (const block of childBlocks(main, ctx)) {
    // The same line twice in a row (a card repeating its own facts) is said once.
    if (block !== blocks[blocks.length - 1]) blocks.push(block);
  }

  const head = ["---"];
  if (facts.title) head.push(`title: ${yamlValue(facts.title)}`);
  if (facts.description) head.push(`description: ${yamlValue(facts.description)}`);
  if (facts.url) head.push(`url: ${facts.url}`);
  if (facts.language) head.push(`language: ${facts.language}`);
  if (options.updated) head.push(`updated: ${options.updated}`);
  const langs = Object.keys(facts.translations);
  if (langs.length) {
    head.push("translations:");
    for (const lang of langs) head.push(`  ${lang}: ${facts.translations[lang]}`);
  }
  head.push("---");
  return `${head.join("\n")}\n\n${blocks.join("\n\n")}\n`;
}

/** Text with markdown marks and link targets taken out, for comparing words only. */
function plainWords(text) {
  return String(text)
    .replace(/\]\([^)\s]*\)/g, " ")
    .replace(/<https?:[^>\s]*>/g, " ")
    .replace(/\\\|/g, "|")
    .replace(/[\\`*_#>|[\]]/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Text of the page's <main> that the copy does not hold. Empty when the copy is complete.
 * Walks the HTML on its own, so a converter bug that loses a paragraph is caught here.
 */
function missingText(html, markdown) {
  const $ = cheerio.load(html);
  const main = $("main").get(0);
  if (!main) return ["<main>"];
  const body = plainWords(String(markdown).replace(/^---\n[\s\S]*?\n---\n/, ""));
  const missing = [];
  const walk = (node) => {
    for (const child of node.children || []) {
      if (child.type === "text") {
        const words = plainWords(child.data).replace(/^[·\s]+|[·\s]+$/g, "");
        if (words && !body.includes(words)) missing.push(words);
        continue;
      }
      if (isSeparator(child) || isDropped(child)) continue;
      // The item's label stands in for its visual pieces; the label must be in the copy.
      const label = itemLabel(child);
      if (label) {
        const words = plainWords(label);
        if (words && !body.includes(words)) missing.push(words);
        continue;
      }
      walk(child);
    }
  };
  walk(main);
  return missing;
}

/** Where the copy of a page URL lives, as a path under the site root: /cycling/bled → /cycling/bled.md. */
function textCopyPath(urlPath) {
  const clean = String(urlPath || "/").split(/[?#]/)[0].replace(/\/+$/, "");
  return `${clean || "/index"}.md`;
}

/** The <link> that tells a reader of the HTML page where its text copy is. */
function alternateLinkTag(copyUrl) {
  return `<link rel="alternate" type="text/markdown" href="${copyUrl}" />`;
}

module.exports = {
  textCopy,
  missingText,
  textCopyPath,
  alternateLinkTag,
  plainWords,
};
