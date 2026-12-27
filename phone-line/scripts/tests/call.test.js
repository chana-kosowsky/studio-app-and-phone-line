// Whole phone calls of a student, as Yemot sends them, against a real (local, in-memory) D1.
// Run: npm test. The setup (D1, the studio's list, the simulated call) is in helpers.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TODAY, NOW, at, db, newCall, rows, spokenAll, giveRights } from './helpers.js';
import { loadWindow, classesInWindow, takePlace } from '../../src/ivr/lessons.js';
import { israelNow } from '../../src/ivr/when.js';

test('an unknown number, one that left, or a hidden one gets the info line, not the students\' menu', async () => {
  for (const phone of ['0541234567', '0500000010', '']) {
    const call = newCall(phone);
    await call.send();
    const r = await call.send('1');
    assert.match(r.text, /^אם את מתאמנת בסטודיו פני למורה/);
    assert.doesNotMatch(r.text, /לביטול שיעור/);
  }
});

test('a registered number (also as +972) chooses a language, then hears her name, changes and the menu', async () => {
  const call = newCall('+972501111111');
  const first = await call.send();
  assert.match(first.text, /לעברית הקישי 1/);
  assert.match(first.text, /For English press 2/);
  const menu = await call.send('1');
  assert.match(menu.text, /שלום דנה/);
  // Monday 23/11 moved by the studio to Tuesday 24/11 19:00; Thursday 26/11 cancelled
  assert.match(menu.text, /השיעור של מחר בשעה 8 וחצי בערב הוזז ליום שלישי 24 בנובמבר בשעה 7 בערב/);
  assert.match(menu.text, /השיעור של יום חמישי 26 בנובמבר בשעה 9 ורבע בבוקר לא מתקיים/);
  assert.match(menu.text, /לביטול שיעור הקישי 1 \| לקביעת שיעור השלמה הקישי 2 \| לשמיעת הודעות מהמורה הקישי 3$/);
  assert.deepEqual(menu.allowed, ['1', '2', '3']);
});

test('cancel: only her classes, a question first, then the place is free', async () => {
  const call = newCall('0501111111');
  await call.send();
  await call.send('1');
  const list = await call.send('1');
  assert.deepEqual(list.say.slice(0, 3), [
    'לביטול השיעור של יום שלישי 24 בנובמבר בשעה 7 בערב הקישי 1',
    'לביטול השיעור של יום שני 30 בנובמבר בשעה 8 וחצי בערב הקישי 2',
    'לביטול השיעור של יום חמישי 3 בדצמבר בשעה 9 ורבע בבוקר הקישי 3',
  ]);
  assert.equal(list.say.length, 4); // + "if you press nothing..."
  const ask = await call.send('1');
  assert.match(ask.text, /לביטול השיעור של יום שלישי 24 בנובמבר בשעה 7 בערב הקישי 1 \| לחזרה לתפריט הקישי 2/);
  assert.equal((await rows('SELECT * FROM cancellations')).length, 0, 'nothing before she confirms');
  const done = await call.send('1');
  assert.match(done.text, /^השיעור של יום שלישי 24 בנובמבר בשעה 7 בערב בוטל תודה/);
  assert.match(done.text, /לביטול שיעור הקישי 1/, 'back to the menu');
  assert.deepEqual(await rows('SELECT student_id, class_id, date FROM cancellations'), [{ student_id: 'dana', class_id: 'c5', date: '2026-11-24' }]);
  // Yemot asking again with the same answers: same reply, nothing done twice
  const again = await call.send(undefined, { repeat: true });
  assert.equal(again.raw, done.raw);
  assert.equal((await rows('SELECT * FROM cancellations')).length, 1);
  // The cancelled class is no longer hers to cancel
  const list2 = await call.send('1');
  assert.doesNotMatch(list2.text, /24 בנובמבר/);
});

