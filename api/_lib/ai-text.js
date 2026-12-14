'use strict';

/**
 * Text copies for AI assistants and crawlers.
 *
 * The build writes a markdown copy of every sitemap page at the page's URL plus
 * ".md" (rebuild/scripts/text-copy.js). This file decides, per page request,
 * whether to answer with that copy instead of the HTML page:
 *
 *   - a client that asks for markdown (Accept: text/markdown) gets the copy;
 *   - a known AI fetcher gets it by its User-Agent, depending on SERVE_MODE.
 *
 * People, Google, Bing and link-preview bots are never on the list, so they
 * always get the HTML page. The copy has the same content as the page, so this
 * is a format change, not different content for search engines.
 *
 * If the copy cannot be read for any reason, the request falls through to the
 * normal HTML page: this code must never break a page.
 */

const {
  POSTHOG_CAPTURE_URL,
  POSTHOG_PROJECT_KEY,
  DISTINCT_ID,
  headerValue,
  requestUrl,
  pathnameOf,
  localeFromPath,
  isHtmlPagePath,
} = require('./server-pageview');

/**
 * Who gets the copy by User-Agent. Env AI_TEXT_SERVE overrides the default.
 *   off     nobody, not even on request
 *   accept  only clients that ask for markdown
 *   live    + assistants fetching a page for a person right now   (default)
 *   all     + index and training crawlers
 */
const SERVE_MODES = ['off', 'accept', 'live', 'all'];
const DEFAULT_SERVE_MODE = 'live';

/**
 * Count AI fetches in PostHog (event ai_fetch: agent name, page path, language,
 * what was served). On by default since privacy policy 2.10 / cookie policy 1.2
 * (section 12 / section 2), whose sentence on AI assistants and crawlers names
 * exactly these properties; api/_lib/server-pageview.test.js pins that sentence
 * to COUNT_PROPERTY_KEYS. Policy and code ship in the same deploy. Env
 * AI_FETCH_COUNT=off turns counting off (any value other than "on" does).
 * Adding a property here means changing that policy sentence first.
 */
const DEFAULT_COUNT = 'on';
const COUNT_EVENT = 'ai_fetch';
const COUNT_PROPERTY_KEYS = ['$process_person_profile', '$ip', '$geoip_disable', 'path', 'locale', 'agent', 'served'];

const COPY_FETCH_TIMEOUT_MS = 2000;
const COUNT_TIMEOUT_MS = 2500;
const MAX_COPY_BYTES = 1024 * 1024;
/** Marks the middleware's own request for a copy, so it is never handled twice. */
const INTERNAL_HEADER = 'x-zyflow-text-copy';
// Vercel's own pass for protected test deployments. A tester's request carries it; the copy
// request must carry it too, or the test deployment answers with its login wall and the
// HTML page is served. It only ever goes back to the site that was asked.
const PROTECTION_BYPASS_HEADER = 'x-vercel-protection-bypass';

/**
 * Known AI agents, matched on the product token in the User-Agent (any case).
 * kind "live": fetches one page because a person asked an assistant something.
 * kind "crawler": collects pages for a search index or for training.
 * Checked 2026-12-14 against each operator's published crawler list. Names
 * change; an agent missing here simply keeps getting the HTML page.
 * Google-Agent is left out on purpose: it drives a browser to act on pages, so
 * it needs the HTML page.
 */
const AI_AGENTS = [
  { name: 'ChatGPT-User', kind: 'live' },
  { name: 'Claude-User', kind: 'live' },
  { name: 'Perplexity-User', kind: 'live' },
  { name: 'MistralAI-User', kind: 'live' },
  { name: 'Meta-ExternalFetcher', kind: 'live' },
  { name: 'DuckAssistBot', kind: 'live' },
  { name: 'Amzn-User', kind: 'live' },
  { name: 'Google-GeminiNotebook', kind: 'live' },
  { name: 'Google-NotebookLM', kind: 'live' },
  { name: 'GPTBot', kind: 'crawler' },
  { name: 'OAI-SearchBot', kind: 'crawler' },
  { name: 'ClaudeBot', kind: 'crawler' },
  { name: 'Claude-SearchBot', kind: 'crawler' },
  { name: 'PerplexityBot', kind: 'crawler' },
  { name: 'Meta-ExternalAgent', kind: 'crawler' },
  { name: 'Meta-WebIndexer', kind: 'crawler' },
  { name: 'Amazonbot', kind: 'crawler' },
  { name: 'Amzn-SearchBot', kind: 'crawler' },
  { name: 'Bytespider', kind: 'crawler' },
  { name: 'CCBot', kind: 'crawler' },
  { name: 'cohere-ai', kind: 'crawler' },
  { name: 'YouBot', kind: 'crawler' },
];
const AI_AGENT_MATCHERS = AI_AGENTS.map((agent) => ({ ...agent, needle: agent.name.toLowerCase() }));

