// Upload of the studio's list file (docs/line-file-format.md) into D1.
// The upload REPLACES the tables that come from the studio (students, phones, classes, groups,
// occurrences, closed_days) in one D1 batch: all of it or nothing, never half a list.
// Tables made by phone (cancellations, bookings, waitlist, admin_changes) are never touched.
// Format 2 adds classes with sign-up (events): see eventStatements() for how they meet what was
// done by phone. A format 1 file (from before) is still accepted, with no events.
// validate() and statements() are pure, so they are tested with plain Node.
// A successful upload also says if the Yemot key is about to expire (key-expiry.js).
import { keyReminder } from './key-expiry.js';
import { israelNow } from './ivr/when.js';
import { logEvent, errorDetail } from './log.js';
import { saveRosters } from './rosters.js';
import { refusePassword } from './password-guard.js';

export const KIND = 'pilates-phone-line-export';
export const FORMAT_VERSION = 2;
export const FORMATS = [1, 2];
const MAX_BYTES = 2 * 1024 * 1024;

const isStr = (v) => typeof v === 'string';
const isDate = (v) => isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isDateOrEmpty = (v) => v === '' || isDate(v);
const isTime = (v) => isStr(v) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const isPhone = (v) => isStr(v) && /^0\d{8,9}$/.test(v);

// Returns { ok: true, data } or { ok: false, error } with a short reason (shown on the page).
export function validate(text) {
  if (!isStr(text) || text.length > MAX_BYTES) return { ok: false, error: 'too-big' };
  let d;
  try { d = JSON.parse(text); } catch { return { ok: false, error: 'not-json' }; }
  if (!d || d.kind !== KIND) return { ok: false, error: 'not-line-file' };
  if (!FORMATS.includes(d.formatVersion)) return { ok: false, error: 'version' };
  const bad = (what) => ({ ok: false, error: 'invalid', detail: what });
  if (!isDate(d.from) || !isDate(d.until) || !isStr(d.createdAt)) return bad('dates');
  if (!Array.isArray(d.students) || !Array.isArray(d.classes) || !Array.isArray(d.occurrences) || !Array.isArray(d.closedDays)) return bad('lists');

  const classIds = new Set();
  for (const c of d.classes) {
    if (!isStr(c.id) || !Number.isInteger(c.day) || c.day < 0 || c.day > 6 || !isTime(c.time) ||
      !Number.isInteger(c.capacity) || c.capacity < 1 || !isDate(c.from) || !isDateOrEmpty(c.to)) return bad('class ' + c.id);
    classIds.add(c.id);
  }
  const phones = new Set();
  for (const s of d.students) {
    if (!isStr(s.id) || !isStr(s.name) || !s.name.trim() || !isDate(s.from) || !isDateOrEmpty(s.to) ||
      typeof s.trial !== 'boolean' || !Array.isArray(s.phones) || !Array.isArray(s.groups)) return bad('student ' + s.id);
    for (const p of s.phones) {
      if (!isPhone(p)) return bad('phone of ' + s.id);
      if (phones.has(p)) return bad('phone twice ' + p);
      phones.add(p);
    }
    for (const g of s.groups) {
      if (!classIds.has(g.classId) || !isDate(g.from) || !isDateOrEmpty(g.to)) return bad('group of ' + s.id);
    }
  }
  for (const o of d.occurrences) {
    if (!classIds.has(o.classId) || !isDate(o.date) || !isTime(o.time) || (o.movedFrom !== undefined && !isDate(o.movedFrom))) return bad('occurrence');
  }
  for (const c of d.closedDays) {
    if (!isDate(c.date) || !['holiday', 'closed'].includes(c.reason)) return bad('closed day');
  }
  if (d.events === undefined) d.events = [];
  if (!Array.isArray(d.events)) return bad('events');
  const studentIds = new Set(d.students.map((x) => x.id));
  for (const e of d.events) {
    const two = e.type === 'hypopressive';
    if (!isStr(e.id) || !['special', 'hypopressive'].includes(e.type) || !isDate(e.date) || !isTime(e.time) ||
      !isDateOrEmpty(e.date2 || '') || (e.date2 && !isTime(e.time2)) || (!two && e.date2) ||
      !Number.isInteger(e.capacity) || e.capacity < 1 || typeof e.open !== 'boolean' ||
      (e.openChangedAt !== undefined && typeof e.openChangedAt !== 'string') ||
      !Number.isInteger(e.outsiders) || e.outsiders < 0 || !Number.isInteger(e.price || 0) ||
      !Array.isArray(e.participants) || !e.participants.every((id) => studentIds.has(id))) return bad('event ' + e.id);
  }
  return { ok: true, data: d };
}

