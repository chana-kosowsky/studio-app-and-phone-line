// Debt calculation tests. Run: node --test scripts/tests
// The rules themselves are listed at the top of src/renderer/billing.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/renderer/billing.js');
const roster = require('../../src/renderer/roster.js');

const settings = {
  trialPrice: 60,
  plans: [
    { id: 'monthly', price: 200, lessons: 4 },
    { id: 'quarterly', price: 480, lessons: 12 },
  ],
};
const data = (payments = []) => ({ settings, payments });
const amounts = (s, asOf, st = settings) => b.chargeSchedule(s, st, asOf).map((c) => c.amount);
const dates = (s, asOf, st = settings) => b.chargeSchedule(s, st, asOf).map((c) => c.date);
// A student with a single period. `to` = the leave date ('' = continues). No group here, so
// (without the whole data) one lesson a week from the start: the rules with groups and holidays
// are in billing-missed.test.js and edge-cases.test.js.
const one = (planId, from, to = '', id = 'a') => ({ id, periods: [{ planId, from, to }], enrollments: [] });

test('addMonths keeps the day, clamps short months (used for month ends on the Debts screen)', () => {
  assert.equal(b.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(b.addMonths('2026-01-31', 2), '2026-03-31');
  assert.equal(b.addMonths('2026-11-15', 3), '2027-02-15');
});

test('4 lessons: charged on the start date, and again after 4 lessons (4 weeks)', () => {
  const s = one('monthly', '2026-03-15');
  assert.equal(b.totalCharges(s, settings, '2026-03-14'), 0);
  assert.equal(b.totalCharges(s, settings, '2026-03-15'), 200);
  assert.equal(b.totalCharges(s, settings, '2026-04-11'), 200);
  assert.equal(b.totalCharges(s, settings, '2026-04-12'), 400);
});

test('4 lessons: every 3 packages cost at most 480 (200, 200, 80)', () => {
  const s = one('monthly', '2026-03-15');
  assert.deepEqual(dates(s, '2026-08-15'), ['2026-03-15', '2026-04-12', '2026-05-10', '2026-06-07', '2026-07-05', '2026-08-02']);
  assert.deepEqual(amounts(s, '2026-08-15'), [200, 200, 80, 200, 200, 80]);
  assert.equal(b.totalCharges(s, settings, '2026-08-15'), 960);
  const kinds = b.chargeSchedule(s, settings, '2026-05-10').map((c) => c.kind);
  assert.deepEqual(kinds, ['period', 'period', 'topup']);
  assert.equal(b.chargeSchedule(s, settings, '2026-05-10')[2].cap, 480);
  assert.equal(b.chargeSchedule(s, settings, '2026-05-10')[2].lessons, 12);
});

test('4 lessons: leaving after 2 packages = 400, after 4 packages = 680', () => {
  assert.equal(b.totalCharges(one('monthly', '2026-03-15', '2026-05-10'), settings, '2026-12-01'), 400);
  assert.equal(b.totalCharges(one('monthly', '2026-03-15', '2026-06-08'), settings, '2026-12-01'), 680);
});

test('leaving on a charge date: that package is not charged', () => {
  assert.equal(b.totalCharges(one('monthly', '2026-03-15', '2026-04-12'), settings, '2026-12-01'), 200);
  assert.equal(b.totalCharges(one('monthly', '2026-03-15', '2026-04-13'), settings, '2026-12-01'), 400);
});

test('12 lessons: 480 up front, in full even when leaving early, renews after 12 lessons', () => {
  assert.deepEqual(dates(one('quarterly', '2026-03-15'), '2026-11-17'), ['2026-03-15', '2026-06-07', '2026-08-30']);
  assert.deepEqual(amounts(one('quarterly', '2026-03-15'), '2026-11-17'), [480, 480, 480]);
  assert.equal(b.totalCharges(one('quarterly', '2026-03-15', '2026-04-01'), settings, '2026-12-01'), 480);
});

test('12 lessons from 15/3, paid 960 -> owes 480 on 17/11', () => {
  const bal = b.studentBalance(one('quarterly', '2026-03-15', '', 'q'), data([{ studentId: 'q', amount: 960 }]), '2026-11-17');
  assert.equal(bal.balance, 480);
});

test('settings still counted in months (not upgraded yet): a month is 4 lessons', () => {
  const old = { trialPrice: 60, plans: [{ id: 'monthly', price: 200, months: 1 }, { id: 'quarterly', price: 480, months: 3 }] };
  assert.deepEqual(amounts(one('monthly', '2026-03-15'), '2026-08-15', old), [200, 200, 80, 200, 200, 80]);
  assert.deepEqual(dates(one('quarterly', '2026-03-15'), '2026-11-17', old), ['2026-03-15', '2026-06-07', '2026-08-30']);
});

test('trial: 60 while on trial; after signing up the 60 paid counts toward the first payment', () => {
  const t = one('trial', '2026-11-01', '', 't');
  const paid60 = data([{ studentId: 't', amount: 60 }]);
  assert.equal(b.studentBalance(t, paid60, '2026-11-17').balance, 0);
  roster.changePlan(t, 'monthly', '2026-11-10'); // signed up on 10/11
  assert.equal(b.studentBalance(t, paid60, '2026-11-17').balance, 140);
  const kinds = b.chargeSchedule(t, settings, '2026-11-17').map((c) => `${c.kind}:${c.amount}`);
  assert.deepEqual(kinds, ['trial:60', 'period:200', 'trialOffset:-60']);
});

test('trial in January, signed up in March: no charges for the months in between, and no deduction', () => {
  const t = one('trial', '2026-01-05', '', 't');
  roster.changePlan(t, 'monthly', '2026-03-15');
  assert.equal(b.totalCharges(t, settings, '2026-03-20'), 260); // 60 + 200: too late for the deduction
});

test('the trial price is deducted only when the plan starts by the end of the week after the trial week', () => {
  // Sunday 1/3/2026 and Thursday 5/3/2026 are in the same week: both until Saturday 14/3
  assert.equal(b.trialOffsetUntil('2026-03-01'), '2026-03-14');
  assert.equal(b.trialOffsetUntil('2026-03-05'), '2026-03-14');
  assert.equal(b.trialOffsetUntil('2026-03-07'), '2026-03-14'); // a Saturday: still that week
  const signUp = (trial, from) => {
    const t = one('trial', trial, '', 't');
    roster.changePlan(t, 'monthly', from);
    return b.chargeSchedule(t, settings, from).map((c) => [c.kind, c.amount]);
  };
  assert.deepEqual(signUp('2026-03-01', '2026-03-08'), [['trial', 60], ['period', 200], ['trialOffset', -60]]);
  assert.deepEqual(signUp('2026-03-05', '2026-03-14'), [['trial', 60], ['period', 200], ['trialOffset', -60]], 'the last day');
  assert.deepEqual(signUp('2026-03-01', '2026-03-15'), [['trial', 60], ['period', 200]], 'a day later: no deduction');
});

test('plan change from the next renewal keeps the past (4 lessons twice, then 12 lessons)', () => {
  const s = one('monthly', '2026-03-15');
  assert.equal(b.nextRenewal(s, settings, '2026-04-20'), '2026-05-10');
  roster.changePlan(s, 'quarterly', '2026-05-10');
  assert.deepEqual(amounts(s, '2026-05-10'), [200, 200, 480]);
  assert.deepEqual(dates(s, '2026-08-02'), ['2026-03-15', '2026-04-12', '2026-05-10', '2026-08-02']);
});

test('12 lessons, then 4 lessons from the next renewal: the run of 3 starts again (200, 200, 80)', () => {
  const s = one('quarterly', '2026-03-15');
  assert.equal(b.nextRenewal(s, settings, '2026-04-01'), '2026-06-07');
  roster.changePlan(s, 'monthly', '2026-06-07');
  assert.deepEqual(amounts(s, '2026-08-02'), [480, 200, 200, 80]);
});

test('left and came back: the weeks away are not charged, the run of 3 starts again', () => {
  const s = one('monthly', '2026-03-15');
  roster.leave(s, '2026-05-10'); // charged 15/3 and 12/4
  roster.comeBack(s, 'monthly', '2026-10-15', []);
  assert.deepEqual(dates(s, '2026-12-10'), ['2026-03-15', '2026-04-12', '2026-10-15', '2026-11-12', '2026-12-10']);
  assert.deepEqual(amounts(s, '2026-12-10'), [200, 200, 200, 200, 80]);
});

test('price change applies only from its date; earlier charges keep the old price', () => {
  const st = {
    trialPrice: 60,
    trialPrices: [{ from: '2027-01-01', price: 70 }],
    plans: [
      { id: 'monthly', price: 200, lessons: 4, prices: [{ from: '2000-01-01', price: 200 }, { from: '2027-01-01', price: 220 }] },
      { id: 'quarterly', price: 480, lessons: 12, prices: [{ from: '2000-01-01', price: 480 }, { from: '2027-01-01', price: 540 }] },
    ],
  };
  // run 1 (from 15/10/2026, cap 480): 200, 200, 80. Run 2 (from 7/1/2027, cap 540): 220, 220, 100
  assert.deepEqual(dates(one('monthly', '2026-10-15'), '2027-03-04', st), ['2026-10-15', '2026-11-12', '2026-12-10', '2027-01-07', '2027-02-04', '2027-03-04']);
  assert.deepEqual(amounts(one('monthly', '2026-10-15'), '2027-03-04', st), [200, 200, 80, 220, 220, 100]);
  assert.deepEqual(amounts(one('quarterly', '2026-11-01'), '2027-02-01', st), [480, 540]); // 1/11, 24/1
  assert.equal(b.totalCharges(one('trial', '2026-12-31'), st, '2027-12-31'), 60);
  assert.equal(b.totalCharges(one('trial', '2027-01-01'), st, '2027-12-31'), 70);
});

test('opening balance is added to the debt', () => {
  const o = { ...one('monthly', '2026-11-17', '', 'o'), openingBalance: 350 };
  assert.equal(b.studentBalance(o, data([{ studentId: 'o', amount: 100 }]), '2026-11-17').balance, 450);
});

test('a change in the number of lessons applies only to packages from its date', () => {
  const st = {
    trialPrice: 60,
    plans: [
      { id: 'monthly', price: 200, lessons: 4 },
      // 12 lessons until 1/9/2026, then 16
      { id: 'quarterly', price: 480, lessons: 16, lessonsHistory: [{ from: '2000-01-01', lessons: 12 }, { from: '2026-09-01', lessons: 16 }] },
    ],
  };
  const s = one('quarterly', '2026-03-15');
  // 15/3 (12) -> 7/6 (12) -> 30/8 (still 12, it starts before 1/9) -> 22/11 (16) -> 14/3/2027
  assert.deepEqual(dates(s, '2027-06-01', st), ['2026-03-15', '2026-06-07', '2026-08-30', '2026-11-22', '2027-03-14']);
  assert.equal(b.nextRenewal(s, st, '2026-10-01'), '2026-11-22');
});

test('the discount follows the plans on the day each run starts', () => {
  const st = {
    trialPrice: 60,
    plans: [
      { id: 'monthly', price: 200, lessons: 4 },
      { id: 'quarterly', price: 480, lessons: 12, lessonsHistory: [{ from: '2000-01-01', lessons: 12 }] },
    ],
  };
  assert.deepEqual(amounts(one('monthly', '2026-03-15'), '2026-08-15', st), [200, 200, 80, 200, 200, 80]);
  // A plan of 4 that becomes 8 lessons: 12 is not made of packages of 8, so no discount from then on.
  const st2 = { ...st, plans: [{ ...st.plans[0], lessonsHistory: [{ from: '2000-01-01', lessons: 4 }, { from: '2026-05-01', lessons: 8 }] }, st.plans[1]] };
  const c = b.chargeSchedule(one('monthly', '2026-03-15'), st2, '2026-10-01');
  assert.deepEqual(c.map((x) => [x.date, x.amount]), [['2026-03-15', 200], ['2026-04-12', 200], ['2026-05-10', 200], ['2026-07-05', 200], ['2026-08-30', 200]]);
});

test('a closed week does not move a student with no group: she had no lesson to miss', () => {
  const model = require('../../src/renderer/model.js');
  const base = model.createInitialData();
  const s = { ...one('monthly', '2027-01-10'), id: 'v' };
  base.students.push(s);
  const vacation = { ...base, closedDays: [{ id: 'd1', from: '2027-01-17', to: '2027-01-23', note: 'חופש' }] };
  const days = (d) => b.chargeSchedule(s, d.settings, '2027-03-31', d).map((c) => c.date);
  assert.deepEqual(days(vacation), ['2027-01-10', '2027-02-07', '2027-03-07']);
  assert.deepEqual(days(vacation), days(base));
});
