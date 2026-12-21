#!/usr/bin/env node
/**
 * Render a journal post's hero as a real map: the post's routes from Zyflow data
 * drawn on the OpenFreeMap base map (the same free base map the route pages fall
 * back to), in a headless Chromium. Replaces the flat drawing of blog-map-hero.js.
 *
 * Reads content/blog/<key>/map.json ({"routes": [...], "center": [lat, lon], "radiusKm": n}); an
 * optional "frame": {"center", "radiusKm"} frames a part of the routes, so posts sharing a route
 * still get their own image
 * and writes content/blog/<key>/images/hero.jpg (1800 x 1000). Posts whose hero is a
 * photo (hero.licence other than "own") or a statement cover (hero.src other than
 * images/hero.jpg, see blog-cover-render.js) are skipped.
 *
 * Needs playwright-core and a Playwright Chromium; it is not a site dependency, so
 * point PLAYWRIGHT_CORE at an install, e.g.
 *   PLAYWRIGHT_CORE=/tmp/render/node_modules/playwright-core node rebuild/scripts/blog-map-render.js [key ...]
 */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "..", "..");
const BLOG = path.join(ROOT, "content", "blog");
const GPX_DIR = path.join(ROOT, "rebuild", "assets", "gpx");
const SIGNED = path.join(ROOT, "content", "signed-routes");
const VENDOR = path.join(ROOT, "rebuild", "assets", "vendor", "maplibre-gl");
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const W = 1800;
const H = 1000;
// Cards crop the frame to a square and the post hero to about 6:5: keep the
// route inside the middle 1200 px.
const SIDE = (W - 1200) / 2;

function readGpx(file) {
  const text = fs.readFileSync(file, "utf8");
  const out = [];
  const re = /<trkpt\b([^>]*)>/g;
  let m;
  while ((m = re.exec(text))) {
    const lat = /lat="([-\d.]+)"/.exec(m[1]);
    const lon = /lon="([-\d.]+)"/.exec(m[1]);
    if (lat && lon) out.push([Number(lon[1]), Number(lat[1])]);
  }
  return out;
}

function line(slug) {
  const gpx = path.join(GPX_DIR, `${slug}.gpx`);
  if (fs.existsSync(gpx)) return readGpx(gpx);
  const data = path.join(SIGNED, slug, "data.json");
  if (fs.existsSync(data)) {
    const d = JSON.parse(fs.readFileSync(data, "utf8"));
    if (Array.isArray(d.line)) return d.line;
  }
  return [];
}

