'use strict';

/**
 * A still map of a ride, as SVG: our own vector tiles in the colours of the Zyflow base map
 * (rebuild/assets/vendor/basemap/zyflow-v1.json), the ride drawn as on the live map, start and
 * finish. For the places a live map can't go: a link's preview and the card inside an assistant.
 */

const TILES = ['https://tiles.zyflow.eu/v1/zyflow', 'https://tiles2.zyflow.eu/v1/zyflow'];
const MAX_TILE_ZOOM = 14;
const FONT = 'DM Sans 9pt'; // the family name inside DMSans.woff2

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u001f]/g, ' ');
const r1 = (v) => Math.round(v * 10) / 10;

/** Web Mercator, 0..1. */
const mx = (lng) => (lng + 180) / 360;
const my = (lat) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

/** The view that fits the ride: zoom (512 px world, as MapLibre) and the top-left corner in pixels. */
function fit(line, w, h, pad) {
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (const p of line) {
    const x = mx(p[0]), y = my(p[1]);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const world = Math.min(512 * 2 ** 14, iw / Math.max(x1 - x0, 1e-9), ih / Math.max(y1 - y0, 1e-9));
  return {
    zoom: Math.log2(world / 512), world,
    left: ((x0 + x1) / 2) * world - pad.l - iw / 2,
    top: ((y0 + y1) / 2) * world - pad.t - ih / 2,
  };
}

/** Exponential width by zoom, as the style writes it. */
const width = (base, stops) => (z) => {
  if (z <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [z1, v1] = stops[i], [z0, v0] = stops[i - 1];
    if (z <= z1) {
      const t = base === 1 ? (z - z0) / (z1 - z0) : (base ** (z - z0) - 1) / (base ** (z1 - z0) - 1);
      return v0 + t * (v1 - v0);
    }
  }
  return stops[stops.length - 1][1];
};
const is = (...c) => (p) => c.includes(p.class);
const road = (...c) => (p) => c.includes(p.class) && p.ramp !== 1 && p.brunnel !== 'tunnel';
const big = width(1.2, [[5, 0.4], [6, 0.7], [7, 1.75], [20, 22]]);
const bigIn = width(1.2, [[5, 0], [7, 1], [20, 18]]);

/** The style's layers that matter at the size of a card, bottom first. */
const LAYERS = [
  { of: 'park', fill: '#dce8d0' },
  { of: 'landuse', if: is('residential'), fill: '#e8dfd2', alpha: 0.6, to: 12 },
  { of: 'landcover', if: is('wood'), fill: '#b7d2a7', alpha: 0.22 },
  { of: 'landcover', if: is('grass'), fill: '#d3e3c4' },
  { of: 'landcover', if: is('ice'), fill: '#e0ecec' },
  { of: 'park', line: '#5fd064', alpha: 0.7, w: () => 0.7, dash: '2 2' },
  { of: 'waterway', if: (p) => p.class === 'river' && p.brunnel !== 'tunnel', line: '#bcd5ef', w: width(1.2, [[11, 0.8], [20, 6]]) },
  { of: 'water', if: (p) => p.brunnel !== 'tunnel', fill: '#bcd5ef' },
  { of: 'transportation', if: road('minor'), line: '#cfcdca', w: width(1.2, [[12, 0.5], [13, 1], [14, 4]]), from: 12 },
  { of: 'transportation', if: road('secondary', 'tertiary'), line: '#ddd6ca', w: width(1.2, [[8, 1.5], [20, 17]]) },
  { of: 'transportation', if: road('primary', 'trunk'), line: '#e3cfa6', w: big },
  { of: 'transportation', if: road('motorway'), line: '#ddb57f', w: big },
  { of: 'transportation', if: road('minor'), line: '#ffffff', w: width(1.2, [[13.5, 0], [14, 2.5]]), from: 13.5 },
  { of: 'transportation', if: road('secondary', 'tertiary'), line: '#ffffff', w: width(1.2, [[6.5, 0], [8, 0.5], [20, 13]]) },
  { of: 'transportation', if: road('primary', 'trunk'), line: '#fbf1d6', w: bigIn },
  { of: 'transportation', if: road('motorway'), line: '#f6d9a6', w: bigIn },
  { of: 'boundary', if: (p) => p.admin_level === 2 && p.maritime !== 1 && p.disputed !== 1, line: '#a39e95', w: width(1, [[3, 1], [5, 1.2], [12, 3]]) },
];

const PLACES = {
  city: { rank: 0, size: width(1, [[4, 11], [7, 13], [11, 18]]) },
  town: { rank: 1, size: width(1, [[7, 12], [11, 14]]) },
  village: { rank: 2, size: width(1, [[7, 10], [11, 12]]), from: 9 },
};

let decoder = null;
async function loadTile(z, x, y) {
  if (!decoder) decoder = Promise.all([import('@mapbox/vector-tile'), import('pbf')]);
  const [{ VectorTile }, pbf] = await decoder;
  const Pbf = pbf.PbfReader || pbf.default;
  for (const base of TILES) {
    try {
      const res = await fetch(`${base}/${z}/${x}/${y}.mvt`, { signal: AbortSignal.timeout(4000) });
      if (res.status === 204 || res.status === 404) return null;
      if (res.ok) return new VectorTile(new Pbf(new Uint8Array(await res.arrayBuffer())));
    } catch { /* the standby server next */ }
  }
  throw new Error('tile');
}

/** Only what crosses `box`: smaller pictures, and resvg fails on a clipped shape that is fully outside. */
function pathOf(features, sx, dx, dy, close, box) {
  let d = '';
  for (const f of features) for (const ring of f.loadGeometry()) {
    let px = NaN, py = NaN, n = 0, part = '';
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of ring) {
      const x = r1(p.x * sx + dx), y = r1(p.y * sx + dy);
      if (x === px && y === py) continue;
      part += `${n++ ? 'L' : 'M'}${x} ${y}`; px = x; py = y;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (n < 2 || x1 <= box[0] || x0 >= box[2] || y1 <= box[1] || y0 >= box[3]) continue;
    d += close ? `${part}Z` : part;
  }
  return d;
}

const wrap = (name) => {
  const words = name.split(' ');
  if (name.length <= 13 || words.length < 2) return [name];
  let best = [name], gap = Infinity;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const g = Math.abs(two[0].length - two[1].length);
    if (g < gap) { gap = g; best = two; }
  }
  return best;
};

