'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  AI_AGENTS,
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
  decide,
  buildCountPayload,
  serveTextCopy,
} = require('./ai-text');
const { isBotUserAgent, POSTHOG_CAPTURE_URL, middlewareConfig } = require('./server-pageview');
const { textCopyPath } = require('../../rebuild/scripts/text-copy');

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/129.0.0.0 Safari/537.36';
const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';
const UA = {
  chatgptUser: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  claudeUser: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)',
  perplexityUser: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)',
  gptbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
  claudebot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  bingbot: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  facebook: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  applebot: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
};
const COPY = '---\ntitle: "Bled"\nurl: https://www.zyflow.eu/cycling/bled\n---\n\n# Bled\n';

function request(url, headers = {}, method = 'GET') {
  const map = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]));
  return { method, url, headers: { get: (name) => map.get(String(name).toLowerCase()) || null } };
}

function copyFetch(calls, { status = 200, body = COPY, type = 'text/markdown; charset=utf-8' } = {}) {
  return async (url, init) => {
    calls.push({ url, init });
    if (url === POSTHOG_CAPTURE_URL) return { status: 200, ok: true };
    return { status, headers: { get: (name) => (name.toLowerCase() === 'content-type' ? type : null) }, text: async () => body };
  };
}

test('defaults: live assistants get the copy, counting is off', () => {
  assert.equal(DEFAULT_SERVE_MODE, 'live');
  assert.equal(DEFAULT_COUNT, 'off');
  assert.equal(serveMode({}), 'live');
  assert.equal(serveMode({ AI_TEXT_SERVE: 'ALL' }), 'all');
  assert.equal(serveMode({ AI_TEXT_SERVE: 'nonsense' }), 'live');
  assert.equal(countEnabled({}), false);
  assert.equal(countEnabled({ AI_FETCH_COUNT: 'on' }), true);
});

test('known AI agents are recognised by name, in any case; people and search engines are not', () => {
  assert.deepEqual(aiAgentOf(UA.chatgptUser), { name: 'ChatGPT-User', kind: 'live' });
  assert.deepEqual(aiAgentOf(UA.claudeUser), { name: 'Claude-User', kind: 'live' });
  assert.deepEqual(aiAgentOf(UA.perplexityUser), { name: 'Perplexity-User', kind: 'live' });
  assert.deepEqual(aiAgentOf(UA.gptbot), { name: 'GPTBot', kind: 'crawler' });
  assert.deepEqual(aiAgentOf(UA.claudebot), { name: 'ClaudeBot', kind: 'crawler' });
  assert.deepEqual(aiAgentOf(UA.gptbot.toLowerCase()), { name: 'GPTBot', kind: 'crawler' });
  for (const ua of [CHROME, UA.googlebot, UA.bingbot, UA.facebook, UA.applebot, '', null]) {
    assert.equal(aiAgentOf(ua), null, String(ua));
  }
});

test('every listed AI agent is also left out of the page-view count', () => {
  for (const agent of AI_AGENTS) {
    assert.equal(isBotUserAgent(`Mozilla/5.0 (compatible; ${agent.name}/1.0)`), true, agent.name);
  }
});

test('Accept: markdown counts only when listed and not ranked below HTML', () => {
  assert.equal(acceptsMarkdown('text/markdown, text/html, */*'), true);
  assert.equal(acceptsMarkdown('text/markdown'), true);
  assert.equal(acceptsMarkdown('text/html;q=0.8, text/markdown'), true);
  assert.equal(acceptsMarkdown('text/html, text/markdown;q=0.5'), false);
  assert.equal(acceptsMarkdown('text/markdown;q=0'), false);
  assert.equal(acceptsMarkdown(BROWSER_ACCEPT), false);
  assert.equal(acceptsMarkdown('*/*'), false);
  assert.equal(acceptsMarkdown(''), false);
});

test('copy address matches the build rule', () => {
  for (const pathName of ['/', '/sl', '/cycling/bled', '/sl/kolesarjenje/bled', '/tours/alpe-adria-radweg', '/cycling/austria/villach']) {
    assert.equal(copyPathFor(pathName), textCopyPath(pathName), pathName);
  }
  assert.equal(copyPathFor('/'), '/index.md');
});

test('the middleware leaves .md addresses to the static host', () => {
  const matcher = new RegExp(`^${middlewareConfig.matcher[0]}$`);
  assert.equal(matcher.test('/cycling/bled'), true);
  assert.equal(matcher.test('/'), true);
  assert.equal(matcher.test('/cycling/bled.md'), false);
  assert.equal(matcher.test('/index.md'), false);
});

