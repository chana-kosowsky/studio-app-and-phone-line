// Tzintukim: who gets one, and when. Ymot is never called: fetch to call2all is caught
// here and answered "OK", so no real tzintuk goes out and no unit is used.
// Run: npm test. The setup (D1, the studio's list, the simulated call) is in helpers.js.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, env, newCall, rows } from './helpers.js';
import { placeFreed, classChanged } from '../../src/ivr/notify.js';
import { fresh } from '../../src/ivr/steps.js';
import { israelNow } from '../../src/ivr/when.js';

const TUESDAY = '2026-11-24'; // c8, Tue 20:30, full: f1..f7
const sent = [];
const realFetch = globalThis.fetch;

beforeEach(() => {
  sent.length = 0;
  env.YEMOT_TOKEN = 'test-key';
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://www.call2all.co.il/')) return realFetch(url, init);
    const body = JSON.parse(init.body);
    sent.push({ url: String(url), auth: init.headers.authorization, ...body });
    return new Response(JSON.stringify({ responseStatus: 'OK', callsCount: body.phones.length }));
  };
});
afterEach(() => { globalThis.fetch = realFetch; delete env.YEMOT_TOKEN; });

const wait = (student) => db.prepare("INSERT INTO waitlist (student_id, class_id, date, created_at) VALUES (?1, 'c8', ?2, 'x')")
  .bind(student, TUESDAY).run();

// A student of c8 cancels her Tuesday class by phone (the first class on her list).
async function cancelTuesday(phone, now) {
  const call = newCall(phone, now);
  await call.send();
  await call.send('1');
  await call.send('1');
  await call.send('1');
  const done = await call.send('1');
  assert.match(done.text, /בוטל תודה/);
  await Promise.all(call.waits);
}

test('a place frees up in a full class: the waitlist gets a tzintuk, once until the place is taken', async () => {
  await wait('leah');
  await cancelTuesday('0503000001');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://www.call2all.co.il/ym/api/RunTzintuk');
  assert.deepEqual(sent[0].phones, ['0509999999']);
  assert.equal(sent[0].token, 'test-key');
  assert.notEqual((await rows('SELECT notified_at FROM waitlist'))[0].notified_at, '');

  // A second place frees up while the first is still free: nothing new to tell
  await cancelTuesday('0503000002');
  assert.equal(sent.length, 1);
});

test('after the free place is taken, the next place that frees up sends a tzintuk again', async () => {
  await wait('leah');
  await cancelTuesday('0503000001');
  assert.equal(sent.length, 1);
  // Someone else took the place: the class is full again, leah is still waiting
  await db.prepare("INSERT INTO bookings (student_id, class_id, date, created_at) VALUES ('rina', 'c8', ?1, 'x')").bind(TUESDAY).run();
  await cancelTuesday('0503000002');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].phones, ['0509999999']);
});

test('no waitlist, no tzintuk', async () => {
  await cancelTuesday('0503000001');
  assert.equal(sent.length, 0);
});

test('the waitlist gets a tzintuk only until 10 minutes before the class starts', async () => {
  await wait('leah');
  const at = (hhmm) => israelNow(new Date(`${TUESDAY}T${Number(hhmm.slice(0, 2)) - 2}:${hhmm.slice(3)}:00Z`));
  const c = await fresh(db, { classId: 'c8', date: TUESDAY }, at('20:00'));
  await placeFreed(env, c, at('20:25'));
  assert.equal(sent.length, 0, '5 minutes before: too late to come');
  await placeFreed(env, c, at('20:21'));
  assert.equal(sent.length, 0, '9 minutes before: too late');
  await placeFreed(env, c, at('20:20'));
  assert.equal(sent.length, 1, '10 minutes before: still sent');
});

test('a new message: the teacher is asked, and 1 sends a tzintuk to every student on the line', async () => {
  const call = newCall('0521234567');
  await call.send();
  await call.send('4321');
  await call.send('6');
  await call.send('1');
  const ask = await call.send('ok'); // back from recording
  // dana, rina, leah, f1..f7 = 10 (the one who left is not on the line)
  assert.deepEqual(ask.say, ['ההודעה נשמרה', 'לשליחת צינתוק לכל 10 המתאמנות כדי שיתקשרו לשמוע אותה הקישי 1', 'בלי צינתוק הקישי 2']);
  assert.deepEqual(ask.allowed, ['1', '2']);
  assert.equal(sent.length, 0, 'nothing before she answers');
  const done = await call.send('1');
  assert.match(done.text, /^הצינתוק נשלח המתאמנות ישמעו את ההודעה כשיקישו 3 \| תפריט מנהלת/);
  await Promise.all(call.waits);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].phones.length, 10);
  assert.ok(!sent[0].phones.includes('0500000010'), 'not the one who left');
  // Yemot asking again: no second tzintuk
  await call.send(undefined, { repeat: true });
  await Promise.all(call.waits);
  assert.equal(sent.length, 1);
});

test('a new message without a tzintuk: 2, or nothing pressed', async () => {
  for (const answer of ['2', 'None']) {
    const call = newCall('0521234567');
    await call.send();
    await call.send('4321');
    await call.send('6');
    await call.send('1');
    await call.send('ok');
    const done = await call.send(answer);
    assert.match(done.text, /^לא נשלח צינתוק המתאמנות ישמעו את ההודעה כשיקישו 3 \| תפריט מנהלת/);
    await Promise.all(call.waits);
  }
  assert.equal(sent.length, 0);
});

test('the teacher cancels a class: everyone coming gets a tzintuk, not who cancelled, plus make-ups', async () => {
  await db.prepare("INSERT INTO cancellations (student_id, class_id, date, created_at) VALUES ('f1', 'c8', ?1, 'x')").bind(TUESDAY).run();
  await db.prepare("INSERT INTO bookings (student_id, class_id, date, created_at) VALUES ('leah', 'c8', ?1, 'x')").bind(TUESDAY).run();
  const c = await fresh(db, { classId: 'c8', date: TUESDAY }, israelNow(new Date('2026-11-22T08:00:00Z')));
  await classChanged(env, c, 'cancelled');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].phones.sort(), ['0503000002', '0503000003', '0503000004', '0503000005', '0503000006', '0503000007', '0509999999']);
});

test('without YEMOT_TOKEN nothing is sent and the call goes on as usual', async () => {
  delete env.YEMOT_TOKEN;
  await wait('leah');
  await cancelTuesday('0503000001');
  assert.equal(sent.length, 0);
});

test('a failure at Yemot never breaks the call', async () => {
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://www.call2all.co.il/')) return realFetch(url, init);
    throw new Error('network down');
  };
  await wait('leah');
  await cancelTuesday('0503000001'); // asserts the call still said "cancelled"
});
