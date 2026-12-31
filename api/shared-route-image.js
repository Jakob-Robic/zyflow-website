'use strict';

/**
 * GET /r/:id/share.png  1200 × 630, what a chat or a feed shows for the link
 * GET /r/:id/map.png    the ride's map, 300 × 400 at 2x (the page without WebGL; the first assistant card)
 * GET /r/:id/wide.png   the ride's map, 340 × 168 at 2x (the first assistant card on a phone)
 * GET /r/:id/card.png   the ride's map, 256 × 264 at 2x (the assistant's card)
 * GET /r/:id/strip.png  the ride's map, 340 × 124 at 2x (the same card on a phone)
 * (rewritten here in vercel.json; drawn in _notes/drawings-2026-12-22-shared-route/round-2)
 */
const fs = require('fs');
const { loadRoute, ownOrigin, kmText, mText, BIKES } = require('./_lib/shared-route');
const { routeMap, xml, FONT } = require('./_lib/route-map');

const DS = '/assets/design-system';
let kit = null;

/** The renderer, our fonts and the wordmark: once per instance. */
function loadKit(req) {
  if (kit) return kit;
  const get = async (p) => {
    const res = await fetch(`${ownOrigin(req)}${DS}${p}`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`${p} ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  kit = (async () => {
    const { initWasm, Resvg } = require('@resvg/resvg-wasm');
    const [logo, ...fonts] = await Promise.all([
      get('/logos/zyflow-wordmark.svg'),
      ...['Tanker-Regular', 'DMSans', 'CourierPrime-400'].map((f) => get(`/fonts/${f}.woff2`)),
      initWasm(fs.readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'))),
    ]);
    return { Resvg, fonts: fonts.filter(Boolean), logo: Buffer.from(logo).toString('utf8') };
  })();
  kit.catch(() => { kit = null; });
  return kit;
}

/** The title in one or two lines, broken after "to" as on the page. */
function titleLines(route) {
  if (route.end) return [`${route.start} to`, route.end];
  const words = route.title.split(' ');
  if (route.title.length <= 18 || words.length < 2) return [route.title];
  let i = 1;
  while (i < words.length - 1 && words.slice(0, i + 1).join(' ').length <= route.title.length / 2 + 2) i++;
  return [words.slice(0, i).join(' '), words.slice(i).join(' ')];
}

function shareSvg(route, map, logo) {
  const lines = titleLines(route).map((s) => s.toUpperCase());
  const size = Math.min(68, Math.floor(592 / (Math.max(...lines.map((s) => s.length)) * 0.4)));
  const lh = size * 1.06;
  const h1 = lines.map((s, i) => `<text x="64" y="${(419 - (lines.length - 1 - i) * lh).toFixed(1)}" font-family="Tanker" font-size="${size}">${xml(s)}</text>`).join('');
  let eyebrow = [BIKES[route.bike], route.area].filter(Boolean).join(' · ').toUpperCase();
  if (eyebrow.length > 54) eyebrow = String(BIKES[route.bike] || '').toUpperCase();
  const cells = [['DISTANCE', kmText(route.distance_m), 'km'], ['ASCENT', mText(route.ascend_m), 'm'], ['DESCENT', mText(route.descend_m), 'm']];
  const strip = cells.map(([k, v, u], i) => {
    const x = 64 + i * 197.5 + (i ? 20 : 0);
    return `${i ? `<rect x="${64 + i * 197.5 - 0.5}" y="465" width="1" height="104" fill="#DDD8CC"/>` : ''}<text x="${x}" y="490" font-family="Courier Prime" font-size="14" letter-spacing=".8" fill="#71717A">${k}</text><text x="${x}" y="548" font-family="Tanker" font-size="56">${v}<tspan dx="7" font-family="Courier Prime" font-size="14" fill="#71717A">${u}</tspan></text>`;
  }).join('');
  const mark = logo.replace(/^[\s\S]*?<svg/, '<svg').replace(/<svg([^>]*)>/, (_, a) => `<svg x="64" y="56"${a.replace(/ (width|height)="[^"]*"/g, '')} width="110" height="34">`);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#F9F8F4"/>${mark}<g fill="#18181B"><text x="64" y="${(419 - (lines.length - 1) * lh - size * 1.19).toFixed(1)}" font-family="Courier Prime" font-size="16" letter-spacing=".9" fill="#71717A">${xml(eyebrow)}</text>${h1}<rect x="64" y="463" width="592" height="2"/>${strip}<rect x="64" y="569" width="592" height="1" fill="#DDD8CC"/></g><svg x="720" y="0" width="480" height="630" viewBox="0 0 480 630">${map}</svg></svg>`;
}

const VIEWS = {
  share: { w: 480, h: 630, pad: { t: 56, r: 56, b: 60, l: 56 }, casing: 10, core: 6 },
  map: { w: 300, h: 400, pad: { t: 40, r: 36, b: 44, l: 36 } },
  wide: { w: 340, h: 168, pad: { t: 24, r: 36, b: 32, l: 36 }, casing: 7, core: 4 },
  card: { w: 256, h: 264, pad: { t: 28, r: 40, b: 34, l: 40 } },
  strip: { w: 340, h: 124, pad: { t: 18, r: 60, b: 32, l: 60 }, casing: 7, core: 4 },
};

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const { id, image } = req.query || {};
  const view = Object.prototype.hasOwnProperty.call(VIEWS, image) ? VIEWS[image] : null;
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  try {
    const route = view && (await loadRoute(id));
    if (!route) {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
      return res.status(404).end();
    }
    const [{ Resvg, fonts, logo }, map] = await Promise.all([loadKit(req), routeMap(route.line, { ...view, loop: !route.end })]);
    const svg = image === 'share'
      ? shareSvg(route, map.svg, logo)
      : `<svg xmlns="http://www.w3.org/2000/svg" width="${view.w}" height="${view.h}" viewBox="0 0 ${view.w} ${view.h}">${map.svg}</svg>`;
    const drawing = new Resvg(svg, {
      fitTo: image === 'share' ? { mode: 'original' } : { mode: 'zoom', value: 2 },
      font: { fontBuffers: fonts, defaultFontFamily: FONT },
    });
    const png = Buffer.from(drawing.render().asPng());
    drawing.free();
    res.setHeader('Content-Type', 'image/png');
    // The assistant's card loads the map from its own sandboxed origin.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    // Short, so a deleted ride's picture goes soon too. A picture with a missing piece of map is retried soon.
    res.setHeader('Cache-Control', map.complete ? 'public, max-age=600, s-maxage=600' : 'public, max-age=0, s-maxage=60');
    return res.status(200).end(png);
  } catch (e) {
    console.error('shared-route-image:', e instanceof Error ? e.message : 'failed');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).end();
  }
};
