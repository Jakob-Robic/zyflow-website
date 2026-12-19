#!/usr/bin/env node
/**
 * Draw a journal post's hero image as a map from Zyflow route data, so a post
 * needs no photo and no image is reused across pages.
 *
 * Each post folder may hold map.json:
 *   {"routes": ["locanka", "d2-ratece-ljubljana"], "center": [46.24, 14.35], "radiusKm": 12}
 * routes are featured route slugs (rebuild/assets/gpx/<slug>.gpx) or signed route
 * slugs (content/signed-routes/<slug>/data.json). Without routes, center and
 * radiusKm frame the area. Every other route line in the frame is drawn faintly
 * for context. The look follows the map kit: route blue on a white casing, a green
 * start dot and a flag at the end.
 *
 * Usage: node rebuild/scripts/blog-map-hero.js [--force] [key ...]
 * Writes content/blog/<key>/images/hero.jpg (1800 x 1000) when it is missing.
 */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "..", "..");
const BLOG = path.join(ROOT, "content", "blog");
const GPX_DIR = path.join(ROOT, "rebuild", "assets", "gpx");
const SIGNED = path.join(ROOT, "content", "signed-routes");
const W = 1800;
const H = 1000;
// The frame is 1.8:1, but cards crop it to a square and the post hero to about
// 6:5. The route is fitted to the middle SAFE_W x H, so no crop cuts it.
const SAFE_W = 1200;
// Map kit (design-system/docs/map-kit.md), hero route variant drawn at 2x: a white
// casing under a route-blue core, a green start dot and a blue flag at the end.
const COLORS = {
  ground: "#eae6dc",
  context: "#d3cdbd",
  casing: "#ffffff",
  route: "#2f6fd6",
  start: "#355f2a",
};
const CASING = 20;
const CORE = 12;
const MARKER = 44;
const FLAG =
  "M4 15C4 15 5 14 8 14C11 14 13 16 16 16C19 16 20 15 20 15V3C20 3 19 4 16 4C13 4 11 2 8 2C5 2 4 3 4 3L4 22";

function readGpx(file) {
  const text = fs.readFileSync(file, "utf8");
  const points = [];
  const re = /<trkpt\b([^>]*)>/g;
  let match;
  while ((match = re.exec(text))) {
    const lat = /lat="([-\d.]+)"/.exec(match[1]);
    const lon = /lon="([-\d.]+)"/.exec(match[1]);
    if (lat && lon) points.push([Number(lon[1]), Number(lat[1])]);
  }
  return points;
}

function loadLines() {
  const lines = new Map();
  for (const name of fs.readdirSync(GPX_DIR)) {
    if (name.endsWith(".gpx")) lines.set(name.slice(0, -4), readGpx(path.join(GPX_DIR, name)));
  }
  for (const name of fs.readdirSync(SIGNED)) {
    const file = path.join(SIGNED, name, "data.json");
    if (!fs.existsSync(file)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Array.isArray(data.line) && data.line.length > 1) lines.set(name, data.line);
    } catch {
      // A route without a readable line is simply not drawn.
    }
  }
  return lines;
}

function frameFor(spec, lines) {
  const pts = (spec.routes || []).flatMap((slug) => lines.get(slug) || []);
  let minLon, maxLon, minLat, maxLat;
  if (pts.length) {
    minLon = Math.min(...pts.map((p) => p[0]));
    maxLon = Math.max(...pts.map((p) => p[0]));
    minLat = Math.min(...pts.map((p) => p[1]));
    maxLat = Math.max(...pts.map((p) => p[1]));
  } else {
    const [lat, lon] = spec.center || [46.33, 14.2];
    const r = Number(spec.radiusKm) || 20;
    const dLat = r / 111;
    const dLon = r / (111 * Math.cos((lat * Math.PI) / 180));
    minLon = lon - dLon;
    maxLon = lon + dLon;
    minLat = lat - dLat;
    maxLat = lat + dLat;
  }
  const midLat = (minLat + maxLat) / 2;
  const kx = Math.cos((midLat * Math.PI) / 180);
  let spanX = Math.max((maxLon - minLon) * kx, 0.01);
  let spanY = Math.max(maxLat - minLat, 0.01);
  // Pad 18% and fit the safe middle of the frame.
  spanX *= 1.36;
  spanY *= 1.36;
  if (spanX / spanY > SAFE_W / H) spanY = spanX / (SAFE_W / H);
  else spanX = spanY * (SAFE_W / H);
  spanX *= W / SAFE_W;
  const cx = ((minLon + maxLon) / 2) * kx;
  const cy = midLat;
  return (lon, lat) => [((lon * kx - cx) / spanX + 0.5) * W, (0.5 - (lat - cy) / spanY) * H];
}

