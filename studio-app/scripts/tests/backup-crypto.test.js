// Password-protected USB backup (src/main/backup-crypto.js). Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('../../src/main/backup-crypto.js');
const model = require('../../src/renderer/model.js');

const sample = () => JSON.stringify(model.createInitialData(), null, 1);

test('encrypted backup opens with the right password, and the content is not readable without it', () => {
  const text = sample();
  const file = c.encrypt(text, 'סיסמה1234');
  assert.equal(file.includes('pilates-studio-data'), false, 'nothing of the content in the clear');
  assert.equal(c.isEncrypted(JSON.parse(file)), true);
  assert.deepEqual(c.decrypt(file, 'סיסמה1234'), { ok: true, text });
});

test('a wrong password is refused', () => {
  const file = c.encrypt(sample(), 'right');
  assert.deepEqual(c.decrypt(file, 'wrong'), { ok: false, reason: 'wrongPassword' });
});

test('a changed file is refused, never opened as something else', () => {
  const box = JSON.parse(c.encrypt(sample(), 'pw12'));
  const bytes = Buffer.from(box.data, 'base64');
  bytes[10] ^= 1;
  box.data = bytes.toString('base64');
  assert.equal(c.decrypt(JSON.stringify(box), 'pw12').ok, false);
});

test('not an encrypted backup -> invalid', () => {
  assert.equal(c.decrypt('not json', 'x').reason, 'invalid');
  assert.equal(c.decrypt(sample(), 'x').reason, 'invalid');
  assert.equal(c.decrypt(JSON.stringify({ kind: c.KIND, v: 1, kdf: 'scrypt', N: 1 << 30, r: 8, p: 1 }), 'x').reason, 'invalid');
});

test('the same backup encrypted twice looks different (new salt every time)', () => {
  const text = sample();
  assert.notEqual(JSON.parse(c.encrypt(text, 'pw12')).data, JSON.parse(c.encrypt(text, 'pw12')).data);
});

test('the date the password was chosen is kept in the file (in the clear), the password is not', () => {
  const file = c.encrypt(sample(), 'pw12', { pwDate: '2026-11-19' });
  const box = JSON.parse(file);
  assert.equal(box.pwDate, '2026-11-19');
  assert.equal(file.includes('pw12'), false);
  assert.equal(JSON.parse(c.encrypt(sample(), 'pw12', { pwDate: 'nonsense' })).pwDate, undefined);
  assert.equal(c.decrypt(file, 'pw12').ok, true);
});

test('a file with characters typed into it (even ones base64 would skip) is refused', () => {
  const box = JSON.parse(c.encrypt(sample(), 'pw12'));
  const mid = Math.floor(box.data.length / 2);
  box.data = box.data.slice(0, mid) + 'שלום' + box.data.slice(mid);
  assert.equal(c.decrypt(JSON.stringify(box), 'pw12').ok, false);
  const box2 = JSON.parse(c.encrypt(sample(), 'pw12'));
  box2.data = box2.data.slice(0, mid) + ' \n' + box2.data.slice(mid);
  assert.equal(c.decrypt(JSON.stringify(box2), 'pw12').ok, false);
});

test('a file whose tag was cut short is refused (the tag must be 16 bytes)', () => {
  const box = JSON.parse(c.encrypt(sample(), 'pw12'));
  box.tag = Buffer.from(box.tag, 'base64').subarray(0, 4).toString('base64');
  assert.equal(c.decrypt(JSON.stringify(box), 'pw12').ok, false);
});