test('decide: who gets the copy in each mode', () => {
  const url = 'https://www.zyflow.eu/cycling/bled';
  const serve = (headers, mode) => {
    const decision = decide(request(url, headers), { AI_TEXT_SERVE: mode });
    return decision ? decision.serve : null;
  };
  // People and search engines: never touched.
  for (const mode of ['off', 'accept', 'live', 'all']) {
    assert.equal(serve({ 'user-agent': CHROME, accept: BROWSER_ACCEPT }, mode), null);
    assert.equal(serve({ 'user-agent': UA.googlebot }, mode), null);
    assert.equal(serve({ 'user-agent': UA.bingbot }, mode), null);
    assert.equal(serve({ 'user-agent': UA.facebook }, mode), null);
  }
  // Asking for markdown.
  assert.equal(serve({ 'user-agent': 'curl/8', accept: 'text/markdown' }, 'accept'), true);
  assert.equal(serve({ 'user-agent': 'curl/8', accept: 'text/markdown' }, 'live'), true);
  assert.equal(serve({ 'user-agent': 'curl/8', accept: 'text/markdown' }, 'off'), false);
  // Live assistants.
  assert.equal(serve({ 'user-agent': UA.chatgptUser }, 'accept'), false);
  assert.equal(serve({ 'user-agent': UA.chatgptUser }, 'live'), true);
  assert.equal(serve({ 'user-agent': UA.claudeUser }, 'all'), true);
  // Index and training crawlers.
  assert.equal(serve({ 'user-agent': UA.gptbot }, 'live'), false);
  assert.equal(serve({ 'user-agent': UA.gptbot }, 'all'), true);
  assert.equal(serve({ 'user-agent': UA.gptbot }, 'off'), false);
});

test('decide: only GET requests for clean page addresses', () => {
  const headers = { 'user-agent': UA.chatgptUser };
  assert.equal(decide(request('https://www.zyflow.eu/cycling/bled', headers, 'HEAD'), {}), null);
  assert.equal(decide(request('https://www.zyflow.eu/cycling/bled', headers, 'POST'), {}), null);
  assert.equal(decide(request('https://www.zyflow.eu/assets/images/a.jpg', headers), {}), null);
  assert.equal(decide(request('https://www.zyflow.eu/api/collect', headers), {}), null);
  assert.equal(decide(request('https://www.zyflow.eu/cycling/bled.html', headers), {}), null);
  assert.equal(decide(request('https://www.zyflow.eu/robots.txt', headers), {}), null);
  assert.equal(decide(request('https://www.zyflow.eu/cycling/bled', { ...headers, [INTERNAL_HEADER]: '1' }), {}), null);
  assert.deepEqual(decide(request('https://www.zyflow.eu/cycling/bled/?utm=x', headers), {}), {
    pathName: '/cycling/bled',
    agent: 'ChatGPT-User',
    serve: true,
  });
});

test('ordinary visitors: returns undefined at once and fetches nothing', () => {
  const calls = [];
  const result = serveTextCopy(
    request('https://www.zyflow.eu/cycling/bled', { 'user-agent': CHROME, accept: BROWSER_ACCEPT }),
    { waitUntil() {} },
    { fetchFn: copyFetch(calls), env: { AI_FETCH_COUNT: 'on', AI_TEXT_SERVE: 'all' } }
  );
  assert.equal(result, undefined);
  assert.equal(calls.length, 0);
});

test('a live assistant gets the markdown copy of the page it asked for', async () => {
  const calls = [];
  const response = await serveTextCopy(
    request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.chatgptUser, cookie: 'a=b', 'x-forwarded-for': '203.0.113.9' }),
    { waitUntil() {} },
    { fetchFn: copyFetch(calls), env: {} }
  );
  assert.ok(response instanceof Response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(response.headers.get('link'), '<https://www.zyflow.eu/cycling/bled>; rel="canonical"');
  assert.equal(response.headers.get('vary'), 'Accept, User-Agent');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), null);
  assert.equal(await response.text(), COPY);
  // One request, for the copy only, carrying nothing of the caller.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://www.zyflow.eu/cycling/bled.md');
  assert.deepEqual(Object.keys(calls[0].init.headers).sort(), ['Accept', INTERNAL_HEADER].sort());
  assert.equal(/cookie|forwarded|user-agent/i.test(JSON.stringify(calls[0].init)), false);
});

