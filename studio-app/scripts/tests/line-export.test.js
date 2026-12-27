// The file for the phone line (src/renderer/line-export.js). Run: npm test
// Format: docs/line-file-format.md
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../src/renderer/line-export.js');
const model = require('../../src/renderer/model.js');

const TODAY = '2026-09-14'; // Monday. Yom Kippur 5787 = Monday 21/9/2026, erev = Sunday 20/9.
const p = (planId, from, to = '') => ({ planId, from, to });
const e = (classId, from, to = '') => ({ classId, from, to });

function sampleData() {
  const d = model.createInitialData();
  d.createdAt = '2026-01-01T00:00:00Z';
  d.classes = [
    { id: 'mon', day: 1, time: '20:30', capacity: 7, active: true },
    { id: 'sun', day: 0, time: '20:30', capacity: 7, active: true },
    { id: 'old', day: 2, time: '08:30', capacity: 7, active: false, endDate: '2026-06-01' },
  ];
  d.students = [
    { id: 'a', name: 'אילנה', phone: '0501111111', phone2: '026222222', notes: 'סוד', openingBalance: 300,
      periods: [p('monthly', '2026-01-01')], enrollments: [e('mon', '2026-01-01', '2026-10-01'), e('sun', '2026-10-01')] },
    { id: 'b', name: 'בתיה', phone: '0502222222', phone2: '', periods: [p('monthly', '2026-01-01', '2026-06-01')], enrollments: [] }, // left
    { id: 'c', name: 'גילה', phone: '0503333333', phone2: '', periods: [p('quarterly', '2026-10-01')], enrollments: [e('mon', '2026-10-01')] }, // starts later
    { id: 'd', name: 'דינה', phone: '0504444444', phone2: '', periods: [p('trial', '2026-09-10')], enrollments: [] }, // trial, within 30 days
  ];
  d.payments = [{ id: 'p1', studentId: 'a', amount: 200, date: '2026-09-01' }];
  d.diary = [{ id: 'x', type: 'private', name: 'פרטי', date: '2026-09-15', time: '12:00' }];
  return d;
}

test('who is on the line: current, starting later and trial; not those who left', () => {
  const out = L.buildLineExport(sampleData(), TODAY, { now: 'T' });
  assert.deepEqual(out.students.map((s) => s.id), ['a', 'c', 'd']);
  const [a, c, d] = out.students;
  assert.deepEqual(a.phones, ['0501111111', '026222222']);
  assert.deepEqual(a.groups, [{ classId: 'mon', from: TODAY, to: '2026-10-01' }, { classId: 'sun', from: '2026-10-01', to: '' }]);
  assert.equal(c.from, '2026-10-01');
  assert.equal(d.trial, true);
  assert.equal(d.to, '2026-10-10', 'a trial ends after 30 days');
});

test('nothing private goes to the line', () => {
  const text = JSON.stringify(L.buildLineExport(sampleData(), TODAY));
  for (const word of ['סוד', 'payments', 'openingBalance', 'notes', 'פרטי', 'usbPassword', 'amount']) {
    assert.equal(text.includes(word), false, word);
  }
});

test('classes: holidays, closed days and cancelled dates are left out; a moved class shows on its new date', () => {
  const data = sampleData();
  data.closedDays = [{ id: 'z', from: '2026-09-28', to: '2026-09-28', note: 'חופשה' }];
  data.classChanges = [
    { id: 'x1', classId: 'mon', date: '2026-09-14', type: 'cancel' },
    { id: 'x2', classId: 'sun', date: '2026-10-11', type: 'move', newDate: '2026-10-12', newTime: '19:00' },
  ];
  const out = L.buildLineExport(data, TODAY, { days: 35 });
  const mon = out.occurrences.filter((o) => o.classId === 'mon').map((o) => o.date);
  // 14/9 cancelled, 21/9 Yom Kippur, 28/9 chol hamoed Sukkot (and a closed day): only 5/10 and 12/10 remain
  assert.deepEqual(mon, ['2026-10-05', '2026-10-12']);
  assert.equal(out.occurrences.some((o) => o.classId === 'sun' && o.date === '2026-09-20'), false, 'erev Yom Kippur');
  assert.deepEqual(out.occurrences.find((o) => o.classId === 'sun' && o.date === '2026-10-12'),
    { classId: 'sun', date: '2026-10-12', time: '19:00', movedFrom: '2026-10-11' });
  assert.equal(out.occurrences.some((o) => o.date === '2026-10-11'), false);
  assert.ok(out.closedDays.some((c) => c.date === '2026-09-21' && c.reason === 'holiday' && c.key === 'yomKippur'));
  assert.ok(out.closedDays.some((c) => c.date === '2026-09-28'));
  assert.equal(out.until, '2026-10-18');
});

