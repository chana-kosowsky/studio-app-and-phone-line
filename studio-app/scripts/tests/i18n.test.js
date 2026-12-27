// Both languages must have exactly the same keys, and no empty text.
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = {};
require('../../src/renderer/i18n.js');
const { he, en } = global.window.I18N;

test('Hebrew and English have the same keys', () => {
  const h = Object.keys(he);
  const e = Object.keys(en);
  assert.deepEqual(h.filter((k) => !(k in en)), [], 'missing in English');
  assert.deepEqual(e.filter((k) => !(k in he)), [], 'missing in Hebrew');
});

test('no empty strings', () => {
  for (const [lang, dict] of Object.entries({ he, en })) {
    for (const [k, v] of Object.entries(dict)) assert.ok(String(v).trim(), `${lang}.${k} is empty`);
  }
});