function isPhotoHero(key) {
  const md = fs.readFileSync(path.join(BLOG, key, "en.md"), "utf8");
  const hero = /\nhero:\n((?:  .*\n)+)/.exec(md);
  if (!hero) return false;
  return /licence:\s*(?!own\b)\S+/.test(hero[1]) || !/src:\s*images\/hero\.jpg\b/.test(hero[1]);
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(VENDOR, "maplibre-gl.css")}">
<script src="${path.join(VENDOR, "maplibre-gl.js")}"></script>
<style>html,body,#m{margin:0;width:${W}px;height:${H}px}
.mk{width:44px;height:44px;border-radius:50%;background:#fff;box-shadow:0 2px 8px rgba(24,24,27,.28);display:grid;place-items:center}
.mk i{width:18px;height:18px;border-radius:50%;background:#355f2a;display:block}
.maplibregl-ctrl-attrib,.maplibregl-ctrl-logo{display:none!important}</style></head>
<body><div id="m"></div></body></html>`;

async function render(page, spec) {
  const lines = (spec.routes || []).map(line).filter((l) => l.length > 1);
  return page.evaluate(
    async ({ lines, spec, STYLE, W, H, SIDE }) => {
      const style = await (await fetch(STYLE)).json();
      // A calmer base: no POI icons, no house numbers.
      style.layers = style.layers.filter((l) => !/^poi|housenumber/.test(l.id));
      document.getElementById("m").innerHTML = "";
      const map = new maplibregl.Map({ container: "m", style, interactive: false, attributionControl: false, fadeDuration: 0, preserveDrawingBuffer: true });
      await new Promise((r) => map.once("load", r));
      let bounds;
      const box = (center, radiusKm) => {
        const [lat, lon] = center;
        const r = Number(radiusKm) || 10;
        const dLat = r / 111;
        const dLon = r / (111 * Math.cos((lat * Math.PI) / 180));
        return new maplibregl.LngLatBounds([lon - dLon, lat - dLat], [lon + dLon, lat + dLat]);
      };
      if (spec.frame) {
        bounds = box(spec.frame.center, spec.frame.radiusKm);
      } else if (lines.length) {
        const all = lines.flat();
        bounds = all.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(all[0], all[0]));
      } else {
        const [lat, lon] = spec.center || [46.33, 14.2];
        const r = Number(spec.radiusKm) || 10;
        const dLat = r / 111;
        const dLon = r / (111 * Math.cos((lat * Math.PI) / 180));
        bounds = new maplibregl.LngLatBounds([lon - dLon, lat - dLat], [lon + dLon, lat + dLat]);
      }
      map.fitBounds(bounds, { padding: { top: 110, bottom: 110, left: SIDE + 90, right: SIDE + 90 }, duration: 0, maxZoom: 14 });
      const labels = (map.getStyle().layers.find((l) => l.type === "symbol") || {}).id;
      if (!lines.length && Number((spec.frame || spec).radiusKm || 10) <= 40) {
        const pin = document.createElement("div");
        pin.className = "mk";
        pin.innerHTML = "<i></i>";
        new maplibregl.Marker({ element: pin }).setLngLat(bounds.getCenter()).addTo(map);
      }
      if (lines.length) {
        map.addSource("r", { type: "geojson", data: { type: "FeatureCollection", features: lines.map((c) => ({ type: "Feature", geometry: { type: "LineString", coordinates: c } })) } });
        map.addLayer({ id: "case", type: "line", source: "r", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 13 } }, labels);
        map.addLayer({ id: "core", type: "line", source: "r", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#2f6fd6", "line-width": 7 } }, labels);
        const first = lines[0];
        const el = document.createElement("div");
        el.className = "mk";
        el.innerHTML = "<i></i>";
        new maplibregl.Marker({ element: el }).setLngLat(first[0]).addTo(map);
        const end = first[first.length - 1];
        const far = Math.hypot(end[0] - first[0][0], end[1] - first[0][1]) > 0.004;
        if (far) {
          const fl = document.createElement("div");
          fl.className = "mk";
          fl.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2f6fd6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15C4 15 5 14 8 14C11 14 13 16 16 16C19 16 20 15 20 15V3C20 3 19 4 16 4C13 4 11 2 8 2C5 2 4 3 4 3L4 22"/></svg>';
          new maplibregl.Marker({ element: fl }).setLngLat(end).addTo(map);
        }
      }
      await new Promise((r) => {
        const done = () => (map.loaded() && map.areTilesLoaded() ? r() : map.once("idle", r));
        map.once("idle", done);
      });
      return true;
    },
    { lines, spec, STYLE, W, H, SIDE }
  );
}

async function main() {
  const lib = process.env.PLAYWRIGHT_CORE;
  if (!lib) throw new Error("Set PLAYWRIGHT_CORE to a playwright-core install (see the header of this file).");
  const { chromium } = require(lib);
  const want = process.argv.slice(2);
  const keys = (want.length ? want : fs.readdirSync(BLOG)).filter((k) => !k.startsWith("_") && fs.existsSync(path.join(BLOG, k, "map.json")));
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const html = path.join(require("os").tmpdir(), "zyflow-blog-map.html");
  fs.writeFileSync(html, PAGE);
  await page.goto(`file://${html}`);
  let n = 0;
  for (const key of keys) {
    if (isPhotoHero(key)) continue;
    const spec = JSON.parse(fs.readFileSync(path.join(BLOG, key, "map.json"), "utf8"));
    await render(page, spec);
    await page.waitForTimeout(400);
    const png = await page.screenshot({ type: "png" });
    const out = path.join(BLOG, key, "images", "hero.jpg");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await sharp(png).jpeg({ quality: 82, mozjpeg: true }).toFile(out);
    n += 1;
    process.stdout.write(`${key}\n`);
  }
  await browser.close();
  console.log(`Rendered ${n} map hero(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
