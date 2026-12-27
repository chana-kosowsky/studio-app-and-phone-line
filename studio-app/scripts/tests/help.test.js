// The Help screen's text (src/renderer/help-content.js): Hebrew and English must match.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../../src/renderer/help-content.js');

const shape = (topics) => topics.map((x) => [x.id, x.group, Boolean(x.intro),
  x.blocks.map((b) => Object.keys(b)[0] + ':' + (Array.isArray(Object.values(b)[0]) ? Object.values(b)[0].length : 1))]);

test('Hebrew and English have the same topics, groups and blocks', () => {
  assert.deepEqual(shape(H.en), shape(H.he));
});

test('every topic is in a known group, ids are unique, and no text is empty', () => {
  for (const lang of ['he', 'en']) {
    const ids = H[lang].map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const x of H[lang]) {
      assert.ok(H.GROUPS.includes(x.group), x.id);
      assert.ok(x.title.trim(), x.id);
      for (const b of x.blocks) {
        const v = Object.values(b)[0];
        const texts = Array.isArray(v) ? v.flat() : [v];
        assert.ok(texts.every((s) => String(s).trim()), `${lang} ${x.id}`);
      }
    }
  }
});

test('the keys of the phone menus are the same in both languages', () => {
  const keys = (lang) => H[lang].flatMap((x) => x.blocks.filter((b) => b.keys).map((b) => b.keys.map((k) => k[0]).join('')));
  assert.deepEqual(keys('en'), keys('he'));
});
