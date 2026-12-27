// The limit on guessing the password (src/password-guard.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { env, db } from './helpers.js';
import { refusePassword, addressOf, MAX_TRIES } from '../../src/password-guard.js';
import { handleLogs } from '../../src/log.js';
import { handleRosters } from '../../src/rosters.js';
import { handleUpload } from '../../src/upload.js';

const T0 = new Date('2026-11-22T08:00:00Z');
const later = (min) => new Date(T0.getTime() + min * 60e3);
const e = () => ({ ...env, UPLOAD_PASSWORD: 'right-one' });
const req = (pw, ip, url = 'https://line.test/api/logs', method = 'GET') =>
  new Request(url, { method, headers: { 'x-logs-password': pw, 'x-upload-password': pw, 'cf-connecting-ip': ip } });
const status = async (pw, ip, now = T0) => (await refusePassword(req(pw, ip), e(), 'x-logs-password', now))?.status ?? 200;
const guess = (n, ip) => Promise.all(Array.from({ length: n }, () => status('wrong', ip)));

test('guesses sent together all count, and then even the right password waits', async () => {
  const got = await guess(MAX_TRIES + 5, '1.1.1.1');
  assert.equal(got.filter((s) => s === 401).length, MAX_TRIES);
  assert.equal(got.filter((s) => s === 429).length, 5);
  assert.equal(await status('right-one', '1.1.1.1'), 429);
  assert.equal(await status('right-one', '2.2.2.2'), 200, 'another address is not affected');
  assert.equal(await status('right-one', '1.1.1.1', later(14)), 429);
  assert.equal(await status('right-one', '1.1.1.1', later(15)), 200, 'open again after 15 minutes');
  const logged = (await db.prepare("SELECT level FROM events WHERE kind = 'password_locked'").all()).results;
  assert.deepEqual(logged, [{ level: 'warn' }], 'written once in the log');
});

test('the right password starts the count again', async () => {
  await guess(MAX_TRIES - 1, '3.3.3.3');
  assert.equal(await status('right-one', '3.3.3.3'), 200);
  assert.equal(await status('wrong', '3.3.3.3'), 401);
});

test('the three pages share one count', async () => {
  await db.prepare('INSERT INTO password_tries (who, n, since) VALUES (?1, ?2, ?3)').bind('4.4.4.4', MAX_TRIES, new Date().toISOString()).run();
  assert.equal((await handleLogs(req('right-one', '4.4.4.4'), e())).status, 429);
  assert.equal((await handleRosters(req('right-one', '4.4.4.4'), e())).status, 429);
  assert.equal((await handleUpload(req('right-one', '4.4.4.4', 'https://line.test/api/upload', 'POST'), e())).status, 429);
});

test('IPv6: one network counts as one address', () => {
  const a = (ip) => addressOf(req('x', ip));
  assert.equal(a('2001:db8:1:2:aaaa::1'), a('2001:0db8:0001:0002:bbbb:cccc:dddd:eeee'));
  assert.notEqual(a('2001:db8:1:2::1'), a('2001:db8:1:3::1'));
  assert.equal(a('2001:db8::1'), '2001:db8:0:0');
});
