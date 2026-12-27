// Data model: the shape of data.json and the starting data for a new installation.
// Bump DATA_VERSION (in validate.js) and add a step to migrate() whenever the shape changes.
// Student: { id, name, phone, phone2, notes, openingBalance, createdAt, periods[], enrollments[] }
//   (see roster.js for periods and enrollments; leftGroups = what leaving changed, for undoing it).
// Class:   { id, day, time, capacity, active, startDate?, endDate? }. endDate = the first date
//   it no longer exists (closed, or replaced by a new group after a permanent change).
// No DOM: loadable from Node for tests.
(function (root) {
  const { DATA_VERSION, KIND, validateData } = typeof module !== 'undefined' && module.exports
    ? require('./validate.js')
    : root.studioValidate;
  const SINCE_ALWAYS = '2000-01-01';

  // day: 0 = Sunday ... 6 = Saturday
  const INITIAL_SCHEDULE = [
    [0, '09:15'], [0, '20:30'],
    [1, '08:50'], [1, '09:35'], [1, '20:30'], [1, '21:15'],
    [2, '08:30'], [2, '20:30'], [2, '21:15'],
    [3, '08:50'], [3, '09:35'], [3, '20:30'],
    [4, '09:15'], [4, '20:30'],
  ];

  function nextDay(iso) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  function newId(prefix) {
    return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function createInitialData() {
    return {
      kind: KIND,
      version: DATA_VERSION,
      createdAt: new Date().toISOString(),
      settings: {
        lang: 'he',
        lastUsbBackup: null,
        // `price` is the current price (for display); `prices` is the history that billing uses.
        trialPrice: 60,
        trialPrices: [{ from: SINCE_ALWAYS, price: 60 }],
        hypoPrice: 350, // hypopressive, both meetings
        hypoPrices: [{ from: SINCE_ALWAYS, price: 350 }],
        plans: [
          // A plan is a package of lessons: 4 or 12, whatever the month.
          // Like prices, `lessons` is the current number and `lessonsHistory` what billing uses.
          { id: 'monthly', nameHe: 'מנוי 4 שיעורים', nameEn: '4 lessons', lessons: 4, lessonsHistory: [{ from: SINCE_ALWAYS, lessons: 4 }], price: 200, prices: [{ from: SINCE_ALWAYS, price: 200 }] },
          { id: 'quarterly', nameHe: 'מנוי 12 שיעורים', nameEn: '12 lessons', lessons: 12, lessonsHistory: [{ from: SINCE_ALWAYS, lessons: 12 }], price: 480, prices: [{ from: SINCE_ALWAYS, price: 480 }] },
        ],
        extraHolidays: [], // extra closed days added in Settings: 'purim', 'chanukah', ...
      },
      classes: INITIAL_SCHEDULE.map(([day, time], i) => ({
        id: 'c' + (i + 1),
        day,
        time,
        capacity: 7,
        active: true,
      })),
      students: [],
      payments: [],
      classChanges: [], // one-off cancel/move of a single class date
      diary: [],        // private lessons, and classes with sign-up (special, hypopressive)
      closedDays: [],   // { id, from, to, note }: extra days with no classes (besides holidays), `to` inclusive
    };
  }

  function migrate(data) {
    // v1 -> v2: price history (a price change applies only from its date), holiday switches.
    if (data.version < 2) {
      const s = data.settings;
      for (const p of s.plans || []) {
        if (!Array.isArray(p.prices)) p.prices = [{ from: SINCE_ALWAYS, price: p.price }];
      }
      if (!Array.isArray(s.trialPrices)) s.trialPrices = [{ from: SINCE_ALWAYS, price: s.trialPrice }];
      data.closedDays = data.closedDays || [];
      data.diary = data.diary || [];
      data.version = 2;
    }
    // v2 -> v3: plan history and dated group places, so a change never rewrites the past.
    // planId/startDate/leaveDate/trialDate/classIds become periods[] and enrollments[].
    if (data.version < 3) {
      const today = new Date().toISOString().slice(0, 10);
      const fallback = (data.createdAt || today).slice(0, 10);
      for (const s of data.students || []) {
        const start = s.startDate || fallback;
        const left = s.leaveDate || '';
        const periods = [];
        if (s.planId !== 'trial' && s.trialDate && s.trialDate < start) {
          periods.push({ planId: 'trial', from: s.trialDate, to: start });
        }
        periods.push({ planId: s.planId || 'monthly', from: start, to: left });
        s.periods = periods;
        s.enrollments = (s.classIds || []).map((classId) => ({ classId, from: start, to: left }));
        delete s.planId; delete s.startDate; delete s.leaveDate; delete s.trialDate; delete s.classIds;
      }
      // A group closed before end dates existed: closed as of now.
      for (const c of data.classes || []) {
        if (c.active === false && !c.endDate) c.endDate = today;
      }
      data.version = 3;
    }
    // v3 -> v4: closed days as ranges (one record per range, not per day), and a plan's length
    // with a history, so a length change applies only from its date.
    if (data.version < 4) {
      const days = (data.closedDays || []).filter((d) => d && d.date).sort((a, b) => a.date.localeCompare(b.date));
      const ranges = [];
      for (const d of days) {
        const last = ranges[ranges.length - 1];
        const note = d.note || '';
        if (last && last.note === note && (last.to === d.date || nextDay(last.to) === d.date)) last.to = d.date;
        else ranges.push({ id: d.id || newId('d'), from: d.date, to: d.date, note });
      }
      data.closedDays = ranges;
      for (const p of (data.settings && data.settings.plans) || []) {
        if (!Array.isArray(p.monthsHistory) && p.months) p.monthsHistory = [{ from: SINCE_ALWAYS, months: p.months }];
      }
      data.version = 4;
    }
    // v4 -> v5: classes with sign-up. A hypopressive appointment was one
    // meeting with a name; now it is a class with places, two meetings and participants. An old
    // one becomes a class with that name as someone from outside, already paid (no price was
    // ever asked for it), registration closed.
    if (data.version < 5) {
      for (const a of data.diary || []) {
        if (a.type !== 'hypopressive' || Array.isArray(a.participants)) continue;
        a.date2 = a.date2 || '';
        a.time2 = a.time2 || '';
        a.capacity = 3;
        a.open = false;
        a.participants = a.name ? [{ id: newId('m'), name: a.name, paid: true, paidOn: a.date }] : [];
        delete a.name;
      }
      const s = data.settings;
      if (!Array.isArray(s.hypoPrices)) {
        s.hypoPrice = 350;
        s.hypoPrices = [{ from: SINCE_ALWAYS, price: 350 }];
      }
      data.version = 5;
    }
    // v5 -> v6: a plan is a number of lessons, not months: a month = 4
    // lessons, 3 months = 12. The default names follow; a name the teacher chose stays.
    if (data.version < 6) {
      const names = { 'מנוי חודשי': 'מנוי 4 שיעורים', 'מנוי ל-3 חודשים': 'מנוי 12 שיעורים', Monthly: '4 lessons', '3 months': '12 lessons' };
      for (const p of (data.settings && data.settings.plans) || []) {
        if (!p.months && Array.isArray(p.lessonsHistory)) continue; // already counted in lessons
        const hist = Array.isArray(p.monthsHistory) && p.monthsHistory.length ? p.monthsHistory : [{ from: SINCE_ALWAYS, months: p.months }];
        p.lessonsHistory = hist.map((h) => ({ from: h.from, lessons: (Number(h.months) || 1) * 4 }));
        p.lessons = (Number(p.months) || 1) * 4;
        delete p.months;
        delete p.monthsHistory;
        if (names[p.nameHe]) p.nameHe = names[p.nameHe];
        if (names[p.nameEn]) p.nameEn = names[p.nameEn];
      }
      data.version = 6;
    }
    data.kind = KIND;
    data.classChanges = data.classChanges || [];
    data.diary = data.diary || [];
    data.closedDays = data.closedDays || [];
    // Fixed holidays can no longer be switched off; extra holidays can be added instead.
    delete data.settings.holidaysOff;
    if (!Array.isArray(data.settings.extraHolidays)) data.settings.extraHolidays = [];
    // Days that are no longer offered (Yom HaZikaron) or became fixed (Tisha B'Av).
    // Yom HaAtzmaut is offered again.
    const offered = ['purim', 'shushanPurim', 'chanukah', 'lagBaomer', 'yomHaatzmaut'];
    data.settings.extraHolidays = data.settings.extraHolidays.filter((k) => offered.includes(k));
    return data;
  }

  // Checks a file the user chose to restore, before anything is replaced or saved.
  // Returns { ok: true, data } (already upgraded to the current version)
  // or { ok: false, reason: 'notOurs' | 'tooNew' | 'invalid', problems? }.
  function checkRestoreFile(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'invalid' };
    if (raw.kind !== undefined && raw.kind !== KIND) return { ok: false, reason: 'notOurs' };
    if (!Number.isInteger(raw.version)) return { ok: false, reason: 'invalid' };
    if (raw.version > DATA_VERSION) return { ok: false, reason: 'tooNew' };
    const before = validateData(raw);
    if (before.length) return { ok: false, reason: 'invalid', problems: before };
    let data;
    try {
      data = migrate(JSON.parse(JSON.stringify(raw)));
    } catch {
      return { ok: false, reason: 'invalid' };
    }
    const after = validateData(data);
    if (after.length) return { ok: false, reason: 'invalid', problems: after };
    return { ok: true, data };
  }

  // Data saved by a newer version of the app: this version must not change it.
  const isTooNew = (data) => Number.isInteger(data && data.version) && data.version > DATA_VERSION;

  // A restore replaces everything, but the USB backup passwords must not go back in time: a
  // password chosen after that backup was made is still needed to open later backups.
  // The password in use on this computer stays the current one; every other password, from either
  // side, is kept in the history (oldest first, once each). Mutates and returns `restored`.
  function keepUsbPasswords(restored, current) {
    const r = restored.settings;
    const c = (current && current.settings) || {};
    const entries = (s) => [
      ...(s.usbPasswordHistory || []),
      ...(s.usbPassword ? [{ password: s.usbPassword, from: s.usbPasswordSetOn || '' }] : []),
    ];
    const all = [...entries(r), ...entries(c)];
    if (!all.length) return restored;
    const now = c.usbPassword
      ? { password: c.usbPassword, from: c.usbPasswordSetOn || '' }
      : { password: r.usbPassword, from: r.usbPasswordSetOn || '' };
    const seen = new Set(now.password ? [now.password] : []);
    const history = [];
    for (const e of all.slice().sort((a, b) => (a.from || '').localeCompare(b.from || ''))) {
      if (!e.password || seen.has(e.password)) continue;
      seen.add(e.password);
      history.push({ password: e.password, from: e.from || '', to: e.to || now.from || '' });
    }
    if (now.password) { r.usbPassword = now.password; r.usbPasswordSetOn = now.from; }
    r.usbPasswordHistory = history;
    return restored;
  }

  const api = { DATA_VERSION, KIND, createInitialData, migrate, newId, checkRestoreFile, isTooNew, keepUsbPasswords };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.model = api;
})(typeof window !== 'undefined' ? window : globalThis);
