// The classes as the line sees them, and the actions taken on them by phone.
//
// A class on a date is identified by (class_id, date) as in `occurrences` (the studio's list).
// Cancellations, bookings and the waitlist use that same key. The teacher's changes by phone
// (admin_changes) are applied on top: a cancelled date disappears, a moved one keeps
// its key but takes its new date and time.
//
// Who is in a class (docs/line-file-format.md): every student whose group in that class covers
// the date (for a moved class: the date it was moved from) and who is on the line that day,
// minus those who cancelled by phone, plus those who booked a make-up by phone.
import { addDays, minutesUntil, weekday } from './when.js';

// How far ahead the line reads classes (make-ups in the next two weeks).
export const WINDOW_DAYS = 14;
// A class can be cancelled until this many minutes after it started.
export const CANCEL_AFTER_START = 10;

const covers = (row, date) => row.from_date <= date && (!row.to_date || date < row.to_date);

// Everything needed for the next WINDOW_DAYS days, in one round trip.
export function loadWindow(db, today) {
  return loadRange(db, today, addDays(today, WINDOW_DAYS - 1));
}

// The same for any dates (the /logs/ page's "who is coming", src/rosters.js). `today` is `from`.
export async function loadRange(db, from, to) {
  const today = from;
  const end = to;
  const [occ, changes, classes, groups, students, cancels, bookings, waits, closed] = await db.batch([
    db.prepare('SELECT class_id, date, time, moved_from FROM occurrences WHERE date >= ?1 AND date <= ?2').bind(today, end),
    db.prepare('SELECT class_id, date, status, new_date, new_time FROM admin_changes WHERE date >= ?1 OR new_date >= ?1').bind(addDays(today, -1)),
    db.prepare('SELECT id, day, time, capacity, from_date, to_date FROM classes'),
    db.prepare('SELECT student_id, class_id, from_date, to_date FROM groups'),
    db.prepare('SELECT id, from_date, to_date FROM students'),
    db.prepare('SELECT student_id, class_id, date FROM cancellations WHERE date >= ?1').bind(addDays(today, -1)),
    db.prepare('SELECT student_id, class_id, date, by_teacher FROM bookings WHERE date >= ?1').bind(addDays(today, -1)),
    db.prepare('SELECT student_id, class_id, date FROM waitlist WHERE date >= ?1').bind(addDays(today, -1)),
    db.prepare('SELECT date, reason, from_time FROM closed_days WHERE date >= ?1 AND date <= ?2').bind(today, end),
  ]);
  return {
    today, end,
    occurrences: occ.results, changes: changes.results, classes: classes.results, groups: groups.results,
    students: students.results, cancels: cancels.results, bookings: bookings.results, waits: waits.results,
    closed: closed.results,
  };
}

const key = (classId, date) => classId + '|' + date;

// The classes that take place in the window, with who is in them:
// [{ classId, date (key), when (actual date), time, movedFrom, capacity, regulars:Set, cancelled:Set,
//    booked:Set, taken, free }]
export function classesInWindow(w) {
  const classById = new Map(w.classes.map((c) => [c.id, c]));
  const studentById = new Map(w.students.map((s) => [s.id, s]));
  const changeByKey = new Map(w.changes.map((c) => [key(c.class_id, c.date), c]));
  const setOf = (rows) => {
    const m = new Map();
    for (const r of rows) {
      const k = key(r.class_id, r.date);
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(r.student_id);
    }
    return m;
  };
  const cancels = setOf(w.cancels);
  const bookings = setOf(w.bookings);
  const waits = setOf(w.waits);

  const out = [];
  for (const o of w.occurrences) {
    const cls = classById.get(o.class_id);
    if (!cls) continue;
    const change = changeByKey.get(key(o.class_id, o.date));
    if (change && change.status === 'cancelled') continue;
    const moved = change && change.status === 'moved';
    const groupDate = o.moved_from || o.date;
    const regulars = new Set(w.groups
      .filter((g) => g.class_id === o.class_id && covers(g, groupDate))
      .filter((g) => { const s = studentById.get(g.student_id); return s && covers(s, groupDate); })
      .map((g) => g.student_id));
    const k = key(o.class_id, o.date);
    const cancelled = new Set([...(cancels.get(k) || [])].filter((id) => regulars.has(id)));
    const booked = new Set([...(bookings.get(k) || [])].filter((id) => !regulars.has(id)));
    const taken = regulars.size - cancelled.size + booked.size;
    out.push({
      classId: o.class_id, date: o.date, groupDate,
      when: moved ? change.new_date : o.date, time: moved ? change.new_time : o.time,
      movedFrom: moved ? o.date : o.moved_from || '',
      capacity: cls.capacity, regulars, cancelled, booked, waiting: waits.get(k) || new Set(),
      taken, free: Math.max(0, cls.capacity - taken),
    });
  }
  return out.sort((a, b) => a.when.localeCompare(b.when) || a.time.localeCompare(b.time));
}

