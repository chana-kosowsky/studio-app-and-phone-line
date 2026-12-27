// Class schedule: holidays and counting the classes that took place. Pure functions, no DOM.
//
// Rules:
// - No attendance. Every scheduled class counts, except holidays, days the teacher closed,
//   and classes she cancelled in the app.
// - A class moved to another date still took place; it counts once, on its new date.
// - Holidays are computed offline from the Hebrew calendar:
//   - Fixed holidays are ALWAYS closed (no switch): Rosh Hashana, Yom Kippur, Sukkot, Pesach,
//     Shavuot (including the whole day before and chol hamoed), and Tisha B'Av.
//   - Extra days the teacher can add in Settings (data.settings.extraHolidays):
//     Purim, Shushan Purim, Chanukah, Lag BaOmer.
(function (root) {
  // Fixed closed days. Hebrew month names as Intl's "en-u-ca-hebrew" spells them.
  // key = what the day is called on screen (i18n "holiday.<key>"), group = the holiday it belongs to.
  const range = (month, from, to, key, group) =>
    Array.from({ length: to - from + 1 }, (_, i) => ({ month, day: from + i, key, group }));
  const HOLIDAYS = [
    { month: 'Elul', day: 29, key: 'roshHashanaEve', group: 'roshHashana' },
    ...range('Tishri', 1, 2, 'roshHashana', 'roshHashana'),
    { month: 'Tishri', day: 9, key: 'yomKippurEve', group: 'yomKippur' },
    { month: 'Tishri', day: 10, key: 'yomKippur', group: 'yomKippur' },
    { month: 'Tishri', day: 14, key: 'sukkotEve', group: 'sukkot' },
    { month: 'Tishri', day: 15, key: 'sukkot', group: 'sukkot' },
    ...range('Tishri', 16, 21, 'cholHamoedSukkot', 'sukkot'),
    { month: 'Tishri', day: 22, key: 'simchatTorah', group: 'sukkot' },
    { month: 'Nisan', day: 14, key: 'pesachEve', group: 'pesach' },
    { month: 'Nisan', day: 15, key: 'pesach', group: 'pesach' },
    ...range('Nisan', 16, 20, 'cholHamoedPesach', 'pesach'),
    { month: 'Nisan', day: 21, key: 'pesach7', group: 'pesach' },
    { month: 'Sivan', day: 5, key: 'shavuotEve', group: 'shavuot' },
    { month: 'Sivan', day: 6, key: 'shavuot', group: 'shavuot' },
  ];
  const HOLIDAY_GROUPS = ['roshHashana', 'yomKippur', 'sukkot', 'pesach', 'shavuot', 'tishaBeav'];
  const EXTRA_HOLIDAYS = ['purim', 'shushanPurim', 'chanukah', 'lagBaomer', 'yomHaatzmaut'];

  const hebrewFmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'UTC' });

  // The Hebrew date never changes for a given day, and Intl is slow: remember each answer.
  const hebrewCache = new Map();
  function hebrew(iso) {
    let h = hebrewCache.get(iso);
    if (!h) {
      const parts = hebrewFmt.formatToParts(toDate(iso));
      h = { day: Number(parts.find((p) => p.type === 'day').value), month: parts.find((p) => p.type === 'month').value };
      hebrewCache.set(iso, h);
    }
    return h;
  }

  // Tisha B'Av (always closed): 9 Av, or 10 Av when 9 Av is Shabbat.
  function isTishaBeav(iso, { day, month }) {
    if (month !== 'Av') return false;
    if (day === 9) return weekday(iso) !== 6;
    return day === 10 && weekday(addDays(iso, -1)) === 6;
  }

  // Yom HaAtzmaut: 5 Iyar, moved so it never touches Shabbat: on a Friday or Shabbat it moves back
  // to Thursday (4 or 3 Iyar), on a Monday forward to Tuesday (6 Iyar).
  function isYomHaatzmaut(iso, day, month) {
    if (month !== 'Iyar' || day < 3 || day > 6) return false;
    const fifth = addDays(iso, 5 - day);
    const shift = { 5: -1, 6: -2, 1: 1 }[weekday(fifth)] || 0;
    return iso === addDays(fifth, shift);
  }

  // Which extra holiday falls on a date (or null), whether or not the teacher added it.
  function extraHolidayOn(iso) {
    const { day, month } = hebrew(iso);
    const adar = month === 'Adar' || month === 'Adar II'; // Purim is in Adar II in a leap year
    if (adar && day === 14) return 'purim';
    if (adar && day === 15) return 'shushanPurim';
    for (let k = 0; k < 8; k++) {
      const h = hebrew(addDays(iso, -k));
      if (h.month === 'Kislev' && h.day === 25) return 'chanukah';
    }
    if (month === 'Iyar' && day === 18) return 'lagBaomer';
    if (isYomHaatzmaut(iso, day, month)) return 'yomHaatzmaut';
    return null;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function toDate(iso) {
    return new Date(iso + 'T12:00:00Z');
  }

  function weekday(iso) {
    return toDate(iso).getUTCDay(); // 0 = Sunday
  }

  // Evening classes on erev Tisha B'Av are cancelled (the fast starts at sunset); morning ones take place.
  const EVENING_FROM = '16:00';

  // Returns the holiday key ('pesach', 'cholHamoedPesach', 'purim', ...) or null.
  // Fixed holidays always; extra ones only if added in Settings (data.settings.extraHolidays).
  // time (optional, 'HH:MM'): also catches closings that apply only to part of the day.
  function holidayOn(iso, data, time) {
    if (time && time >= EVENING_FROM && isTishaBeav(addDays(iso, 1), hebrew(addDays(iso, 1)))) return 'tishaBeavEve';
    const heb = hebrew(iso);
    const h = HOLIDAYS.find((x) => x.month === heb.month && x.day === heb.day);
    if (h) return h.key;
    if (isTishaBeav(iso, heb)) return 'tishaBeav';
    const extras = (data && data.settings && data.settings.extraHolidays) || [];
    if (!extras.length) return null;
    const extra = extraHolidayOn(iso);
    return extra && extras.includes(extra) ? extra : null;
  }

  // The next date (from `from`, within a year and a half) of an extra holiday, for Settings.
  function nextExtraDate(key, from) {
    for (let i = 0; i < 550; i++) {
      const iso = addDays(from, i);
      if (extraHolidayOn(iso) === key) return iso;
    }
    return null;
  }

  function daysOfMonth(ym) {
    const [y, m] = ym.split('-').map(Number);
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const out = [];
    for (let d = 1; d <= count; d++) out.push(`${ym}-${pad(d)}`);
    return out;
  }

  // The closed-days range (Settings) that covers a date, or null. { id, from, to, note }, `to` inclusive.
  function closedOn(iso, data) {
    return (data.closedDays || []).find((c) => c.from <= iso && iso <= c.to) || null;
  }

  // A real calendar date written as YYYY-MM-DD, in the years the date fields allow (2000-2099).
  function isDate(iso) {
    if (typeof iso !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(iso)) return false;
    return toDate(iso).toISOString().slice(0, 10) === iso;
  }

  // Why a regular class does not take place on a date: 'holiday' | 'closed' | 'cancelled' | 'moved' | null
  function skipReason(cls, iso, data) {
    if (holidayOn(iso, data, cls.time)) return 'holiday';
    if (closedOn(iso, data)) return 'closed';
    const change = (data.classChanges || []).find((c) => c.classId === cls.id && c.date === iso);
    if (change) return change.type === 'cancel' ? 'cancelled' : 'moved';
    return null;
  }

  // First and last date a class exists.
  // A group without startDate (one of the first groups) has always existed: its lessons from before
  // the app was first opened count too (a student entered with a start date weeks back
  // was not charged for those weeks). A group opened in the app, or after a permanent change of
  // day or time, starts on its startDate.
  function classRange(cls, data) {
    const from = cls.startDate || '0000-01-01';
    const to = cls.endDate || '9999-99-99';
    return { from, to };
  }

  // Groups that still exist on a date or start later (not closed or replaced by then), for lists
  // of groups to choose from. A group replaced from a future date shows until that date.
  function notEnded(cls, date) {
    return !cls.endDate || cls.endDate > date;
  }

  // All occurrences of a class in a month: [{ date, status }]
  // status: 'held' | 'planned' (still to come) | 'holiday' | 'closed' | 'cancelled' | 'movedAway' | 'movedHere'
  function monthOccurrences(cls, ym, data, today) {
    const { from, to } = classRange(cls, data);
    const out = [];
    for (const iso of daysOfMonth(ym)) {
      if (iso < from || iso >= to || weekday(iso) !== cls.day) continue;
      const reason = skipReason(cls, iso, data);
      if (reason === 'moved') out.push({ date: iso, status: 'movedAway' });
      else if (reason) out.push({ date: iso, status: reason });
      else out.push({ date: iso, status: iso <= today ? 'held' : 'planned' });
    }
    // Classes moved INTO this month count here, on their new date.
    for (const c of data.classChanges || []) {
      if (c.classId === cls.id && c.type === 'move' && c.newDate && c.newDate.startsWith(ym)) {
        out.push({ date: c.newDate, status: c.newDate <= today ? 'held' : 'planned', movedFrom: c.date });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  // { held, planned } for one class in a month
  function monthCount(cls, ym, data, today) {
    const occ = monthOccurrences(cls, ym, data, today);
    return {
      held: occ.filter((o) => o.status === 'held').length,
      planned: occ.filter((o) => o.status === 'planned').length,
    };
  }

  // Holidays that fall in a month on a day with at least one class: [{ date, key }]
  // A closing that applies only to part of the day (erev Tisha B'Av evening) shows when a class
  // that day falls in it.
  function holidaysInMonth(ym, classes, data) {
    return daysOfMonth(ym)
      .map((iso) => {
        const times = classes.filter((c) => c.day === weekday(iso)).map((c) => c.time);
        if (!times.length) return { date: iso, key: null };
        let key = holidayOn(iso, data);
        for (const t of times) key = key || holidayOn(iso, data, t);
        return { date: iso, key };
      })
      .filter((h) => h.key);
  }

  function addDays(iso, n) {
    const d = toDate(iso);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  // The class's dates from today for the next `days` days, for cancelling/moving one date:
  // [{ date, time, status, change }]
  // status: 'planned' | 'holiday' | 'closed' | 'cancelled' | 'movedAway' | 'movedHere'
  function upcoming(cls, data, today, days = 14) {
    const { from, to } = classRange(cls, data);
    const last = addDays(today, days - 1);
    const out = [];
    for (let i = 0; i < days; i++) {
      const iso = addDays(today, i);
      if (iso < from || iso >= to || weekday(iso) !== cls.day) continue;
      const change = (data.classChanges || []).find((c) => c.classId === cls.id && c.date === iso) || null;
      const reason = skipReason(cls, iso, data);
      const status = reason === 'moved' ? 'movedAway' : reason || 'planned';
      out.push({ date: iso, time: cls.time, status, change });
    }
    for (const c of data.classChanges || []) {
      if (c.classId === cls.id && c.type === 'move' && c.newDate >= today && c.newDate <= last) {
        out.push({ date: c.newDate, time: c.newTime || cls.time, status: 'movedHere', change: c });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  }

  // A group ends on `from` (closed, or replaced after a permanent change of day or time): its
  // cancels and moves of dates from `from` on belong to dates it no longer has. They go to the
  // group that replaces it (nextId) when that group meets on the same weekday, and are dropped
  // otherwise. A date before `from` moved to after it stays: it still takes place.
  function carryChanges(data, classId, from, nextId) {
    data.classChanges = (data.classChanges || []).filter((c) => {
      if (c.classId !== classId || c.date < from) return true;
      if (!nextId) return false;
      c.classId = nextId;
      return true;
    });
  }

  // Classes taking place at the same date and time (to warn before moving a class there).
  // except = { classId, date }: the occurrence being moved (the class on `date`) is not a clash
  // with itself, but the same group meeting there on another occurrence is.
  function clashes(data, iso, time, except) {
    const ex = except || {};
    return (data.classes || []).filter((c) => upcoming(c, data, iso, 1).some((o) =>
      o.date === iso && o.time === time && (o.status === 'planned' || o.status === 'movedHere')
      && !(c.id === ex.classId && o.date === ex.date)));
  }

  // Reasons to think twice before moving a class to a date and time:
  // [{ kind: 'shabbat' } | { kind: 'holiday', key } | { kind: 'closed', note } | { kind: 'clash' }]
  // except = { classId, date }: the occurrence being moved (see clashes).
  function moveWarnings(data, iso, time, except) {
    const out = [];
    if (weekday(iso) === 6) out.push({ kind: 'shabbat' });
    const holiday = holidayOn(iso, data, time);
    if (holiday) out.push({ kind: 'holiday', key: holiday });
    const closed = closedOn(iso, data);
    if (closed) out.push({ kind: 'closed', note: closed.note || '' });
    if (clashes(data, iso, time, except).length) out.push({ kind: 'clash' });
    return out;
  }

  // Everything on one date, by time: group classes (with their status) and diary appointments.
  // [{ kind: 'class', cls, date, time, status, change } | { kind: 'appt', appt, date, time, meeting? }]
  // A hypopressive class shows on both its dates: meeting 1 (date, time) and 2 (date2, time2).
  function dayItems(data, iso) {
    const items = [];
    for (const cls of data.classes || []) {
      for (const o of upcoming(cls, data, iso, 1)) {
        if (o.date === iso) items.push({ kind: 'class', cls, ...o });
      }
    }
    for (const a of data.diary || []) {
      const two = a.type === 'hypopressive';
      if (a.date === iso) items.push({ kind: 'appt', appt: a, date: a.date, time: a.time, status: 'planned', ...(two ? { meeting: 1 } : {}) });
      if (two && a.date2 === iso && a.time2) items.push({ kind: 'appt', appt: a, date: a.date2, time: a.time2, status: 'planned', meeting: 2 });
    }
    return items.sort((a, b) => a.time.localeCompare(b.time));
  }

  // How long things last, for the overlap warning: a group class and a
  // special class 45 minutes (also sent to the phone line), a private lesson an hour, hypopressive
  // an hour the first meeting and half an hour the second.
  const SESSION_MINUTES = 45;
  const APPT_MINUTES = { private: 60, special: 45, hypopressive: 60 };
  const HYPO_SECOND_MINUTES = 30;
  const apptMinutes = (type, meeting) => (type === 'hypopressive' && meeting === 2 ? HYPO_SECOND_MINUTES : APPT_MINUTES[type] || 60);
  const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

  // Items on that date that overlap an appointment of `type` starting at `time`
  // (cancelled / moved-away classes ignored). Without a type: a group-class length.
  // meeting (optional): 2 = the second hypopressive meeting.
  function overlaps(data, iso, time, exceptApptId, type, meeting) {
    const start = toMin(time);
    const length = type ? apptMinutes(type, meeting) : SESSION_MINUTES;
    return dayItems(data, iso).filter((it) => {
      if (it.kind === 'appt' && it.appt.id === exceptApptId) return false;
      if (it.kind === 'class' && !(it.status === 'planned' || it.status === 'movedHere')) return false;
      const s = toMin(it.time);
      const itLength = it.kind === 'appt' ? apptMinutes(it.appt.type, it.meeting) : SESSION_MINUTES;
      return s < start + length && start < s + itLength;
    });
  }

  // Sunday of the week containing iso
  function weekStart(iso) {
    return addDays(iso, -weekday(iso));
  }

  const api = { carryChanges, closedOn, isDate, moveWarnings, notEnded, classRange, dayItems, weekStart, overlaps, SESSION_MINUTES, APPT_MINUTES, HOLIDAYS, HOLIDAY_GROUPS, EXTRA_HOLIDAYS, extraHolidayOn, nextExtraDate, holidayOn, weekday, daysOfMonth, monthOccurrences, monthCount, holidaysInMonth, skipReason, upcoming, clashes, addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.schedule = api;
})(typeof window !== 'undefined' ? window : globalThis);
