// Restore checks and data upgrades. A restore must refuse anything that is not a full backup
// of this app, before anything is replaced or saved.
const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../../src/renderer/model.js');

test('a new data set is valid and marked as this app\'s data', () => {
  const d = model.createInitialData();
  assert.equal(d.kind, model.KIND);
  const res = model.checkRestoreFile(d);
  assert.equal(res.ok, true);
});

test('restore: not an object / not JSON data -> invalid', () => {
  for (const raw of [null, 'text', 42, [], {}]) assert.equal(model.checkRestoreFile(raw).reason, 'invalid');
});

test('restore: a file with only version and students -> invalid', () => {
  assert.equal(model.checkRestoreFile({ version: 2, students: [] }).reason, 'invalid');
});

test('restore: a different kind of file (e.g. the phone-line export) -> notOurs', () => {
  const d = model.createInitialData();
  d.kind = 'phone-line-export';
  assert.equal(model.checkRestoreFile(d).reason, 'notOurs');
});

test('restore: a file from a newer version of the app -> tooNew', () => {
  const d = model.createInitialData();
  d.version = model.DATA_VERSION + 1;
  assert.equal(model.checkRestoreFile(d).reason, 'tooNew');
  assert.equal(model.isTooNew(d), true);
});

test('restore: a broken item inside a list -> invalid', () => {
  const d = model.createInitialData();
  d.payments.push({ studentId: 's1', amount: 'abc', date: '2026-11-01' });
  assert.equal(model.checkRestoreFile(d).reason, 'invalid');
});

test('upgrade v2 -> v3: plan and groups become dated lists, nothing changes in the debt', () => {
  const v2 = model.createInitialData();
  delete v2.kind;
  v2.version = 2;
  v2.students = [
    { id: 's1', name: 'רחל', planId: 'monthly', startDate: '2026-03-15', leaveDate: '', classIds: ['c1', 'c2'], trialDate: '' },
    { id: 's2', name: 'שרה', planId: 'quarterly', startDate: '2026-04-01', leaveDate: '2026-09-01', classIds: ['c3'], trialDate: '' },
    { id: 's3', name: 'דינה', planId: 'monthly', startDate: '2026-05-10', leaveDate: '', classIds: [], trialDate: '2026-05-04' },
  ];
  v2.classes[5].active = false; // closed before end dates existed
  const res = model.checkRestoreFile(v2);
  assert.equal(res.ok, true);
  const [a, b, c] = res.data.students;
  assert.deepEqual(a.periods, [{ planId: 'monthly', from: '2026-03-15', to: '' }]);
  assert.deepEqual(a.enrollments, [{ classId: 'c1', from: '2026-03-15', to: '' }, { classId: 'c2', from: '2026-03-15', to: '' }]);
  assert.deepEqual(b.periods, [{ planId: 'quarterly', from: '2026-04-01', to: '2026-09-01' }]);
  assert.deepEqual(b.enrollments, [{ classId: 'c3', from: '2026-04-01', to: '2026-09-01' }]);
  assert.deepEqual(c.periods, [{ planId: 'trial', from: '2026-05-04', to: '2026-05-10' }, { planId: 'monthly', from: '2026-05-10', to: '' }]);
  assert.equal('planId' in a || 'classIds' in a || 'startDate' in a, false);
  assert.ok(res.data.classes[5].endDate);
  // The trial that turned into a plan still nets to the plan price (60 charged, 60 deducted).
  const billing = require('../../src/renderer/billing.js');
  assert.equal(billing.totalCharges(c, res.data.settings, '2026-05-20'), 200);
});

test('restore: an old backup (version 1, no kind) is accepted and upgraded', () => {
  const v1 = model.createInitialData();
  delete v1.kind;
  v1.version = 1;
  delete v1.diary;
  delete v1.closedDays;
  delete v1.settings.trialPrices;
  for (const p of v1.settings.plans) delete p.prices;
  const res = model.checkRestoreFile(v1);
  assert.equal(res.ok, true);
  assert.equal(res.data.version, model.DATA_VERSION);
  assert.equal(res.data.kind, model.KIND);
  assert.deepEqual(res.data.diary, []);
  assert.ok(Array.isArray(res.data.settings.plans[0].prices));
  assert.equal(v1.version, 1, 'the original object is not changed');
});

