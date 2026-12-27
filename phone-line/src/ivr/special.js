// Classes with sign-up on the line: a special class or hypopressive (schema 0009). The tables are special_*: `events` is the event log.
//
// Who is in a class: the participants from the studio app plus who signed up by phone ('in'),
// minus who cancelled by phone ('out'). Someone from outside (only in the studio app) takes a
// place too (`outsiders`). Sign-up is open when it is open (by the studio, or by the teacher's
// phone, the newest decision), there is a free place, and the class has not started.
// A special class can be cancelled by phone until an hour before it; hypopressive cannot.
import { minutesUntil, classText } from './when.js';

export const CANCEL_BEFORE_MINUTES = 60;
export const PLACES = { special: 7, hypopressive: 3 };

// Every class with sign-up from today on, with who is in it.
export async function loadSpecials(db, clock) {
  const [classes, parts, signups, states] = await db.batch([
    db.prepare('SELECT * FROM special_classes WHERE date >= ?1 ORDER BY date, time').bind(clock.date),
    db.prepare('SELECT event_id, student_id FROM special_participants'),
    db.prepare('SELECT event_id, student_id, status FROM special_signups'),
    db.prepare('SELECT event_id, open FROM special_state'),
  ]);
  const by = (rows) => {
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r.event_id)) m.set(r.event_id, []);
      m.get(r.event_id).push(r);
    }
    return m;
  };
  const P = by(parts.results);
  const S = by(signups.results);
  const state = new Map(states.results.map((r) => [r.event_id, r.open]));
  return classes.results.map((e) => {
    const participants = new Set((P.get(e.id) || []).map((r) => r.student_id));
    const phoneIn = new Set((S.get(e.id) || []).filter((r) => r.status === 'in').map((r) => r.student_id));
    const out = new Set((S.get(e.id) || []).filter((r) => r.status === 'out' || r.status === 'removed').map((r) => r.student_id));
    const cancelled = new Set((S.get(e.id) || []).filter((r) => r.status === 'out').map((r) => r.student_id));
    const members = new Set([...participants, ...phoneIn].filter((id) => !out.has(id)));
    const taken = members.size + e.outsiders;
    const regOpen = state.has(e.id) ? Boolean(state.get(e.id)) : Boolean(e.open);
    const started = minutesUntil(clock, e.date, e.time) <= 0;
    return {
      id: e.id, source: e.source, type: e.type, date: e.date, time: e.time, date2: e.date2, time2: e.time2,
      capacity: e.capacity, price: e.price, outsiders: e.outsiders,
      participants, phoneIn, out, cancelled, members, taken, free: Math.max(0, e.capacity - taken),
      regOpen, started, openNow: regOpen && !started && taken < e.capacity,
    };
  });
}

// Sign-up is open for her: open, a free place, not in it already.
export const canJoin = (ev, studentId) => ev.openNow && !ev.members.has(studentId);

// She may cancel by phone: a special class she is in, until an hour before it.
export const canLeave = (ev, studentId, clock) => ev.type === 'special' && ev.members.has(studentId)
  && minutesUntil(clock, ev.date, ev.time) >= CANCEL_BEFORE_MINUTES;

// The free-place check and the sign-up are one statement. true = signed up.
const MEMBERS_SQL = `(
  (SELECT COUNT(*) FROM (
     SELECT student_id FROM special_participants WHERE event_id = ?1
     UNION SELECT student_id FROM special_signups WHERE event_id = ?1 AND status = 'in') m
   WHERE m.student_id NOT IN (SELECT student_id FROM special_signups WHERE event_id = ?1 AND status IN ('out', 'removed')))
  + (SELECT outsiders FROM special_classes WHERE id = ?1)
)`;
export async function signUp(db, ev, studentId, nowIso) {
  const r = await db.prepare(`INSERT INTO special_signups (event_id, student_id, status, created_at)
    SELECT ?1, ?2, 'in', ?3 WHERE (SELECT capacity FROM special_classes WHERE id = ?1) > ${MEMBERS_SQL}
    ON CONFLICT (event_id, student_id) DO UPDATE SET status = 'in', created_at = excluded.created_at`)
    .bind(ev.id, studentId, nowIso).run();
  return r.meta.changes === 1;
}

