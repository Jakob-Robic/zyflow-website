'use strict';

/** js/analytics-events.js: clicks that count as conversions, and only after a Yes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'js', 'analytics-events.js'), 'utf8');

function page(allowed = true) {
  let onClick;
  const window = {
    location: { search: '', hostname: 'www.zyflow.eu' },
    dataLayer: [],
    ZyflowTagManager: { isRequested: () => allowed },
  };
  const document = {
    readyState: 'loading',
    addEventListener: (type, fn) => {
      if (type === 'click') onClick = fn;
    },
  };
  vm.runInNewContext(SOURCE, { window, document, URL, URLSearchParams, sessionStorage: { removeItem() {} } });
  return {
    click(href, label = 'Label') {
      const link = {
        href,
        textContent: label,
        getAttribute: (name) => (name === 'href' ? href : null),
        closest(selector) {
          return selector.split(',').some((part) => {
            const m = part.trim().match(/^a\[href(\^|\*)="(.+)"\]$/);
            return m && (m[1] === '^' ? href.startsWith(m[2]) : href.includes(m[2]));
          })
            ? link
            : null;
        },
      };
      onClick({ target: link });
      return window.dataLayer.splice(0);
    },
  };
}

test('"List your place" and "Publish your routes" count, with the kind of partner', () => {
  const site = page();
  for (const [query, type] of [
    ['?for=stays', 'stays'],
    ['?for=places', 'places'],
    ['?as=routes', 'routes'],
    ['', 'general'],
  ]) {
    const sent = site.click(`https://app.zyflow.eu/request${query}`, ' List  your place ');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].event, 'partner_request_click');
    assert.equal(sent[0].partner_type, type);
    assert.equal(sent[0].cta_label, 'List your place');
  }
});

test('planner links count, without campaign values or a visitor ID', () => {
  const [sent] = page().click(
    'https://navigate.zyflow.eu/login?next=/route/x&utm_source=guide&utm_campaign=y&ph_id=secret'
  );
  assert.equal(sent.event, 'planner_click');
  assert.match(sent.link_url, /^https:\/\/navigate\.zyflow\.eu\/login\?next=/);
  assert.doesNotMatch(sent.link_url, /utm_|ph_id|secret/);
});

test('partner sign-in and other links are not conversions', () => {
  const site = page();
  assert.equal(site.click('https://app.zyflow.eu/').length, 0);
  assert.equal(site.click('https://www.zyflow.eu/contact').length, 0);
});

test('nothing is kept before a Yes', () => {
  const site = page(false);
  assert.equal(site.click('https://app.zyflow.eu/request?for=stays').length, 0);
  assert.equal(site.click('https://navigate.zyflow.eu').length, 0);
});

test('each conversion has its Tag Manager instructions', () => {
  for (const event of ['partner_request_click', 'planner_click', 'newsletter_subscribe']) {
    const file = path.join(__dirname, '..', 'gtm', `ga4-${event.replace(/_/g, '-')}.html`);
    assert.match(fs.readFileSync(file, 'utf8'), new RegExp(`Event name: ${event}\\n`));
  }
});
