#!/usr/bin/env node
/**
 * Render a journal post's statement cover: the brand book's deck statement layout
 * (sand, mono eyebrow, the post's own pull quote in Tanker, wordmark), one image per
 * language. For posts with no place to photograph (rules, how-to, business).
 *
 * For each key it reads content/blog/<key>/<lang>.md, takes the first "> " pull quote
 * and the first tag's label from _taxonomy.yml, writes images/cover-<lang>.jpg
 * (1800 x 1000) plus a square images/card-<lang>.jpg (1000 x 1000) for the cards, and
 * points that language's hero at them (credit Zyflow, licence own).
 * With --write it also replaces the hero block in the markdown; without it, it only
 * renders the images.
 *
 * Needs Google Chrome (headless) and sharp.
 *   node rebuild/scripts/blog-cover-render.js --write key [key ...]
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { pathToFileURL } = require("url");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "..", "..");
const BLOG = path.join(ROOT, "content", "blog");
const DS = path.join(ROOT, "rebuild", "assets", "design-system");
const CHROME =
  process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 1800;
const H = 1000;
const LANGS = ["en", "sl"];
const JOURNAL = { en: "Journal", sl: "Dnevnik" };
const ALT = {
  en: (q) => `Zyflow Journal cover with the line: ${q}`,
  sl: (q) => `Naslovnica Dnevnika Zyflow z vrstico: ${q}`,
};

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const url = (rel) => pathToFileURL(path.join(DS, rel)).href;

function tagLabels() {
  const yml = fs.readFileSync(path.join(BLOG, "_taxonomy.yml"), "utf8");
  const out = {};
  const re = /- id: ([\w-]+)\n(?:\s+\w+:.*\n)*?\s+label: \{ en: ([^,]+), sl: ([^}]+) \}/g;
  let m;
  while ((m = re.exec(yml))) out[m[1]] = { en: m[2].trim(), sl: m[3].trim() };
  return out;
}

function read(key, lang) {
  const file = path.join(BLOG, key, `${lang}.md`);
  const md = fs.readFileSync(file, "utf8");
  const quote = (/^> (.+)$/m.exec(md) || [])[1];
  const tags = /\ntags:\n((?:\s+- .*\n)+)/.exec(md);
  const tag = tags ? /- ([\w-]+)/.exec(tags[1])[1] : null;
  return { file, md, quote: quote && quote.trim(), tag };
}

const SHAPES = {
  cover: { w: W, h: H, pad: "120px 144px", size: 128, maxH: 420, maxW: 1460, eb: 30, logo: 190, logoAt: "left:144px;bottom:96px" },
  card: { w: 1000, h: 1000, pad: "96px", size: 112, maxH: 480, maxW: 808, eb: 26, logo: 170, logoAt: "left:96px;bottom:96px" },
};

function page(eyebrow, quote, s) {
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:T;src:url(${url("fonts/Tanker-Regular.woff2")})}
@font-face{font-family:M;src:url(${url("fonts/CourierPrime-400.woff2")})}
*{margin:0;box-sizing:border-box}
html,body{width:${s.w}px;height:${s.h}px;overflow:hidden;background:#F9F8F4;color:#18181B}
.box{position:absolute;inset:0;padding:${s.pad};display:flex;flex-direction:column;justify-content:center;gap:48px}
.eb{font:400 ${s.eb}px/1 M;text-transform:uppercase;letter-spacing:.04em;color:#71717A;white-space:nowrap}
.q{font-family:T;font-size:${s.size}px;line-height:1.02;letter-spacing:-.01em;text-transform:uppercase;max-width:${s.maxW}px}
.wm{position:absolute;${s.logoAt};width:${s.logo}px}
</style><body><div class="box"><div class="eb">${esc(eyebrow)}</div><div class="q" id="q">${esc(quote)}</div></div>
<img class="wm" src="${url("logos/zyflow-wordmark.svg")}" alt="">
<script>document.fonts.ready.then(()=>{const q=document.getElementById("q");let s=${s.size};
while(s>56&&(q.scrollHeight>${s.maxH}||q.scrollWidth>q.clientWidth)){s-=4;q.style.fontSize=s+"px"}})</script></body>`;
}

async function render(html, out, s) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cover-"));
  const file = path.join(tmp, "c.html");
  const png = path.join(tmp, "c.png");
  fs.writeFileSync(file, html);
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--allow-file-access-from-files",
      "--virtual-time-budget=4000",
      `--window-size=${s.w},${s.h}`,
      `--screenshot=${png}`,
      pathToFileURL(file).href,
    ],
    { stdio: "ignore" }
  );
  await sharp(png).resize(s.w, s.h).jpeg({ quality: 82, mozjpeg: true }).toFile(out);
  fs.rmSync(tmp, { recursive: true, force: true });
}

function heroBlock(lang, quote) {
  const alt = ALT[lang](quote).replace(/"/g, '\\"');
  return `hero:\n  src: images/cover-${lang}.jpg\n  card: images/card-${lang}.jpg\n  alt: "${alt}"\n  credit: Zyflow\n  licence: own\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const keys = args.filter((a) => !a.startsWith("--"));
  if (!keys.length) throw new Error("Give one or more post keys.");
  const labels = tagLabels();
  for (const key of keys) {
    for (const lang of LANGS) {
      const post = read(key, lang);
      if (!post.quote) throw new Error(`${key}/${lang}.md has no "> " pull quote`);
      const label = post.tag && labels[post.tag] ? labels[post.tag][lang] : "";
      const eyebrow = label ? `${JOURNAL[lang]} · ${label}` : JOURNAL[lang];
      const dir = path.join(BLOG, key, "images");
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, shape] of Object.entries(SHAPES)) {
        await render(page(eyebrow, post.quote, shape), path.join(dir, `${name}-${lang}.jpg`), shape);
      }
      if (write) {
        if (!/\nhero:\n(?:  .*\n)+/.test(post.md)) throw new Error(`${key}/${lang}.md has no hero block`);
        const next = post.md.replace(/\nhero:\n(?:  .*\n)+/, `\n${heroBlock(lang, post.quote)}`);
        fs.writeFileSync(post.file, next);
      }
      console.log(`${key} ${lang}: ${eyebrow}`);
    }
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