export const isHers = (c, studentId) => (c.regulars.has(studentId) && !c.cancelled.has(studentId)) || c.booked.has(studentId);

// Her classes she can still cancel (until CANCEL_AFTER_START minutes after the start).
export function herClasses(list, studentId, now) {
  return list.filter((c) => isHers(c, studentId) && minutesUntil(now, c.when, c.time) >= -CANCEL_AFTER_START);
}

// Classes she could join as a make-up, not started yet: { open, full }.
// Her own class that she cancelled counts too (she can take her place back).
export function makeupChoices(list, studentId, now) {
  const later = list.filter((c) => !isHers(c, studentId) && minutesUntil(now, c.when, c.time) > 0);
  return { open: later.filter((c) => c.free > 0), full: later.filter((c) => c.free === 0) };
}

// What changed in her classes, for the start of the call: her regular dates in the window that
// do not take place (cancelled by the teacher, a holiday, a closed day), classes of hers that
// were moved, and make-ups she booked that no longer take place. Only dates still to come.
// [{ kind: 'cancelled' | 'moved', date, time, newDate?, newTime? }]
export function noticesFor(w, list, studentId, now) {
  const out = [];
  const classById = new Map(w.classes.map((c) => [c.id, c]));
  const keys = new Set(w.occurrences.map((o) => key(o.class_id, o.date)));
  const movedFrom = new Set(w.occurrences.filter((o) => o.moved_from).map((o) => key(o.class_id, o.moved_from)));
  const me = w.students.find((s) => s.id === studentId);
  const upcoming = (date, time) => minutesUntil(now, date, time) > 0;

  // Regular dates that are not in the list at all.
  for (const g of w.groups.filter((x) => x.student_id === studentId)) {
    const cls = classById.get(g.class_id);
    if (!cls) continue;
    for (let d = w.today; d <= w.end; d = addDays(d, 1)) {
      if (weekday(d) !== cls.day || !covers(g, d) || !covers(cls, d) || (me && !covers(me, d))) continue;
      if (keys.has(key(cls.id, d)) || movedFrom.has(key(cls.id, d)) || !upcoming(d, cls.time)) continue;
      out.push({ kind: 'cancelled', date: d, time: cls.time });
    }
  }
  // Cancelled by the teacher by phone.
  for (const ch of w.changes.filter((c) => c.status === 'cancelled')) {
    const o = w.occurrences.find((x) => x.class_id === ch.class_id && x.date === ch.date);
    if (!o || !upcoming(o.date, o.time)) continue;
    const hers = w.groups.some((g) => g.student_id === studentId && g.class_id === o.class_id && covers(g, o.moved_from || o.date))
      || w.bookings.some((b) => b.student_id === studentId && b.class_id === o.class_id && b.date === o.date);
    if (hers) out.push({ kind: 'cancelled', date: o.date, time: o.time });
  }
  // Moved: by the studio (moved_from) or by the teacher by phone.
  for (const c of list) {
    if (!c.movedFrom || !isHers(c, studentId) || !upcoming(c.when, c.time)) continue;
    const original = classById.get(c.classId);
    out.push({ kind: 'moved', date: c.movedFrom, time: original ? original.time : c.time, newDate: c.when, newTime: c.time });
  }
  // A make-up she booked whose class is no longer in the list.
  const listed = new Set(list.map((c) => key(c.classId, c.date)));
  for (const b of w.bookings.filter((x) => x.student_id === studentId)) {
    const cls = classById.get(b.class_id);
    if (!cls || listed.has(key(b.class_id, b.date)) || b.date < w.today || !upcoming(b.date, cls.time)) continue;
    if (!out.some((n) => n.kind === 'cancelled' && n.date === b.date && n.time === cls.time)) out.push({ kind: 'cancelled', date: b.date, time: cls.time });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

// ---------- make-up eligibility ----------
// One cancellation of hers = one make-up, on a class up to a month
// after the class she cancelled (cancelled 10/3 -> a make-up until 10/4). A make-up she cancels
// gives the right back (its booking row is gone). The teacher cancelling a class gives nothing
// (it is not in `cancellations`), and a place the teacher gave her by phone uses nothing
// (bookings.by_teacher). A class still to come that no longer takes place counts neither as a
// cancellation of hers nor as a make-up. Looking back 2 months is enough: older rights expired.
export const MAKEUP_MONTHS = 1;
const LOOK_BACK_DAYS = 62;

// '2026-03-10' -> '2026-04-10'; the 31st into a shorter month -> its last day.
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = (total % 12 + 12) % 12 + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

// Until when each of her cancellations can be used: ['2026-12-10', ...]. `list` = the classes
// in the window, to leave out what no longer takes place.
export async function makeupRights(db, studentId, list, today) {
  const since = addDays(today, -LOOK_BACK_DAYS);
  const [cancels, bookings] = await db.batch([
    db.prepare('SELECT class_id, date FROM cancellations WHERE student_id = ?1 AND date >= ?2').bind(studentId, since),
    db.prepare('SELECT class_id, date FROM bookings WHERE student_id = ?1 AND date >= ?2 AND by_teacher = 0').bind(studentId, since),
  ]);
  const listed = new Set(list.map((c) => key(c.classId, c.date)));
  const real = (r) => r.date < today || listed.has(key(r.class_id, r.date));
  const booked = bookings.results.filter(real);
  const cancelled = cancels.results.filter(real);
  return {
    deadlines: cancelled.map((r) => addMonths(r.date, MAKEUP_MONTHS)),
    cancelled,
    used: booked.map((r) => r.date),
    booked,
  };
}

// The deadlines left after her make-ups took theirs: each make-up (oldest first) takes the right
// that runs out soonest and still covers it. A make-up no right covers takes nothing.
export function freeRights({ deadlines, used }) {
  return match(deadlines, used).left;
}

// For the log: the right a make-up on `date` takes, as the cancellation it came from:
// { classId, date, until } or null. The same choice as match(): the free right that runs out
// soonest and still covers the date.
export function rightUsed(rights, date) {
  const until = freeRights(rights).find((d) => d >= date);
  if (!until) return null;
  const c = rights.cancelled.find((r) => addMonths(r.date, MAKEUP_MONTHS) === until);
  return c ? { classId: c.class_id, date: c.date, until } : { until };
}

// The make-ups no right covers (normally none).
const uncovered = (deadlines, used) => match(deadlines, used).out.length;

function match(deadlines, used) {
  const left = deadlines.slice().sort();
  const out = [];
  for (const date of used.slice().sort()) {
    const i = left.findIndex((d) => d >= date);
    if (i >= 0) left.splice(i, 1); else out.push(date);
  }
  return { left, out };
}

const withoutOne = (arr, x) => { const i = arr.indexOf(x); return i < 0 ? arr : [...arr.slice(0, i), ...arr.slice(i + 1)]; };

// Taking back her own place that she cancelled takes away the right that cancellation gave
// (the line refuses, she cancels the make-up
// first). null = she may. { makeup } = a make-up of hers still to come stands on it: she cancels
// it first. { past: true } = she already had the make-up, so she cannot come back.
export async function takeBackBlocked(db, studentId, c, list, now) {
  const rights = await makeupRights(db, studentId, list, now.date);
  const before = uncovered(rights.deadlines, rights.used);
  const deadlines = withoutOne(rights.deadlines, addMonths(c.date, MAKEUP_MONTHS));
  if (uncovered(deadlines, rights.used) <= before) return null;
  const upcoming = rights.booked
    .map((b) => list.find((x) => x.classId === b.class_id && x.date === b.date))
    .filter((x) => x && minutesUntil(now, x.when, x.time) >= -CANCEL_AFTER_START)
    .sort((a, b) => b.when.localeCompare(a.when) || b.time.localeCompare(a.time));
  for (const m of upcoming) {
    if (uncovered(deadlines, withoutOne(rights.used, m.date)) <= before) return { makeup: m };
  }
  return { past: true };
}

// May she book a make-up on this date?
export const canMakeUp = (free, date) => free.some((d) => d >= date);

// ---------- actions ----------
// The SQL for "how many places are taken" in one class on one date, for the conditional writes:
// ?2 = class id, ?3 = the date (key), ?5 = the date that decides who is a regular (moved_from or date).
const TAKEN_SQL = `(
  (SELECT COUNT(DISTINCT g.student_id) FROM groups g JOIN students s ON s.id = g.student_id
     WHERE g.class_id = ?2 AND g.from_date <= ?5 AND (g.to_date = '' OR ?5 < g.to_date)
       AND s.from_date <= ?5 AND (s.to_date = '' OR ?5 < s.to_date)
       AND NOT EXISTS (SELECT 1 FROM cancellations x WHERE x.student_id = g.student_id AND x.class_id = ?2 AND x.date = ?3))
  + (SELECT COUNT(*) FROM bookings b WHERE b.class_id = ?2 AND b.date = ?3)
)`;

// Take a place: a make-up booking, or her own regular place back if she had cancelled it.
// The free-place check and the write are ONE statement. Returns true if taken.
export async function takePlace(db, studentId, c, nowIso) {
  if (c.regulars.has(studentId)) {
    const r = await db.prepare(`DELETE FROM cancellations WHERE student_id = ?1 AND class_id = ?2 AND date = ?3
      AND (SELECT capacity FROM classes WHERE id = ?2) > ${TAKEN_SQL}`)
      .bind(studentId, c.classId, c.date, nowIso, c.groupDate).run();
    return r.meta.changes === 1;
  }
  const r = await db.prepare(`INSERT INTO bookings (student_id, class_id, date, created_at)
    SELECT ?1, ?2, ?3, ?4
    WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE student_id = ?1 AND class_id = ?2 AND date = ?3)
      AND (SELECT capacity FROM classes WHERE id = ?2) > ${TAKEN_SQL}`)
    .bind(studentId, c.classId, c.date, nowIso, c.groupDate).run();
  if (r.meta.changes === 1) await db.prepare('DELETE FROM waitlist WHERE student_id = ?1 AND class_id = ?2 AND date = ?3').bind(studentId, c.classId, c.date).run();
  return r.meta.changes === 1;
}

// Give up her place: a regular one is marked cancelled, a make-up booking is removed.
export async function cancelPlace(db, studentId, c, nowIso) {
  if (c.regulars.has(studentId)) {
    await db.prepare('INSERT OR IGNORE INTO cancellations (student_id, class_id, date, created_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(studentId, c.classId, c.date, nowIso).run();
  } else {
    await db.prepare('DELETE FROM bookings WHERE student_id = ?1 AND class_id = ?2 AND date = ?3').bind(studentId, c.classId, c.date).run();
  }
}

export async function joinWaitlist(db, studentId, c, nowIso) {
  await db.prepare('INSERT OR IGNORE INTO waitlist (student_id, class_id, date, created_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(studentId, c.classId, c.date, nowIso).run();
}

// Caller ID -> the student, if she may use the line today. null when unknown or no longer on it.
export async function findCaller(db, phone, today) {
  if (!phone) return null;
  const s = await db.prepare(`SELECT s.id, s.name, s.from_date, s.to_date, s.trial FROM phones p
    JOIN students s ON s.id = p.student_id WHERE p.phone = ?1`).bind(phone).first();
  if (!s || (s.to_date && today >= s.to_date)) return null;
  return s;
}

// Dates the teacher cancelled by phone that have not passed, so she can bring them back:
// [{ classId, date, when, time, adminCancelled: true }]
export function adminCancelled(w, now) {
  const cancelled = new Set(w.changes.filter((c) => c.status === 'cancelled').map((c) => key(c.class_id, c.date)));
  return w.occurrences
    .filter((o) => cancelled.has(key(o.class_id, o.date)) && minutesUntil(now, o.date, o.time) > 0)
    .map((o) => ({ classId: o.class_id, date: o.date, when: o.date, time: o.time, adminCancelled: true }));
}

// A new student the teacher added by phone, before she is in the studio app (schema 0006).
export const LINE_PREFIX = 'line-';
export const lineStudentId = (phone) => LINE_PREFIX + phone;

// She is known on the line at once, in the class from `classFrom` on. All or nothing.
export async function addLineStudent(db, phone, classId, classFrom, today, nowIso) {
  const id = lineStudentId(phone);
  await db.batch([
    db.prepare('INSERT INTO line_students (phone, class_id, class_from, added_on, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(phone, classId, classFrom, today, nowIso),
    db.prepare("INSERT INTO students (id, name, from_date, to_date, trial) VALUES (?1, '', ?2, '', 0)").bind(id, today),
    db.prepare('INSERT INTO phones (phone, student_id) VALUES (?1, ?2)').bind(phone, id),
    db.prepare("INSERT INTO groups (student_id, class_id, from_date, to_date) VALUES (?1, ?2, ?3, '')").bind(id, classId, classFrom),
  ]);
  return id;
}