// D1 allows at most 100 bound values per statement: insert in chunks.
function inserts(table, columns, rows) {
  const per = Math.max(1, Math.floor(100 / columns.length));
  const out = [];
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const marks = chunk.map(() => '(' + columns.map(() => '?').join(', ') + ')').join(', ');
    out.push({ sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${marks}`, params: chunk.flat() });
  }
  return out;
}

// The statements that replace the studio's tables with the file's content, in order.
export function statements(d, uploadedAt) {
  const sql = [
    { sql: 'DELETE FROM students', params: [] },
    { sql: 'DELETE FROM phones', params: [] },
    { sql: 'DELETE FROM classes', params: [] },
    { sql: 'DELETE FROM groups', params: [] },
    { sql: 'DELETE FROM occurrences', params: [] },
    { sql: 'DELETE FROM closed_days', params: [] },
  ];
  sql.push(...inserts('students', ['id', 'name', 'from_date', 'to_date', 'trial'],
    d.students.map((s) => [s.id, s.name.trim(), s.from, s.to, s.trial ? 1 : 0])));
  sql.push(...inserts('phones', ['phone', 'student_id'],
    d.students.flatMap((s) => s.phones.map((p) => [p, s.id]))));
  sql.push(...inserts('classes', ['id', 'day', 'time', 'capacity', 'from_date', 'to_date'],
    d.classes.map((c) => [c.id, c.day, c.time, c.capacity, c.from, c.to])));
  sql.push(...inserts('groups', ['student_id', 'class_id', 'from_date', 'to_date'],
    d.students.flatMap((s) => s.groups.map((g) => [s.id, g.classId, g.from, g.to]))));
  sql.push(...inserts('occurrences', ['class_id', 'date', 'time', 'moved_from'],
    d.occurrences.map((o) => [o.classId, o.date, o.time, o.movedFrom || ''])));
  sql.push(...inserts('closed_days', ['date', 'reason', 'key', 'note', 'from_time'],
    d.closedDays.map((c) => [c.date, c.reason, c.key || '', c.note || '', c.fromTime || ''])));
  sql.push(...lineStudents());
  sql.push(...eventStatements(d, uploadedAt));
  sql.push({
    sql: 'INSERT OR REPLACE INTO upload_meta (id, created_at, uploaded_at, until, session_minutes, hypo_price) VALUES (1, ?, ?, ?, ?, ?)',
    params: [d.createdAt, uploadedAt, d.until, Number.isInteger(d.sessionMinutes) ? d.sessionMinutes : 45, Number.isInteger(d.hypoPrice) ? d.hypoPrice : 350],
  });
  sql.push({
    sql: 'INSERT INTO uploads_log (uploaded_at, created_at, students, classes, occurrences) VALUES (?, ?, ?, ?, ?)',
    params: [uploadedAt, d.createdAt, d.students.length, d.classes.length, d.occurrences.length],
  });
  return sql;
}

// Students the teacher added by phone (schema 0006, 'line-<phone>'). Once the studio's list has
// her number, what she did on the line (cancellations, make-ups, waiting lists) moves to her real
// id and she is no longer kept here. Otherwise she is put back: still known, in her class.
const LINE_ID = "'line-' || phone";
const isListed = "substr(student_id, 6) IN (SELECT phone FROM phones)";
export function lineStudents() {
  const moved = ['cancellations', 'bookings', 'waitlist', 'special_signups'].flatMap((t) => [
    { sql: `UPDATE OR IGNORE ${t} SET student_id = (SELECT p.student_id FROM phones p WHERE p.phone = substr(${t}.student_id, 6))
      WHERE student_id LIKE 'line-%' AND ${isListed}`, params: [] },
    { sql: `DELETE FROM ${t} WHERE student_id LIKE 'line-%' AND ${isListed}`, params: [] }, // already had the same
  ]);
  return [
    ...moved,
    { sql: 'DELETE FROM line_students WHERE phone IN (SELECT phone FROM phones)', params: [] },
    { sql: `INSERT INTO students (id, name, from_date, to_date, trial) SELECT ${LINE_ID}, '', added_on, '', 0 FROM line_students`, params: [] },
    { sql: `INSERT INTO phones (phone, student_id) SELECT phone, ${LINE_ID} FROM line_students`, params: [] },
    { sql: `INSERT INTO groups (student_id, class_id, from_date, to_date) SELECT ${LINE_ID}, class_id, class_from, '' FROM line_students`, params: [] },
  ];
}

// Classes with sign-up (schema 0009). The studio's classes and participants are replaced.
// A class opened by phone that the file now has too (same type, date and time) is the same
// class: its sign-ups and its open/closed state move to the studio's id, and the phone one goes.
// A phone open/close gives way to the file only when the teacher opened or closed sign-up in the
// app after it (openChangedAt): the app never hears of the phone, so its `open` alone is not newer.
// No openChangedAt: the phone counts.
// What is left of classes that are gone (deleted in the app, or passed) is removed.
const SAME = `s.source = 'studio' AND s.type = l.type AND s.date = l.date AND s.time = l.time`;
const MATCH = (col) => `(SELECT s.id FROM special_classes s JOIN special_classes l ON ${SAME} WHERE l.id = ${col} AND l.source = 'line')`;
export function eventStatements(d, uploadedAt) {
  const events = d.events || [];
  // Before the app's list is replaced, compare it with the list before it: someone who was in the app's list and is gone from it now was
  // removed in the app, so a phone sign-up of hers goes too. Someone the app's list never had is
  // kept (the teacher has not added her yet). Someone new in the app's list: a phone cancel or a
  // removal by the teacher's phone before it no longer counts (she was added again).
  const compare = events.flatMap((e) => {
    const now = JSON.stringify([...new Set(e.participants)]);
    const before = 'SELECT student_id FROM special_participants WHERE event_id = ?1';
    return [
      { sql: `DELETE FROM special_signups WHERE event_id = ?1 AND status = 'in'
        AND student_id IN (${before}) AND student_id NOT IN (SELECT value FROM json_each(?2))`, params: [e.id, now] },
      { sql: `DELETE FROM special_signups WHERE event_id = ?1 AND status IN ('out', 'removed')
        AND student_id NOT IN (${before}) AND student_id IN (SELECT value FROM json_each(?2))`, params: [e.id, now] },
    ];
  });
  return [
    ...compare,
    { sql: "DELETE FROM special_classes WHERE source = 'studio'", params: [] },
    { sql: 'DELETE FROM special_participants', params: [] },
    ...inserts('special_classes', ['id', 'source', 'type', 'date', 'time', 'date2', 'time2', 'capacity', 'open', 'price', 'outsiders', 'created_at'],
      events.map((e) => [e.id, 'studio', e.type, e.date, e.time, e.date2 || '', e.date2 ? e.time2 : '', e.capacity, e.open ? 1 : 0,
        e.price || 0, e.outsiders, uploadedAt])),
    ...inserts('special_participants', ['event_id', 'student_id'], events.flatMap((e) => [...new Set(e.participants)].map((id) => [e.id, id]))),
    // A phone class that the file has now: move what was done by phone to it.
    { sql: `UPDATE OR IGNORE special_signups SET event_id = ${MATCH('special_signups.event_id')} WHERE ${MATCH('special_signups.event_id')} IS NOT NULL`, params: [] },
    { sql: `UPDATE OR REPLACE special_state SET event_id = ${MATCH('special_state.event_id')} WHERE ${MATCH('special_state.event_id')} IS NOT NULL`, params: [] },
    { sql: `DELETE FROM special_classes WHERE source = 'line' AND (date < ?1 OR id IN (SELECT l.id FROM special_classes l JOIN special_classes s ON ${SAME} WHERE l.source = 'line'))`, params: [d.from] },
    // Opened or closed in the app after the phone did: the app decides.
    ...events.filter((e) => e.openChangedAt).map((e) => (
      { sql: 'DELETE FROM special_state WHERE event_id = ?1 AND changed_at < ?2', params: [e.id, e.openChangedAt] })),
    { sql: 'DELETE FROM special_signups WHERE event_id NOT IN (SELECT id FROM special_classes)', params: [] },
    { sql: 'DELETE FROM special_state WHERE event_id NOT IN (SELECT id FROM special_classes)', params: [] },
  ];
}

// What the page shows after an upload (and before, from the file itself).
export function summary(d) {
  return {
    students: d.students.length,
    phones: d.students.reduce((n, s) => n + s.phones.length, 0),
    classes: d.classes.length,
    occurrences: d.occurrences.length,
    events: (d.events || []).length,
    createdAt: d.createdAt,
    until: d.until,
  };
}

// Password check that takes the same time whether the first or the last character is wrong.
export function samePassword(given, expected) {
  const enc = new TextEncoder();
  const a = enc.encode(String(given || ''));
  const b = enc.encode(String(expected || ''));
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0 && b.length > 0;
}

export async function handleUpload(request, env, ctx) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const refused = await refusePassword(request, env, 'x-upload-password');
  if (refused) {
    if (refused.status === 401) logEvent(env, ctx, { kind: 'upload_password' });
    return refused;
  }
  const text = await request.text();
  const checked = validate(text);
  if (!checked.ok) {
    logEvent(env, ctx, { kind: 'upload_invalid', detail: { error: checked.error, what: checked.detail || '', bytes: text.length } });
    return json(checked, 400);
  }
  const nowIso = new Date().toISOString();
  // The classes that have passed are kept before the upload replaces them (src/rosters.js).
  // It never stops the upload: a failure is only written to the log.
  try {
    await saveRosters(env.DB, israelNow().date, nowIso);
  } catch (e) {
    console.error('rosters error', e && e.stack);
    logEvent(env, ctx, { kind: 'error', detail: errorDetail(e, { where: 'rosters' }) });
  }
  const list = statements(checked.data, nowIso);
  await env.DB.batch(list.map((s) => env.DB.prepare(s.sql).bind(...s.params)));
  // Added by phone and still not in the studio app: the page reminds her to add them there.
  const phoneOnly = (await env.DB.prepare('SELECT phone, added_on FROM line_students ORDER BY added_on, phone').all()).results
    .map((r) => ({ phone: r.phone, since: r.added_on }));
  logEvent(env, ctx, { kind: 'upload', detail: { ...summary(checked.data), phoneOnly: phoneOnly.length } });
  return json({ ok: true, summary: summary(checked.data), phoneOnly, keyReminder: keyReminder(env, israelNow().date) });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}
