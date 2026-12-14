'use strict';

/**
 * Vercel Routing Middleware entry (Node.js via vercel.json proxy).
 * CommonJS so this static / CJS repo compiles without type:module.
 *
 * Each page request is one of two kinds, never both:
 *  - an AI assistant, an AI crawler or a client asking for markdown
 *    (api/_lib/ai-text.js): gets the page's markdown copy where it applies and
 *    is counted as an AI fetch, not as a page view;
 *  - everyone else: page-view capture, fire-and-forget, never awaited, and the
 *    HTML page is served as before.
 */
const { handleMiddleware, middlewareConfig } = require('./api/_lib/server-pageview');
const { decide, serveTextCopy } = require('./api/_lib/ai-text');

function middleware(request, context) {
  let aiRequest = false;
  try {
    aiRequest = Boolean(decide(request, process.env));
  } catch {
    aiRequest = false;
  }
  if (!aiRequest) return handleMiddleware(request, context);
  return serveTextCopy(request, context);
}

module.exports = middleware;
module.exports.config = middlewareConfig;
