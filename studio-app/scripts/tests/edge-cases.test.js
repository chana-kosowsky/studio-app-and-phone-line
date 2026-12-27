// Edge cases before the first version for the studio: real holiday dates of the
// coming years, checked against the billing and holiday rules.
// Every expected date here was worked out by hand from the Hebrew calendar.
// A plan is a package of lessons: the next charge is on her next lesson
// after 4 (or 12) lessons that took place.
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/renderer/billing.js');
const schedule = require('../../src/renderer/schedule.js');
const model = require('../../src/renderer/model.js');
const roster = require('../../src/renderer/roster.js');
const lineExport = require('../../src/renderer/line-export.js');

// Groups of the initial schedule: c1 Sun 09:15, c2 Sun 20:30, c5 Mon 20:30, c8 Tue 20:30,
// c10 Wed 08:50, c12 Wed 20:30, c13 Thu 09:15.
function setup(classIds, from, { plan = 'monthly', extra = [], to = '' } = {}) {
  const data = model.createInitialData();
  data.createdAt = '2026-01-01T00:00:00Z';
  data.settings.extraHolidays = extra;
  const s = { id: 'v', name: 'v', phone: '0501234567', periods: [{ planId: plan, from, to }], enrollments: classIds.map((classId) => ({ classId, from, to: '' })) };
  data.students.push(s);
  return { data, s };
}
const charges = ({ data, s }, asOf) => b.chargeSchedule(s, data.settings, asOf, data).map((c) => `${c.date} ${c.amount}`);

// ---------- Chanukah (Sat 5/12/2026 - Sat 12/12/2026) ----------
test('Chanukah is not closed unless the teacher adds it: every 4 Sundays', () => {
  // 15, 22, 29/11, 6/12 -> 13/12; 13, 20, 27/12, 3/1 -> 10/1
  assert.deepEqual(charges(setup(['c2'], '2026-11-15'), '2027-01-31'), ['2026-11-15 200', '2026-12-13 200', '2027-01-10 80']);
});

test('Chanukah added as closed: every group with a class that week gets its 4th lesson a week later', () => {
  const next = { c1: '2026-12-20', c2: '2026-12-20', c5: '2026-12-21', c8: '2026-12-22', c10: '2026-12-23', c12: '2026-12-23', c13: '2026-12-24' };
  for (const [c, day] of Object.entries(next)) {
    const open = charges(setup([c], '2026-11-15'), '2027-01-31')[1].slice(0, 10);
    const closed = charges(setup([c], '2026-11-15', { extra: ['chanukah'] }), '2027-01-31')[1].slice(0, 10);
    assert.equal(closed, day, c);
    assert.equal(schedule.addDays(open, 7), closed, c + ': exactly a week later');
  }
});

test('Chanukah closed: the card shows the next charge on 20/12', () => {
  const x = setup(['c2'], '2026-11-15', { extra: ['chanukah'] });
  assert.deepEqual(b.nextCharge(x.s, x.data, '2026-12-06'), { date: '2026-12-20', amount: 200 });
});

test('Chanukah closed, but she came to a special class that week: it is one of her 4, not postponed', () => {
  const x = setup(['c2'], '2026-11-15', { extra: ['chanukah'] });
  x.data.diary.push({ id: 'sp', type: 'special', date: '2026-12-10', time: '10:00', capacity: 7, open: false, participants: [{ id: 'p', studentId: 'v' }] });
  assert.deepEqual(charges(x, '2027-01-31'), ['2026-11-15 200', '2026-12-13 200', '2027-01-10 80']);
});

test('Chanukah over two weeks (Wed 13/12/2028 - Wed 20/12/2028): Wednesday loses two lessons, Sunday one', () => {
  assert.deepEqual(charges(setup(['c12'], '2028-11-25'), '2029-01-31'), ['2028-11-25 200', '2028-12-27 200', '2029-01-24 80']);
  assert.deepEqual(charges(setup(['c12'], '2028-11-25', { extra: ['chanukah'] }), '2029-01-31'), ['2028-11-25 200', '2029-01-10 200']);
  assert.deepEqual(charges(setup(['c2'], '2028-11-25', { extra: ['chanukah'] }), '2029-01-31'), ['2028-11-25 200', '2028-12-31 200', '2029-01-28 80']);
});