function serveMode(env) {
  const value = String((env && env.AI_TEXT_SERVE) || '').trim().toLowerCase();
  return SERVE_MODES.includes(value) ? value : DEFAULT_SERVE_MODE;
}

function countEnabled(env) {
  const value = String((env && env.AI_FETCH_COUNT) || DEFAULT_COUNT).trim().toLowerCase();
  return value === 'on';
}

/** The known AI agent behind a User-Agent, or null. Returns the list's own name, never the raw header. */
function aiAgentOf(userAgent) {
  if (!userAgent || typeof userAgent !== 'string') return null;
  const lower = userAgent.toLowerCase();
  const found = AI_AGENT_MATCHERS.find((agent) => lower.includes(agent.needle));
  return found ? { name: found.name, kind: found.kind } : null;
}

function qualityOf(accept, wanted) {
  for (const part of String(accept || '').split(',')) {
    const [type, ...params] = part.split(';').map((piece) => piece.trim().toLowerCase());
    if (type !== wanted) continue;
    const q = params.find((param) => param.startsWith('q='));
    const value = q ? Number(q.slice(2)) : 1;
    return Number.isFinite(value) ? value : 0;
  }
  return 0;
}

/** True when the client lists text/markdown and does not rank HTML above it. Browsers never do. */
function acceptsMarkdown(accept) {
  const markdown = qualityOf(accept, 'text/markdown');
  return markdown > 0 && markdown >= qualityOf(accept, 'text/html');
}

/** Same rule as textCopyPath in rebuild/scripts/text-copy.js (kept in step by a test). */
function copyPathFor(pathname) {
  const clean = String(pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '');
  return `${clean || '/index'}.md`;
}

/**
 * A page address exactly as the site writes it: one leading slash, no empty
 * segment, no backslash, no trailing slash. Anything else is left to the host
 * (it redirects or answers 404). This also keeps "//other.example/x" from ever
 * being read as another website when the copy address is built.
 */
function isPlainPagePath(rawPath) {
  return rawPath === '/' || /^(?:\/[^/\\]+)+$/.test(String(rawPath || ''));
}

/**
 * What to do with one request: who is asking, and whether the copy is served.
 * Returns null for requests this code leaves alone.
 */
function decide(request, env) {
  if (!request) return null;
  if (String(request.method || 'GET').toUpperCase() !== 'GET') return null;
  if (headerValue(request, INTERNAL_HEADER)) return null;
  const url = requestUrl(request);
  if (!url || !isPlainPagePath(url.pathname)) return null;
  const pathName = pathnameOf(request);
  if (!isHtmlPagePath(pathName)) return null;
  // Only clean page addresses have a copy; /page.html is redirected by the host first.
  if ((pathName.split('/').pop() || '').includes('.')) return null;

  const agent = aiAgentOf(headerValue(request, 'user-agent'));
  const asked = acceptsMarkdown(headerValue(request, 'accept'));
  if (!agent && !asked) return null;

  const mode = serveMode(env);
  let serve = false;
  if (mode !== 'off') {
    if (asked) serve = true;
    else if (mode === 'all') serve = true;
    else if (mode === 'live') serve = agent.kind === 'live';
  }
  return { pathName, agent: agent ? agent.name : 'accept-markdown', serve };
}

function abortSignal(timeoutMs) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

/** The copy's markdown, or null when there is none (page without a copy, error, timeout). */
async function readCopy(request, pathName, fetchFn) {
  const url = requestUrl(request);
  if (!url || typeof fetchFn !== 'function') return null;
  let copyUrl;
  try {
    copyUrl = new URL(`${url.origin}${copyPathFor(pathName)}`);
  } catch {
    return null;
  }
  // The copy is only ever read from the site that was asked.
  if (copyUrl.origin !== url.origin || !copyUrl.pathname.endsWith('.md')) return null;
  const headers = { Accept: 'text/markdown', [INTERNAL_HEADER]: '1' };
  const bypass = headerValue(request, PROTECTION_BYPASS_HEADER);
  if (/^[A-Za-z0-9_-]{1,128}$/.test(bypass)) headers[PROTECTION_BYPASS_HEADER] = bypass;
  try {
    const response = await fetchFn(copyUrl.href, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: abortSignal(COPY_FETCH_TIMEOUT_MS),
    });
    if (!response || response.status !== 200) return null;
    const type = String((response.headers && response.headers.get && response.headers.get('content-type')) || '').toLowerCase();
    if (type.includes('text/html')) return null;
    const text = await response.text();
    // Every copy starts with its front matter; anything else is not a copy (a 404 page, a login wall).
    if (!text.startsWith('---\n') || text.length > MAX_COPY_BYTES) return null;
    return text;
  } catch {
    return null;
  }
}

