// Classes with sign-up: a special class or hypopressive.
// Run: npm test. Clock: Sunday 22/11/2026, 10:00 in Israel (helpers.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, newCall, rows, studioData, uploadStudio } from './helpers.js';
import { loadSpecials, signUp } from '../../src/ivr/special.js';
import { israelNow } from '../../src/ivr/when.js';

const DANA = '0501111111';
const RINA = '0502222222';
const LEAH = '0509999999';
const TEACHER = '0521234567';
const NOW = israelNow(new Date('2026-11-22T08:00:00Z'));
const at = (date, hhmm) => new Date(`${date}T${String(Number(hhmm.slice(0, 2)) - 2).padStart(2, '0')}:${hhmm.slice(3)}:00Z`);

// The studio's list with classes with sign-up in the diary.
async function withSpecials(...events) {
  const d = studioData();
  d.diary = events.map((e) => ({ capacity: 7, open: true, participants: [], ...e }));
  await uploadStudio(d);
}
const special = (over = {}) => ({ id: 'sp1', type: 'special', date: '2026-11-25', time: '18:00', ...over });
const hypo = (over = {}) => ({ id: 'hy1', type: 'hypopressive', date: '2026-11-24', time: '19:00', date2: '2026-12-01', time2: '19:00', capacity: 3, ...over });

async function menuOf(phone, now) {
  const call = newCall(phone, now);
  await call.send();
  return { call, menu: await call.send('1') };
}

test('no class with sign-up: no key 4', async () => {
  const { menu } = await menuOf(DANA);
  assert.deepEqual(menu.allowed, ['1', '2', '3']);
});

test('a special class: key 4 while open, then sign up, and it fills up', async () => {
  await withSpecials(special({ capacity: 2, participants: [{ id: 'm1', studentId: 'rina' }] }));
  const { call, menu } = await menuOf(DANA);
  assert.match(menu.text, /להרשמה לשיעור המיוחד ביום רביעי 25 בנובמבר בשעה 6 בערב הקישי 4$/);
  assert.deepEqual(menu.allowed, ['1', '2', '3', '4']);
  const ask = await call.send('4');
  assert.deepEqual(ask.say, [
    'השיעור המיוחד ביום רביעי 25 בנובמבר בשעה 6 בערב פתוח להרשמה',
    'אפשר לבטל את ההרשמה בטלפון עד שעה לפני השיעור',
    'להרשמה הקישי 1',
    'לחזרה לתפריט הקישי 2',
  ]);
  const done = await call.send('1');
  assert.match(done.text, /^נרשמת לשיעור המיוחד ביום רביעי 25 בנובמבר בשעה 6 בערב \| /);
  assert.deepEqual(await rows('SELECT event_id, student_id, status FROM special_signups'), [{ event_id: 'sp1', student_id: 'dana', status: 'in' }]);
  assert.doesNotMatch(done.text, /הקישי 4/, 'she is in it: no key 4 for her');
  // Rina (from the app) and Dana: full, so Leah is not offered it
  const leah = await menuOf(LEAH);
  assert.deepEqual(leah.menu.allowed, ['1', '2', '3']);
});

test('the last place: only one of two callers gets it', async () => {
  await withSpecials(special({ capacity: 1 }));
  const ev = (await loadSpecials(db, NOW))[0];
  const r = await Promise.all([signUp(db, ev, 'dana', 'a'), signUp(db, ev, 'leah', 'b')]);
  assert.equal(r.filter(Boolean).length, 1);
});

test('closed in the app, or started: no key 4', async () => {
  await withSpecials(special({ open: false }), special({ id: 'sp2', date: '2026-11-22', time: '09:00' }));
  const { menu } = await menuOf(DANA);
  assert.deepEqual(menu.allowed, ['1', '2', '3']);
});

