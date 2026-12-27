// The info line: a number that is not registered, or a student on a
// trial lesson, hears the class times and can leave her name for the teacher to call back.
// Run: npm test. Clock: Sunday 22/11/2026, 10:00.
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, newCall, rows, studioData, uploadStudio } from './helpers.js';

const STRANGER = '0541234567';
const TEACHER = '0521234567';

async function infoMenu(phone, lang = '1') {
  const call = newCall(phone);
  const first = await call.send();
  assert.match(first.text, /לעברית הקישי 1/);
  return { call, menu: await call.send(lang) };
}

test('an unknown number: who this line is for, then the menu', async () => {
  const { menu } = await infoMenu(STRANGER);
  assert.equal(menu.text, 'אם את מתאמנת בסטודיו פני למורה כדי שתוסיף את המספר | '
    + 'לשמיעת מערכת השעות הקישי 1 | להשארת שם כדי שהמורה תחזור אלייך הקישי 2 | אם לא תקישי כלום השיחה תסתיים');
  assert.deepEqual(menu.allowed, ['1', '2']);
});

test('the class times: days and times only, then the menu again', async () => {
  const { call } = await infoMenu(STRANGER);
  const r = await call.send('1');
  assert.equal(r.say[0], 'אלה השיעורים הקבועים בסטודיו');
  assert.equal(r.say[1], 'ביום ראשון בשעה 9 ורבע בבוקר ובשעה 8 וחצי בערב');
  assert.equal(r.say[2], 'ביום שני בשעה 8 חמישים בבוקר ובשעה 9 שלושים וחמש בבוקר ובשעה 8 וחצי בערב ובשעה 9 ורבע בערב');
  assert.equal(r.say.filter((s) => s.startsWith('ביום')).length, 5, 'Sunday to Thursday');
  assert.doesNotMatch(r.text, /מקום|פנוי|ש"ח|שקל|היפופרסיב/);
  assert.match(r.text, /לשמיעת מערכת השעות הקישי 1/, 'the menu again');
  assert.doesNotMatch(r.text, /קו המידע/, 'the welcome only once');
});

test('in English too', async () => {
  const { call, menu } = await infoMenu(STRANGER, '2');
  assert.match(menu.text, /^This phone number is not registered on the line/);
  const r = await call.send('1');
  assert.equal(r.say[1], 'On Sunday at 9 15 in the morning and at 8 30 in the evening');
});

test('leaving a name: the number is kept, the name recorded, then thanks and goodbye', async () => {
  const { call } = await infoMenu(STRANGER);
  const rec = await call.send('2');
  assert.match(rec.raw, /^read=t-אחרי הצליל אמרי את שמך ובסיום הקישי סולמית=q\d+,no,record,\/7,c0001,no,yes,,,30$/);
  assert.deepEqual(await rows('SELECT num, phone, file, recorded, done_at FROM callbacks'),
    [{ num: 1, phone: STRANGER, file: '/7/c0001', recorded: 0, done_at: null }], 'the number is kept before the recording');
  const done = await call.send(undefined); // back from recording
  assert.equal(done.text, 'תודה המורה תחזור אלייך בהקדם להתראות');
  assert.equal(done.hangup, true);
  assert.equal((await rows('SELECT recorded FROM callbacks'))[0].recorded, 1);
  // Calling again: one open request per number
  const again = await infoMenu(STRANGER);
  const r = await again.call.send('2');
  assert.match(r.text, /^כבר השארת את הפרטים שלך המורה תחזור אלייך בהקדם/);
  assert.equal((await rows('SELECT * FROM callbacks')).length, 1);
});

test('a hidden number can hear the times but not leave a name', async () => {
  const { call, menu } = await infoMenu('');
  assert.match(menu.text, /כדי שהמורה תוכל לחזור אלייך התקשרי ממספר שאינו חסוי/);
  assert.deepEqual(menu.allowed, ['1']);
  await call.send('2');
  assert.equal((await rows('SELECT * FROM callbacks')).length, 0);
});

test('pressing nothing ends the call', async () => {
  const { call } = await infoMenu(STRANGER);
  const r = await call.send('None');
  assert.equal(r.text, 'תודה שהתקשרת להתראות');
  assert.equal(r.hangup, true);
});

test('a student on a trial lesson hears her name and the info line, not cancel or make-up', async () => {
  const d = studioData();
  d.students.push({
    id: 'noa', name: 'נועה', phone: '0504444444', phone2: '',
    periods: [{ planId: 'trial', from: '2026-11-20', to: '' }], enrollments: [],
  });
  await uploadStudio(d);
  const { call, menu } = await infoMenu('0504444444');
  assert.match(menu.text, /^שלום נועה \| לשמיעת מערכת השעות הקישי 1/);
  assert.doesNotMatch(menu.text, /לביטול שיעור|השלמה|פני למורה/);
  await call.send('2');
  await call.send(undefined);
  assert.equal((await rows('SELECT name FROM callbacks'))[0].name, 'נועה');
});

test('the teacher hears how many requests, then each one, and deletes it once handled', async () => {
  for (const phone of [STRANGER, '0547654321']) {
    const { call } = await infoMenu(phone);
    await call.send('2');
    if (phone === STRANGER) await call.send(undefined); // the second one hung up while recording
  }
  const call = newCall(TEACHER);
  await call.send();
  const menu = await call.send('4321');
  assert.match(menu.text, /^יש 2 בקשות לשיחה איתך \| תפריט מנהלת/);
  const first = await call.send('9');
  assert.equal(first.raw.split('=')[1].split('.')[1], 'f-/7/c0001', 'her name, recorded');
  assert.match(first.text, /^בקשה 1 מתוך 2 הושארה היום/);
  assert.match(first.text, /המספר 0 5 4 1 2 3 4 5 6 7/);
  assert.deepEqual(first.allowed, ['1', '2', '3']);
  const second = await call.send('1');
  assert.match(second.text, /^הבקשה נמחקה מהרשימה \| בקשה 1 מתוך 1/);
  assert.match(second.text, /לא הוקלט שם/);
  assert.equal((await rows('SELECT * FROM callbacks WHERE done_at IS NULL')).length, 1);
  // Once handled, the number can leave a new request
  const again = await infoMenu(STRANGER);
  await again.call.send('2');
  assert.equal((await rows('SELECT * FROM callbacks WHERE done_at IS NULL')).length, 2);
});

test('no requests: nothing said after the code; key 9 says there are none', async () => {
  const call = newCall(TEACHER);
  await call.send();
  const menu = await call.send('4321');
  assert.match(menu.text, /^תפריט מנהלת/);
  const r = await call.send('9');
  assert.match(r.text, /^אין בקשות לשיחה \| תפריט מנהלת/);
});

// Two callers leaving a name at the same moment get
// different numbers (the number and the row are one statement).
test('two callers leaving a name at the same moment: two requests, two files', async () => {
  const a = newCall('0581111111');
  const b = newCall('0582222222');
  await a.send(); await b.send();
  await a.send('1'); await b.send('1');
  const [ra, rb] = await Promise.all([a.send('2'), b.send('2')]);
  assert.doesNotMatch(ra.raw + rb.raw, /שגיאה/);
  const list = await rows('SELECT num, file FROM callbacks ORDER BY num');
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((r) => r.file), ['/7/c0001', '/7/c0002']);
});