test('the home page copy is /index.md and its canonical is the site root', async () => {
  const calls = [];
  const response = await serveTextCopy(
    request('https://www.zyflow.eu/', { 'user-agent': 'claude-code/2', accept: 'text/markdown, text/html, */*' }),
    null,
    { fetchFn: copyFetch(calls), env: {} }
  );
  assert.equal(calls[0].url, 'https://www.zyflow.eu/index.md');
  assert.equal(response.headers.get('link'), '<https://www.zyflow.eu/>; rel="canonical"');
});

test('no copy, wrong answer or a failing fetch: the HTML page is served as before', async () => {
  const ask = (fetchFn) =>
    serveTextCopy(request('https://www.zyflow.eu/blog', { 'user-agent': UA.chatgptUser }), { waitUntil() {} }, { fetchFn, env: {} });
  assert.equal(await ask(copyFetch([], { status: 404 })), undefined);
  assert.equal(await ask(copyFetch([], { status: 308 })), undefined);
  assert.equal(await ask(copyFetch([], { type: 'text/html; charset=utf-8', body: '<!doctype html>' })), undefined);
  assert.equal(await ask(copyFetch([], { body: 'not a copy' })), undefined);
  assert.equal(
    await ask(async () => {
      throw new Error('network down');
    }),
    undefined
  );
  assert.equal(serveTextCopy(null, null, {}), undefined);
});

test('crawlers keep the HTML page in the default mode, and nothing is fetched or counted', () => {
  const calls = [];
  const result = serveTextCopy(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.gptbot }), { waitUntil() {} }, { fetchFn: copyFetch(calls), env: {} });
  assert.equal(result, undefined);
  assert.equal(calls.length, 0);
});

test('counting is off by default; when on it sends the agent name, path, language and what was served, nothing else', async () => {
  const off = [];
  await serveTextCopy(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.chatgptUser }), { waitUntil() {} }, { fetchFn: copyFetch(off), env: {} });
  assert.equal(off.some((call) => call.url === POSTHOG_CAPTURE_URL), false);

  const calls = [];
  const jobs = [];
  const context = { waitUntil: (job) => jobs.push(job) };
  const env = { AI_FETCH_COUNT: 'on' };
  await serveTextCopy(
    request('https://www.zyflow.eu/sl/kolesarjenje/bled?x=1', { 'user-agent': UA.claudeUser, 'x-forwarded-for': '203.0.113.9', referer: 'https://claude.ai/chat/abc' }),
    context,
    { fetchFn: copyFetch(calls), env }
  );
  await serveTextCopy(request('https://www.zyflow.eu/tours', { 'user-agent': UA.gptbot }), context, { fetchFn: copyFetch(calls), env });
  await Promise.all(jobs);
  const sent = calls.filter((call) => call.url === POSTHOG_CAPTURE_URL).map((call) => JSON.parse(call.init.body));
  assert.equal(sent.length, 2);
  assert.equal(sent[0].event, COUNT_EVENT);
  assert.equal(sent[0].distinct_id, 'anonymous');
  assert.deepEqual(sent[0].properties, {
    $process_person_profile: false,
    $ip: null,
    $geoip_disable: true,
    path: '/sl/kolesarjenje/bled',
    locale: 'sl',
    agent: 'Claude-User',
    served: 'text',
  });
  assert.deepEqual(sent[1].properties.agent, 'GPTBot');
  assert.deepEqual(sent[1].properties.served, 'html');
  for (const payload of sent) {
    assert.deepEqual(Object.keys(payload.properties), COUNT_PROPERTY_KEYS);
    assert.equal(/203\.0\.113|Mozilla|AppleWebKit|claude\.ai/.test(JSON.stringify(payload)), false);
  }
  assert.deepEqual(Object.keys(buildCountPayload({ pathName: '/', agent: 'GPTBot' }, 'html').properties), COUNT_PROPERTY_KEYS);
});

test('entry runs the page-view capture first, then returns the text-copy answer', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'server-pageview-middleware.js'), 'utf8');
  assert.ok(source.indexOf('handleMiddleware(request, context)') < source.indexOf('return serveTextCopy(request, context)'));
  const middleware = require('../../server-pageview-middleware');
  const visitor = request('https://www.zyflow.eu/assets/a.js', { 'user-agent': CHROME });
  assert.equal(middleware(visitor, { waitUntil() {} }), undefined);
});
