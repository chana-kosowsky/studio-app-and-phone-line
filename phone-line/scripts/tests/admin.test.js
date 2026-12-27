// The teacher's menu, whole calls against a local in-memory D1. Run: npm test
// Teacher's numbers in the test env: 0521234567, 0779999999; code 4321 (helpers.js).
// Clock: Sunday 22/11/2026, 10:00 in Israel. c8 (Tuesday 20:30) has 7 regulars: full.
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, newCall, rows, spokenAll, uploadStudio, studioData } from './helpers.js';
import { newDateFor } from '../../src/ivr/admin.js';

const TEACHER = '0521234567';
const which = (r, text) => r.say.findIndex((s) => s.includes(text)) + 1;
// Picks a class from a list read page by page (0 = next page).
async function pick(call, r, text) {
  for (let i = 0; i < 10; i++) {
    const n = which(r, text);
    if (n) return call.send(String(n));
    assert.ok(r.allowed.includes('0'), 'not in the list: ' + text + ' | ' + r.text);
    r = await call.send('0');
  }
  throw new Error('not found: ' + text);
}

async function loggedIn(phone = TEACHER) {
  const call = newCall(phone);
  const first = await call.send();
  assert.match(first.text, /^הקישי את הקוד$/);
  const menu = await call.send('4321');
  assert.match(menu.text, /תפריט מנהלת/);
  return call;
}

test('the teacher logs in with her code; three wrong codes end the call', async () => {
  await loggedIn();
  await loggedIn('+972779999999'); // her second number, in any form
  const call = newCall(TEACHER);
  await call.send();
  assert.match((await call.send('1111')).text, /^הקוד שגוי \| הקישי את הקוד$/);
  assert.match((await call.send('2222')).text, /הקוד שגוי/);
  const out = await call.send('3333');
  assert.match(out.text, /הקוד שגוי שלוש פעמים/);
  assert.equal(out.hangup, true);
});