function pathFor(points, project) {
  if (points.length < 2) return "";
  return points
    .map((p, i) => {
      const [x, y] = project(p[0], p[1]);
      return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join("");
}

function disc(x, y) {
  return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${MARKER / 2}" fill="#ffffff" filter="url(#lift)" />`;
}

function startMarker([x, y]) {
  return `${disc(x, y)}<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(MARKER * 0.42) / 2}" fill="${COLORS.start}" />`;
}

function endMarker([x, y]) {
  const size = MARKER * 0.62;
  const k = size / 24;
  return `${disc(x, y)}<path d="${FLAG}" transform="translate(${(x - size / 2).toFixed(1)} ${(y - size / 2).toFixed(1)}) scale(${k.toFixed(3)})" fill="none" stroke="${COLORS.route}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`;
}

function svgFor(spec, lines) {
  const project = frameFor(spec, lines);
  const main = new Set(spec.routes || []);
  const context = [];
  for (const [slug, pts] of lines) {
    if (main.has(slug)) continue;
    const d = pathFor(pts, project);
    if (d) context.push(`<path d="${d}" />`);
  }
  const routes = [];
  const markers = [];
  for (const slug of main) {
    const pts = lines.get(slug) || [];
    const d = pathFor(pts, project);
    if (!d) continue;
    routes.push(d);
    const start = project(pts[0][0], pts[0][1]);
    const end = project(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    // A loop ends where it starts: one marker, the start.
    if (Math.hypot(start[0] - end[0], start[1] - end[1]) > MARKER) markers.push(endMarker(end));
    markers.push(startMarker(start));
  }
  const center = spec.center ? project(spec.center[1], spec.center[0]) : null;
  // No route: the map kit's selected place, a white ring around a route-blue dot.
  const pin =
    !routes.length && center
      ? `<circle cx="${center[0].toFixed(1)}" cy="${center[1].toFixed(1)}" r="24" fill="#ffffff" filter="url(#lift)" /><circle cx="${center[0].toFixed(1)}" cy="${center[1].toFixed(1)}" r="16" fill="${COLORS.route}" />`
      : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><filter id="lift" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#18181b" flood-opacity="0.18" /></filter></defs>
  <rect width="${W}" height="${H}" fill="${COLORS.ground}" />
  <g stroke="${COLORS.context}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round">${context.join("")}</g>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    ${routes.map((d) => `<path d="${d}" stroke="${COLORS.casing}" stroke-width="${CASING}" />`).join("")}
    ${routes.map((d) => `<path d="${d}" stroke="${COLORS.route}" stroke-width="${CORE}" />`).join("")}
  </g>
  ${markers.join("")}${pin}
</svg>`;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const only = args.filter((arg) => !arg.startsWith("--"));
  const lines = loadLines();
  const keys = fs
    .readdirSync(BLOG)
    .filter((name) => !name.startsWith("_") && fs.existsSync(path.join(BLOG, name, "map.json")))
    .filter((name) => !only.length || only.includes(name));
  let made = 0;
  for (const key of keys) {
    const out = path.join(BLOG, key, "images", "hero.jpg");
    if (fs.existsSync(out) && !force) continue;
    const spec = JSON.parse(fs.readFileSync(path.join(BLOG, key, "map.json"), "utf8"));
    const missing = (spec.routes || []).filter((slug) => !lines.has(slug));
    if (missing.length) console.warn(`${key}: no line for ${missing.join(", ")}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await sharp(Buffer.from(svgFor(spec, lines))).jpeg({ quality: 82, mozjpeg: true }).toFile(out);
    made += 1;
  }
  console.log(`Drew ${made} map hero(s).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
