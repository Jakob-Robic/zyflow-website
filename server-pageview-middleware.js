'use strict';

/**
 * Vercel Routing Middleware entry (Node.js via vercel.json proxy).
 * CommonJS so this static / CJS repo compiles without type:module.
 *
 * Two steps per page request:
 *  1. Page-view capture, fire-and-forget: never awaited, never changes the answer.
 *  2. Text copy for AI assistants and crawlers (api/_lib/ai-text.js): returns the
 *     page's markdown copy for them, and nothing (the HTML page) for everyone else.
 */
const { handleMiddleware, middlewareConfig } = require('./api/_lib/server-pageview');
const { serveTextCopy } = require('./api/_lib/ai-text');

function middleware(request, context) {
  handleMiddleware(request, context);
  return serveTextCopy(request, context);
}

module.exports = middleware;
module.exports.config = middlewareConfig;
