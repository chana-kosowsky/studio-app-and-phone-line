// Checks that a data file really is this app's data, with the shape the screens rely on.
// Shared by the main process (before loading or saving a file) and the screens (before a restore).
// Pure functions, no DOM: loadable from Node as well.
(function (root) {
  // Bump together with a new step in model.migrate() whenever the shape of data.json changes.
  const DATA_VERSION = 6;
  // Marks a file as this app's data, so a different JSON file (for example the future
  // export for the phone line) is never mistaken for a backup. Older files have no kind.
  const KIND = 'pilates-studio-data';

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isStr = (v) => typeof v === 'string';
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  // Returns a list of problems (empty = fine). Tolerates files from older versions:
  // lists that a migration adds (classChanges, diary, closedDays) may be missing.
  function validateData(data) {
    const problems = [];
    if (!isObj(data)) return ['not an object'];
    if (data.kind !== undefined && data.kind !== KIND) problems.push('kind: ' + data.kind);
    if (!Number.isInteger(data.version) || data.version < 1) problems.push('version');

    if (!isObj(data.settings)) problems.push('settings');
    else if (!Array.isArray(data.settings.plans)) problems.push('settings.plans');
    else data.settings.plans.forEach((p, i) => {
      if (!isObj(p) || !isStr(p.id) || !((isNum(p.lessons) && p.lessons > 0) || (isNum(p.months) && p.months > 0))) problems.push(`settings.plans[${i}]`);
    });

    const list = (key, required, check) => {
      const arr = data[key];
      if (arr === undefined && !required) return;
      if (!Array.isArray(arr)) { problems.push(key); return; }
      arr.forEach((item, i) => { if (!isObj(item) || !check(item)) problems.push(`${key}[${i}]`); });
    };
    const dated = (x) => isObj(x) && isStr(x.from) && x.from.length === 10 && (x.to === undefined || isStr(x.to));
    list('students', true, (s) => isStr(s.id) && isStr(s.name) && (data.version < 3 || (
      Array.isArray(s.periods) && s.periods.length > 0 && s.periods.every((p) => dated(p) && isStr(p.planId)) &&
      Array.isArray(s.enrollments) && s.enrollments.every((e) => dated(e) && isStr(e.classId)))));
    list('payments', true, (p) => isStr(p.studentId) && isNum(Number(p.amount)) && isStr(p.date));
    list('classes', true, (c) => isStr(c.id) && Number.isInteger(c.day) && c.day >= 0 && c.day <= 6 && isStr(c.time));
    list('classChanges', false, (c) => isStr(c.classId) && isStr(c.date) && isStr(c.type));
    list('diary', false, (a) => isStr(a.id) && isStr(a.date) && isStr(a.time)
      && (a.participants === undefined || (Array.isArray(a.participants) && a.participants.every((p) => isObj(p) && isStr(p.id)))));
    list('closedDays', false, (d) => (data.version < 4 ? isStr(d.date) : isStr(d.from) && isStr(d.to) && d.from <= d.to));
    return problems;
  }

  const api = { DATA_VERSION, KIND, validateData };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.studioValidate = api;
})(typeof window !== 'undefined' ? window : globalThis);