// The teacher takes someone out by phone (her menu, 0). A phone sign-up only: it is gone; someone
// from the app's list: 'removed' until the app's list no longer has her.
export async function removeByTeacher(db, ev, studentId, nowIso) {
  if (!ev.participants.has(studentId)) {
    await db.prepare('DELETE FROM special_signups WHERE event_id = ?1 AND student_id = ?2').bind(ev.id, studentId).run();
    return;
  }
  await db.prepare(`INSERT INTO special_signups (event_id, student_id, status, created_at) VALUES (?1, ?2, 'removed', ?3)
    ON CONFLICT (event_id, student_id) DO UPDATE SET status = 'removed', created_at = excluded.created_at`)
    .bind(ev.id, studentId, nowIso).run();
}

export async function leave(db, ev, studentId, nowIso) {
  await db.prepare(`INSERT INTO special_signups (event_id, student_id, status, created_at) VALUES (?1, ?2, 'out', ?3)
    ON CONFLICT (event_id, student_id) DO UPDATE SET status = 'out', created_at = excluded.created_at`)
    .bind(ev.id, studentId, nowIso).run();
}

// The teacher opens or closes sign-up by phone.
export async function setOpen(db, ev, open, nowIso) {
  await db.prepare('INSERT OR REPLACE INTO special_state (event_id, open, changed_at) VALUES (?1, ?2, ?3)')
    .bind(ev.id, open ? 1 : 0, nowIso).run();
}

// A class opened by phone: known on the line at once, until the studio's list has it too.
export async function openByPhone(db, { type, date, time, date2 = '', time2 = '' }, nowIso) {
  const meta = await db.prepare('SELECT hypo_price FROM upload_meta WHERE id = 1').first();
  const id = 'line-' + Date.parse(nowIso).toString(36);
  await db.prepare(`INSERT INTO special_classes (id, source, type, date, time, date2, time2, capacity, open, price, outsiders, created_at)
    VALUES (?1, 'line', ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, 0, ?9)`)
    .bind(id, type, date, time, date2, date2 ? time2 : '', PLACES[type], type === 'hypopressive' ? (meta ? meta.hypo_price : 350) : 0, nowIso).run();
  return id;
}

// "on Thursday, December 10 at 8:30 in the evening" / "today at ..." (Hebrew: "ביום חמישי..." / "היום...").
export function onWhen(lang, date, time, today) {
  const when = classText(lang, date, time, today);
  const near = /^(היום|מחר|today|tomorrow)/.test(when);
  return near ? when : (lang === 'en' ? 'on ' : 'ב') + when;
}

// The class and when, after "sign up" / "cancel": "for the special class on Thursday, ..." /
// "לשיעור המיוחד ביום חמישי ...". specialPlain: "the special class ..." / "השיעור המיוחד ...".
const KINDS = {
  he: { for: { special: 'לשיעור המיוחד', hypopressive: 'להיפופרסיב' }, plain: { special: 'השיעור המיוחד', hypopressive: 'ההיפופרסיב' } },
  en: { for: { special: 'for the special class', hypopressive: 'for the hypopressive class' }, plain: { special: 'the special class', hypopressive: 'the hypopressive class' } },
};
const kindText = (lang, form, ev, today) => `${(KINDS[lang] || KINDS.he)[form][ev.type]} ${onWhen(lang, ev.date, ev.time, today)}`;
export const specialText = (lang, ev, today) => kindText(lang, 'for', ev, today);
export const specialPlain = (lang, ev, today) => kindText(lang, 'plain', ev, today);