/** The page's own address, as the build wrote it into the copy's front matter. */
function canonicalOf(markdown) {
  const end = markdown.indexOf('\n---', 4);
  const head = end === -1 ? '' : markdown.slice(4, end);
  const match = /^url: (https:\/\/[^\s<>"]+)$/m.exec(head);
  return match ? match[1] : '';
}

function copyResponse(markdown) {
  const headers = {
    'Content-Type': 'text/markdown; charset=utf-8',
    Vary: 'Accept, User-Agent',
    // Never let a shared cache hand this answer to a browser asking for the same address.
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  const canonical = canonicalOf(markdown);
  if (canonical) headers.Link = `<${canonical}>; rel="canonical"`;
  return new Response(markdown, { status: 200, headers });
}

function buildCountPayload(decision, served) {
  return {
    api_key: POSTHOG_PROJECT_KEY,
    event: COUNT_EVENT,
    distinct_id: DISTINCT_ID,
    properties: {
      $process_person_profile: false,
      $ip: null,
      $geoip_disable: true,
      path: decision.pathName,
      locale: localeFromPath(decision.pathName),
      agent: decision.agent,
      served,
    },
  };
}

/** The privacy policy names these properties; refuse to send anything else. */
function assertCountPayload(payload) {
  const keys = Object.keys(payload.properties || {});
  if (keys.length !== COUNT_PROPERTY_KEYS.length || keys.some((key) => !COUNT_PROPERTY_KEYS.includes(key))) {
    throw new Error('ai_fetch property keys are not the ones the privacy policy names');
  }
}

async function sendCount(decision, served, fetchFn) {
  if (typeof fetchFn !== 'function') return;
  try {
    const payload = buildCountPayload(decision, served);
    assertCountPayload(payload);
    await fetchFn(POSTHOG_CAPTURE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: abortSignal(COUNT_TIMEOUT_MS),
    });
  } catch {
    // Counting is best-effort.
  }
}

function schedule(context, job) {
  try {
    if (context && typeof context.waitUntil === 'function') context.waitUntil(job);
    else if (job && typeof job.catch === 'function') job.catch(() => {});
  } catch {
    // Never let bookkeeping affect the answer.
  }
}

async function answer(request, context, decision, options) {
  const fetchFn = options.fetchFn || globalThis.fetch;
  let response;
  try {
    const markdown = decision.serve ? await readCopy(request, decision.pathName, fetchFn) : null;
    if (markdown) response = copyResponse(markdown);
  } catch {
    response = undefined;
  }
  if (countEnabled(options.env)) {
    schedule(context, sendCount(decision, response ? 'text' : 'html', fetchFn));
  }
  return response;
}

/**
 * Middleware step. Returns undefined at once for ordinary visitors (the HTML
 * page is served as before), or a promise of the text copy / undefined.
 */
function serveTextCopy(request, context, options) {
  try {
    const opts = options || {};
    const env = opts.env || (typeof process !== 'undefined' ? process.env : {});
    const decision = decide(request, env);
    if (!decision) return undefined;
    if (!decision.serve && !countEnabled(env)) return undefined;
    return answer(request, context, decision, { ...opts, env }).catch(() => undefined);
  } catch {
    return undefined;
  }
}

module.exports = {
  AI_AGENTS,
  SERVE_MODES,
  DEFAULT_SERVE_MODE,
  DEFAULT_COUNT,
  COUNT_EVENT,
  COUNT_PROPERTY_KEYS,
  INTERNAL_HEADER,
  serveMode,
  countEnabled,
  aiAgentOf,
  acceptsMarkdown,
  copyPathFor,
  isPlainPagePath,
  canonicalOf,
  assertCountPayload,
  decide,
  readCopy,
  copyResponse,
  buildCountPayload,
  serveTextCopy,
};
