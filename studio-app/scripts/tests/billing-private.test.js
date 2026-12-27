// Private lessons: a price, "paid on the spot", and optionally one of
// her students. Run: node --test scripts/tests/billing-private.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/renderer/billing.js');

const settings = {
  trialPrice: 60,
  plans: [
    { id: 'monthly', price: 200, lessons: 4 },
    { id: 'quarterly', price: 480, lessons: 12 },
  ],
};
const rachel = { id: 's1', name: 'Rachel', periods: [{ planId: 'monthly', from: '2026-11-05', to: '' }], enrollments: [] };
const lesson = (over) => ({ id: 'a' + Math.random(), type: 'private', name: 'Dina', date: '2026-11-10', time: '12:00', price: 150, paid: false, ...over });
const data = (diary, extra = {}) => ({ settings, students: [rachel], payments: [], diary, ...extra });

test('unpaid lesson of someone from outside: listed, not in any student\'s charges', () => {
  const d = data([lesson()]);
  assert.equal(b.unpaidLessons(d, '2026-11-30').length, 1);
  assert.equal(b.totalCharges(rachel, settings, '2026-11-30', d), 200);
});

test('a lesson is owed only from its date', () => {
  const d = data([lesson({ date: '2026-12-05' })]);
  assert.equal(b.unpaidLessons(d, '2026-11-30').length, 0);
  assert.equal(b.unpaidLessons(d, '2026-12-05').length, 1);
});

test('paid on the spot: not owed, counted as received in its month', () => {
  const d = data([lesson({ paid: true, paidOn: '2026-11-10' })]);
  assert.equal(b.unpaidLessons(d, '2026-11-30').length, 0);
  assert.equal(b.lessonsPaidIn(d, '2026-11'), 150);
  assert.equal(b.lessonsPaidIn(d, '2026-12'), 0);
});

test('linked to a student: an unpaid lesson is her charge, not listed on its own', () => {
  const d = data([lesson({ studentId: 's1' })]);
  assert.equal(b.unpaidLessons(d, '2026-11-30').length, 0);
  const c = b.chargeSchedule(rachel, settings, '2026-11-30', d);
  assert.deepEqual(c.map((x) => [x.date, x.amount, x.kind]), [['2026-11-05', 200, 'period'], ['2026-11-10', 150, 'private']]);
  assert.equal(b.studentBalance(rachel, d, '2026-11-30').balance, 350);
});

test('linked and paid on the spot: not in her debt', () => {
  const d = data([lesson({ studentId: 's1', paid: true, paidOn: '2026-11-10' })]);
  assert.equal(b.studentBalance(rachel, d, '2026-11-30').balance, 200);
  assert.equal(b.lessonsPaidIn(d, '2026-11'), 150);
});

test('linked to a student since deleted: listed on its own again', () => {
  const d = data([lesson({ studentId: 'gone' })]);
  assert.equal(b.unpaidLessons(d, '2026-11-30').length, 1);
});

test('a private lesson is never "the next charge"', () => {
  const d = data([lesson({ studentId: 's1', date: '2026-11-20' })]);
  assert.deepEqual(b.nextCharge(rachel, d, '2026-11-15'), { date: '2026-12-03', amount: 200 }); // 4 weeks (no group)
});

test('hypopressive and lessons without a price (from before) are not money', () => {
  const d = data([lesson({ type: 'hypopressive' }), lesson({ price: undefined }), lesson({ price: 0 })]);
  assert.equal(b.unpaidLessons(d, '2026-11-30').length, 0);
  assert.equal(b.lessonsIn(d, '2026-11'), 0);
});

test('this month\'s private lessons, paid or not', () => {
  const d = data([lesson(), lesson({ paid: true }), lesson({ date: '2026-12-01' })]);
  assert.equal(b.lessonsIn(d, '2026-11'), 300);
});

test('without data (old callers), nothing changes', () => {
  assert.equal(b.totalCharges(rachel, settings, '2026-11-30'), 200);
});
