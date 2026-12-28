'use strict';

/**
 * Place pins on the town and tour maps (js/tour-map.js) must stay
 * position: absolute. The design-system kit sets .zy-map-poi to relative and
 * loads after maplibre-gl.css, so without a stronger rule in main.css every pin
 * is pushed down by the ones before it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every `position` value set at the top level by a rule with exactly this selector. */
function positionsFor(css, selector) {
  const found = [];
  let depth = 0;
  let prelude = '';
  for (let i = 0; i < css.length; i += 1) {
    const c = css[i];
    if (c === '{') {
      if (depth === 0 && prelude.split(',').some((s) => s.trim() === selector)) {
        const body = css.slice(i + 1, css.indexOf('}', i));
        for (const m of body.matchAll(/(?:^|;)\s*position\s*:\s*([^;]+)/g)) found.push(m[1].trim());
      }
      depth += 1;
    } else if (c === '}') {
      depth -= 1;
      prelude = '';
    } else if (depth === 0) {
      prelude = c === ';' ? '' : prelude + c;
    }
  }
  return found;
}

test('place pins are absolute whatever order the map stylesheets load in', () => {
  // Two classes outweigh the kit's single .zy-map-poi; a lone .maplibregl-marker would not.
  assert.deepEqual(positionsFor(read('css', 'tour.css'), '.zy-map-poi.maplibregl-marker'), ['absolute']);
});

test('the town and tour pages load the stylesheet with that rule', () => {
  assert.match(read('css', 'main.css'), /@import url\("\.\/tour\.css"\)/);
  for (const page of ['town.html', 'tour.html']) {
    const html = fs.readFileSync(path.join(ROOT, 'pages', page), 'utf8');
    assert.match(html, /js\/tour-map\.js/, `${page} draws its map with tour-map.js`);
  }
  // Every page gets the shared head, which links the bundled stylesheet.
  assert.match(fs.readFileSync(path.join(ROOT, 'components', 'head.html'), 'utf8'), /href="\/css\/main\.css/);
});

test('the kit still names its pins .zy-map-poi and no rule there beats the fix', () => {
  assert.match(read('assets', 'design-system', 'map', 'map-kit.js'), /zy-map-marker zy-map-poi/);
  assert.doesNotMatch(read('assets', 'design-system', 'map', 'map-kit.css'), /position\s*:[^;}]*!important/);
});
