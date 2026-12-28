'use strict';

/**
 * A ride planned in an AI assistant, opened by its link: www.zyflow.eu/r/<id>.
 *
 * The Zyflow MCP server saves the ride (public.shared_routes, kept 30 days) and gives the
 * rider the link. This file reads it back and turns it into the page's HTML and a GPX.
 * The page around it (head, app band, footer, the "link expired" message) is the built
 * /shared-route page: rebuild/pages/shared-route.html. The drawing it follows is in
 * _notes/drawings-2026-12-22-shared-route/round-2.
 *
 * Place names come from public listings: everything is escaped, and a missing kind of
 * place is left out, never described as missing.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const qrcode = require('qrcode-generator');
const { getSupabase } = require('./supabase');
const { escapeHtml } = require('./security');

const ID_RE = /^[A-Za-z0-9]{14}$/;
const KEY_RE = /^[A-Za-z0-9]{22}$/;
const SITE = 'https://www.zyflow.eu';
const PLANNER = 'https://navigate.zyflow.eu';

const BIKES = { road: 'Road bike', gravel: 'Gravel bike', mtb: 'Mountain bike', touring: 'Touring bike' };
const SURFACES = [['asphalt', 'Asphalt'], ['gravel', 'Gravel'], ['path', 'Path'], ['unknown', 'Unknown']];
const GROUPS = [
  { id: 'charging', title: 'E-bike charging', lane: 'Charging', icon: 'zap' },
  { id: 'water', title: 'Water', lane: 'Water', icon: 'drop' },
  { id: 'repair', title: 'Repair', lane: 'Repair', icon: 'tool' },
  { id: 'food', title: 'Food', lane: 'Food', icon: 'utensils', more: 'more places to eat in the app' },
  { id: 'stay', title: 'Stays', lane: 'Stays', icon: 'bed', more: 'more places to stay in the app' },
  { id: 'see', title: 'Worth a stop', lane: 'To see', icon: 'eye' },
];
const OPEN_ON_PHONE = new Set(['charging', 'water', 'repair']);
/** Desktop columns, as drawn; the phone stacks them in GROUPS order (CSS order). */
const COLUMNS = [['charging', 'water', 'repair', 'stay'], ['food', 'see']];
const KINDS = {
  charging_station: 'Charging station', water_point: 'Water point', spring: 'Spring',
  bicycle_repair: 'Repair stand', bike_repair: 'Repair stand', bicycle_shop: 'Bike shop',
  cafe: 'Café', restaurant: 'Restaurant', bar: 'Bar', food: 'Food', mountain_hut: 'Mountain hut', accommodation: 'Stay',
  viewpoint: 'Viewpoint', attraction: 'Sight', waterfall: 'Waterfall', museum: 'Museum', historic: 'Historic site',
};

const isId = (id) => typeof id === 'string' && ID_RE.test(id);

/** Drops anything that does not have the shape the page draws. */
function clean(data) {
  if (!data || data.v !== 1 || !Array.isArray(data.line) || data.line.length < 2) return null;
  const known = new Set(GROUPS.map((g) => g.id));
  return {
    ...data,
    title: String(data.title || 'Bike route').slice(0, 200),
    ele: Array.isArray(data.ele) && data.ele.length > 1 ? data.ele : [],
    surface: data.surface || {},
    counts: data.counts || {},
    places: (Array.isArray(data.places) ? data.places : []).filter((p) => known.has(p.g) && Number.isFinite(p.km)),
  };
}

/** The saved ride, or null when the link is unknown or has expired. Throws when it can't be read. */
async function loadRoute(id) {
  if (!isId(id)) return null;
  // Local demo only: rides the MCP server's stand-in mode wrote to disk.
  if (process.env.SHARED_ROUTES_DIR && !process.env.VERCEL) {
    const file = path.join(process.env.SHARED_ROUTES_DIR, `${id}.json`);
    return fs.existsSync(file) ? clean(JSON.parse(fs.readFileSync(file, 'utf8'))) : null;
  }
  const { data, error } = await getSupabase().rpc('shared_route_get', { p_id: id });
  if (error) throw new Error(`shared_route_get: ${error.message}`);
  return clean(data);
}

/**
 * Deletes a ride for the rider whose link carried its key (after the #, so it never reaches a
 * server until they press Delete ride). 'deleted', 'gone' (no such ride) or 'wrong_key'.
 */
