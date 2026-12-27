// Classes with sign-up:
// hypopressive is charged to who takes part; a special class counts as one of her lessons.
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/renderer/billing.js');
const model = require('../../src/renderer/model.js');

// c2 = Sunday 20:30. Her plan starts Sunday 3/1/2027, 4 lessons: 3, 10, 17, 24/1 -> 31/1.
function setup({ closedDays = [], diary = [] } = {}) {
  const data = model.createInitialData();
  data.createdAt = '2026-01-01T00:00:00Z';
  const s = { id: 'v', name: 'v', periods: [{ planId: 'monthly', from: '2027-01-03', to: '' }], enrollments: [{ classId: 'c2', from: '2027-01-03', to: '' }] };
  data.students.push(s);
  data.closedDays = closedDays;
  data.diary = diary;
  return { data, s };
}
const days = ({ data, s }, asOf) => b.chargeSchedule(s, data.settings, asOf, data).filter((c) => c.kind === 'period' || c.kind === 'topup').map((c) => c.date);
const closedWeek = [{ id: 'd1', from: '2027-01-17', to: '2027-01-23', note: 'חנוכה' }];
const special = (date, who = ['v']) => ({ id: 'e' + date, type: 'special', date, time: '20:30', capacity: 7, open: false, participants: who.map((id, i) => ({ id: 'm' + i, studentId: id })) });
const hypo = (participants, over = {}) => ({ id: 'h1', type: 'hypopressive', date: '2027-01-12', time: '19:00', date2: '2027-01-19', time2: '19:00', capacity: 3, open: true, participants, ...over });

test('a closed week with no special class: the next charge is a week later', () => {
  assert.deepEqual(days(setup({ closedDays: closedWeek }), '2027-03-31'), ['2027-01-03', '2027-02-07', '2027-03-07']);
});

test('she took part in the special class that week: it is one of her 4, charged on time', () => {
  const x = setup({ closedDays: closedWeek, diary: [special('2027-01-20')] });
  assert.deepEqual(days(x, '2027-03-31'), ['2027-01-03', '2027-01-31', '2027-02-28', '2027-03-28']);
});

test('a special class she did not take part in changes nothing for her', () => {
  const x = setup({ closedDays: closedWeek, diary: [special('2027-01-20', ['someone-else'])] });
  assert.deepEqual(days(x, '2027-03-31'), ['2027-01-03', '2027-02-07', '2027-03-07']);
});

test('a special class in a week with her regular class too: one more lesson, the 4 end sooner', () => {
  // 3, 10, 17, 20 (special) -> the next package on 24/1
  const x = setup({ diary: [special('2027-01-20')] });
  assert.deepEqual(days(x, '2027-02-28'), ['2027-01-03', '2027-01-24', '2027-02-21']);
});

test('one special class counts as one lesson only', () => {
  const two = [...closedWeek, { id: 'd2', from: '2027-01-24', to: '2027-01-30', note: '' }];
  const x = setup({ closedDays: two, diary: [special('2027-01-20')] });
  assert.deepEqual(days(x, '2027-02-28'), ['2027-01-03', '2027-02-07']);
});

test('hypopressive: the price is her charge on the first meeting, never "the next charge"', () => {
  const x = setup({ diary: [hypo([{ id: 'm1', studentId: 'v' }])] });
  const c = b.chargeSchedule(x.s, x.data.settings, '2027-01-30', x.data);
  assert.deepEqual(c.map((y) => [y.date, y.amount, y.kind]), [['2027-01-03', 200, 'period'], ['2027-01-12', 350, 'hypopressive']]);
  assert.equal(b.studentBalance(x.s, x.data, '2027-01-11').charges, 200, 'not before the first meeting');
  assert.deepEqual(b.nextCharge(x.s, x.data, '2027-01-05'), { date: '2027-01-31', amount: 200 });
  assert.equal(b.unpaidLessons(x.data, '2027-01-31').length, 0, 'hers is in her debt, not listed apart');
});

test('hypopressive: someone from outside is listed as not paid, until paid', () => {
  const x = setup({ diary: [hypo([{ id: 'm1', name: 'Dina', paid: false }, { id: 'm2', name: 'Shira', paid: true, paidOn: '2027-01-12' }])] });
  const list = b.unpaidLessons(x.data, '2027-01-31');
  assert.deepEqual(list.map((u) => [u.key, u.name, u.amount]), [['h1:m1', 'Dina', 350]]);
  assert.equal(b.unpaidLessons(x.data, '2027-01-11').length, 0, 'only from the first meeting');
  assert.equal(b.lessonsPaidIn(x.data, '2027-01'), 350);
  assert.equal(b.lessonsIn(x.data, '2027-01'), 700, 'both places, paid or not');
});

test('hypopressive: the price from its date (settings history)', () => {
  const x = setup({ diary: [hypo([{ id: 'm1', studentId: 'v' }])] });
  x.data.settings.hypoPrices.push({ from: '2027-01-10', price: 400 });
  assert.equal(b.studentBalance(x.s, x.data, '2027-01-30').charges, 600);
});

test('data version 5 (and on): an old hypopressive appointment becomes a class, someone from outside, paid', () => {
  const d = model.createInitialData();
  d.version = 4;
  delete d.settings.hypoPrices;
  delete d.settings.hypoPrice;
  d.diary = [
    { id: 'a1', type: 'hypopressive', name: 'דנה לוי', date: '2026-11-10', time: '18:30', notes: '' },
    { id: 'a2', type: 'private', name: 'רחל', date: '2026-11-11', time: '12:00', notes: '', price: 150 },
  ];
  const m = model.migrate(d);
  assert.equal(m.version, model.DATA_VERSION);
  const h = m.diary[0];
  assert.equal(h.capacity, 3);
  assert.equal(h.open, false);
  assert.equal(h.name, undefined);
  assert.equal(h.participants.length, 1);
  assert.equal(h.participants[0].name, 'דנה לוי');
  assert.equal(h.participants[0].paid, true);
  assert.equal(m.diary[1].name, 'רחל', 'a private lesson is left as it is');
  assert.equal(b.hypoPriceAt(m.settings, '2026-12-01'), 350);
  assert.equal(b.unpaidLessons(m, '2026-12-01').filter((u) => u.appt.type === 'hypopressive').length, 0);
});
