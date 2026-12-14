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
  isPlainPagePath,
  canonicalOf,
  assertCountPayload,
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

test('defaults: live assistants get the copy, counting is on (Privacy Policy 2.10)', () => {
  assert.equal(DEFAULT_SERVE_MODE, 'live');
  assert.equal(DEFAULT_COUNT, 'on');
  assert.equal(serveMode({}), 'live');
  assert.equal(serveMode({ AI_TEXT_SERVE: 'ALL' }), 'all');
  assert.equal(serveMode({ AI_TEXT_SERVE: 'nonsense' }), 'live');
  assert.equal(countEnabled({}), true);
  assert.equal(countEnabled({ AI_FETCH_COUNT: '' }), true);
  assert.equal(countEnabled({ AI_FETCH_COUNT: 'on' }), true);
  assert.equal(countEnabled({ AI_FETCH_COUNT: 'off' }), false);
  assert.equal(countEnabled({ AI_FETCH_COUNT: ' OFF ' }), false);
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
  assert.deepEqual(decide(request('https://www.zyflow.eu/cycling/bled?utm=x', headers), {}), {
    pathName: '/cycling/bled',
    agent: 'ChatGPT-User',
    serve: true,
  });
  // A trailing slash is the host's to redirect; the copy is for the page's own address.
  assert.equal(decide(request('https://www.zyflow.eu/cycling/bled/', headers), {}), null);
  assert.equal(decide(request('https://www.zyflow.eu/sl/', headers), {}), null);
});

test('an address that could be read as another website is never handled', async () => {
  for (const pathName of ['//evil.example/x', '/\\evil.example/x', '//evil.example:8443/x', '/cycling//bled', '///x']) {
    for (const headers of [{ 'user-agent': UA.claudeUser }, { 'user-agent': CHROME, accept: 'text/markdown' }]) {
      const calls = [];
      const asked = request(`https://www.zyflow.eu${pathName}`, headers);
      assert.equal(decide(asked, {}), null, pathName);
      assert.equal(serveTextCopy(asked, { waitUntil() {} }, { fetchFn: copyFetch(calls), env: {} }), undefined, pathName);
      assert.equal(calls.length, 0, pathName);
    }
  }
  assert.equal(isPlainPagePath('/'), true);
  assert.equal(isPlainPagePath('/sl'), true);
  assert.equal(isPlainPagePath('/cycling/bled'), true);
  assert.equal(isPlainPagePath('/cycling/bled/'), false);
  assert.equal(isPlainPagePath('//evil.example'), false);
  assert.equal(isPlainPagePath('/a\\b'), false);
  assert.equal(isPlainPagePath(''), false);
});

test('every copy request goes to the site that was asked, whatever the page address', async () => {
  for (const pagePath of ['/', '/sl', '/cycling/bled', '/stay/some-place', '/o/route/123', '/%2F%2Fevil/x', '/a@evil']) {
    const calls = [];
    await serveTextCopy(
      request(`https://www.zyflow.eu${pagePath}`, { 'user-agent': UA.claudeUser }),
      { waitUntil() {} },
      { fetchFn: copyFetch(calls), env: { AI_FETCH_COUNT: 'off' } }
    );
    assert.equal(calls.length, 1, pagePath);
    assert.equal(new URL(calls[0].url).origin, 'https://www.zyflow.eu', pagePath);
    assert.ok(new URL(calls[0].url).pathname.endsWith('.md'), pagePath);
  }
});