async function deleteRoute(id, key) {
  if (!isId(id)) return 'gone';
  if (typeof key !== 'string' || !KEY_RE.test(key)) return 'wrong_key';
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  if (process.env.SHARED_ROUTES_DIR && !process.env.VERCEL) {
    const file = path.join(process.env.SHARED_ROUTES_DIR, `${id}.json`);
    if (!fs.existsSync(file)) return 'gone';
    if (JSON.parse(fs.readFileSync(file, 'utf8')).key_hash !== hash) return 'wrong_key';
    fs.unlinkSync(file);
    return 'deleted';
  }
  const { data, error } = await getSupabase().rpc('shared_route_delete', { p_id: id, p_key_hash: hash });
  if (error) throw new Error(`shared_route_delete: ${error.message}`);
  return data;
}

/** Where this deployment serves its own static files. */
function ownOrigin(req) {
  if (process.env.VERCEL_ENV === 'production') return 'https://www.zyflow.eu';
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `http://${(req.headers && req.headers.host) || '127.0.0.1:4173'}`;
}

/** Whole numbers a rider can use: km without decimals from 10 up, climbing to the nearest 10 m. */
const kmText = (m) => (m >= 10_000 ? String(Math.round(m / 1000)) : (m / 1000).toFixed(1));
const mText = (m) => (Math.round(m / 10) * 10).toLocaleString('en');
const placeKm = (km) => String(Math.round(km));
const offText = (m) => (m < 20 ? 'on the route' : `${m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`} off route`);

function placeText(p) {
  const kind = KINDS[p.type] || '';
  const name = p.name || kind;
  const plain = name.toLowerCase() === kind.toLowerCase();
  return { name, meta: [plain ? '' : kind, offText(p.off_m)].filter(Boolean).join(' · ') };
}
const site = (p) => (typeof p.site === 'string' && /^https?:\/\/[^\s"<>]+$/.test(p.site) ? p.site : '');

function surfaceShares(route) {
  const known = SURFACES.map(([key, name]) => ({ key, name, pct: Math.round(Number(route.surface[key]) || 0) })).filter((s) => s.pct >= 1);
  // Nothing but "unknown" is not worth a bar.
  return known.some((s) => s.key !== 'unknown') ? known : [];
}

function description(route) {
  const loop = route.end ? '' : 'loop ';
  return `${kmText(route.distance_m)} km ${loop}by ${(BIKES[route.bike] || 'bike').toLowerCase()}, ${mText(route.ascend_m)} m up. Map, elevation, surfaces and GPX download.`;
}

const icon = (name, cls = '') =>
  `<svg class="sr-i${cls ? ` ${cls}` : ''}" width="20" height="20" aria-hidden="true" focusable="false"><use href="/assets/design-system/icons/sprite.svg#zy-line-${name}"/></svg>`;

function qrSvg(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  // Always dark on light: phones don't read an inverted code.
  return `<svg class="sr-qr__code" viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR code for this ride"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#F9F8F4"/><path d="${d}" fill="#18181B"/></svg>`;
}

function strip(route) {
  const cell = (label, value, unit) => `<div><dt>${label}</dt><dd>${value}<i>${unit}</i></dd></div>`;
  return `<dl class="sr-strip">${cell('Distance', kmText(route.distance_m), 'km')}${cell('Ascent', mText(route.ascend_m), 'm')}${cell('Descent', mText(route.descend_m), 'm')}</dl>`;
}

function titleHtml(route) {
  // Break after "to", as drawn, so the two places read as two lines.
  return route.end ? `${escapeHtml(route.start)} to <span>${escapeHtml(route.end)}</span>` : escapeHtml(route.title);
}

function groupHtml(route, g) {
  const items = route.places.map((p, i) => ({ p, i })).filter(({ p }) => p.g === g.id);
  if (!items.length) return '';
  const count = Math.max(items.length, Number(route.counts[g.id]) || 0);
  const open = OPEN_ON_PHONE.has(g.id);
  const kmOnly = g.id === 'water';
  const rows = kmOnly
    ? `<p class="sr-kms"><span>KM</span>${items.map(({ p, i }) => `<b id="p${i}" data-row="${i}" tabindex="-1">${placeKm(p.km)}</b>`).join('')}</p>`
    : `<ul class="sr-rows">${items.map(({ p, i }) => {
      const t = placeText(p);
      const url = site(p);
      const name = url
        ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener nofollow">${escapeHtml(t.name)}${icon('link-external')}</a>`
        : `<b>${escapeHtml(t.name)}</b>`;
      return `<li id="p${i}" data-row="${i}" tabindex="-1"><span class="sr-km">KM ${placeKm(p.km)}</span><span class="sr-row__text">${name}<em>${escapeHtml(t.meta)}</em></span></li>`;
    }).join('')}</ul>`;
  const more = g.more && count > items.length
    ? `<a class="sr-more" href="#get-app" data-open-app>${count - items.length} ${g.more}${icon('arrow-right')}</a>` : '';
  return `<section class="sr-group sr-group--${g.id}${open ? ' is-open' : ''}" data-group="${g.id}">
  <h3 class="sr-group__head"><span class="sr-tile">${icon(g.icon)}</span><button type="button" class="sr-group__toggle" aria-expanded="${open}" aria-controls="g-${g.id}">${g.title} <span class="sr-n">${count}</span>${icon('chevron-down', 'sr-chev')}</button></h3>
  <div class="sr-track" data-track="${g.id}" aria-hidden="true"></div>
  <div class="sr-group__body" id="g-${g.id}">${rows}${more}</div>
