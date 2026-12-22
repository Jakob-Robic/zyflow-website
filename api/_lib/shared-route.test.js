'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const crypto = require('node:crypto');
const os = require('node:os');
const { clean, deleteRoute, gpx, gpxFilename, isId, loadRoute, renderPage } = require('./shared-route');
const { fit, routeMap } = require('./route-map');
const handler = require('../shared-route');

const ID = 'AbCdEfGhIjKl12';
const ride = (over = {}) => clean({
  v: 1, title: 'Bled to Bohinj', start: 'Bled', end: 'Bohinj', area: 'Gorenjska, Slovenia', bike: 'touring',
  distance_m: 26400, ascend_m: 312, descend_m: 288, surface: { asphalt: 80, gravel: 20, path: 0, unknown: 0 },
  line: [[14.11, 46.36, 480], [14, 46.3, 500], [13.9, 46.28, 525]], ele: [480, 500, 525],
  places: [{ id: 'x', g: 'food', type: 'restaurant', name: 'Rupa', km: 20, off_m: 40, lat: 46.29, lng: 13.93, site: 'https://rupa.example' }],
  counts: { food: 4 }, ends_only: true, ...over,
});
const shell = `<html><head><title>Gone</title><link rel="canonical" href="x"><meta property="og:title" content="a"><meta property="og:image" content="b"></head><body data-page="expired"><!-- ride --><h1>Gone</h1><!-- /ride --></body></html>`;

test('only our own ids are looked up', async () => {
  assert.ok(isId(ID));
  for (const bad of ['', 'short', `${ID}x`, '../../etc/pass', 'AbCdEfGhIjKl1-', null, [ID]]) {
    assert.equal(isId(bad), false);
    assert.equal(await loadRoute(bad), null);
  }
});

test('a ride replaces the expired page', () => {
  const html = renderPage(shell, ride(), ID);
  assert.ok(!html.includes('Gone'));
  assert.match(html, /<title>Bled to Bohinj · 26 km bike route \| Zyflow<\/title>/);
  assert.ok(html.includes(`content="https://www.zyflow.eu/r/${ID}/share.png"`));
  assert.ok(html.includes('data-page="ride"'));
  assert.ok(html.includes('3 more places to eat in the app'));
});

test('text from listings cannot become markup', () => {
  const evil = '</script><img src=x onerror=alert(1)>';
  const html = renderPage(shell, ride({ title: evil, start: evil, area: evil, places: [
    { id: 'x', g: 'food', type: 'restaurant', name: evil, km: 1, off_m: 0, lat: 46.3, lng: 14, site: 'javascript:alert(1)', hours: evil },
  ] }), ID);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('javascript:'));
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.ok(!gpx(ride({ title: evil }), ID).includes('<img'));
});

test('missing places are left out, not reported as missing', () => {
  const html = renderPage(shell, ride({ places: [], counts: {} }), ID);
  assert.ok(!html.includes('Where to stop'));
  assert.doesNotMatch(html, /\bno (water|food|places)\b/i);
});

test('the page says until when the link works, and hides deleting from everyone without the key', () => {
  const html = renderPage(shell, ride({ expires_at: '2027-01-21T11:54:59.7+00:00', key_hash: 'f'.repeat(64) }), ID);
  assert.ok(html.includes('Link works until 21 January'));
  assert.match(html, /<button type="button" data-delete hidden>/);
  assert.ok(!html.includes('f'.repeat(64)));
});

test('only the right key deletes a ride, and then the link is dead at once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rides-'));
  const key = 'k'.repeat(22);
  const key_hash = crypto.createHash('sha256').update(key).digest('hex');
  fs.writeFileSync(path.join(dir, `${ID}.json`), JSON.stringify({ ...ride(), key_hash }));
  process.env.SHARED_ROUTES_DIR = dir;
  try {
    const handler = require('../shared-route');
    const ask = async (method, body) => {
      const out = { headers: {} };
      const res = { setHeader: (k, v) => { out.headers[k] = v; }, status: (c) => { out.status = c; return res; }, json: (b) => { out.body = b; }, end: () => {} };
      await handler({ method, query: { id: ID, ...(method === 'GET' ? { format: 'gpx' } : {}) }, body }, res);
      return out;
    };
    for (const bad of [undefined, {}, { key: 'x'.repeat(22) }, { key: key_hash }, { key: [key] }]) assert.equal((await ask('DELETE', bad)).status, 403);
    const before = await ask('GET');
    assert.equal(before.status, 200);
    assert.match(before.headers['Cache-Control'], /no-store/);
    assert.equal((await ask('DELETE', { key })).status, 200);
    assert.equal((await ask('GET')).status, 404);
    assert.equal(await deleteRoute(ID, key), 'gone');
  } finally {
    delete process.env.SHARED_ROUTES_DIR;
    fs.rmSync(dir, { recursive: true });
  }
});