const endpoint = (kind, x, y) => {
  // map-kit's endpointMarker: 22 px white disc, green dot at the start, blue flag at the finish.
  const inner = kind === 'start'
    ? '<circle r="4.6" fill="#355F2A"/>'
    : '<g transform="translate(-6.8 -6.8) scale(.568)" fill="none" stroke="#2F6FD6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1v19"/></g>';
  return `<g transform="translate(${r1(x)} ${r1(y)})"><circle cy="1" r="12" fill="#18181B" opacity=".12"/><circle r="11" fill="#fff"/>${inner}</g>`;
};

/**
 * @returns {Promise<{svg: string, complete: boolean}>} the map's inner SVG (w × h units), and
 * whether every tile arrived, so an incomplete picture isn't kept for long.
 */
async function routeMap(line, { w, h, pad, loop, casing = 8, core = 5, id = 'm' }) {
  const v = fit(line, w, h, pad);
  const z = Math.max(0, Math.min(MAX_TILE_ZOOM, Math.floor(v.zoom)));
  const size = v.world / 2 ** z;
  const jobs = [];
  for (let y = Math.floor(v.top / size); y * size < v.top + h; y++) {
    for (let x = Math.floor(v.left / size); x * size < v.left + w; x++) {
      if (y >= 0 && y < 2 ** z && x >= 0 && x < 2 ** z) jobs.push({ x, y, dx: x * size - v.left, dy: y * size - v.top });
    }
  }
  let complete = true;
  await Promise.all(jobs.map(async (t) => {
    try { t.tile = await loadTile(z, t.x, t.y); } catch { complete = false; }
  }));

  let defs = '', out = `<rect width="${w}" height="${h}" fill="#f3efe7"/>`;
  jobs.forEach((t, i) => {
    // Whole pixels, so neighbours meet without a seam.
    const [a, b, c, d] = [t.dx, t.dy, t.dx + size, t.dy + size].map(Math.round);
    t.box = [Math.max(a, 0), Math.max(b, 0), Math.min(c, w), Math.min(d, h)];
    defs += `<clipPath id="${id}${i}"><rect x="${a}" y="${b}" width="${c - a}" height="${d - b}"/></clipPath>`;
  });
  for (const l of LAYERS) {
    if ((l.from && v.zoom < l.from) || (l.to && v.zoom >= l.to)) continue;
    const lw = l.line ? l.w(v.zoom) : 0;
    if (l.line && lw <= 0) continue;
    jobs.forEach((t, i) => {
      const src = t.tile && t.tile.layers[l.of];
      if (!src || t.box[2] <= t.box[0] || t.box[3] <= t.box[1]) return;
      const fs = [];
      for (let k = 0; k < src.length; k++) {
        const f = src.feature(k);
        if (l.fill && f.type !== 3) continue;
        if (l.line && f.type === 1) continue;
        if (!l.if || l.if(f.properties)) fs.push(f);
      }
      const d = fs.length && pathOf(fs, size / src.extent, t.dx, t.dy, fs[0].type === 3, t.box);
      if (!d) return;
      const paint = l.fill
        ? `fill="${l.fill}"${l.alpha ? ` fill-opacity="${l.alpha}"` : ''}`
        : `fill="none" stroke="${l.line}" stroke-width="${lw.toFixed(2)}" stroke-linejoin="round"${l.alpha ? ` stroke-opacity="${l.alpha}"` : ''}${l.dash ? ` stroke-dasharray="${l.dash}"` : ''}`;
      out += `<g clip-path="url(#${id}${i})"><path d="${d}" ${paint}/></g>`;
    });
  }

  const pts = line.map((p) => [mx(p[0]) * v.world - v.left, my(p[1]) * v.world - v.top]);
  const ends = loop ? [pts[0]] : [pts[0], pts[pts.length - 1]];

  // Town names: the big ones first, each only where it has room and hides nothing.
  const taken = ends.map(([x, y]) => [x - 13, y - 13, x + 13, y + 13]);
  taken.push([w - 190, h - 20, w, h]);
  const hits = (b) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])
    || pts.some(([x, y]) => x > b[0] - 4 && x < b[2] + 4 && y > b[1] - 4 && y < b[3] + 4);
  const names = [];
  for (const t of jobs) {
    const src = t.tile && t.tile.layers.place;
    for (let k = 0; src && k < src.length; k++) {
      const f = src.feature(k), p = f.properties, kind = PLACES[p.class];
      if (!kind || (kind.from && v.zoom < kind.from)) continue;
      const name = p['name:nonlatin'] ? p['name:latin'] : (p.name_en || p.name);
      const at = f.loadGeometry()[0][0];
      if (name) names.push({ name: String(name), kind, rank: kind.rank * 100 + (Number(p.rank) || 50), x: (at.x * size) / src.extent + t.dx, y: (at.y * size) / src.extent + t.dy });
    }
  }
  let labels = '';
  const seen = new Set();
  for (const p of names.sort((a, b) => a.rank - b.rank)) {
    if (seen.has(p.name)) continue;
    const fs = p.kind.size(v.zoom), rows = wrap(p.name), lh = fs * 1.2;
    const half = (Math.max(...rows.map((s) => s.length)) * fs * 0.56) / 2, tall = lh * rows.length;
    const box = [p.x - half, p.y - tall, p.x + half, p.y];
    if (box[0] < 4 || box[1] < 4 || box[2] > w - 4 || box[3] > h - 4 || hits(box)) continue;
    seen.add(p.name);
    taken.push([box[0] - 6, box[1] - 4, box[2] + 6, box[3] + 4]);
    rows.forEach((s, i) => {
      labels += `<text x="${r1(p.x)}" y="${r1(p.y - tall + lh * (i + 0.8))}" font-size="${r1(fs)}">${xml(s)}</text>`;
    });
  }
  out += `<g font-family="${FONT}" text-anchor="middle" fill="#18181B" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke">${labels}</g>`;

  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`).join('');
  out += `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#fff" stroke-width="${casing}"/><path d="${d}" stroke="#2F6FD6" stroke-width="${core}"/></g>`;
  if (!loop) out += endpoint('end', ...ends[1]);
  out += endpoint('start', ...ends[0]);
  out += `<rect x="${w - 184}" y="${h - 17}" width="184" height="17" fill="#fff" fill-opacity=".75"/><text x="${w - 6}" y="${h - 5}" text-anchor="end" font-family="${FONT}" font-size="10.5" fill="#3F3F46">© OpenStreetMap · © OpenMapTiles</text>`;
  return { svg: `<defs>${defs}</defs>${out}`, complete };
}

module.exports = { routeMap, fit, xml, FONT };
