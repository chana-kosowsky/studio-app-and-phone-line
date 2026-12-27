// Make-up eligibility: one cancellation of hers = one make-up, up to a
// month after the class she cancelled. Run: npm test. Clock: Sunday 22/11/2026, 10:00.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TODAY, db, newCall, rows, giveRights } from './helpers.js';
import { loadWindow, classesInWindow, makeupRights, freeRights, canMakeUp, addMonths } from '../../src/ivr/lessons.js';

const rightsOf = async (id) => freeRights(await makeupRights(db, id, classesInWindow(await loadWindow(db, TODAY)), TODAY));

test('a month after: same day next month, the last day of a shorter one', () => {
  assert.equal(addMonths('2026-03-10', 1), '2026-04-10');
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
});

test('each make-up takes the right that runs out soonest', () => {
  // Rights until 5/12 and 20/12; a make-up on 1/12 takes the 5/12 one, so 15/12 is still possible.
  assert.deepEqual(freeRights({ deadlines: ['2026-12-20', '2026-12-05'], used: ['2026-12-01'] }), ['2026-12-20']);
  assert.equal(canMakeUp(['2026-12-20'], '2026-12-15'), true);
  assert.equal(canMakeUp(['2026-12-05'], '2026-12-06'), false);
  assert.deepEqual(freeRights({ deadlines: [], used: ['2026-12-01'] }), []);
});

test('no cancellation: no make-up, she hears why, and nothing is booked', async () => {
  const call = newCall('0509999999'); // Leah
  await call.send();
  await call.send('1');
  const r = await call.send('2');
  assert.match(r.text, /^כדי לקבוע שיעור השלמה צריך קודם לבטל שיעור שלך \| על כל שיעור שביטלת אפשר לקבוע השלמה אחת עד חודש מהשיעור שבוטל \| /);
  assert.match(r.text, /לביטול שיעור הקישי 1/, 'back to the menu');
  assert.equal((await rows('SELECT * FROM bookings')).length, 0);
});

test('cancel one class, book one make-up, and then no more', async () => {
  const call = newCall('0501111111'); // Dana
  await call.send();
  await call.send('1');
  await call.send('1');            // cancel...
  await call.send('2');            // ...Monday 30/11
  await call.send('1');            // yes
  const open = await call.send('2');
  assert.match(open.say[0], /^לשיעור של .* הקישי 1$/);
  const done = await call.send('1');
  assert.match(done.text, /^נרשמת לשיעור של/);
  // The right is used, and her own place on 30/11 has that make-up on it: nothing is offered.
  const again = await call.send('2');
  assert.match(again.text, /^כדי לקבוע שיעור השלמה צריך קודם לבטל שיעור שלך/);
  assert.equal((await rows("SELECT * FROM bookings WHERE student_id = 'dana'")).length, 1);
});

test('only classes up to a month after the cancelled one are offered', async () => {
  await db.prepare("INSERT INTO cancellations VALUES ('leah', 'c1', '2026-10-25', 'x')").run(); // until 25/11
  const call = newCall('0509999999');
  await call.send();
  await call.send('1');
  // Every page of the list (4 classes a page, 0 = next page, back to the first at the end)
  let open = await call.send('2');
  const items = [];
  for (let n = 0; n < 10; n++) {
    items.push(...open.say.filter((s) => s.startsWith('לשיעור של')));
    if (!open.allowed.includes('0')) break;
    open = await call.send('0');
  }
  assert.ok(items.length > 0);
  assert.ok(items.every((s) => !/2[6-9] בנובמבר|30 בנובמבר|בדצמבר/.test(s)), items.join(' | '));
  assert.ok(items.some((s) => s.includes('25 בנובמבר')), items.join(' | '));
});