test('Chanukah closed: no classes in the file for the line, and the days are listed as closed', () => {
  const x = setup(['c2'], '2026-11-15', { extra: ['chanukah'] });
  const file = lineExport.buildLineExport(x.data, '2026-12-01', { now: '2026-12-01T10:00:00Z', days: 30 });
  assert.ok(!file.occurrences.some((o) => o.date >= '2026-12-05' && o.date <= '2026-12-12'));
  assert.ok(file.occurrences.some((o) => o.date === '2026-12-13'), 'back on the Sunday after');
  assert.deepEqual(file.closedDays.filter((d) => d.key === 'chanukah').map((d) => d.date).length, 8);
});

// ---------- Tishrei 2027: RH Sat-Sun 2-3/10, erev YK Sun 10/10, YK Mon 11/10, Sukkot 15-23/10 ----------
test('Tishrei: Sunday loses three lessons (RH, erev Yom Kippur, chol hamoed)', () => {
  // 12, 19, 26/9, 24/10 -> 31/10
  assert.deepEqual(charges(setup(['c2'], '2027-09-12'), '2027-12-31'), ['2027-09-12 200', '2027-10-31 200', '2027-11-28 80', '2027-12-26 200']);
});
test('Tishrei: Monday loses two (Yom Kippur, chol hamoed), after its first 4', () => {
  // 13, 20, 27/9, 4/10 -> the next lesson is 25/10
  assert.deepEqual(charges(setup(['c5'], '2027-09-12'), '2027-12-31'), ['2027-09-12 200', '2027-10-25 200', '2027-11-22 80', '2027-12-20 200']);
});
test('Tishrei: Thursday loses only chol hamoed (in the second package)', () => {
  // 16, 23, 30/9, 7/10 -> 14/10; 14, 28/10, 4, 11/11 -> 18/11
  assert.deepEqual(charges(setup(['c13'], '2027-09-12'), '2027-12-31'), ['2027-09-12 200', '2027-10-14 200', '2027-11-18 80', '2027-12-16 200']);
});
test('she starts on Rosh Hashana itself: her 4 lessons start after the holidays', () => {
  // 24, 31/10, 7, 14/11 -> 21/11
  assert.deepEqual(charges(setup(['c2'], '2027-10-03'), '2027-12-31'), ['2027-10-03 200', '2027-11-21 200', '2027-12-19 80']);
});

// ---------- Tisha B'Av ----------
test("erev Tisha B'Av (Wed 11/8/2027): the evening group is postponed, the morning group is not", () => {
  assert.deepEqual(charges(setup(['c12'], '2027-07-20'), '2027-09-30'), ['2027-07-20 200', '2027-08-25 200', '2027-09-22 80']);
  assert.deepEqual(charges(setup(['c10'], '2027-07-20'), '2027-09-30'), ['2027-07-20 200', '2027-08-18 200', '2027-09-15 80']);
});
test("Tisha B'Av on Shabbat (2029) moves to Sunday 22/7: both Sunday groups are postponed", () => {
  assert.equal(schedule.holidayOn('2029-07-22', null), 'tishaBeav');
  assert.equal(schedule.holidayOn('2029-07-21', null), null, 'Shabbat itself is not marked');
  for (const c of ['c1', 'c2']) assert.deepEqual(charges(setup([c], '2029-07-08'), '2029-08-31'), ['2029-07-08 200', '2029-08-12 200'], c);
});
test("erev Tisha B'Av in the file for the line: closed from 16:00 only", () => {
  const x = setup(['c12'], '2027-07-20');
  const file = lineExport.buildLineExport(x.data, '2027-08-08', { now: '2027-08-08T10:00:00Z', days: 7 });
  assert.deepEqual(file.closedDays.find((d) => d.date === '2027-08-11'), { date: '2027-08-11', reason: 'holiday', key: 'tishaBeavEve', fromTime: '16:00' });
  assert.ok(file.occurrences.some((o) => o.date === '2027-08-11' && o.time === '08:50'), 'the morning class is on');
  assert.ok(!file.occurrences.some((o) => o.date === '2027-08-11' && o.time === '20:30'), 'the evening class is off');
});

// ---------- Yom HaAtzmaut ----------
test('Yom HaAtzmaut moves: Tue 2/5/2028 (from Monday), Thu 19/4/2029 (from Friday)', () => {
  assert.equal(schedule.extraHolidayOn('2028-05-02'), 'yomHaatzmaut');
  assert.equal(schedule.extraHolidayOn('2028-05-01'), null);
  assert.equal(schedule.extraHolidayOn('2029-04-19'), 'yomHaatzmaut');
});
test('Yom HaAtzmaut postpones only when the teacher adds it', () => {
  // Erev Shavuot (Tue 30/5/2028) is closed in both.
  assert.deepEqual(charges(setup(['c8'], '2028-04-20'), '2028-06-30'), ['2028-04-20 200', '2028-05-23 200', '2028-06-27 80']);
  assert.deepEqual(charges(setup(['c8'], '2028-04-20', { extra: ['yomHaatzmaut'] }), '2028-06-30'), ['2028-04-20 200', '2028-06-06 200']);
});

