// The line's event log (src/log.js, schema/0005_events.sql). Run: npm test
// Clock: Sunday 22/11/2026, 10:00 in Israel (helpers.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, env, newCall, rows, giveRights } from './helpers.js';
import { logEvent, listEvents, pruneEvents, handleLogs, KEEP_DAYS, spoken } from '../../src/log.js';
import { tzintuk } from '../../src/ivr/notify.js';
import { handleCall } from '../../src/ivr/call.js';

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
const events = async () => (await rows("SELECT kind, level, call_id, phone, name, detail FROM events WHERE kind <> 'step' ORDER BY id"))
  .map((e) => ({ ...e, detail: JSON.parse(e.detail) }));
const done = (call) => Promise.all(call.waits);

test('a student\'s call: who called, and what she cancelled, with the class', async () => {
  const call = newCall('0501111111'); // Dana
  await call.send();
  await call.send('1');           // Hebrew
  await call.send('1');           // cancel
  await call.send('1');           // her first class
  await call.send('1');           // yes
  await done(call);
  const ev = await events();
  assert.deepEqual(ev.map((e) => e.kind), ['call', 'cancel']);
  for (const e of ev) {
    assert.equal(e.call_id, call.id);
    assert.equal(e.phone, '0501111111');
    assert.equal(e.name, 'דנה');
  }
  const [c] = await rows('SELECT class_id, date FROM cancellations');
  assert.equal(ev[1].detail.classId, c.class_id);
  assert.match(ev[1].detail.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(ev[1].detail.time, /^\d{2}:\d{2}$/);
});

test('a make-up and a waitlist are logged', async () => {
  await giveRights('leah', 2);
  const call = newCall('0509999999'); // Leah, no class of her own
  await call.send();
  await call.send('1');
  await call.send('2');          // make-up list
  await call.send('1');          // the first open class
  await call.send('2');          // make-up again
  const full = await call.send('9');
  await pick(call, full, 'יום שלישי'); // the full Tuesday class -> waitlist
  await done(call);
  assert.deepEqual((await events()).map((e) => e.kind), ['call', 'makeup', 'waitlist']);
});

test('an unknown number is logged as a warning', async () => {
  const call = newCall('0549876543');
  await call.send();
  await done(call);
  const [e] = await events();
  assert.equal(e.kind, 'unknown_caller');
  assert.equal(e.level, 'warn');
  assert.equal(e.phone, '0549876543');
});

test('the teacher: a wrong code (never the code itself) and her changes', async () => {
  const call = newCall(TEACHER);
  await call.send();
  await call.send('1111');
  await call.send('4321');
  const list = await call.send('3');
  await pick(call, list, 'יום שלישי 24 בנובמבר בשעה 8 וחצי בערב');
  await call.send('1');
  await done(call);
  const ev = await events();
  // The cancellation sends a tzintuk to the class (here without the key: skipped), logged too.
  assert.deepEqual(ev.map((e) => e.kind), ['admin_call', 'admin_code_wrong', 'admin_cancel', 'tzintuk_skipped']);
  assert.ok(ev.slice(0, 3).every((e) => e.name === 'המורה'));
  assert.equal(ev[3].detail.why, 'classChanged:cancelled');
  assert.ok(!JSON.stringify(ev).includes('1111') && !JSON.stringify(ev).includes('4321'));
  assert.deepEqual([ev[2].detail.date, ev[2].detail.time], ['2026-11-24', '20:30']);
});

test('the teacher\'s demo of the students\' menu logs nothing', async () => {
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  await call.send('7');  // demo
  await call.send('1');  // Hebrew
  await call.send('1');  // cancel
  await call.send('1');
  await call.send('1');
  await done(call);
  assert.deepEqual((await events()).map((e) => e.kind), ['admin_call']);
});

test('an error in a call is logged with where it happened, and the call still ends politely', async () => {
  // A database that fails when the caller is looked up (and works for everything else).
  const broken = {
    ...env,
    DB: new Proxy(db, { get: (t, k) => (k === 'prepare'
      ? (sql) => { if (/FROM phones/.test(sql)) throw new Error('boom'); return t.prepare(sql); }
      : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])) }),
  };
  const waits = [];
  const req = new Request('https://line.test/ivr/secret', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'ApiCallId=err-1&ApiPhone=0501111111',
  });
  const res = await handleCall(req, broken, { waitUntil: (p) => waits.push(p) }, { now: new Date('2026-11-22T08:00:00Z') });
  assert.match(await res.text(), /go_to_folder=hangup/);
  await Promise.all(waits);
  const [e] = await events();
  assert.equal(e.kind, 'error');
  assert.equal(e.level, 'error');
  assert.equal(e.call_id, 'err-1');
  assert.equal(e.detail.message, 'boom');
  assert.equal(e.detail.where, 'call');
  assert.equal(e.detail.step, 'start');
  assert.match(e.detail.stack, /boom/);
});

