// The upload of the studio's list file. Run: npm test
// Builds a real file with the studio app's own code, so both sides read the same format.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { validate, statements, summary, samePassword, FORMATS } from '../../src/upload.js';

const require = createRequire(import.meta.url);
const lineExport = require('../../../studio-app/src/renderer/line-export.js');
const model = require('../../../studio-app/src/renderer/model.js');

const TODAY = '2026-11-22';
function studioFile() {
  const d = model.createInitialData();
  d.createdAt = '2026-01-01T00:00:00Z';
  for (let i = 0; i < 40; i++) {
    d.students.push({
      id: 's' + i, name: 'תלמידה ' + i, phone: '05' + String(10000000 + i * 7).slice(0, 8), phone2: i % 5 ? '' : '02' + String(5000000 + i),
      periods: [{ planId: 'monthly', from: '2026-01-01', to: '' }],
      enrollments: [{ classId: d.classes[i % 14].id, from: '2026-01-01', to: '' }],
    });
  }
  return lineExport.buildLineExport(d, TODAY, { now: '2026-11-22T10:00:00Z' });
}

test('a real file from the studio app is accepted', () => {
  const file = studioFile();
  const r = validate(JSON.stringify(file));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(summary(r.data), { students: 40, phones: 48, classes: 14, occurrences: file.occurrences.length, events: 0, createdAt: '2026-11-22T10:00:00Z', until: file.until });
});

test('anything else is refused, with a reason the page can show', () => {
  assert.equal(validate('not json').error, 'not-json');
  assert.equal(validate(JSON.stringify(model.createInitialData())).error, 'not-line-file'); // a backup
  const f = studioFile();
  assert.equal(validate(JSON.stringify({ ...f, formatVersion: 3 })).error, 'version');
  assert.equal(validate(JSON.stringify({ ...f, formatVersion: 1, events: undefined })).ok, true, 'a file from before is still fine');
  const twice = studioFile();
  twice.students[1].phones = [twice.students[0].phones[0]];
  assert.equal(validate(JSON.stringify(twice)).error, 'invalid');
  const orphan = studioFile();
  orphan.students[0].groups = [{ classId: 'nope', from: TODAY, to: '' }];
  assert.equal(validate(JSON.stringify(orphan)).error, 'invalid');
});

test('the upload replaces only the studio tables, in statements of at most 100 values', () => {
  const list = statements(studioFile(), '2026-11-22T11:00:00Z');
  const whole = list.filter((s) => /^DELETE FROM \w+$/.test(s.sql)).map((s) => s.sql.split(' ').pop());
  assert.deepEqual(whole, ['students', 'phones', 'classes', 'groups', 'occurrences', 'closed_days', 'special_participants']);
  // The other deletes touch only students added by phone, once the studio's list has their number
  for (const s of list.filter((x) => x.sql.startsWith('DELETE') && !/^DELETE FROM \w+$/.test(x.sql))) {
    assert.match(s.sql, /line-%|line_students WHERE phone IN \(SELECT phone FROM phones\)|special_/);
  }
  for (const s of list) {
    assert.ok(s.params.length <= 100, s.sql.slice(0, 40));
    assert.equal((s.sql.match(/\?/g) || []).length, s.params.length);
    // The line's own tables: only rows of a student added by phone move to her real id
    if (/cancellations|bookings|waitlist|admin_changes/.test(s.sql)) assert.match(s.sql, /WHERE student_id LIKE 'line-%'/);
  }
  const phoneRows = list.filter((s) => s.sql.startsWith('INSERT INTO phones')).reduce((n, s) => n + s.params.length / 2, 0);
  assert.equal(phoneRows, 48);
});

test('password check', () => {
  assert.equal(samePassword('abc123', 'abc123'), true);
  assert.equal(samePassword('abc124', 'abc123'), false);
  assert.equal(samePassword('', ''), false, 'no password set = nobody gets in');
  assert.equal(samePassword(null, 'x'), false);
});

test('the upload page accepts the same file versions as the server', () => {
  const page = readFileSync(new URL('../../public/upload/index.html', import.meta.url), 'utf8');
  const m = page.match(/if \(!\[([\d, ]+)\]\.includes\(d\.formatVersion\)\)/);
  assert.ok(m, 'the version check in the page was not found');
  assert.deepEqual(m[1].split(',').map(Number), FORMATS);
  assert.ok(FORMATS.includes(lineExport.FORMAT_VERSION));
});