test('hypopressive: both meetings and the price; it cannot be cancelled by phone', async () => {
  await withSpecials(hypo());
  const { call } = await menuOf(DANA);
  const ask = await call.send('4');
  assert.deepEqual(ask.say.slice(0, 3), [
    'ההיפופרסיב הוא שני מפגשים הראשון ביום שלישי 24 בנובמבר בשעה 7 בערב והשני ביום שלישי 1 בדצמבר בשעה 7 בערב',
    'המחיר 350 שקלים לשני המפגשים',
    'אחרי ההרשמה אי אפשר לבטל בטלפון',
  ]);
  await call.send('1');
  const cancel = await call.send('1');
  assert.doesNotMatch(cancel.text, /היפופרסיב/);
});

test('a special class can be cancelled by phone until an hour before it', async () => {
  await withSpecials(special({ participants: [{ id: 'm1', studentId: 'dana' }] })); // added in the app
  const late = await menuOf(DANA, at('2026-11-25', '17:01'));
  assert.doesNotMatch((await late.call.send('1')).text, /המיוחד/, '59 minutes before: no');
  const { call } = await menuOf(DANA, at('2026-11-25', '17:00'));
  const list = await call.send('1');
  const n = list.say.findIndex((s) => s.startsWith('לביטול ההרשמה לשיעור המיוחד')) + 1;
  assert.ok(n > 0, list.text);
  assert.match(list.say[n - 1], /^לביטול ההרשמה לשיעור המיוחד היום בשעה 6 בערב הקישי \d$/);
  await call.send(String(n));
  const done = await call.send('1');
  assert.match(done.text, /^ההרשמה לשיעור המיוחד היום בשעה 6 בערב בוטלה תודה/);
  const ev = (await loadSpecials(db, NOW))[0];
  assert.equal(ev.members.has('dana'), false);
  assert.equal(ev.taken, 0);
});

test('the teacher: key 0 lists the classes, who signed up and how; a tzintuk; closing', async () => {
  await withSpecials(special({ participants: [{ id: 'm1', studentId: 'rina' }] }));
  const dana = await menuOf(DANA);
  await dana.call.send('4');
  await dana.call.send('1'); // Dana by phone
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  const list = await call.send('0');
  assert.deepEqual(list.say.slice(0, 2), [
    'השיעור המיוחד ביום רביעי 25 בנובמבר בשעה 6 בערב נרשמו 2 מתוך 7 ההרשמה פתוחה הקישי 1',
    'לפתיחת שיעור חדש עם הרשמה הקישי 9',
  ]);
  const item = await call.send('1');
  assert.deepEqual(item.say.slice(0, 4), [
    'השיעור המיוחד ביום רביעי 25 בנובמבר בשעה 6 בערב נרשמו 2 מתוך 7',
    'רינה',
    'דנה נרשמה בטלפון',
    'כדי שהחיוב ייכנס הוסיפי בתוכנה ביומן את מי שנרשמה בטלפון',
  ]);
  // 10 students on the line, 2 of them in it
  assert.match(item.text, /לשליחת צינתוק לכל 8 המתאמנות שעוד לא נרשמו הקישי 1/);
  const sent = await call.send('1');
  assert.match(sent.text, /^הצינתוק נשלח/);
  await Promise.all(call.waits);
  const tz = (await rows("SELECT detail FROM events WHERE kind IN ('tzintuk', 'tzintuk_skipped')")).map((r) => JSON.parse(r.detail));
  assert.equal(tz.length, 1);
  assert.equal(tz[0].why, 'special');
  assert.equal(tz[0].phones.length, 8);
  // Close sign-up
  await call.send('1');
  const closed = await call.send('2');
  assert.match(closed.text, /^ההרשמה נסגרה \| השיעור המיוחד .* ההרשמה סגורה הקישי 1/);
  const leah = await menuOf(LEAH);
  assert.deepEqual(leah.menu.allowed, ['1', '2', '3']);
});