test('a tzintuk without the key is logged as skipped, with the numbers', async () => {
  await tzintuk(env, ['0501111111'], 'placeFreed', { classId: 'c8', date: '2026-11-24', time: '20:30' });
  const [e] = await events();
  assert.equal(e.kind, 'tzintuk_skipped');
  assert.deepEqual(e.detail.phones, ['0501111111']);
  assert.equal(e.detail.classId, 'c8');
});

test('a failed tzintuk is logged as an error with Yemot\'s answer', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ responseStatus: 'ERROR', message: 'Low unit balance' }));
  try {
    await tzintuk({ ...env, YEMOT_TOKEN: 'x' }, ['0501111111', '0502222222'], 'classChanged:cancelled');
  } finally { globalThis.fetch = realFetch; }
  const [e] = await events();
  assert.equal(e.kind, 'tzintuk_failed');
  assert.equal(e.level, 'error');
  assert.equal(e.detail.message, 'Low unit balance');
  assert.equal(e.detail.sent, 0);
});

test('the log keeps a year: older events are removed', async () => {
  const now = '2026-11-22T08:00:00.000Z';
  const old = new Date(Date.parse(now) - (KEEP_DAYS + 1) * 864e5).toISOString();
  const recent = new Date(Date.parse(now) - (KEEP_DAYS - 1) * 864e5).toISOString();
  await logEvent(env, null, { kind: 'call', at: old });
  await logEvent(env, null, { kind: 'cancel', at: recent });
  await pruneEvents(db, now);
  assert.deepEqual((await events()).map((e) => e.kind), ['cancel']);
});

test('the page\'s list: newest first, filters, and pages', async () => {
  for (let i = 0; i < 5; i++) await logEvent(env, null, { kind: 'cancel', phone: '0501111111' });
  await logEvent(env, null, { kind: 'error', phone: '0502222222' });
  await logEvent(env, null, { kind: 'makeup', phone: '0502222222' });
  const all = await listEvents(db, { limit: 3 });
  assert.deepEqual(all.events.map((e) => e.kind), ['makeup', 'error', 'cancel']);
  const page2 = await listEvents(db, { limit: 3, before: all.next });
  assert.equal(page2.events.length, 3);
  const page3 = await listEvents(db, { limit: 3, before: page2.next });
  assert.equal(page3.events.length, 1);
  assert.equal(page3.next, 0);
  assert.equal((await listEvents(db, { level: 'error' })).events.length, 1);
  assert.equal((await listEvents(db, { kind: 'cancel' })).events.length, 5);
  assert.equal((await listEvents(db, { phone: '2222222' })).events.length, 2);
  assert.equal((await listEvents(db, { kind: 'error,makeup' })).events.length, 2);
  await logEvent(env, null, { kind: 'call', callId: 'abc' });
  assert.equal((await listEvents(db, { callId: 'abc' })).events.length, 1);
});