test('a make-up she cancels gives the right back', async () => {
  await giveRights('leah');
  const call = newCall('0509999999');
  await call.send();
  await call.send('1');
  await call.send('2');
  await call.send('1');            // booked
  assert.deepEqual(await rightsOf('leah'), []);
  await call.send('1');            // cancel list: the make-up
  await call.send('1');
  await call.send('1');            // yes
  assert.equal((await rows("SELECT * FROM bookings WHERE student_id = 'leah'")).length, 0);
  assert.deepEqual(await rightsOf('leah'), ['2026-12-15']);
  const open = await call.send('2');
  assert.match(open.say[0], /^לשיעור של .* הקישי 1$/, 'she can book again');
});

test('the teacher cancelling a class gives no right; a place the teacher gave uses none', async () => {
  // Dana cancelled Monday 30/11, and then the teacher cancelled that class by phone.
  await db.prepare("INSERT INTO cancellations VALUES ('dana', 'c5', '2026-11-30', 'x')").run();
  await db.prepare("INSERT INTO admin_changes (class_id, date, status, created_at) VALUES ('c5', '2026-11-30', 'cancelled', 'x')").run();
  assert.deepEqual(await rightsOf('dana'), []);
  // Leah has one right; the teacher put her in a class by phone: the right is still there.
  await giveRights('leah');
  await db.prepare("INSERT INTO bookings (student_id, class_id, date, created_at, by_teacher) VALUES ('leah', 'c2', '2026-11-22', 'x', 1)").run();
  assert.deepEqual(await rightsOf('leah'), ['2026-12-15']);
});

// Taking back her own cancelled place must
// not leave a make-up that stood on that cancellation without a right. The line refuses.
// Picks Monday 30/11 20:30 (her own class) from the make-up list, paging on with 0.
async function pickMonday(call, r) {
  for (let n = 0; n < 10; n++) {
    const hit = r.say.find((x) => x.startsWith('לשיעור של יום שני 30 בנובמבר בשעה 8 וחצי בערב'));
    if (hit) return call.send(hit.match(/הקישי (\d)$/)[1]);
    assert.ok(r.say.includes('לשיעורים נוספים הקישי 0'), r.text);
    r = await call.send('0');
  }
  throw new Error('Monday 30/11 not offered');
}

async function cancelMondayAndBook() {
  const call = newCall('0501111111'); // Dana
  await call.send();
  await call.send('1');
  await call.send('1');            // cancel...
  await call.send('2');            // ...Monday 30/11
  await call.send('1');            // yes
  await call.send('2');
  await call.send('1');            // make-up booked
  return call;
}

test('her own place with a make-up on it is not offered: she hears she needs to cancel first', async () => {
  // Offering it and then refusing sounded bad.
  const call = await cancelMondayAndBook();
  const booking = (await rows("SELECT class_id, date FROM bookings WHERE student_id = 'dana'"))[0];
  const r = await call.send('2');
  assert.match(r.text, /^כדי לקבוע שיעור השלמה צריך קודם לבטל שיעור שלך \| על כל שיעור שביטלת/);
  assert.doesNotMatch(r.text, /30 בנובמבר/);
  assert.deepEqual(await rows("SELECT class_id, date FROM bookings WHERE student_id = 'dana'"), [booking]);
  assert.equal((await rows("SELECT * FROM events WHERE kind = 'makeup_no_right'")).length, 1);
});