test('upgrade v3 -> v4: closed days become ranges, plan lengths get a history', () => {
  const v3 = model.createInitialData();
  v3.version = 3;
  for (const p of v3.settings.plans) { delete p.lessonsHistory; delete p.lessons; }
  v3.settings.plans[0].months = 1;
  v3.settings.plans[1].months = 3;
  v3.closedDays = [
    { id: 'd3', date: '2026-12-03', note: 'חופשה' },
    { id: 'd1', date: '2026-12-01', note: 'חופשה' },
    { id: 'd2', date: '2026-12-02', note: 'חופשה' },
    { id: 'd4', date: '2026-12-04', note: 'אחר' },
    { id: 'd5', date: '2026-12-10', note: 'חופשה' },
  ];
  const res = model.checkRestoreFile(v3);
  assert.equal(res.ok, true);
  assert.deepEqual(res.data.closedDays.map((d) => [d.from, d.to, d.note]), [
    ['2026-12-01', '2026-12-03', 'חופשה'],
    ['2026-12-04', '2026-12-04', 'אחר'],
    ['2026-12-10', '2026-12-10', 'חופשה'],
  ]);
  assert.deepEqual(res.data.settings.plans[1].lessonsHistory, [{ from: '2000-01-01', lessons: 12 }]);
});

test('upgrade v5 -> v6: plans in months become lessons (a month = 4), default names follow', () => {
  const v5 = model.createInitialData();
  v5.version = 5;
  v5.settings.plans = [
    { id: 'monthly', nameHe: 'מנוי חודשי', nameEn: 'Monthly', months: 1, monthsHistory: [{ from: '2000-01-01', months: 1 }], price: 200, prices: [{ from: '2000-01-01', price: 200 }] },
    { id: 'quarterly', nameHe: 'רבעוני שלי', nameEn: '3 months', months: 3, monthsHistory: [{ from: '2000-01-01', months: 3 }, { from: '2027-01-01', months: 4 }], price: 480, prices: [{ from: '2000-01-01', price: 480 }] },
  ];
  const res = model.checkRestoreFile(v5);
  assert.equal(res.ok, true);
  const [a, q] = res.data.settings.plans;
  assert.equal(res.data.version, model.DATA_VERSION);
  assert.deepEqual([a.nameHe, a.nameEn, a.lessons, a.months, a.monthsHistory], ['מנוי 4 שיעורים', '4 lessons', 4, undefined, undefined]);
  assert.deepEqual(q.lessonsHistory, [{ from: '2000-01-01', lessons: 12 }, { from: '2027-01-01', lessons: 16 }]);
  assert.equal(q.nameHe, 'רבעוני שלי', 'a name she chose stays');
  assert.equal(q.nameEn, '12 lessons');
});

test('a restore keeps the backup passwords chosen after that backup was made', () => {
  const old = model.createInitialData();
  Object.assign(old.settings, { usbPassword: 'aaaa', usbPasswordSetOn: '2026-01-01', usbPasswordHistory: [] });
  const now = model.createInitialData();
  Object.assign(now.settings, {
    usbPassword: 'cccc', usbPasswordSetOn: '2026-09-01',
    usbPasswordHistory: [{ password: 'aaaa', from: '2026-01-01', to: '2026-05-01' }, { password: 'bbbb', from: '2026-05-01', to: '2026-09-01' }],
  });
  model.keepUsbPasswords(old, now);
  assert.equal(old.settings.usbPassword, 'cccc');
  assert.equal(old.settings.usbPasswordSetOn, '2026-09-01');
  assert.deepEqual(old.settings.usbPasswordHistory.map((h) => h.password), ['aaaa', 'bbbb']);
  // A backup with a password this computer never had: it is kept too
  const other = model.createInitialData();
  Object.assign(other.settings, { usbPassword: 'zzzz', usbPasswordSetOn: '2026-03-01' });
  model.keepUsbPasswords(other, now);
  assert.equal(other.settings.usbPassword, 'cccc');
  assert.deepEqual(other.settings.usbPasswordHistory.map((h) => h.password), ['aaaa', 'zzzz', 'bbbb']);
  // No password on this computer yet: the backup's own one stays
  const fresh = model.createInitialData();
  const withPw = model.createInitialData();
  Object.assign(withPw.settings, { usbPassword: 'aaaa', usbPasswordSetOn: '2026-01-01' });
  model.keepUsbPasswords(withPw, fresh);
  assert.equal(withPw.settings.usbPassword, 'aaaa');
  assert.deepEqual(withPw.settings.usbPasswordHistory, []);
  assert.equal(model.checkRestoreFile(other).ok, true);
});
