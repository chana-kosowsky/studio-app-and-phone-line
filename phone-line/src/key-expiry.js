// The Yemot API key (YEMOT_TOKEN, for tzintukim)
// lasts a year. A month before it expires, the upload page and the teacher's
// phone menu remind her to ask whoever maintains the system to renew it.
// When renewing: npx wrangler secret put YEMOT_TOKEN, then npx wrangler secret put
// YEMOT_TOKEN_EXPIRES with the new date (YYYY-MM-DD).
// The studio app keeps its own copy of the date (studio-app/src/renderer/line-key.js).

export const FIRST_EXPIRES = '2027-11-23'; // an example: a year after the key was created

function isDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// The same day a month earlier; the 31st becomes the month's last day.
export function monthBefore(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 2, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

export function keyExpires(env) {
  const v = String((env && env.YEMOT_TOKEN_EXPIRES) || '').trim();
  return isDate(v) ? v : FIRST_EXPIRES;
}

// null, or { state: 'soon' | 'expired', date: 'YYYY-MM-DD' }. `today` in Israel.
export function keyReminder(env, today) {
  const date = keyExpires(env);
  if (today >= date) return { state: 'expired', date };
  if (today >= monthBefore(date)) return { state: 'soon', date };
  return null;
}