test('the logs page needs the upload password', async () => {
  const e = { ...env, UPLOAD_PASSWORD: 'pass1234' };
  const bad = await handleLogs(new Request('https://line.test/api/logs', { headers: { 'x-logs-password': 'nope' } }), e);
  assert.equal(bad.status, 401);
  await logEvent(env, null, { kind: 'call' });
  const ok = await handleLogs(new Request('https://line.test/api/logs?kind=call', { headers: { 'x-logs-password': 'pass1234' } }), e);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.events.length, 1);
});

// ---------- the steps of a call, and more on each change ----------
const steps = async () => (await rows("SELECT detail FROM events WHERE kind = 'step' ORDER BY id")).map((e) => JSON.parse(e.detail));

test('every step of a call is logged: what she pressed and what the line said, in words', async () => {
  const call = newCall('0501111111'); // Dana, no cancellation yet
  await call.send();
  await call.send('1');           // Hebrew
  await call.send('2');           // make-up: no right
  await done(call);
  const s = await steps();
  assert.deepEqual(s.map((x) => [x.asked, x.pressed]), [['start', ''], ['lang', '1'], ['menu', '2']]);
  assert.ok(s[2].said.includes('כדי לקבוע שיעור השלמה צריך קודם לבטל שיעור שלך'));
  assert.ok(!s[2].said.some((x) => x.includes('אין כרגע מקום פנוי')));
  const noRight = (await events()).find((e) => e.kind === 'makeup_no_right');
  assert.deepEqual(noRight.detail, { atMenu: true });
  // The page's list leaves the steps out; one call shows them, oldest first.
  assert.ok(!(await listEvents(db, {})).events.some((e) => e.kind === 'step'));
  const one = (await listEvents(db, { callId: call.id })).events;
  assert.deepEqual(one.map((e) => e.kind), ['call', 'step', 'step', 'makeup_no_right', 'step']);
});

test('the teacher\'s code is never in a step', async () => {
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  await done(call);
  const s = await steps();
  assert.equal(s[1].asked, 'code');
  assert.equal(s[1].pressed, '****');
  assert.ok(!JSON.stringify(await rows('SELECT detail FROM events')).includes('4321'));
});

test('a cancellation says if it was her regular class, and the places left', async () => {
  const call = newCall('0501111111');
  await call.send();
  await call.send('1');
  await call.send('1');
  await call.send('1');
  await call.send('1');
  await done(call);
  const c = (await events()).find((e) => e.kind === 'cancel').detail;
  assert.equal(c.regular, true);
  assert.equal(c.capacity, 7);
  assert.ok(c.freeAfter >= 1 && c.freeAfter <= 7);
});

test('a make-up says which cancellation it is for, until when, and the places left', async () => {
  await giveRights('leah', 1); // cancelled 15/11: good until 15/12
  const call = newCall('0509999999');
  await call.send();
  await call.send('1');
  await call.send('2');
  await call.send('1');
  await done(call);
  const m = (await events()).find((e) => e.kind === 'makeup').detail;
  assert.equal(m.own, false);
  assert.deepEqual(m.right, { classId: 'c1', date: '2026-11-15', until: '2026-12-15' });
  assert.equal(m.capacity, 7);
});

test('spoken(): an answer to Yemot as words', () => {
  assert.deepEqual(spoken('id_list_message=t-השיעור בוטל.f-/3/0001&read=t-לביטול הקישי 1=q2,no,1,1,10,No,yes,no,,1,,,,'),
    ['השיעור בוטל', '[הקלטה /3/0001]', 'לביטול הקישי 1']);
  assert.deepEqual(spoken('id_list_message=t-להתראות&go_to_folder=hangup'), ['להתראות', '[ניתוק]']);
  assert.deepEqual(spoken('read=t-הקליטי=q3,no,record,/3,0001,no,yes,no,1,120'), ['הקליטי', '[הקלטה]']);
});