</section>`;
}

/** The ride's own part of the page; the built page supplies everything around it. */
function renderMain(route, id) {
  const url = `${SITE}/r/${id}`;
  const eyebrow = [BIKES[route.bike], route.area].filter(Boolean).join(' · ');
  const surfaces = surfaceShares(route);
  const km = route.distance_m / 1000;
  const surfaceBlock = surfaces.length
    ? `<div class="sr-surfaces"><p class="sr-eyebrow">Surfaces</p><span class="sr-bar" role="img" aria-label="${surfaces.map((s) => `${s.name} ${s.pct}%`).join(', ')}">${surfaces.map((s) => `<i class="sr-s--${s.key}" style="flex-grow:${s.pct}"></i>`).join('')}</span><ul>${surfaces.map((s) => {
      const len = (km * s.pct) / 100;
      return `<li><i class="sr-s--${s.key}"></i><span>${s.name}</span><b>${len >= 10 ? Math.round(len) : len.toFixed(1)} km · ${s.pct}%</b></li>`;
    }).join('')}</ul></div>` : '';
  const has = (g) => route.places.some((p) => p.g === g);
  const lanes = GROUPS.filter((g) => has(g.id));
  // Opens the ride in the planner: to look at signed out, to edit and keep signed in.
  const edit = `<a class="sr-btn sr-btn--primary sr-edit" href="${PLANNER}/ride/${id}" data-planner>Edit this ride</a>`;
  const parts = [route.ele.length ? 'Elevation' : '', surfaces.length ? 'Surfaces' : ''].filter(Boolean).join(' · ');
  const client = {
    id, km, ele: route.ele, line: route.line.map((p) => [p[0], p[1]]), loop: !route.end,
    lanes: lanes.map((g) => ({ id: g.id, name: g.lane })),
    places: route.places.map((p) => ({ ...placeText(p), g: p.g, type: p.type, km: p.km, at: [p.lng, p.lat], hours: p.hours || '', site: site(p).replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '') })),
  };
  return `<div class="sr-split${lanes.length ? '' : ' sr-split--no-places'}">
<header class="sr-top"><a href="/" aria-label="Zyflow"><img class="sr-logo" src="/assets/design-system/logos/zyflow-wordmark.svg" width="88" height="28" alt="Zyflow"></a><a class="sr-btn sr-btn--ghost sr-btn--small sr-get" href="#get-app" data-get-app>Get the app</a></header>
<div class="sr-pinbar" data-pinbar inert><a href="/" aria-label="Zyflow"><img class="sr-logo" src="/assets/design-system/logos/zyflow-wordmark.svg" width="77" height="24" alt="Zyflow"></a><p><b>${escapeHtml(route.title)}</b><span>${kmText(route.distance_m)} km · ${mText(route.ascend_m)} m up</span></p>${edit.replace('sr-edit', 'sr-btn--small sr-edit')}</div>
<figure class="sr-map" data-map aria-label="Map of the ride"></figure>
<div class="sr-col">
<section class="sr-cover" data-cover>
  <div class="sr-cover__main">
    <p class="sr-eyebrow">${escapeHtml(eyebrow)}</p>
    <h1 class="sr-h1${route.title.length > 34 ? ' sr-h1--long' : ''}">${titleHtml(route)}</h1>
    ${strip(route)}
    <div class="sr-acts">${edit}<a class="sr-btn sr-btn--primary sr-open" href="#get-app" data-open-app>Open in the app</a><a class="sr-btn sr-btn--ghost" href="/r/${id}/route.gpx" download data-gpx>${icon('download')}Download GPX</a></div>
  </div>
  <div class="sr-qr">${qrSvg(url)}<p>Scan to open<br>on your phone</p></div>