test('a script in a browser that asks for markdown gets the copy (Sec-Fetch-Dest: empty is not a prefetch here)', async () => {
  const calls = [];
  const response = await serveTextCopy(
    request('https://www.zyflow.eu/cycling/bled', { 'user-agent': CHROME, accept: 'text/markdown', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors' }),
    { waitUntil() {} },
    { fetchFn: copyFetch(calls), env: { AI_FETCH_COUNT: 'off' } }
  );
  assert.ok(response instanceof Response);
});

test('the canonical link comes from the copy itself, never from the request', async () => {
  assert.equal(canonicalOf(COPY), 'https://www.zyflow.eu/cycling/bled');
  assert.equal(canonicalOf('---\ntitle: "x"\n---\n\nurl: https://evil.example/\n'), '');
  assert.equal(canonicalOf('---\nurl: javascript:alert(1)\n---\n'), '');
  const calls = [];
  const preview = await serveTextCopy(
    request('https://zyflow-website-git-x.vercel.app/cycling/bled', { 'user-agent': UA.chatgptUser }),
    { waitUntil() {} },
    { fetchFn: copyFetch(calls), env: { AI_FETCH_COUNT: 'off' } }
  );
  assert.equal(calls[0].url, 'https://zyflow-website-git-x.vercel.app/cycling/bled.md');
  assert.equal(preview.headers.get('link'), '<https://www.zyflow.eu/cycling/bled>; rel="canonical"');
  const bare = await serveTextCopy(
    request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.chatgptUser }),
    { waitUntil() {} },
    { fetchFn: copyFetch([], { body: '---\ntitle: "x"\n---\n\n# x\n' }), env: { AI_FETCH_COUNT: 'off' } }
  );
  assert.equal(bare.headers.get('link'), null);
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
    { fetchFn: copyFetch(calls), env: { AI_FETCH_COUNT: 'off' } }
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

test('a protected test deployment: the tester\'s Vercel pass goes with the copy request, to the same site only', async () => {
  const calls = [];
  const response = await serveTextCopy(
    request('https://zyflow-test.vercel.app/cycling/bled', { 'user-agent': UA.chatgptUser, 'x-vercel-protection-bypass': 'abcDEF123_-' }),
    { waitUntil() {} },
    { fetchFn: copyFetch(calls), env: { AI_FETCH_COUNT: 'off' } }
  );
  assert.ok(response instanceof Response);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://zyflow-test.vercel.app/cycling/bled.md');
  assert.equal(calls[0].init.headers['x-vercel-protection-bypass'], 'abcDEF123_-');
  assert.equal(calls[0].init.redirect, 'manual');

  // Anything that is not a plain token is dropped.
  for (const bad of ['a b', 'x\r\ny: z', 'a'.repeat(129), 'é']) {
    const badCalls = [];
    await serveTextCopy(
      request('https://zyflow-test.vercel.app/cycling/bled', { 'user-agent': UA.chatgptUser, 'x-vercel-protection-bypass': bad }),
      { waitUntil() {} },
      { fetchFn: copyFetch(badCalls), env: { AI_FETCH_COUNT: 'off' } }
    );
    assert.equal(badCalls.length, 1);
    assert.equal('x-vercel-protection-bypass' in badCalls[0].init.headers, false, JSON.stringify(bad));
  }
});

test('the home page copy is /index.md and its canonical is the site root', async () => {
  const calls = [];
  const response = await serveTextCopy(
    request('https://www.zyflow.eu/', { 'user-agent': 'claude-code/2', accept: 'text/markdown, text/html, */*' }),
    null,
    { fetchFn: copyFetch(calls, { body: '---\ntitle: "Zyflow"\nurl: https://www.zyflow.eu/\n---\n\n# Zyflow\n' }), env: {} }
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

test('crawlers keep the HTML page in the default mode: no copy is fetched, the visit is only counted', async () => {
  const calls = [];
  const jobs = [];
  const context = { waitUntil: (job) => jobs.push(job) };
  const result = await serveTextCopy(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.gptbot }), context, { fetchFn: copyFetch(calls), env: {} });
  await Promise.all(jobs);
  assert.equal(result, undefined);
  assert.deepEqual(calls.map((call) => call.url), [POSTHOG_CAPTURE_URL]);
  assert.equal(JSON.parse(calls[0].init.body).properties.served, 'html');

  const off = [];
  const quiet = serveTextCopy(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.gptbot }), { waitUntil() {} }, { fetchFn: copyFetch(off), env: { AI_FETCH_COUNT: 'off' } });
  assert.equal(quiet, undefined);
  assert.equal(off.length, 0);
});

test('counting is on by default and AI_FETCH_COUNT=off stops it; it sends the agent name, path, language and what was served, nothing else', async () => {
  const off = [];
  await serveTextCopy(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.chatgptUser }), { waitUntil() {} }, { fetchFn: copyFetch(off), env: { AI_FETCH_COUNT: 'off' } });
  assert.equal(off.some((call) => call.url === POSTHOG_CAPTURE_URL), false);

  const calls = [];
  const jobs = [];
  const context = { waitUntil: (job) => jobs.push(job) };
  const env = {};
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

test('the count refuses a payload with any property the privacy policy does not name', () => {
  const payload = buildCountPayload({ pathName: '/', agent: 'GPTBot' }, 'html');
  assert.doesNotThrow(() => assertCountPayload(payload));
  assert.throws(() => assertCountPayload({ ...payload, properties: { ...payload.properties, user_agent: 'x' } }));
  const { served, ...fewer } = payload.properties;
  assert.throws(() => assertCountPayload({ ...payload, properties: fewer }));
});

test('entry: a request is a page view or an AI fetch, never both', async () => {
  const middleware = require('../../server-pageview-middleware');
  const realFetch = globalThis.fetch;
  const realCount = process.env.AI_FETCH_COUNT;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    if (url === POSTHOG_CAPTURE_URL) seen.push(JSON.parse(init.body).event);
    return { status: 200, ok: true, headers: { get: () => 'text/markdown' }, text: async () => COPY };
  };
  delete process.env.AI_FETCH_COUNT;
  const run = async (asked) => {
    seen.length = 0;
    const jobs = [];
    const answer = await middleware(asked, { waitUntil: (job) => jobs.push(job) });
    await Promise.all(jobs);
    return { answer, events: [...seen] };
  };
  try {
    const person = await run(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': CHROME, accept: BROWSER_ACCEPT }));
    assert.equal(person.answer, undefined);
    assert.deepEqual(person.events, ['server_pageview']);

    const assistant = await run(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.chatgptUser }));
    assert.ok(assistant.answer instanceof Response);
    assert.deepEqual(assistant.events, [COUNT_EVENT]);

    const script = await run(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': CHROME, accept: 'text/markdown' }));
    assert.ok(script.answer instanceof Response);
    assert.deepEqual(script.events, [COUNT_EVENT]);

    const crawler = await run(request('https://www.zyflow.eu/cycling/bled', { 'user-agent': UA.gptbot }));
    assert.equal(crawler.answer, undefined);
    assert.deepEqual(crawler.events, [COUNT_EVENT]);

    const asset = await run(request('https://www.zyflow.eu/assets/a.js', { 'user-agent': CHROME }));
    assert.equal(asset.answer, undefined);
    assert.deepEqual(asset.events, []);
  } finally {
    globalThis.fetch = realFetch;
    if (realCount === undefined) delete process.env.AI_FETCH_COUNT;
    else process.env.AI_FETCH_COUNT = realCount;
  }
});