// ---------- the discount and the plans ----------
test('4 lessons: 200, 200, 80, and the count starts again; a month of 5 Sundays is not "a month"; Pesach', () => {
  // January 2027 has 5 Sundays: 3, 10, 17, 24 -> the 31st starts the next package.
  // 28/3, 4, 11, 18/4, (25/4 chol hamoed) -> 2/5
  assert.deepEqual(charges(setup(['c2'], '2027-01-03'), '2027-07-31'),
    ['2027-01-03 200', '2027-01-31 200', '2027-02-28 80', '2027-03-28 200', '2027-05-02 200', '2027-05-30 80', '2027-06-27 200', '2027-07-25 200']);
});
test('12 lessons: 480 each time, after 12 lessons; Pesach moves the second one by a week', () => {
  assert.deepEqual(charges(setup(['c2'], '2027-01-03', { plan: 'quarterly' }), '2027-09-30'), ['2027-01-03 480', '2027-03-28 480', '2027-06-27 480', '2027-09-19 480']);
});
test('two groups a week: two subscriptions, each with its own 4 lessons', () => {
  assert.deepEqual(charges(setup(['c2', 'c5'], '2027-01-03'), '2027-02-01'), ['2027-01-03 200', '2027-01-03 200', '2027-01-31 200', '2027-02-01 200']);
});

// ---------- leaving ----------
test('leaving in the middle of a package: it is paid in full, nothing after', () => {
  assert.deepEqual(charges(setup(['c2'], '2027-01-03', { to: '2027-02-20' }), '2027-06-30'), ['2027-01-03 200', '2027-01-31 200']);
});
test('leaving after two packages: 400, no discount', () => {
  const x = setup(['c2'], '2027-01-03', { to: '2027-02-28' });
  assert.equal(b.totalCharges(x.s, x.data.settings, '2027-12-31', x.data), 400);
});
test('12 lessons, leaving after a month: 480 all the same', () => {
  const x = setup(['c2'], '2027-01-03', { plan: 'quarterly', to: '2027-02-05' });
  assert.equal(b.totalCharges(x.s, x.data.settings, '2027-12-31', x.data), 480);
});

// ---------- trial ----------
test('trial: deducted up to Saturday of the next week, not a day later', () => {
  const signUp = (from) => {
    const x = setup([], '2027-03-01', { plan: 'trial' });
    x.s.periods[0].to = from;
    x.s.periods.push({ planId: 'monthly', from, to: '' });
    return b.totalCharges(x.s, x.data.settings, from, x.data);
  };
  assert.equal(b.trialOffsetUntil('2027-03-01'), '2027-03-13'); // Monday 1/3 -> Saturday 13/3
  assert.equal(signUp('2027-03-13'), 200, '60 + 200 - 60');
  assert.equal(signUp('2027-03-14'), 260, 'too late: no deduction');
});
test('trial: after 30 days without signing up she moves to "left" by herself, and leaves the line', () => {
  const x = setup([], '2027-03-01', { plan: 'trial' });
  assert.equal(roster.expireTrials(x.data, '2027-03-30'), 0, 'day 29: still a trial');
  assert.equal(roster.expireTrials(x.data, '2027-03-31'), 1, 'day 30: left');
  assert.equal(lineExport.buildLineExport(x.data, '2027-03-31', { now: 'x', days: 7 }).students.length, 0);
  assert.equal(b.totalCharges(x.s, x.data.settings, '2027-12-31', x.data), 60, 'only the trial');
});

// ---------- prices and the opening balance ----------
test('a new price applies from its date: a charge on that very day already has it', () => {
  const x = setup([], '2027-01-10');
  x.data.settings.plans[0].prices.push({ from: '2027-04-04', price: 220 });
  assert.deepEqual(charges(x, '2027-04-30'), ['2027-01-10 200', '2027-02-07 200', '2027-03-07 80', '2027-04-04 220']);
});
test('the opening balance (debt from before the app) is part of what she owes', () => {
  const x = setup([], '2027-01-10');
  x.s.openingBalance = 150;
  x.data.payments.push({ id: 'p', studentId: 'v', amount: 200, date: '2027-01-10', method: 'cash' });
  assert.equal(b.studentBalance(x.s, x.data, '2027-01-31').balance, 150);
});
