// The reminder to renew the Yemot API key (key-expiry.js): on the upload page and in the
// teacher's phone menu, from a month before it expires. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { env, newCall, TODAY } from './helpers.js';
import { keyReminder, keyExpires, monthBefore, FIRST_EXPIRES } from '../../src/key-expiry.js';
import { handleUpload } from '../../src/upload.js';
import { israelNow } from '../../src/ivr/when.js';
import { studioData } from './helpers.js';

const require = createRequire(import.meta.url);
const lineExport = require('../../../studio-app/src/renderer/line-export.js');
const studioKey = require('../../../studio-app/src/renderer/line-key.js');

const days = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

test('the first key, and a month before', () => {
  assert.equal(keyExpires({}), '2027-11-23');
  assert.equal(FIRST_EXPIRES, studioKey.FIRST_EXPIRES, 'the line and the studio app start from the same date');
  assert.equal(keyReminder({}, '2027-10-22'), null);
  assert.deepEqual(keyReminder({}, '2027-10-23'), { state: 'soon', date: '2027-11-23' });
  assert.deepEqual(keyReminder({}, '2027-11-23'), { state: 'expired', date: '2027-11-23' });
  assert.deepEqual(keyReminder({ YEMOT_TOKEN_EXPIRES: '2028-11-20' }, '2027-11-23'), null, 'renewed');
  assert.equal(keyExpires({ YEMOT_TOKEN_EXPIRES: 'next year' }), '2027-11-23', 'a broken value is ignored');
  assert.equal(monthBefore('2028-03-31'), '2028-02-29');
  assert.equal(monthBefore('2028-01-10'), '2027-12-10');
});

async function teacherMenu() {
  const call = newCall('0521234567');
  await call.send();
  return call.send('4321');
}

test('the teacher hears it right after her code, until the key is renewed', async () => {
  try {
    env.YEMOT_TOKEN_EXPIRES = days(TODAY, 18);
    const soon = await teacherMenu();
    assert.match(soon.say[0], /^שימי לב מפתח הקו לצינתוקים יפוג בתאריך 10 בדצמבר 2026 פני למי שמתחזקת את המערכת כדי לחדש אותו$/);
    assert.equal(soon.say[1], 'תפריט מנהלת');
    env.YEMOT_TOKEN_EXPIRES = TODAY;
    assert.match((await teacherMenu()).say[0], /^שימי לב מפתח הקו לצינתוקים פג בתאריך 22 בנובמבר 2026 והקו לא שולח צינתוקים/);
    env.YEMOT_TOKEN_EXPIRES = days(TODAY, 300);
    assert.equal((await teacherMenu()).say[0], 'תפריט מנהלת');
  } finally {
    delete env.YEMOT_TOKEN_EXPIRES;
  }
});

test('the upload answer carries the reminder for the page', async () => {
  const today = israelNow().date; // the upload uses the real clock
  const upload = async (expires) => {
    const req = new Request('https://line.test/api/upload', {
      method: 'POST', headers: { 'x-upload-password': 'pw' },
      body: JSON.stringify(lineExport.buildLineExport(studioData(), TODAY, { now: '2026-11-22T07:00:00Z' })),
    });
    const res = await handleUpload(req, { ...env, UPLOAD_PASSWORD: 'pw', YEMOT_TOKEN_EXPIRES: expires });
    return res.json();
  };
  const soon = await upload(days(today, 10));
  assert.equal(soon.ok, true);
  assert.deepEqual(soon.keyReminder, { state: 'soon', date: days(today, 10) });
  assert.equal((await upload(days(today, 200))).keyReminder, null);
});
