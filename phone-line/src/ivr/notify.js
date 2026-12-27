// Missed calls (tzintukim, RunTzintuk) after a change on the line. Always called inside
// ctx.waitUntil, after the answer to the line is ready: the caller never waits for them.
// Without YEMOT_TOKEN nothing is sent (only a log line), so the line works the same.
import { isHers } from './lessons.js';
import { minutesUntil } from './when.js';
import { logEvent, classDetail, errorDetail } from '../log.js';

const API = 'https://www.call2all.co.il/ym/api/';
// The waitlist gets a tzintuk only until this many minutes before the class starts:
// later than that, she would not make it in time.
export const NOTIFY_BEFORE_START = 10;

// A place freed up (a student cancelled, or the teacher removed one by phone).
// c = the class as it was BEFORE the place freed up (from fresh()).
// A tzintuk goes out only when the class was exactly full: then this is the only free place.
// If a place was already free, the waitlist already got a tzintuk for it and nobody took it yet,
// so another one would only repeat the same news. Once that place is taken the class is full
// again, and the next place that frees up sends a new tzintuk (someone may have called back
// after the first one and found no place).
export async function placeFreed(env, c, clock) {
  if (!c || c.taken !== c.capacity) return;
  if (minutesUntil(clock, c.when, c.time) < NOTIFY_BEFORE_START) return;
  const waiting = await env.DB.prepare('SELECT student_id FROM waitlist WHERE class_id = ?1 AND date = ?2')
    .bind(c.classId, c.date).all();
  const ids = waiting.results.map((r) => r.student_id).filter((id) => !isHers(c, id));
  if (!ids.length) return;
  await env.DB.prepare(`UPDATE waitlist SET notified_at = ?3 WHERE class_id = ?1 AND date = ?2
    AND student_id IN (${ids.map((_, i) => '?' + (i + 4)).join(',')})`)
    .bind(c.classId, c.date, new Date().toISOString(), ...ids).run();
  await tzintuk(env, await phonesOf(env.DB, ids), 'placeFreed', classDetail(c));
}

// The teacher cancelled, moved or brought back one date of a class: everyone who is in it
// (regulars who did not cancel, plus make-ups) gets a tzintuk, and hears the change when she calls.
// kind: 'cancelled' | 'moved' | 'restored'. c = the class as the students know it.
export async function classChanged(env, c, kind) {
  if (!c) return;
  const ids = [...c.regulars, ...c.booked].filter((id) => isHers(c, id));
  await tzintuk(env, await phonesOf(env.DB, ids), 'classChanged:' + kind, classDetail(c));
}

// A new message from the teacher (she is asked after recording it).
// Every student on the line today, not on a trial lesson (a trial student gets the info line,
// where there are no messages). All her numbers.
const ACTIVE_SQL = `FROM students s WHERE s.trial = 0 AND s.from_date <= ?1 AND (s.to_date = '' OR ?1 < s.to_date)`;

export async function activeCount(db, today) {
  return (await db.prepare(`SELECT COUNT(*) AS n ${ACTIVE_SQL}`).bind(today).first()).n;
}

export async function activeIds(db, today) {
  return (await db.prepare(`SELECT s.id ${ACTIVE_SQL}`).bind(today).all()).results.map((r) => r.id);
}

export async function newMessage(env, today, num) {
  const ids = await activeIds(env.DB, today);
  await tzintuk(env, await phonesOf(env.DB, ids), 'newMessage', { num, students: ids.length });
}

// A class with sign-up (special.js): every student on the line who is not in it yet. Sent only
// when the teacher asks for it by phone.
export async function specialOpened(env, ev, today) {
  const ids = (await activeIds(env.DB, today)).filter((id) => !ev.members.has(id));
  await tzintuk(env, await phonesOf(env.DB, ids), 'special', { event: ev.id, type: ev.type, date: ev.date, time: ev.time, students: ids.length });
}

// All the numbers of these students (a second number is hers too).
async function phonesOf(db, ids) {
  if (!ids.length) return [];
  const r = await db.prepare(`SELECT phone FROM phones WHERE student_id IN (${ids.map((_, i) => '?' + (i + 1)).join(',')})`)
    .bind(...ids).all();
  return [...new Set(r.results.map((x) => x.phone))];
}

// RunTzintuk: 0.1 unit per number. Never throws: a failure here must not touch the call.
// Every attempt goes to the event log (log.js), with the numbers and what Yemot answered.
export async function tzintuk(env, phones, why, about = {}) {
  if (!phones.length) return null;
  const detail = { why, ...about, phones };
  if (!env.YEMOT_TOKEN) { await logEvent(env, null, { kind: 'tzintuk_skipped', detail }); return null; }
  try {
    const res = await yemotApi(env, 'RunTzintuk', { phones, TzintukTimeOut: 9 });
    const ok = res && res.responseStatus === 'OK';
    await logEvent(env, null, {
      kind: ok ? 'tzintuk' : 'tzintuk_failed',
      detail: { ...detail, status: res && res.responseStatus, sent: ok ? (res.callsCount ?? phones.length) : 0,
        errors: (res && res.errors) || null, message: ok ? '' : (res && (res.message || res.exceptionMessage)) || '' },
    });
    return res;
  } catch (e) {
    await logEvent(env, null, { kind: 'tzintuk_failed', detail: { ...detail, ...errorDetail(e) } });
    return null;
  }
}

// The Yemot management API with the fixed API key (yemot-api skill, section 4).
export async function yemotApi(env, command, params = {}) {
  const res = await fetch(API + command, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: env.YEMOT_TOKEN },
    body: JSON.stringify({ token: env.YEMOT_TOKEN, ...params }),
  });
  return res.json();
}
