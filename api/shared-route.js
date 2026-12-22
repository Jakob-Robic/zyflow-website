'use strict';

/**
 * GET /r/:id            the ride's page
 * GET /r/:id/route.gpx  the ride as GPX
 * (rewritten here in vercel.json; see _lib/shared-route.js)
 */
const { gpx, gpxFilename, loadRoute, ownOrigin, renderPage } = require('./_lib/shared-route');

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

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const { id, format } = req.query || {};
  try {
    const route = await loadRoute(id);
    if (format === 'gpx') {
      if (!route) return send(res, 404, 'text/plain; charset=utf-8', 'This link has expired.', 'public, s-maxage=60');
      res.setHeader('Content-Disposition', `attachment; filename="${gpxFilename(route)}"`);
      return send(res, 200, 'application/gpx+xml; charset=utf-8', gpx(route, id), 'public, max-age=0, s-maxage=3600');
    }
    const html = await getShell(req);
    if (!route) return send(res, 404, 'text/html; charset=utf-8', html, 'public, max-age=0, s-maxage=60');
    return send(res, 200, 'text/html; charset=utf-8', renderPage(html, route, id), 'public, max-age=0, s-maxage=3600');
  } catch (e) {
    console.error('shared-route:', e instanceof Error ? e.message : 'failed');
    return send(res, 503, 'text/plain; charset=utf-8', 'This ride could not be loaded. Try again in a minute.', 'no-store');
  }
};