test('the key leaves the address before any other script runs', () => {
  const page = fs.readFileSync(path.join(__dirname, '../../rebuild/pages/shared-route.html'), 'utf8');
  assert.ok(page.indexOf('history.replaceState') < page.indexOf('<!-- rebuild-head -->'));
  assert.ok(page.indexOf('history.replaceState') > 0);
});

test('every ride opens in the planner, loops too', () => {
  for (const r of [ride(), ride({ end: undefined }), ride({ ends_only: false })]) {
    const page = renderPage(shell, r, ID);
    assert.equal(page.match(/data-planner/g).length, 2);
    assert.ok(page.includes(`href="https://navigate.zyflow.eu/ride/${ID}"`));
  }
});

test('the planner gets the ride as JSON, and only what it needs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rides-'));
  const before = { dir: process.env.SHARED_ROUTES_DIR, env: process.env.VERCEL_ENV };
  process.env.SHARED_ROUTES_DIR = dir;
  fs.writeFileSync(path.join(dir, `${ID}.json`), JSON.stringify({ ...ride(), key_hash: 'secret' }));
  const get = async (id, origin) => {
    const out = { headers: {} };
    const res = {
      setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; },
      status: (code) => { out.status = code; return res; },
      json: (body) => { out.body = body; return res; },
    };
    await handler({ method: 'GET', headers: { origin }, query: { id, format: 'json' } }, res);
    return out;
  };
  try {
    process.env.VERCEL_ENV = 'production';
    const ok = await get(ID, 'http://localhost:5173');
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['access-control-allow-origin'], 'https://navigate.zyflow.eu');
    assert.equal(ok.headers['cache-control'], 'private, no-store');
    assert.match(ok.headers['x-robots-tag'], /noindex/);
    assert.equal(ok.body.title, 'Bled to Bohinj');
    assert.equal(ok.body.line.length, 3);
    assert.deepEqual(Object.keys(ok.body.places[0]).sort(), ['id', 'km', 'lat', 'lng', 'name', 'type']);
    assert.ok(!JSON.stringify(ok.body).includes('secret'));

    delete process.env.VERCEL_ENV;
    assert.equal((await get(ID, 'http://localhost:5173')).headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal((await get('ZZZZZZZZZZZZZZ', '')).status, 404);
  } finally {
    for (const [k, v] of [['SHARED_ROUTES_DIR', before.dir], ['VERCEL_ENV', before.env]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(dir, { recursive: true });
  }
});

test('GPX has the whole line with heights, and a plain file name', () => {
  const out = gpx(ride(), ID);
  assert.equal(out.match(/<trkpt /g).length, 3);
  assert.ok(out.includes('<ele>525</ele>'));
  assert.equal(gpxFilename(ride({ title: 'Čatež to Đurđevac' })), 'catez-to-durdevac.gpx');
});

test('data of another shape is an unknown link', () => {
  for (const bad of [null, {}, { v: 2 }, { v: 1, line: [] }, { v: 1, line: 'x' }]) assert.equal(clean(bad), null);
});

test('the map view keeps the ride inside the padding', () => {
  const line = ride().line, pad = { t: 40, r: 30, b: 50, l: 30 };
  const v = fit(line, 300, 400, pad);
  const x = (lng) => ((lng + 180) / 360) * v.world - v.left;
  assert.ok(x(13.9) >= 29.9 && x(14.11) <= 270.1);
});

test('without tiles the ride is still drawn, and marked incomplete', async () => {
  const real = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  try {
    const { svg, complete } = await routeMap(ride().line, { w: 300, h: 400, pad: { t: 40, r: 30, b: 50, l: 30 } });
    assert.equal(complete, false);
    assert.ok(svg.includes('stroke="#2F6FD6"') && svg.includes('OpenStreetMap'));
  } finally { global.fetch = real; }
});

test('every address reaches its function', () => {
  const { rewrites } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../vercel.json'), 'utf8'));
  const to = (source) => rewrites.find((r) => r.source === source)?.destination;
  assert.match(to('/r/:id'), /^\/api\/shared-route\?/);
  assert.match(to('/r/:id/route.gpx'), /format=gpx/);
  assert.match(to('/r/:id/ride.json'), /format=json/);
  assert.match(to('/r/:id/:image.png'), /^\/api\/shared-route-image\?/);
});

test('place pins are positioned by the map, whichever stylesheet loads last', () => {
  const css = fs.readFileSync(path.join(__dirname, '../../rebuild/css/shared-route.css'), 'utf8');
  assert.match(css, /\.page-ride \.zy-map-poi\.maplibregl-marker \{ position: absolute; \}/);
});