test('erev Tisha B\'Av: closed from 16:00 only', () => {
  // 9 Av 5787 = Thursday 12/8/2027; erev = Wednesday 11/8.
  const out = L.buildLineExport(sampleData(), '2027-08-09', { days: 7 });
  assert.deepEqual(out.closedDays.find((c) => c.date === '2027-08-11'), { date: '2027-08-11', reason: 'holiday', key: 'tishaBeavEve', fromTime: '16:00' });
  assert.ok(out.closedDays.some((c) => c.date === '2027-08-12' && c.key === 'tishaBeav'));
});

test('groups that ended long ago are not sent; the file is marked as the line list', () => {
  const out = L.buildLineExport(sampleData(), TODAY);
  assert.deepEqual(out.classes.map((c) => c.id).sort(), ['mon', 'sun']);
  assert.equal(out.kind, L.KIND);
  assert.equal(out.formatVersion, 2);
});

test('the line list can never be restored as a backup by mistake', () => {
  assert.equal(model.checkRestoreFile(L.buildLineExport(sampleData(), TODAY)).reason, 'notOurs');
});

test('a date moved from before a group ended to after it is still in the file, with its group', () => {
  const d = sampleData();
  d.classes.find((c) => c.id === 'mon').endDate = '2026-09-15';
  d.classChanges = [{ id: 'x1', classId: 'mon', date: '2026-09-14', type: 'move', newDate: '2026-09-17', newTime: '19:00' }];
  const out = L.buildLineExport(d, '2026-09-16', { now: 'T' }); // the group ended yesterday
  assert.ok(out.occurrences.some((o) => o.classId === 'mon' && o.date === '2026-09-17' && o.movedFrom === '2026-09-14'));
  assert.ok(out.classes.some((c) => c.id === 'mon'));
  // ...but not once the moved date has passed
  const later = L.buildLineExport(d, '2026-09-20', { now: 'T' });
  assert.equal(later.occurrences.some((o) => o.classId === 'mon'), false);
});

test('format 2: classes with sign-up from today on, with who takes part', () => {
  const d = sampleData();
  d.diary.push(
    { id: 'sp', type: 'special', date: '2026-09-16', time: '20:30', capacity: 7, open: true,
      participants: [{ id: 'm1', studentId: 'a' }, { id: 'm2', studentId: 'b' }] }, // b left: only a place
    { id: 'hy', type: 'hypopressive', date: '2026-09-17', time: '19:00', date2: '2026-09-24', time2: '19:00', capacity: 3, open: false,
      participants: [{ id: 'm3', studentId: 'c' }, { id: 'm4', name: 'Dina', paid: false }] },
    { id: 'old', type: 'special', date: '2026-09-13', time: '20:30', capacity: 7, open: true, participants: [] }, // yesterday
  );
  const out = L.buildLineExport(d, TODAY, { now: 'T' });
  assert.deepEqual(out.events, [
    { id: 'sp', type: 'special', date: '2026-09-16', time: '20:30', date2: '', time2: '', capacity: 7, open: true, openChangedAt: '', price: 0, participants: ['a'], outsiders: 1 },
    { id: 'hy', type: 'hypopressive', date: '2026-09-17', time: '19:00', date2: '2026-09-24', time2: '19:00', capacity: 3, open: false, openChangedAt: '', price: 350, participants: ['c'], outsiders: 1 },
  ]);
  assert.equal(out.hypoPrice, 350);
  assert.ok(!JSON.stringify(out).includes('פרטי'), 'private lessons are not sent');
});

test('the reminder to update the line: from a change until the list is saved for the line', () => {
  const d = sampleData();
  assert.deepEqual(L.pending(d), { phone: [] }, 'never saved for the line');
  L.markSaved(d);
  assert.equal(L.pending(d), null, 'just saved');
  d.payments.push({ id: 'p2', studentId: 'a', amount: 200, date: '2026-09-02' });
  d.students[0].notes = 'שינוי';
  assert.equal(L.pending(d), null, 'payments and notes are not the line\'s business');
  d.students[0].phone2 = '0507777777';
  assert.deepEqual(L.pending(d), { phone: [] }, 'a new phone number: only by upload');
  L.markSaved(d);
  d.classChanges.push({ id: 'x1', classId: 'mon', date: '2026-09-21', type: 'cancel' });
  d.diary.push({ id: 'sp', type: 'special', date: '2026-09-16', time: '20:30', capacity: 7, open: true, participants: [] });
  assert.deepEqual(L.pending(d), { phone: ['cancel', 'special'] }, 'what can be done by phone right away');
  // The hypopressive price is sent to the line: changing it asks for an update too.
  L.markSaved(d);
  assert.equal(L.pending(d), null);
  d.settings.hypoPrices = [...(d.settings.hypoPrices || []), { from: '2026-10-01', price: 400 }];
  assert.ok(L.pending(d), 'a new hypopressive price: the reminder shows');
  L.markSaved(d);
  assert.equal(L.pending(d), null);
  assert.equal(L.pending(model.createInitialData()), null, 'a new installation: nothing to say');
});
