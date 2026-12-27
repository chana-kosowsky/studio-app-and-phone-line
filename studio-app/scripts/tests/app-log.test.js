// The app's log (src/main/app-log.js): a file a month, 12 months kept, never throws.
// Runs with plain Node in a temporary folder; never touches real data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLog, errorDetail, KEEP_MONTHS } = require('../../src/main/app-log.js');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pilates-log-')), 'logs');

test('a line per event, in this month\'s file, with the local time', () => {
  const dir = tmp();
  const log = createLog(dir, { now: () => new Date(2026, 10, 25, 9, 5, 7) });
  log.info('app.start', { version: '0.9.0' });
  log.error('page.error', errorDetail(new Error('boom')));
  const text = fs.readFileSync(path.join(dir, '2026-11.log'), 'utf8');
  const lines = text.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0], '2026-11-25 09:05:07 [info] app.start {"version":"0.9.0"}');
  assert.match(lines[1], /^2026-11-25 09:05:07 \[error\] page\.error \{"message":"boom","stack":"Error: boom\\n/);
});

test('a new month gets a new file, and only the last 12 months are kept', () => {
  const dir = tmp();
  let now = new Date(2025, 0, 10);
  const log = createLog(dir, { now: () => now });
  for (let m = 0; m < 15; m++) {
    now = new Date(2025, m, 10);
    log.info('app.start');
  }
  const files = fs.readdirSync(dir).sort();
  assert.equal(files.length, KEEP_MONTHS);
  assert.equal(files[0], '2025-04.log');
  assert.equal(files[files.length - 1], '2026-03.log');
});

test('readAll gives every month, oldest first', () => {
  const dir = tmp();
  let now = new Date(2026, 9, 1);
  const log = createLog(dir, { now: () => now });
  log.info('october');
  now = new Date(2026, 10, 1);
  log.info('november');
  const all = log.readAll();
  assert.ok(all.indexOf('===== 2026-10.log') < all.indexOf('===== 2026-11.log'));
  assert.match(all, /october[\s\S]*november/);
});

test('a log that cannot be written never throws', () => {
  const dir = tmp();
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.writeFileSync(dir, 'a file where the folder should be');
  const log = createLog(dir);
  assert.doesNotThrow(() => log.error('x', { a: 1 }));
  assert.equal(log.readAll(), '');
});

test('long details are cut, and one event is always one line', () => {
  const dir = tmp();
  const log = createLog(dir, { now: () => new Date(2026, 10, 25) });
  log.warn('big', 'x'.repeat(10000) + '\nsecond line');
  const lines = fs.readFileSync(path.join(dir, '2026-11.log'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.ok(lines[0].length < 4100);
});