</section>
${parts ? `<section class="sr-ride" data-ride>
  <div class="sr-ride__head"><div><p class="sr-eyebrow">${parts}${lanes.length ? '<span class="sr-wide"> · Stops</span>' : ''}</p><h2 class="sr-h2">The ride, km by km</h2></div>${surfaceBlock.replace('sr-surfaces', 'sr-surfaces sr-wide')}</div>
  <div class="sr-chart" data-chart></div>
  ${surfaceBlock.replace('sr-surfaces', 'sr-surfaces sr-narrow')}
</section>` : ''}
${lanes.length ? `<section class="sr-stops"><h2 class="sr-h2">Where to stop</h2><div class="sr-cols">${COLUMNS.map((ids) => `<div>${ids.map((i) => groupHtml(route, GROUPS.find((g) => g.id === i))).join('')}</div>`).join('')}</div></section>` : ''}
${keepHtml(route)}
</div>
</div>
<script type="application/json" id="sr-data">${JSON.stringify(client).replace(/</g, '\\u003c')}</script>`;
}

/** The end of the page: how long the link works, and, for the rider whose link it is, a way to end it now. */
function keepHtml(route) {
  const until = new Date(route.expires_at || NaN);
  const day = Number.isNaN(until.getTime()) ? '' : until.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/Ljubljana' });
  return `<div class="sr-keep">${day ? `<span class="sr-eyebrow">Link works until ${day}</span>` : ''}<button type="button" data-delete hidden>Delete ride</button></div>`;
}

/** Puts the ride into the built /shared-route page. */
function renderPage(shell, route, id) {
  const title = `${route.title} · ${kmText(route.distance_m)} km bike route`;
  const desc = description(route);
  const url = `${SITE}/r/${id}`;
  const image = `${SITE}/r/${id}/share.png`;
  const meta = (html, attr, value) =>
    html.replace(new RegExp(`(<meta (?:property|name)="${attr}" content=")[^"]*(")`), (_, a, b) => a + escapeHtml(value) + b);
  let html = shell
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)} | Zyflow</title>`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, (_, a, b) => a + url + b)
    .replace(/<!-- ride -->[\s\S]*?<!-- \/ride -->/, () => renderMain(route, id))
    .replace('data-page="expired"', 'data-page="ride"');
  for (const [k, v] of [
    ['description', desc], ['og:title', title], ['og:description', desc], ['og:url', url],
    ['og:image', image], ['og:image:width', '1200'], ['og:image:height', '630'], ['og:image:type', 'image/png'], ['og:image:alt', `Map of the ride: ${route.title}`],
    ['twitter:title', title], ['twitter:description', desc], ['twitter:image', image], ['twitter:image:alt', `Map of the ride: ${route.title}`],
  ]) html = meta(html, k, v);
  return html;
}

function gpx(route, id) {
  const x = (s) => escapeHtml(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const wpts = route.places.map((p) => {
    const t = placeText(p);
    return `  <wpt lat="${p.lat}" lon="${p.lng}"><name>${x(t.name)}</name><type>${x(KINDS[p.type] || p.type)}</type></wpt>`;
  });
  const pts = route.line.map((p) => `      <trkpt lat="${p[1]}" lon="${p[0]}">${p.length > 2 ? `<ele>${p[2]}</ele>` : ''}</trkpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Zyflow" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${x(route.title)}</name><link href="${SITE}/r/${id}"/><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright></metadata>
${wpts.length ? `${wpts.join('\n')}\n` : ''}  <trk><name>${x(route.title)}</name><type>cycling</type><trkseg>
${pts.join('\n')}
  </trkseg></trk>
</gpx>
`;
}

/** The ride for the web planner (navigate.zyflow.eu/ride/<id>): only what it draws. */
function rideJson(route) {
  return {
    title: route.title, start: route.start, end: route.end || null, bike: route.bike,
    distance_m: route.distance_m, ascend_m: route.ascend_m, descend_m: route.descend_m,
    surface: route.surface, line: route.line, expires_at: route.expires_at || null,
    places: route.places.map((p) => ({ id: p.id, type: p.type, name: placeText(p).name, km: p.km, lat: p.lat, lng: p.lng })),
  };
}

function gpxFilename(route) {
  const slug = route.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug.slice(0, 80) || 'zyflow-ride'}.gpx`;
}

module.exports = { BIKES, ownOrigin, isId, loadRoute, deleteRoute, clean, renderPage, renderMain, gpx, gpxFilename, rideJson, PLANNER, kmText, mText, surfaceShares };