test('cancel is allowed until 10 minutes after the class started', async () => {
  const late = newCall('0502222222', at('20:41'));
  await late.send();
  await late.send('1');
  const l1 = await late.send('1');
  assert.doesNotMatch(l1.text, /היום/);
  const ok = newCall('0502222222', at('20:39'));
  await ok.send();
  await ok.send('1');
  const l2 = await ok.send('1');
  assert.match(l2.say[0], /^לביטול השיעור של היום בשעה 8 וחצי בערב הקישי 1$/);
});

test('make-up: free classes in pages of 4, then 9 for full ones and a place on the waitlist', async () => {
  await giveRights('leah');
  const call = newCall('0509999999');
  await call.send();
  await call.send('1');
  const open = await call.send('2');
  assert.equal(open.say.filter((s) => s.startsWith('לשיעור של')).length, 4);
  assert.match(open.text, /לשיעורים נוספים הקישי 0 \| לשמיעת השיעורים המלאים ולבקשת צינתוק כשיתפנה בהם מקום הקישי 9/);
  assert.deepEqual(open.allowed, ['1', '2', '3', '4', '9', '0']);
  assert.doesNotMatch(open.text, /יום שלישי 24 בנובמבר בשעה 8 וחצי בערב/, 'the full class is not offered');
  assert.doesNotMatch(open.text, /לשיעור של היום בשעה 9 ורבע בבוקר/, 'a class that already started is not offered');
  const page2 = await call.send('0');
  assert.ok(page2.say.filter((s) => s.startsWith('לשיעור של')).length > 0);
  const full = await call.send('9');
  assert.match(full.text, /אלה השיעורים המלאים \| לצינתוק כשיתפנה מקום בשיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב הקישי 1/);
  const waiting = await call.send('1');
  assert.match(waiting.text, /^תקבלי צינתוק אם יתפנה מקום בשיעור של יום שלישי 24 בנובמבר בשעה 8 וחצי בערב/);
  assert.deepEqual(await rows('SELECT student_id, class_id, date FROM waitlist'), [{ student_id: 'leah', class_id: 'c8', date: '2026-11-24' }]);
});

test('make-up booking takes a place, and the free places go down', async () => {
  await giveRights('leah');
  const call = newCall('0509999999');
  await call.send();
  await call.send('1');
  const open = await call.send('2');
  const first = open.say[0]; // the first free class
  const done = await call.send('1');
  assert.match(done.text, new RegExp('^נרשמת לשיעור של ' + first.replace('לשיעור של ', '').replace(' הקישי 1', '')));
  const b = await rows('SELECT student_id, class_id, date FROM bookings');
  assert.equal(b.length, 1);
  const c = classesInWindow(await loadWindow(db, TODAY)).find((x) => x.classId === b[0].class_id && x.date === b[0].date);
  assert.equal(c.free, 7 - c.regulars.size - 1, 'one place fewer than before');
  // Now hers: offered for cancelling, not again as a make-up
  const list = await call.send('1');
  assert.match(list.say[0], /^לביטול השיעור של/);
});

test('two callers can never take the last place together', async () => {
  // One of the 7 regulars cancels: exactly one place is free in Tuesday 24/11 20:30
  await db.prepare("INSERT INTO cancellations VALUES ('f1', 'c8', '2026-11-24', 'x')").run();
  const c = classesInWindow(await loadWindow(db, TODAY)).find((x) => x.classId === 'c8' && x.date === '2026-11-24');
  assert.equal(c.free, 1);
  const results = await Promise.all([takePlace(db, 'leah', c, 'a'), takePlace(db, 'dana', c, 'b'), takePlace(db, 'rina', c, 'c')]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await rows("SELECT * FROM bookings WHERE class_id = 'c8'")).length, 1);
  // ...and a regular who cancelled cannot take her place back once it is gone
  assert.equal(await takePlace(db, 'f1', c, 'd'), false);
});