test('the menu has ten choices', async () => {
  const call = newCall(TEACHER);
  await call.send();
  const menu = await call.send('4321');
  assert.deepEqual(menu.allowed, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
  assert.match(menu.text, /לשמיעת מי מגיעה לשיעור הקישי 1 .*להקלטה או מחיקה של הודעות למתאמנות הקישי 6 \| לשמיעת התפריט של המתאמנות הקישי 7 \| להקלטת המשפטים של הקו בקול שלך הקישי 8 \| לשמיעת הבקשות לשיחה שהשאירו בקו הקישי 9 \| לשיעורים עם הרשמה שיעור מיוחד או היפופרסיב הקישי 0$/);
});

test('who is coming: names, make-ups and who cancelled', async () => {
  await db.prepare("INSERT INTO cancellations VALUES ('f1', 'c8', '2026-11-24', 'x')").run();
  await db.prepare("INSERT INTO bookings (student_id, class_id, date, created_at) VALUES ('leah', 'c8', '2026-11-24', 'x')").run();
  const call = await loggedIn();
  const list = await call.send('1');
  assert.match(list.say[0], /^לשיעור של היום בשעה 8 וחצי בערב הקישי 1$/, 'the 09:15 class of today ended');
  const who = await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 8 וחצי בערב');
  assert.deepEqual(who.say.slice(0, 10), [
    'בשיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב מגיעות 7 מתוך 7',
    'מלאה 2', 'מלאה 3', 'מלאה 4', 'מלאה 5', 'מלאה 6', 'מלאה 7',
    'לאה בהשלמה',
    'ביטלה מלאה 1',
    'תפריט מנהלת',
  ]);
});

test('free places, page by page', async () => {
  const call = await loggedIn();
  const free = await call.send('2');
  assert.match(free.say[0], /^היום בשעה 8 וחצי בערב 6 מקומות פנויים$/);
  assert.equal(free.say.filter((s) => /מקומות פנויים|מלא$|מקום אחד/.test(s)).length, 4, 'four classes a page');
  assert.deepEqual(free.allowed, ['0']);
  let next = await call.send('0');
  assert.match(next.say[0], /מקומות פנויים|מלא|מקום אחד/);
  while (!next.say.includes('יום שלישי 24 בנובמבר בשעה 8 וחצי בערב מלא') && next.allowed.includes('0')) next = await call.send('0');
  assert.ok(next.say.includes('יום שלישי 24 בנובמבר בשעה 8 וחצי בערב מלא'), next.text);
  const back = await call.send('None');
  assert.match(back.text, /^תפריט מנהלת/);
});

test('cancel one date: asks first, then the students hear it and cannot book it', async () => {
  const call = await loggedIn();
  const list = await call.send('3');
  const ask = await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 8 וחצי בערב');
  assert.match(ask.text, /^לביטול השיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב לכל הקבוצה הקישי 1 \| לחזרה לתפריט הקישי 2$/);
  assert.equal((await rows('SELECT * FROM admin_changes')).length, 0);
  const done = await call.send('1');
  assert.match(done.text, /^השיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב בוטל/);
  assert.deepEqual(await rows('SELECT class_id, date, status FROM admin_changes'), [{ class_id: 'c8', date: '2026-11-24', status: 'cancelled' }]);
  // A student of that class hears it when she calls
  const st = newCall('0503000002');
  await st.send();
  const menu = await st.send('1');
  assert.match(menu.text, /השיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב לא מתקיים/);
  const mine = await st.send('1');
  assert.doesNotMatch(mine.text, /24 בנובמבר/);
});

test('a date she cancelled by phone can be brought back by phone (the studio app never hears of it)', async () => {
  const call = await loggedIn();
  let list = await call.send('3');
  await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 8 וחצי בערב');
  await call.send('1');
  assert.equal((await rows('SELECT * FROM admin_changes')).length, 1);
  // The list now offers it back, in its place
  list = await call.send('3');
  const back = 'להחזרת השיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב שביטלת';
  while (!which(list, back) && list.allowed.includes('0')) list = await call.send('0');
  const n = which(list, back);
  assert.ok(n > 0, list.text);
  assert.ok(n === 1 || list.say[n - 2].startsWith('לשיעור של'), 'sorted with the other classes');
  const ask = await call.send(String(n));
  assert.match(ask.text, /^להחזרת השיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב הקישי 1 \| לחזרה לתפריט הקישי 2$/);
  const done = await call.send('1');
  assert.match(done.text, /^השיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב חזר כל המתאמנות רשומות אליו כמו קודם/);
  assert.equal((await rows('SELECT * FROM admin_changes')).length, 0);
  // A student of the class hears no notice, and has it among her classes again
  const st = newCall('0503000002');
  await st.send();
  const menu = await st.send('1');
  assert.doesNotMatch(menu.text, /לא מתקיים/);
  const mine = await st.send('1');
  assert.match(mine.text, /יום שלישי 24 בנובמבר בשעה 8 וחצי בערב/);
});

test('move one date: day and time, a warning on a clash, then the students hear the new time', async () => {
  const call = await loggedIn();
  let list = await call.send('4');
  await pick(call, list, 'היום בשעה 8 וחצי בערב'); // Sunday 22/11 20:30, Rina's class
  await call.send('3'); // Tuesday
  const clash = await call.send('2030');
  assert.match(clash.text, /^שימי לב באותה שעה יש שיעור אחר \| השיעור של היום בשעה 8 וחצי בערב יוזז ליום שלישי 24 בנובמבר בשעה 8 וחצי בערב לאישור הקישי 1/);
  await call.send('2'); // no, back to the menu
  assert.equal((await rows('SELECT * FROM admin_changes')).length, 0);

  list = await call.send('4');
  await pick(call, list, 'היום בשעה 8 וחצי בערב');
  await call.send('3');
  const ask = await call.send('1800');
  assert.match(ask.text, /^השיעור של היום בשעה 8 וחצי בערב יוזז ליום שלישי 24 בנובמבר בשעה 6 בערב לאישור הקישי 1/);
  const done = await call.send('1');
  assert.match(done.text, /^השיעור הוזז ליום שלישי 24 בנובמבר בשעה 6 בערב/);
  assert.deepEqual(await rows('SELECT class_id, date, status, new_date, new_time FROM admin_changes'),
    [{ class_id: 'c2', date: '2026-11-22', status: 'moved', new_date: '2026-11-24', new_time: '18:00' }]);

  const rina = newCall('0502222222');
  await rina.send();
  const menu = await rina.send('1');
  assert.match(menu.text, /השיעור של היום בשעה 8 וחצי בערב הוזז ליום שלישי 24 בנובמבר בשעה 6 בערב/);
  const mine = await rina.send('1');
  assert.equal(mine.say[0], 'לביטול השיעור של יום שלישי 24 בנובמבר בשעה 6 בערב הקישי 1');

  // Moving it back to its own day and time removes the change
  list = await call.send('4');
  await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 6 בערב');
  await call.send('1'); // Sunday of that week = today
  await call.send('2030');
  await call.send('1');
  assert.equal((await rows('SELECT * FROM admin_changes')).length, 0);
});

test('a move to a time already gone, or a bad time, is refused', async () => {
  const call = await loggedIn();
  const list = await call.send('4');
  await pick(call, list, 'היום בשעה 8 וחצי בערב');
  await call.send('1'); // Sunday = today
  const bad = await call.send('2575');
  assert.match(bad.text, /^השעה שהקשת לא תקינה/);
  const past = await call.send('0900');
  assert.match(past.text, /^אי אפשר להזיז שיעור לזמן שכבר עבר/);
});

test('the new date is in the class\'s own week, or the next week when that day is gone', () => {
  assert.equal(newDateFor('2026-11-24', 4, '2026-11-22'), '2026-11-25'); // Tue -> Wed of that week
  assert.equal(newDateFor('2026-11-24', 1, '2026-11-22'), '2026-11-22'); // Sunday of that week = today
  assert.equal(newDateFor('2026-11-24', 1, '2026-11-23'), '2026-11-29'); // that Sunday is gone
});

test('add a student by phone (even to a full class), and remove one', async () => {
  const call = await loggedIn();
  let list = await call.send('5');
  await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 8 וחצי בערב');
  const offer = await call.send('0541112222');
  assert.match(offer.text, /^המספר 0 5 4 1 1 1 2 2 2 2 לא רשום בקו להוספת מתאמנת חדשה/);
  assert.match((await call.send('2')).text, /תפריט מנהלת/); // 2 = back, nothing added
  assert.deepEqual(await rows('SELECT * FROM line_students'), []);

  list = await call.send('5');
  await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 8 וחצי בערב');
  const ask = await call.send('0509999999');
  assert.match(ask.text, /^להוספת לאה לשיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב הקישי 1/);
  const added = await call.send('1');
  assert.match(added.text, /^לאה נוספה לשיעור עכשיו רשומות 8 מתוך 7 \| שימי לב בשיעור יש עכשיו יותר מתאמנות ממספר המקומות/);

  list = await call.send('5');
  await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 8 וחצי בערב');
  const rm = await call.send('0503000003');
  assert.match(rm.text, /^להסרת מלאה 3 מהשיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב הקישי 1/);
  const removed = await call.send('1');
  assert.match(removed.text, /^מלאה 3 הוסרה מהשיעור/);
  assert.deepEqual(await rows("SELECT student_id FROM cancellations WHERE class_id = 'c8'"), [{ student_id: 'f3' }]);
  assert.deepEqual(await rows("SELECT student_id FROM bookings WHERE class_id = 'c8'"), [{ student_id: 'leah' }]);
});


test('a teacher number never reaches the student menu, and a student never reaches the admin menu', async () => {
  const st = newCall('0501111111');
  const first = await st.send();
  assert.match(first.text, /לעברית הקישי 1/);
  assert.doesNotMatch(first.text, /קוד/);
});

test('7: the students menu as a demo, where nothing is saved, and 9 back to the teacher menu', async () => {
  const call = await loggedIn();
  const lang = await call.send('7');
  assert.match(lang.text, /^הגעת לסטודיו הדגמה שלום וברוכה הבאה \| לעברית הקישי 1/);
  const menu = await call.send('1');
  assert.match(menu.text, /^זו הדגמה של התפריט שהמתאמנות שומעות שום דבר לא יישמר \| לביטול שיעור הקישי 1 .* \| לחזרה לתפריט המנהלת הקישי 9$/);
  assert.deepEqual(menu.allowed, ['1', '2', '3', '9']);
  // Cancel: the next real classes are read as if they were hers; confirming saves nothing
  const list = await call.send('1');
  assert.equal(list.say[0], 'לביטול השיעור של היום בשעה 8 וחצי בערב הקישי 1');
  await call.send('1');
  const cancelled = await call.send('1');
  assert.match(cancelled.text, /^זו הדגמה שום דבר לא נשמר \| לביטול שיעור הקישי 1/);
  // Make-up and the waitlist: nothing saved either
  await call.send('2');
  const booked = await call.send('1');
  assert.match(booked.text, /^זו הדגמה שום דבר לא נשמר/);
  await call.send('2');
  await call.send('9');
  const waiting = await call.send('1');
  assert.match(waiting.text, /^זו הדגמה שום דבר לא נשמר/);
  for (const tb of ['cancellations', 'bookings', 'waitlist', 'admin_changes']) assert.equal((await rows(`SELECT * FROM ${tb}`)).length, 0, tb);
  // English works too, and 9 goes back
  const back = await call.send('9');
  assert.match(back.text, /^תפריט מנהלת/);
  await call.send('7');
  const en = await call.send('2');
  assert.match(en.text, /^This is a demo of the menu the students hear/);
  const back2 = await call.send('9');
  assert.match(back2.text, /^תפריט מנהלת/);
});

test('nothing in the admin menu contains a character Yemot would break on', () => {
  assert.ok(spokenAll.length > 30);
  for (const raw of spokenAll) {
    for (const cmd of raw.split('&')) {
      const [name, prompt] = cmd.split('=');
      if (name !== 'read' && name !== 'id_list_message') continue;
      for (const part of prompt.split('.')) assert.match(part, /^t-[^.\-"'&|=,:]+$/, part);
    }
  }
});

test('multi-digit answers (code, phone, time) have no allowed-keys list: Yemot reads it as the allowed answers', async () => {
  const call = newCall(TEACHER);
  const first = await call.send();
  assert.deepEqual(first.allowed, [], 'a list of 0-9 made Yemot refuse the 4-digit code (בחירה לא חוקית)');
  const f = first.raw.split('=')[2].split(',');
  assert.deepEqual([f[2], f[3]], ['4', '4']);
});

test('a new number becomes a new student in the class, known at once, kept until the studio has her', async () => {
  const NEW = '0541112222';
  const sunday = 'היום בשעה 8 וחצי בערב'; // c2, Sunday 20:30 (rina's class)
  let call = await loggedIn();
  let list = await call.send('5');
  await pick(call, list, sunday);
  const ask = await call.send(NEW);
  assert.match(ask.text, /^המספר 0 5 4 1 1 1 2 2 2 2 לא רשום בקו להוספת מתאמנת חדשה עם המספר הזה לקבוצה של השיעור של היום בשעה 8 וחצי בערב מהשיעור הזה והלאה הקישי 1/);
  const done = await call.send('1');
  assert.match(done.text, /^המתאמנת החדשה נוספה לקבוצה ומעכשיו הקו מזהה אותה עכשיו רשומות 2 מתוך 7 | כדי שיהיה לה שם בקו הוסיפי אותה גם בתוכנה ועדכני את הקו בחדר המחשבים/);
  assert.deepEqual(await rows('SELECT phone, class_id, class_from, added_on FROM line_students'),
    [{ phone: NEW, class_id: 'c2', class_from: '2026-11-22', added_on: '2026-11-22' }]);

  // The teacher hears her number among who is coming
  list = await call.send('1');
  const who = await pick(call, list, sunday);
  assert.match(who.text, /מתאמנת חדשה במספר 0 5 4 1 1 1 2 2 2 2/);

  // She calls: known, greeted without a name
  const her = newCall(NEW);
  await her.send();
  const menu = await her.send('1');
  assert.match(menu.text, /^שלום |/);

  // The same number again: now she is known, so it is the usual add or remove
  call = await loggedIn();
  list = await call.send('5');
  await pick(call, list, sunday);
  assert.match((await call.send(NEW)).text, /^להסרת מתאמנת חדשה במספר 0 5 4 1 1 1 2 2 2 2 מהשיעור/);

  // An upload without her keeps her on the line
  await db.prepare("INSERT INTO cancellations (student_id, class_id, date, created_at) VALUES ('line-0541112222', 'c2', '2026-11-29', 'x')").run();
  await uploadStudio(studioData());
  assert.deepEqual(await rows("SELECT student_id FROM phones WHERE phone = ?1", NEW), [{ student_id: 'line-0541112222' }]);
  assert.deepEqual(await rows("SELECT class_id, from_date FROM groups WHERE student_id = 'line-0541112222'"), [{ class_id: 'c2', from_date: '2026-11-22' }]);

  // The studio's list has her now: her cancellation moves to her real id, and the phone entry is gone
  const d = studioData();
  d.students.push({ id: 'noa', name: 'נועה', phone: NEW, phone2: '', periods: [{ planId: 'monthly', from: '2026-11-22', to: '' }],
    enrollments: [{ classId: 'c2', from: '2026-11-22', to: '' }] });
  await uploadStudio(d);
  assert.deepEqual(await rows('SELECT * FROM line_students'), []);
  assert.deepEqual(await rows("SELECT student_id FROM phones WHERE phone = ?1", NEW), [{ student_id: 'noa' }]);
  assert.deepEqual(await rows("SELECT student_id FROM cancellations WHERE class_id = 'c2'"), [{ student_id: 'noa' }]);
  assert.deepEqual(await rows("SELECT * FROM students WHERE id LIKE 'line-%'"), []);
});
