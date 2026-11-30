#!/usr/bin/env node
/**
 * A map cover for a signed route that has no fitting photo: the route line drawn on the
 * map kit's land colour, with the kit's line widths and start and end markers, as a PNG.
 * No tiles and no API key: only the line from data.json. Called by
 * scripts/content-engine/route_photos.py (cover kind "map").
 *
 *   node rebuild/scripts/route-map-cover.js content/signed-routes/<slug>/data.json out.png
 */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const WIDTH = 1200;
const HEIGHT = 675;
// Cards crop the sides (about 3:2 on wide screens), so keep the line clear of them.
const PAD_X = 210;
const PAD_Y = 90;
const LAND = "#f0eee6"; // the map's land colour (tour-map.js fallback style)

async function render(dataFile, outFile) {
  const kit = await import(path.join(__dirname, "..", "assets", "design-system", "map", "map-kit.js"));
  const { route: style } = kit.tokens;
  const spec = style.variant.hero;
  const data = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  const line = Array.isArray(data.line) ? data.line : data.line.type === "MultiLineString" ? data.line.coordinates.flat() : data.line.coordinates;
  // Web Mercator, fitted into the frame with even padding.
  const project = ([lon, lat]) => [((lon + 180) / 360), (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2];
  const pts = line.map(project);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((WIDTH - 2 * PAD_X) / (maxX - minX || 1e-9), (HEIGHT - 2 * PAD_Y) / (maxY - minY || 1e-9));
  const ox = (WIDTH - (maxX - minX) * scale) / 2;
  const oy = (HEIGHT - (maxY - minY) * scale) / 2;
  const xy = (p) => [ox + (p[0] - minX) * scale, oy + (p[1] - minY) * scale];
  const d = pts.map((p, i) => `${i ? "L" : "M"}${xy(p).map((v) => v.toFixed(1)).join(" ")}`).join(" ");
  // The hero widths, doubled: the cover is shown at about half its size.
  const k = 2;
  const marker = (kind, p) => {
    // The kit's endpoint marker at twice its hero size, centred on the line's end.
    const svg = kit.markerSvg(kind, { size: kit.tokens.endpoint.size * k, shadow: true });
    const w = Number(svg.match(/width="([\d.]+)"/)[1]);
    const h = Number(svg.match(/height="([\d.]+)"/)[1]);
    const [x, y] = xy(p);
    return `<image href="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}"/>`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="100%" height="100%" fill="${LAND}"/>
  <path d="${d}" fill="none" stroke="${style.casingColor}" stroke-width="${spec.casingWidth * k}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${d}" fill="none" stroke="${style.color}" stroke-width="${spec.coreWidth * k}" stroke-linecap="round" stroke-linejoin="round"/>
  ${marker("start", pts[0])}
  ${marker("end", pts[pts.length - 1])}
</svg>`;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toFile(outFile);
}

if (require.main === module) {
  const [dataFile, outFile] = process.argv.slice(2);
  if (!dataFile || !outFile) {
    console.error("usage: node rebuild/scripts/route-map-cover.js <data.json> <out.png>");
    process.exit(1);
  }
  render(dataFile, outFile).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { render };
