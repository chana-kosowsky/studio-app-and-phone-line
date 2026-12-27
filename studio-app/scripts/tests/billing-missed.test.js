// A plan is a package of lessons: 4 or 12.
// A class of hers that did not take place (holiday, closed day, or cancelled by the teacher
// without a make-up) is not a lesson, so the next charge comes a week later.
// c2 = Sunday 20:30, from Sunday 3/1/2027: 3, 10, 17, 24/1 -> the next package on 31/1.
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/renderer/billing.js');
const schedule = require('../../src/renderer/schedule.js');
const model = require('../../src/renderer/model.js');

// c2 = Sunday 20:30. The classes exist from data.createdAt.
function setup({ planId = 'monthly', from = '2027-01-03', classIds = ['c2'], closedDays = [], classChanges = [] } = {}) {
  const data = model.createInitialData();
  data.createdAt = '2026-01-01T00:00:00Z';
  const s = { id: 'v', name: 'v', periods: [{ planId, from, to: '' }], enrollments: classIds.map((classId) => ({ classId, from, to: '' })) };
  data.students.push(s);
  data.closedDays = closedDays;
  data.classChanges = classChanges;
  return { data, s };
}
const days = ({ data, s }, asOf) => b.chargeSchedule(s, data.settings, asOf, data).map((c) => c.date);
const week = (from, to) => [{ id: 'd1', from, to, note: 'חופש' }];

test('nothing missed: every 4 lessons, even in a month with 5 Sundays', () => {
  assert.deepEqual(days(setup(), '2027-03-31'), ['2027-01-03', '2027-01-31', '2027-02-28', '2027-03-28']);
});

test('a closed week: that class is not counted, the next charge a week later', () => {
  const x = setup({ closedDays: week('2027-01-17', '2027-01-23') });
  assert.deepEqual(days(x, '2027-03-31'), ['2027-01-03', '2027-02-07', '2027-03-07']);
  assert.equal(b.totalCharges(x.s, x.data.settings, '2027-02-06', x.data), 200, 'one package until the 6th');
  assert.equal(b.studentBalance(x.s, x.data, '2027-02-07').charges, 400, 'the next one on the 7th');
});

test('the next package starts on her next lesson: a closed day then moves it once more', () => {
  const x = setup({ closedDays: [...week('2027-01-17', '2027-01-23'), { id: 'd2', from: '2027-02-07', to: '2027-02-13', note: '' }] });
  assert.deepEqual(days(x, '2027-02-28'), ['2027-01-03', '2027-02-14']);
});

test('a holiday postpones (chol hamoed Pesach)', () => {
  assert.ok(schedule.holidayOn('2027-04-25', null), 'a Sunday of Pesach 2027');
  assert.deepEqual(days(setup({ from: '2027-04-04' }), '2027-05-31'), ['2027-04-04', '2027-05-09']);
});

test('the teacher cancels: not counted unless she makes it up', () => {
  const cancel = (makeup) => [{ id: 'x', classId: 'c2', date: '2027-01-10', type: 'cancel', ...(makeup ? { makeup: true } : {}) }];
  assert.deepEqual(days(setup({ classChanges: cancel(false) }), '2027-02-28'), ['2027-01-03', '2027-02-07']);
  assert.deepEqual(days(setup({ classChanges: cancel(true) }), '2027-02-28'), ['2027-01-03', '2027-01-31', '2027-02-28']);
});

test('a moved class took place: counted', () => {
  const moved = [{ id: 'x', classId: 'c2', date: '2027-01-10', type: 'move', newDate: '2027-01-12', newTime: '20:30' }];
  assert.deepEqual(days(setup({ classChanges: moved }), '2027-02-28'), ['2027-01-03', '2027-01-31', '2027-02-28']);
});

test('a closed day of another group, or no group at all: not postponed', () => {
  const monday = [{ id: 'd1', from: '2027-01-18', to: '2027-01-18', note: '' }]; // c2 is on Sunday
  assert.deepEqual(days(setup({ closedDays: monday }), '2027-02-28'), ['2027-01-03', '2027-01-31', '2027-02-28']);
  assert.deepEqual(days(setup({ classIds: [], closedDays: week('2027-01-17', '2027-01-23') }), '2027-02-28'), ['2027-01-03', '2027-01-31', '2027-02-28']);
});

test('two groups a week: two separate subscriptions, each charged and counted on its own', () => {
  // c3 = Monday 08:50, from Monday 4/1: 4, 11, (18 closed), 25/1, 1/2 -> 8/2
  const x = setup({ classIds: ['c2', 'c3'], closedDays: week('2027-01-17', '2027-01-23') });
  const c = b.chargeSchedule(x.s, x.data.settings, '2027-02-28', x.data);
  assert.deepEqual(c.map((y) => `${y.date} ${y.amount}`), ['2027-01-03 200', '2027-01-03 200', '2027-02-07 200', '2027-02-08 200']);
  assert.deepEqual(b.nextCharge(x.s, x.data, '2027-01-10'), { date: '2027-02-07', amount: 200 }, 'the soonest of the two');
});

test('two groups: one ends, the other subscription goes on alone', () => {
  const x = setup({ classIds: ['c2', 'c3'] });
  x.s.enrollments[1].to = '2027-01-12'; // left the Monday group after 4/1 and 11/1
  assert.deepEqual(days(x, '2027-03-31'), ['2027-01-03', '2027-01-03', '2027-01-31', '2027-02-28', '2027-03-28']);
});

test('a group moved to a new day carries on her subscription (not a second one)', () => {
  const x = setup();
  x.s.enrollments = [{ classId: 'c2', from: '2027-01-03', to: '2027-01-12' }, { classId: 'c3', from: '2027-01-12', to: '' }];
  // Sundays 3, 10/1, then Mondays 18, 25/1 -> the next package on Monday 1/2
  assert.deepEqual(days(x, '2027-02-20'), ['2027-01-03', '2027-02-01']);
});

test('12 lessons: the same rule', () => {
  const x = setup({ planId: 'quarterly', closedDays: week('2027-01-17', '2027-01-23') });
  // 12 Sundays without 17/1 -> 4/4; then 12 without 25/4 (Pesach) -> 4/7
  assert.deepEqual(days(x, '2027-07-31'), ['2027-01-03', '2027-04-04', '2027-07-04']);
});

test('without the whole data (old callers): one lesson a week, nothing missed', () => {
  const x = setup({ closedDays: week('2027-01-17', '2027-01-23') });
  assert.deepEqual(b.chargeSchedule(x.s, x.data.settings, '2027-02-28').map((c) => c.date), ['2027-01-03', '2027-01-31', '2027-02-28']);
});

test('nextCharge and nextRenewal follow the postponed date', () => {
  const x = setup({ closedDays: week('2027-01-17', '2027-01-23') });
  assert.deepEqual(b.nextCharge(x.s, x.data, '2027-01-20'), { date: '2027-02-07', amount: 200 });
  assert.equal(b.nextRenewal(x.s, x.data.settings, '2027-01-20', x.data), '2027-02-07');
  // after leaving: no next charge
  x.s.periods[0].to = '2027-02-01';
  assert.equal(b.nextCharge(x.s, x.data, '2027-01-20'), null);
});

test('an odd start date (year 1, typed by mistake) does not break the calculation', () => {
  const x = setup();
  x.s.periods[0].from = '0001-01-01';
  assert.doesNotThrow(() => b.studentBalance(x.s, x.data, '2026-11-30'));
});