test('her own place, when a make-up was booked meanwhile in another call: the line refuses and says which', async () => {
  // Call A cancels Monday 30/11 and hears the list (her own Monday on it).
  const a = newCall('0501111111');
  await a.send();
  await a.send('1');
  await a.send('1');
  await a.send('2');               // Monday 30/11
  await a.send('1');               // yes
  // Call A turns the pages until her own Monday is read out (not picked yet).
  let list = await a.send('2');
  while (!list.say.some((x) => x.startsWith('לשיעור של יום שני 30 בנובמבר בשעה 8 וחצי בערב'))) {
    assert.ok(list.say.includes('לשיעורים נוספים הקישי 0'), list.text);
    list = await a.send('0');
  }
  // Call B, the same number, books a make-up on that cancellation.
  const b = newCall('0501111111');
  await b.send();
  await b.send('1');
  await b.send('2');
  await b.send('1');
  const booking = (await rows("SELECT class_id, date FROM bookings WHERE student_id = 'dana'"))[0];
  const hit = list.say.find((x) => x.startsWith('לשיעור של יום שני 30 בנובמבר בשעה 8 וחצי בערב'));
  const r = await a.send(hit.match(/הקישי (\d)$/)[1]);  // her own Monday 30/11, from the list heard before
  assert.match(r.text, /^כדי לחזור לשיעור הזה בטלי קודם את שיעור ההשלמה של /);
  assert.match(r.text, /לביטול שיעור הקישי 1/, 'back to the menu');
  assert.equal((await rows("SELECT * FROM cancellations WHERE student_id = 'dana' AND date = '2026-11-30'")).length, 1, 'still cancelled');
  assert.deepEqual(await rows("SELECT class_id, date FROM bookings WHERE student_id = 'dana'"), [booking]);
  assert.equal((await rows("SELECT * FROM events WHERE kind = 'takeback_blocked'")).length, 1);
});

test('after she cancels the make-up, she can take her own place back', async () => {
  const call = await cancelMondayAndBook();
  await call.send('1');            // cancel list
  const list = await call.send('1');
  assert.ok(list.say.length);
  await call.send('1');            // yes (the make-up is first: it is before 30/11 or the only one)
  assert.equal((await rows("SELECT * FROM bookings WHERE student_id = 'dana'")).length, 0);
  const r = await pickMonday(call, await call.send('2'));  // her own Monday 30/11
  assert.match(r.text, /^נרשמת לשיעור של/);
  assert.equal((await rows("SELECT * FROM cancellations WHERE student_id = 'dana' AND date = '2026-11-30'")).length, 0);
});

test('a make-up she already had stands on it: her own place is not offered', async () => {
  await db.prepare("INSERT INTO cancellations VALUES ('dana', 'c5', '2026-11-30', 'x')").run();
  await db.prepare("INSERT INTO bookings (student_id, class_id, date, created_at) VALUES ('dana', 'c1', '2026-11-17', 'x')").run();
  const call = newCall('0501111111');
  await call.send();
  await call.send('1');
  const r = await call.send('2');
  // Not offered: she hears she needs to cancel first.
  assert.match(r.text, /^כדי לקבוע שיעור השלמה צריך קודם לבטל שיעור שלך/);
  assert.doesNotMatch(r.text, /30 בנובמבר/);
  assert.equal((await rows("SELECT * FROM cancellations WHERE student_id = 'dana' AND date = '2026-11-30'")).length, 1);
});

test('with another right left, her own place comes back and the make-up stays', async () => {
  const call = await cancelMondayAndBook();
  await giveRights('dana');
  const r = await pickMonday(call, await call.send('2'));
  assert.match(r.text, /^נרשמת לשיעור של/);
  assert.equal((await rows("SELECT * FROM bookings WHERE student_id = 'dana'")).length, 1);
  assert.equal((await rows("SELECT * FROM cancellations WHERE student_id = 'dana' AND date = '2026-11-30'")).length, 0);
});

// A right that ran out is no right, so she hears
// why she cannot book, not "no free places".
test('a right that ran out: she hears the rule, not "no free places"', async () => {
  await db.prepare("INSERT INTO cancellations VALUES ('leah', 'c1', '2026-10-08', 'x')").run(); // until 8/11
  const call = newCall('0509999999');
  await call.send();
  await call.send('1');
  const r = await call.send('2');
  assert.match(r.text, /^כדי לקבוע שיעור השלמה צריך קודם לבטל שיעור שלך \| על כל שיעור שביטלת אפשר לקבוע השלמה אחת עד חודש מהשיעור שבוטל \| /);
  assert.doesNotMatch(r.text, /אין כרגע מקום פנוי/);
});
