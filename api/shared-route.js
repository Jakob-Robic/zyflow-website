'use strict';

/**
 * GET /r/:id            the ride's page
 * GET /r/:id/route.gpx  the ride as GPX
 * GET /r/:id/ride.json  the ride for the web planner
 * DELETE /r/:id {key}   ends the link, for the rider who has its key
 * (rewritten here in vercel.json; see _lib/shared-route.js)
 */
const { deleteRoute, gpx, gpxFilename, loadRoute, ownOrigin, PLANNER, renderPage, rideJson } = require('./_lib/shared-route');

// Read afresh every time, so a deleted ride is gone at once.
const FRESH = 'private, no-store';
const SHELL_PATH = '/shared-route';
let shell = null;

/** The built page, read once per instance. A new deployment is a new instance. */
async function getShell(req) {
  if (shell) return shell;
  const res = await fetch(`${ownOrigin(req)}${SHELL_PATH}`, { signal: AbortSignal.timeout(5000) });
  const html = await res.text();
  if (!res.ok || !html.includes('<!-- ride -->')) throw new Error(`shell ${res.status}`);
  if (process.env.VERCEL) shell = html;
  return html;
}

function send(res, status, type, body, cache) {
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', cache);
  // Rides are private by link: never in a search engine.
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.status(status).end(body);
}

/** Only the planner's own pages may read a ride from a browser (and local ones while developing). */
function allowPlanner(req, res) {
  const origin = String((req.headers && req.headers.origin) || '');
  const local = process.env.VERCEL_ENV !== 'production' && /^http:\/\/localhost:\d+$/.test(origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Origin', local ? origin : PLANNER);
}

async function sendJson(req, res, id) {
  allowPlanner(req, res);
  res.setHeader('Cache-Control', FRESH);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  try {
    const route = await loadRoute(id);
    return route ? res.status(200).json(rideJson(route)) : res.status(404).json({ error: 'expired' });
  } catch (e) {
    console.error('shared-route json:', e instanceof Error ? e.message : 'failed');
    return res.status(503).json({ error: 'unavailable' });
  }
}

async function remove(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const result = await deleteRoute(req.query && req.query.id, req.body && req.body.key);
    return result === 'wrong_key' ? res.status(403).json({ error: 'wrong_key' }) : res.status(200).json({ ok: true });
  } catch (e) {
    console.error('shared-route delete:', e instanceof Error ? e.message : 'failed');
    return res.status(503).json({ error: 'unavailable' });
  }
}

module.exports = async function handler(req, res) {
  if (req.method === 'DELETE' && !(req.query && req.query.format)) return remove(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, DELETE');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const { id, format } = req.query || {};
  if (format === 'json') return sendJson(req, res, id);
  try {
    const route = await loadRoute(id);
    if (format === 'gpx') {
      if (!route) return send(res, 404, 'text/plain; charset=utf-8', 'This link has expired.', 'public, s-maxage=60');
      res.setHeader('Content-Disposition', `attachment; filename="${gpxFilename(route)}"`);
      return send(res, 200, 'application/gpx+xml; charset=utf-8', gpx(route, id), FRESH);
    }
    const html = await getShell(req);
    if (!route) return send(res, 404, 'text/html; charset=utf-8', html, 'public, max-age=0, s-maxage=60');
    return send(res, 200, 'text/html; charset=utf-8', renderPage(html, route, id), FRESH);
  } catch (e) {
    console.error('shared-route:', e instanceof Error ? e.message : 'failed');
    return send(res, 503, 'text/plain; charset=utf-8', 'This ride could not be loaded. Try again in a minute.', 'no-store');
  }
};