test('a regular who cancelled can take her own place back while it is free', async () => {
  await db.prepare("INSERT INTO cancellations VALUES ('rina', 'c2', '2026-11-29', 'x')").run();
  const call = newCall('0502222222');
  await call.send();
  await call.send('1');
  let page = await call.send('2');
  let i = -1;
  for (let n = 0; n < 4 && i < 0; n++) {
    i = page.say.findIndex((x) => x.includes('יום ראשון 29 בנובמבר בשעה 8 וחצי בערב'));
    if (i < 0) page = await call.send('0');
  }
  assert.ok(i >= 0, 'her own cancelled class is offered back');
  await call.send(String(i + 1));
  assert.equal((await rows('SELECT * FROM cancellations')).length, 0);
  assert.equal((await rows('SELECT * FROM bookings')).length, 0);
});

test('a waitlisted class with a free place by now is booked instead', async () => {
  await giveRights('leah');
  const call = newCall('0509999999');
  await call.send();
  await call.send('1');
  await call.send('2');
  const full = await call.send('9');
  assert.match(full.say[1], /24 בנובמבר/);
  await db.prepare("INSERT INTO cancellations VALUES ('f2', 'c8', '2026-11-24', 'x')").run();
  const r = await call.send('1');
  assert.match(r.text, /^בינתיים התפנה מקום בשיעור הזה \| נרשמת לשיעור של יום שלישי 24 בנובמבר/);
  assert.equal((await rows("SELECT * FROM bookings WHERE student_id = 'leah'")).length, 1);
  assert.equal((await rows('SELECT * FROM waitlist')).length, 0);
});

test('English: the whole call in English', async () => {
  const call = newCall('0501111111');
  await call.send();
  const menu = await call.send('2');
  assert.match(menu.text, /Hello דנה/);
  assert.match(menu.text, /Please note the class tomorrow at 8 30 in the evening has been moved to Tuesday November 24 at 7 in the evening/);
  assert.match(menu.text, /To cancel a class press 1/);
  const list = await call.send('1');
  assert.equal(list.say[0], 'To cancel the class on Tuesday November 24 at 7 in the evening press 1');
});

test('no answer at the language question means Hebrew; key 3 with no messages says so and goes back', async () => {
  const call = newCall('0501111111');
  await call.send();
  const menu = await call.send('None');
  assert.match(menu.text, /שלום דנה/);
  const none = await call.send('3');
  assert.match(none.text, /^אין כרגע הודעות מהמורה \| לביטול שיעור הקישי 1/);
});

test('nothing the line says contains a character Yemot would break on', () => {
  assert.ok(spokenAll.length > 20);
  for (const raw of spokenAll) {
    for (const cmd of raw.split('&')) {
      const [name, prompt] = cmd.split('=');
      if (name !== 'read' && name !== 'id_list_message') continue;
      for (const part of prompt.split('.')) {
        assert.match(part, /^(t-[^.\-"'&|=,:]+|f-[\w/]+)$/, part);
      }
    }
  }
});

test('israel time follows summer time', () => {
  assert.deepEqual(israelNow(new Date('2026-07-15T21:30:00Z')), { date: '2026-07-16', time: '00:30', minutes: 30 });
  assert.equal(israelNow(NOW).time, '10:00');
});

test('times are said in words, never "ו50 דקות" (Yemot read it as "8 דקות")', async () => {
  const { timeText } = await import('../../src/ivr/when.js');
  assert.equal(timeText('he', '08:50'), '8 חמישים בבוקר');
  assert.equal(timeText('he', '09:35'), '9 שלושים וחמש בבוקר');
  assert.equal(timeText('he', '20:30'), '8 וחצי בערב');
  assert.equal(timeText('he', '21:15'), '9 ורבע בערב');
  assert.equal(timeText('he', '08:05'), '8 וחמש בבוקר');
  assert.equal(timeText('he', '08:10'), '8 ועשר בבוקר');
  assert.equal(timeText('he', '20:45'), '8 ארבעים וחמש בערב');
  assert.equal(timeText('he', '09:00'), '9 בבוקר');
  assert.equal(timeText('en', '08:50'), '8 50 in the morning');
});
