// "Who is coming" on the /logs/ page (src/rosters.js): every class and who
// the line had in it, also after an upload replaced the list. Run: npm test.
// Clock: Sunday 22/11/2026, 10:00. c2 = Sunday 20:30 (Rina), c8 = Tuesday 20:30 (7 regulars, full).
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, env, rows, studioData, uploadStudio } from './helpers.js';
import { monthRosters, saveRosters, handleRosters } from '../../src/rosters.js';

const put = (table, cols, ...v) => db.prepare(`INSERT INTO ${table} (${cols}) VALUES (${v.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...v).run();
const find = (list, classId, date) => list.find((c) => c.classId === classId && c.date === date);
const statusOf = (c) => Object.fromEntries(c.people.map((p) => [p.name, p.status]));

async function phoneActions() {
  await put('cancellations', 'student_id, class_id, date, created_at', 'rina', 'c2', '2026-11-22', 'x');
  await put('bookings', 'student_id, class_id, date, created_at', 'leah', 'c2', '2026-11-22', 'x');
  await put('bookings', 'student_id, class_id, date, created_at, by_teacher', 'dana', 'c2', '2026-11-22', 'x', 1);
  await put('cancellations', 'student_id, class_id, date, created_at', 'f1', 'c8', '2026-11-24', 'x');
  await put('waitlist', 'student_id, class_id, date, created_at', 'leah', 'c8', '2026-11-24', 'x');
}

test('a class: her regulars, who cancelled, make-ups, a place the teacher gave, who waits', async () => {
  await phoneActions();
  const list = await monthRosters(db, '2026-11');
  const sun = find(list, 'c2', '2026-11-22');
  assert.deepEqual(statusOf(sun), { 'רינה': 'cancelled', 'לאה': 'makeup', 'דנה': 'teacher' });
  assert.equal(sun.people.find((p) => p.name === 'רינה').phone, '0502222222');
  assert.equal(sun.taken, 2);
  assert.equal(sun.people[0].name, 'רינה', 'her regulars first');
  const tue = find(list, 'c8', '2026-11-24');
  assert.equal(statusOf(tue)['מלאה 1'], 'cancelled');
  assert.equal(statusOf(tue)['לאה'], 'waiting');
  assert.equal(tue.taken, 6);
  assert.equal(find(list, 'c2', '2026-11-22').savedAt, undefined, 'worked out now, not kept');
  // The studio moved c5 from 23/11 to 24/11 19:00; one who left on 1/11 is not in her class.
  const moved = list.find((c) => c.classId === 'c5');
  assert.equal(moved.when, '2026-11-24');
  assert.equal(moved.movedFrom, '2026-11-23');
  assert.ok(!sun.people.some((p) => p.name === 'עזבה'));
  // Only the month asked for.
  assert.ok(list.every((c) => c.when.startsWith('2026-11')));
  assert.ok((await monthRosters(db, '2026-12')).every((c) => c.when.startsWith('2026-12')));
});

test('before an upload the classes that passed are kept, and shown as they were', async () => {
  await phoneActions();
  // The day after: the upload keeps 22/11 (passed), not 24/11 (still to come).
  const n = await saveRosters(db, '2026-11-23', '2026-11-23T08:00:00Z');
  assert.ok(n >= 1);
  const kept = await rows('SELECT class_id, date FROM class_rosters');
  assert.ok(kept.some((r) => r.class_id === 'c2' && r.date === '2026-11-22'));
  assert.ok(!kept.some((r) => r.date >= '2026-11-23'));

  // The new list has Rina in no class and Dana is gone: the kept list still has them.
  const d = studioData();
  d.students = d.students.filter((s) => s.id !== 'dana');
  d.students.find((s) => s.id === 'rina').enrollments = [];
  await uploadStudio(d);
  const sun = find(await monthRosters(db, '2026-11'), 'c2', '2026-11-22');
  assert.deepEqual(statusOf(sun), { 'רינה': 'cancelled', 'לאה': 'makeup', 'דנה': 'teacher' });
  assert.equal(sun.savedAt, '2026-11-23T08:00:00Z');

  // Kept once: a later upload does not write over it.
  await saveRosters(db, '2026-11-24', '2026-11-24T08:00:00Z');
  const again = await rows("SELECT saved_at FROM class_rosters WHERE class_id = 'c2' AND date = '2026-11-22'");
  assert.equal(again[0].saved_at, '2026-11-23T08:00:00Z');
});

test('kept for a year', async () => {
  await put('class_rosters', 'class_id, date, on_date, time, capacity, saved_at', 'c1', '2025-11-01', '2025-11-01', '09:15', 7, 'x');
  await put('class_rosters', 'class_id, date, on_date, time, capacity, saved_at', 'c1', '2025-12-28', '2025-12-28', '09:15', 7, 'x');
  await saveRosters(db, '2026-11-23', '2026-11-23T08:00:00Z');
  const left = (await rows("SELECT date FROM class_rosters WHERE class_id = 'c1' AND date < '2026-01-01'")).map((r) => r.date);
  assert.deepEqual(left, ['2025-12-28']);
});

test('the page needs the password, and a month in the right form', async () => {
  const ask = (pw, month) => handleRosters(new Request('https://line.test/api/rosters?month=' + month, { headers: { 'x-logs-password': pw } }), { ...env, UPLOAD_PASSWORD: 'pw1' });
  assert.equal((await ask('wrong', '2026-11')).status, 401);
  assert.equal((await ask('pw1', '2026-13')).status, 400);
  const ok = await ask('pw1', '2026-11');
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.ok(body.ok && Array.isArray(body.classes));
});