test('the teacher opens a class by phone; the students see it at once', async () => {
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  await call.send('0');
  await call.send('9');
  await call.send('1');                  // special
  const badDate = await call.send('3102');
  assert.match(badDate.text, /^התאריך שהקשת לא תקין/);
  await call.send('2511');               // 25/11
  const ask = await call.send('1800');
  assert.match(ask.text, /^שיעור מיוחד ביום רביעי 25 בנובמבר בשעה 6 בערב עם 7 מקומות לפתיחה הקישי 1/);
  const opened = await call.send('1');
  assert.match(opened.text, /^השיעור נפתח והמתאמנות שומעות עליו בתפריט \| כדי שהחיוב ייכנס פתחי אותו גם בתוכנה/);
  await call.send('2');                  // no tzintuk
  const row = (await rows('SELECT source, type, date, time, capacity, open FROM special_classes'))[0];
  assert.deepEqual(row, { source: 'line', type: 'special', date: '2026-11-25', time: '18:00', capacity: 7, open: 1 });
  const { menu } = await menuOf(DANA);
  assert.match(menu.text, /להרשמה לשיעור המיוחד ביום רביעי 25 בנובמבר בשעה 6 בערב הקישי 4$/);
});

test('hypopressive by phone: the second meeting can wait', async () => {
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  await call.send('0');
  await call.send('9');
  await call.send('2');                  // hypopressive
  await call.send('2411');
  const second = await call.send('1900');
  assert.match(second.text, /המפגש השני של ההיפופרסיב/);
  const ask = await call.send('None');   // not known yet
  assert.match(ask.text, /^היפופרסיב עם 3 מקומות המפגש הראשון ביום שלישי 24 בנובמבר בשעה 7 בערב ואת המפגש השני תוסיפי בתוכנה/);
  await call.send('1');
  const row = (await rows('SELECT type, date2, capacity, price FROM special_classes'))[0];
  assert.deepEqual(row, { type: 'hypopressive', date2: '', capacity: 3, price: 350 });
});

test('hypopressive by phone: a second date but no time for it is the same as skipping it', async () => {
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  await call.send('0');
  await call.send('9');
  await call.send('2');                  // hypopressive
  await call.send('2411');
  await call.send('1900');
  await call.send('0112');               // second date
  const ask = await call.send('None');   // no time
  assert.match(ask.text, /^היפופרסיב עם 3 מקומות המפגש הראשון ביום שלישי 24 בנובמבר בשעה 7 בערב ואת המפגש השני תוסיפי בתוכנה/);
  await call.send('1');
  const row = (await rows('SELECT type, date, date2, time2 FROM special_classes'))[0];
  assert.deepEqual(row, { type: 'hypopressive', date: '2026-11-24', date2: '', time2: '' });
});

test('upload: a class opened by phone meets the same class from the app, with its sign-ups', async () => {
  // Opened by phone, Dana signs up by phone
  await db.prepare(`INSERT INTO special_classes (id, source, type, date, time, capacity, open, created_at)
    VALUES ('line-x', 'line', 'special', '2026-11-25', '18:00', 7, 1, 'x')`).run();
  await db.prepare("INSERT INTO special_signups VALUES ('line-x', 'dana', 'in', 'x')").run();
  // The teacher closed it by phone after the list was saved (helpers: file made 2026-11-22T07:00)
  await db.prepare("INSERT INTO special_state VALUES ('line-x', 0, '2026-11-22T07:30:00Z')").run();
  await withSpecials(special({ participants: [{ id: 'm1', studentId: 'rina' }] }));
  const all = await rows('SELECT id, source FROM special_classes');
  assert.deepEqual(all, [{ id: 'sp1', source: 'studio' }], 'one class, the app\'s');
  const ev = (await loadSpecials(db, NOW))[0];
  assert.deepEqual([...ev.members].sort(), ['dana', 'rina'], 'Dana (phone) and Rina (app), once each');
  assert.equal(ev.regOpen, false, 'closed by phone after the list was saved: stays closed');
});

