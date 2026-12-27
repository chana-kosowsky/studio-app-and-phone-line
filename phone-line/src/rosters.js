// "Who is coming" on the /logs/ page: every class in a month and who the
// line had in it: her regulars (and who of them cancelled), make-ups, places the teacher gave by
// phone, and who is waiting for a tzintuk. Read only: nothing here changes what the line does.
//
// Classes from the last upload on are worked out now, with the same code the teacher's menu uses
// (classesInWindow in ivr/lessons.js). An upload replaces occurrences, groups and students, so
// just before it the classes that have passed are kept in class_rosters (saveRosters), with names.
// A class kept once is not kept again, and a kept list wins over one worked out now: it is what
// the line knew at the time.
import { loadRange, classesInWindow } from './ivr/lessons.js';
import { addDays, israelNow } from './ivr/when.js';
import { refusePassword } from './password-guard.js';
import { KEEP_DAYS } from './log.js';

// The order on the page: her regulars first, then who came in, then who waits.
const ORDER = { regular: 0, cancelled: 0, makeup: 1, teacher: 1, waiting: 2 };

// The classes between two dates, with their people: [{ classId, date, when, time, movedFrom,
// capacity, taken, people: [{ name, phone, status }] }].
export async function liveRosters(db, from, to) {
  const w = await loadRange(db, from, to);
  const [names, phones] = await db.batch([
    db.prepare('SELECT id, name FROM students'),
    db.prepare('SELECT phone, student_id FROM phones ORDER BY phone'),
  ]);
  const nameOf = new Map(names.results.map((s) => [s.id, s.name]));
  const phoneOf = new Map();
  for (const p of phones.results) if (!phoneOf.has(p.student_id)) phoneOf.set(p.student_id, p.phone);
  const byTeacher = new Set(w.bookings.filter((b) => b.by_teacher).map((b) => `${b.student_id}|${b.class_id}|${b.date}`));

  return classesInWindow(w).filter((c) => c.when >= from && c.when <= to).map((c) => {
    const person = (id, status) => ({ name: nameOf.get(id) || '', phone: phoneOf.get(id) || '', status });
    const people = [
      ...[...c.regulars].map((id) => person(id, c.cancelled.has(id) ? 'cancelled' : 'regular')),
      ...[...c.booked].map((id) => person(id, byTeacher.has(`${id}|${c.classId}|${c.date}`) ? 'teacher' : 'makeup')),
      ...[...c.waiting].filter((id) => !c.booked.has(id) && !(c.regulars.has(id) && !c.cancelled.has(id)))
        .map((id) => person(id, 'waiting')),
    ].sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.name || a.phone).localeCompare(b.name || b.phone, 'he'));
    return { classId: c.classId, date: c.date, when: c.when, time: c.time, movedFrom: c.movedFrom, capacity: c.capacity, taken: c.taken, people };
  });
}

// Before an upload: keep the classes that have passed (before today) and are not kept yet.
// Also drops what is older than a year.
export async function saveRosters(db, today, nowIso) {
  const list = (await liveRosters(db, addDays(today, -KEEP_DAYS), addDays(today, -1)));
  const sql = 'INSERT OR IGNORE INTO class_rosters (class_id, date, on_date, time, moved_from, capacity, people, saved_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)';
  const statements = list.map((c) => db.prepare(sql).bind(c.classId, c.date, c.when, c.time, c.movedFrom || '', c.capacity, JSON.stringify(c.people), nowIso));
  statements.push(db.prepare('DELETE FROM class_rosters WHERE on_date < ?1').bind(addDays(today, -KEEP_DAYS)));
  await db.batch(statements);
  return list.length;
}

// One month for the page: kept lists, and the rest worked out now.
export async function monthRosters(db, month) {
  const from = month + '-01';
  const to = addDays(addDays(from, 31).slice(0, 7) + '-01', -1);
  const kept = (await db.prepare('SELECT * FROM class_rosters WHERE on_date >= ?1 AND on_date <= ?2').bind(from, to).all()).results
    .map((r) => {
      let people = [];
      try { people = JSON.parse(r.people); } catch {}
      const taken = people.filter((p) => p.status !== 'cancelled' && p.status !== 'waiting').length;
      return { classId: r.class_id, date: r.date, when: r.on_date, time: r.time, movedFrom: r.moved_from, capacity: r.capacity, taken, people, savedAt: r.saved_at };
    });
  const keys = new Set(kept.map((c) => c.classId + '|' + c.date));
  const live = (await liveRosters(db, from, to)).filter((c) => !keys.has(c.classId + '|' + c.date));
  return [...kept, ...live].sort((a, b) => a.when.localeCompare(b.when) || a.time.localeCompare(b.time));
}

// GET /api/rosters?month=YYYY-MM, header x-logs-password (the upload page's password).
export async function handleRosters(request, env) {
  if (request.method !== 'GET') return json({ ok: false, error: 'method' }, 405);
  const refused = await refusePassword(request, env, 'x-logs-password');
  if (refused) return refused;
  const today = israelNow().date;
  const month = new URL(request.url).searchParams.get('month') || today.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return json({ ok: false, error: 'month' }, 400);
  const classes = await monthRosters(env.DB, month);
  return json({ ok: true, month, today, classes });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
