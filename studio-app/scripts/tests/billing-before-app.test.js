// Lessons from before the app was first opened count. The teacher enters a student
// who already comes with the start date = the first lesson of the package she is in now (up to 3
// weeks back on 4 lessons, 11 on 12). Before the fix the first groups began on data.createdAt, so
// those weeks were not counted and her next charge came late.
// c3 = Monday 08:50.
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/renderer/billing.js');
const schedule = require('../../src/renderer/schedule.js');
const model = require('../../src/renderer/model.js');

function setup({ planId = 'monthly', from, createdAt = '2026-12-07T10:00:00Z', classes } = {}) {
  const data = model.createInitialData();
  data.createdAt = createdAt;
  if (classes) data.classes = classes(data.classes);
  const s = { id: 'v', name: 'v', periods: [{ planId, from, to: '' }], enrollments: [{ classId: 'c3', from, to: '' }] };
  data.students.push(s);
  return { data, s };
}
const days = ({ data, s }, asOf) => b.chargeSchedule(s, data.settings, asOf, data).map((c) => c.date);

test('4 lessons: entered on 7/12 with a start on 30/11, the next charge is on 28/12', () => {
  const x = setup({ from: '2026-11-30' });
  assert.equal(x.data.classes.find((c) => c.id === 'c3').day, 1, 'c3 is a Monday group');
  assert.deepEqual(days(x, '2027-01-10'), ['2026-11-30', '2026-12-28']);
  assert.deepEqual(b.nextCharge(x.s, x.data, '2026-12-07'), { date: '2026-12-28', amount: 200 });
  assert.equal(b.totalCharges(x.s, x.data.settings, '2026-12-07', x.data), 200, 'only the current package so far');
});

test('12 lessons: entered on 7/12, started on 14/9; Yom Kippur and Sukkot are not lessons', () => {
  // Mondays 21/9 (Yom Kippur) and 28/9 (Sukkot) are closed. 14/9, then 5/10 ... 14/12 = 12 lessons.
  const x = setup({ planId: 'quarterly', from: '2026-09-14' });
  const c3 = x.data.classes.find((c) => c.id === 'c3');
  assert.equal(schedule.skipReason(c3, '2026-09-21', x.data), 'holiday');
  assert.equal(schedule.skipReason(c3, '2026-09-28', x.data), 'holiday');
  assert.deepEqual(days(x, '2027-01-31'), ['2026-09-14', '2026-12-21']);
});

test('4 lessons over the autumn holidays, all before the app was opened', () => {
  // 14/9, 5/10, 12/10, 19/10 -> the next package on 26/10 (not 12/10). 200, 200, 80, 200.
  const x = setup({ from: '2026-09-14', createdAt: '2026-12-01T10:00:00Z' });
  const charges = b.chargeSchedule(x.s, x.data.settings, '2026-12-31', x.data).map((c) => [c.date, c.amount]);
  assert.deepEqual(charges, [['2026-09-14', 200], ['2026-10-26', 200], ['2026-11-23', 80], ['2026-12-21', 200]]);
});

test('a group with a real start date still starts on it', () => {
  const x = setup({
    from: '2026-11-02',
    classes: (list) => list.map((c) => (c.id === 'c3' ? { ...c, startDate: '2026-11-16' } : c)),
  });
  // The group began on 16/11: 16, 23, 30/11, 7/12 -> the next charge on 14/12.
  assert.deepEqual(days(x, '2026-12-31'), ['2026-11-02', '2026-12-14']);
});

test('the line file is the same as before: a first group starts on the day the app was opened', () => {
  const lineExport = require('../../src/renderer/line-export.js');
  const x = setup({ from: '2026-11-30' });
  const file = lineExport.buildLineExport(x.data, '2026-12-07', { now: '2026-12-07T10:00:00Z' });
  assert.equal(file.classes.find((c) => c.id === 'c3').from, '2026-12-07');
});