test('upload: a phone close stays, though the app (which never heard of it) still says open', async () => {
  await withSpecials(special({ openChangedAt: '2026-11-20T09:00:00Z' }));
  await db.prepare("INSERT INTO special_state VALUES ('sp1', 0, '2026-11-21T00:00:00Z')").run();
  await withSpecials(special({ openChangedAt: '2026-11-20T09:00:00Z' }));
  assert.equal((await loadSpecials(db, NOW))[0].regOpen, false, 'closed by phone after the app last changed it');
  await withSpecials(special());
  assert.equal((await loadSpecials(db, NOW))[0].regOpen, false, 'saved before this fix (no time): the phone counts');
});

test('upload: opened again in the app after the phone closed it: open', async () => {
  await withSpecials(special());
  await db.prepare("INSERT INTO special_state VALUES ('sp1', 0, '2026-11-21T00:00:00Z')").run();
  await withSpecials(special({ open: true, openChangedAt: '2026-11-21T10:00:00Z' }));
  assert.equal((await loadSpecials(db, NOW))[0].regOpen, true);
  assert.equal((await rows('SELECT * FROM special_state')).length, 0);
});

// A phone sign-up that the teacher removed.
test('upload: removed in the app after she was added there: gone from the line too', async () => {
  await withSpecials(special());
  await db.prepare("INSERT INTO special_signups VALUES ('sp1', 'dana', 'in', 'x')").run();
  await withSpecials(special());
  assert.ok((await loadSpecials(db, NOW))[0].members.has('dana'), 'not added in the app yet: she stays');
  await withSpecials(special({ participants: [{ id: 'm1', studentId: 'dana' }] }));
  assert.ok((await loadSpecials(db, NOW))[0].members.has('dana'));
  await withSpecials(special());
  const ev = (await loadSpecials(db, NOW))[0];
  assert.equal(ev.members.has('dana'), false, 'removed in the app');
  assert.equal(ev.taken, 0);
});

test('the teacher removes someone by phone; one from the app stays removed until the app drops her', async () => {
  await withSpecials(special({ participants: [{ id: 'm1', studentId: 'rina' }] }));
  const dana = await menuOf(DANA);
  await dana.call.send('4');
  await dana.call.send('1');
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  await call.send('0');
  const item = await call.send('1');
  assert.match(item.text, /להסרת משתתפת הקישי 3/);
  const list = await call.send('3');
  assert.deepEqual(list.say.slice(0, 2), ['להסרת דנה הקישי 1', 'להסרת רינה הקישי 2']);
  const one = await call.send('1');
  assert.match(one.text, /^דנה הוסרה מהשיעור | השיעור המיוחד .* נרשמו 1 מתוך 7/);
  assert.doesNotMatch(one.text, /הסירי אותה גם בתוכנה/, 'phone only: nothing to do in the app');
  await call.send('3');
  const two = await call.send('1');
  assert.match(two.text, /^רינה הוסרה מהשיעור | כדי שהחיוב יתבטל הסירי אותה גם בתוכנה ביומן/);
  assert.doesNotMatch(two.text, /ביטלה/, 'removed by the teacher is not "cancelled"');
  let ev = (await loadSpecials(db, NOW))[0];
  assert.equal(ev.taken, 0);
  // The next upload still has Rina (the teacher has not removed her in the app yet): still out.
  await withSpecials(special({ participants: [{ id: 'm1', studentId: 'rina' }] }));
  assert.equal((await loadSpecials(db, NOW))[0].members.has('rina'), false);
  // Removed in the app, then added again: she is in.
  await withSpecials(special());
  await withSpecials(special({ participants: [{ id: 'm1', studentId: 'rina' }] }));
  ev = (await loadSpecials(db, NOW))[0];
  assert.ok(ev.members.has('rina'));
  assert.equal((await rows("SELECT * FROM events WHERE kind = 'admin_special_remove'")).length, 2);
});

test('upload: a class deleted in the app takes its phone sign-ups with it', async () => {
  await withSpecials(special());
  await db.prepare("INSERT INTO special_signups VALUES ('sp1', 'dana', 'in', 'x')").run();
  await withSpecials();
  assert.equal((await rows('SELECT * FROM special_signups')).length, 0);
});
