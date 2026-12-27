// The phone line's Yemot API key (studio-line-worker, for tzintukim) expires once a year.
// A month before, the app reminds the teacher to ask whoever maintains the
// system to renew it; after the renewal, the new expiry date is typed in (from the reminder, or
// in Settings) and the reminder moves to a month before that.
// The app is offline, so it cannot ask Yemot: the first date is written here, the next ones are
// kept in settings.lineKeyExpires. The line keeps its own copy (secret YEMOT_TOKEN_EXPIRES).
// Pure functions, no DOM: loadable from Node for tests.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;

  const FIRST_EXPIRES = '2027-11-23'; // the key created 2026-11-23
  const MAX_MONTHS = 13;              // a key lasts a year at most; later = a typo in the year

  function isDate(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + 'T12:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }

  // The same day n months later (or earlier); the 31st becomes the month's last day.
  function addMonths(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(d, last));
    return first.toISOString().slice(0, 10);
  }

  function expires(data) {
    const v = data && data.settings && data.settings.lineKeyExpires;
    return isDate(v) ? v : FIRST_EXPIRES;
  }

  function remindFrom(data) {
    return addMonths(expires(data), -1);
  }

  // null (no reminder), 'soon' (the month before) or 'expired'.
  function reminder(data, today) {
    if (today >= expires(data)) return 'expired';
    if (today >= remindFrom(data)) return 'soon';
    return null;
  }

  // The new expiry date typed in: null when fine, else the dictionary key of the problem.
  function checkNewDate(value, today) {
    if (!value) return 'lineKey.err.missing';
    if (!isDate(value)) return 'common.err.badDate';
    if (value <= today) return 'lineKey.err.past';
    if (value > addMonths(today, MAX_MONTHS)) return 'lineKey.err.far';
    return null;
  }

  const api = { FIRST_EXPIRES, expires, remindFrom, reminder, checkNewDate, addMonths };
  if (node) module.exports = api;
  else root.lineKey = api;
})(typeof window !== 'undefined' ? window : globalThis);
