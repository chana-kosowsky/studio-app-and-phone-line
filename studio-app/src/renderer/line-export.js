// The file for the phone line ("שמירת רשימה לקו"): who may call, her regular groups, and every
// class that takes place in the coming months. Uploaded in the computer room to the phone line,
// where it replaces the students, groups and classes (cancellations, make-ups and waiting lists
// made by phone live only on the line). Format: docs/line-file-format.md. Change both together.
//
// The app works out the dates itself (holidays, closed days, cancelled and moved classes), so the
// line never needs a Hebrew calendar and both sides agree on which classes take place.
// Not included: payments, debts, notes, private lessons, plan prices.
// Included from the diary: classes with sign-up (special, hypopressive), from today on (format 2).
// Pure functions, no DOM: loadable from Node for tests.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const roster = node ? require('./roster.js') : root.roster;
  const schedule = node ? require('./schedule.js') : root.schedule;
  const billing = node ? require('./billing.js') : root.billing;

  const KIND = 'pilates-phone-line-export';
  const FORMAT_VERSION = 2;
  const HORIZON_DAYS = 180;

  // Students who may use the line: on a plan today or starting later (not those who left,
  // and not a trial that ran out).
  function lineStudents(data, today) {
    return (data.students || []).filter((s) => !roster.hasLeft(s, today) && roster.lastPeriod(s));
  }

  function studentEntry(s, today) {
    const now = roster.periodOn(s, today);
    const next = roster.upcomingPeriod(s, today);
    const planId = (now || next).planId;
    return {
      id: s.id,
      name: s.name,
      phones: [s.phone, s.phone2].filter(Boolean),
      // She may use the line from this date (today, or the day she starts) until `to` ('' = no end).
      from: now ? today : next.from,
      to: roster.leaveDate(s) || roster.trialEnd(s) || '',
      trial: planId === 'trial',
      // Her regular groups from today on, with dates (a change of group can be scheduled).
      groups: roster.enrollments(s)
        .filter((e) => !e.to || e.to > today)
        .map((e) => ({ classId: e.classId, from: e.from < today ? today : e.from, to: e.to || '' })),
    };
  }

  // Every class that takes place from `today` for `days` days: [{ classId, date, time, movedFrom? }]
  function occurrences(data, today, days) {
    const out = [];
    // A group that ended still has the dates moved from before its end to after it (upcoming
    // gives only those), so they are not skipped.
    for (const cls of data.classes || []) {
      for (const o of schedule.upcoming(cls, data, today, days)) {
        if (o.status !== 'planned' && o.status !== 'movedHere') continue;
        const item = { classId: cls.id, date: o.date, time: o.time };
        if (o.status === 'movedHere') item.movedFrom = o.change.date;
        out.push(item);
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.classId.localeCompare(b.classId));
  }

  // Days with no classes in the window, so the line can say why:
  // [{ date, reason: 'holiday' | 'closed', key?, note?, fromTime? }]
  // fromTime: closed only from that time (erev Tisha B'Av: evening classes only).
  function closedDays(data, today, days) {
    const out = [];
    for (let i = 0; i < days; i++) {
      const iso = schedule.addDays(today, i);
      const holiday = schedule.holidayOn(iso, data);
      if (holiday) { out.push({ date: iso, reason: 'holiday', key: holiday }); continue; }
      const evening = schedule.holidayOn(iso, data, '23:59');
      if (evening) { out.push({ date: iso, reason: 'holiday', key: evening, fromTime: '16:00' }); continue; }
      const closed = schedule.closedOn(iso, data);
      if (closed) out.push({ date: iso, reason: 'closed', note: closed.note || '' });
    }
    return out;
  }

  // Classes with sign-up whose first meeting is today or later:
  // [{ id, type, date, time, date2, time2, capacity, open, openChangedAt, price, participants: [student id], outsiders }]
  // participants: students on the line; anyone else in it (from outside, or not on the line)
  // only takes a place: outsiders = how many.
  function events(data, today, onLine) {
    return (data.diary || [])
      .filter((a) => (a.type === 'special' || a.type === 'hypopressive') && a.date >= today)
      .map((a) => {
        const list = a.participants || [];
        const ids = [...new Set(list.filter((p) => p.studentId && onLine.has(p.studentId)).map((p) => p.studentId))];
        return {
          id: a.id, type: a.type, date: a.date, time: a.time,
          date2: a.type === 'hypopressive' ? a.date2 || '' : '', time2: a.type === 'hypopressive' && a.date2 ? a.time2 || '' : '',
          capacity: a.capacity, open: a.open !== false, openChangedAt: a.openChangedAt || '',
          price: a.type === 'hypopressive' ? billing.hypoPriceAt(data.settings, a.date) : 0,
          participants: ids,
          outsiders: list.length - ids.length,
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  }

  function buildLineExport(data, today, { now = new Date().toISOString(), days = HORIZON_DAYS } = {}) {
    const students = lineStudents(data, today).map((s) => studentEntry(s, today))
      .sort((a, b) => a.name.localeCompare(b.name, 'he'));
    const occ = occurrences(data, today, days);
    const used = new Set([...students.flatMap((s) => s.groups.map((g) => g.classId)), ...occ.map((o) => o.classId)]);
    const classes = (data.classes || [])
      .filter((c) => schedule.notEnded(c, today) || used.has(c.id))
      .map((c) => {
        // A first group starts on the day the app was first opened (the line
        // needs nothing earlier, and its file stays the same).
        const from = c.startDate || (data.createdAt || '').slice(0, 10) || today;
        return { id: c.id, day: c.day, time: c.time, capacity: c.capacity, from, to: c.endDate || '' };
      });
    return {
      kind: KIND,
      formatVersion: FORMAT_VERSION,
      createdAt: now,
      timeZone: 'Asia/Jerusalem',
      from: today,
      until: schedule.addDays(today, days - 1),
      sessionMinutes: schedule.SESSION_MINUTES,
      students,
      classes,
      occurrences: occ,
      closedDays: closedDays(data, today, days),
      events: events(data, today, new Set(students.map((x) => x.id))),
      hypoPrice: billing.hypoPriceAt(data.settings, today),
    };
  }

  // Short summary for the screen, before saving.
  function summary(data, today) {
    const students = lineStudents(data, today);
    return {
      students: students.length,
      phones: students.reduce((n, s) => n + [s.phone, s.phone2].filter(Boolean).length, 0),
      classes: (data.classes || []).filter((c) => schedule.notEnded(c, today)).length,
    };
  }

  // ---------- has the line heard of every change? ----------
  // A fingerprint of everything the line knows from the file, kept in settings.lineSaved when the
  // list is saved for the line. While the data differs from it, a gentle reminder is shown.
  // Only what the teacher changes counts (not the date moving on): students and their phones,
  // plans and groups, the classes, cancelled and moved dates, closed days, extra holidays, classes
  // with sign-up, and the hypopressive price.
  function fingerprintText(data) {
    const isEvent = (a) => a.type === 'special' || a.type === 'hypopressive';
    return JSON.stringify([
      (data.students || []).map((s) => [s.id, s.name, s.phone, s.phone2, s.periods, s.enrollments]),
      (data.classes || []).map((c) => [c.id, c.day, c.time, c.capacity, c.active, c.startDate, c.endDate]),
      (data.classChanges || []).map((c) => [c.id, c.classId, c.date, c.type, c.newDate, c.newTime]),
      data.closedDays || [],
      (data.settings && data.settings.extraHolidays) || [],
      (data.settings && data.settings.hypoPrices) || [],
      (data.diary || []).filter(isEvent).map((a) => [a.id, a.type, a.date, a.time, a.date2, a.time2, a.capacity, a.open,
        (a.participants || []).map((p) => p.studentId || p.id)]),
    ]);
  }
  function fingerprint(data) {
    let h = 5381;
    const text = fingerprintText(data);
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  // Called when the list is saved for the line (mutates data.settings).
  function markSaved(data) {
    data.settings.lineSaved = {
      fingerprint: fingerprint(data),
      changes: (data.classChanges || []).map((c) => c.id),
      events: (data.diary || []).filter((a) => a.type === 'special' || a.type === 'hypopressive').map((a) => a.id),
    };
  }

  // null when the line knows everything; else { phone: ['cancel' | 'move' | 'special'] }: what
  // was added since that the teacher can also do by phone right away (her menu, keys 3, 4, 0).
  // Nothing to say before there is anything to send (a new installation with no students).
  function pending(data) {
    const saved = data.settings && data.settings.lineSaved;
    if (!saved) return (data.students || []).length ? { phone: [] } : null;
    if (saved.fingerprint === fingerprint(data)) return null;
    const phone = new Set();
    for (const c of data.classChanges || []) {
      if ((saved.changes || []).includes(c.id)) continue;
      if (c.type === 'cancel') phone.add('cancel');
      if (c.type === 'move') phone.add('move');
    }
    for (const a of data.diary || []) {
      if ((a.type === 'special' || a.type === 'hypopressive') && !(saved.events || []).includes(a.id)) phone.add('special');
    }
    return { phone: ['cancel', 'move', 'special'].filter((k) => phone.has(k)) };
  }

  const api = { KIND, FORMAT_VERSION, HORIZON_DAYS, buildLineExport, summary, fingerprint, markSaved, pending };
  if (node) module.exports = api;
  else root.lineExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
