// The info line. Instead of hanging up on a number that is not
// registered, and for a student on a trial lesson (she does not cancel or book make-ups):
//   1 the class times (days and times only: no free places, no prices, no hypopressive) ·
//   2 "to talk to the teacher": she says her name, the line keeps her number (schema 0008).
// The teacher hears the requests in her menu, key 9 (teacherCallbacks below).
// One open request per number: a second call hears that the teacher will call back.
import { recording, say, play, answer, HANGUP } from './protocol.js';
import { israelNow, dayText, timeText } from './when.js';
import { a, t } from './words.js';
import { ask } from './steps.js';
import { note } from '../log.js';

const DEFAULT_FOLDER = '/7';
export const callbacksFolder = (env) => String(env.CALLBACKS_FOLDER || DEFAULT_FOLDER).replace(/\/+$/, '');
// The longest name recording, in seconds.
const MAX_SECONDS = 30;

// ---------- the caller ----------

// After the language question. The first time: who this is for; then the menu.
export function infoMenu(state, before = []) {
  const lang = state.lang;
  const intro = [];
  if (!state.noticed) {
    state.noticed = true;
    // A number that is not registered: the usual opening was enough, so straight to what she can
    // hear (no "this is the information line" sentence).
    intro.push(state.name ? t(lang, 'welcome', { name: state.name }) : t(lang, 'notRegisteredHelp'));
  }
  const canCall = Boolean(state.phone);
  return ask(state, 'info', [
    ...before, ...intro,
    t(lang, 'infoMenu1'),
    canCall ? t(lang, 'infoMenu2') : t(lang, 'infoHidden'),
    t(lang, 'infoBye'),
  ], { allowed: canCall ? [1, 2] : [1], allowEmpty: true });
}

// The classes that run today, by day: "On Sunday at 9 15 in the morning and at 8 30 in the evening".
export async function scheduleText(db, lang, today) {
  const rows = (await db.prepare("SELECT day, time FROM classes WHERE from_date <= ?1 AND (to_date = '' OR ?1 < to_date) ORDER BY day, time")
    .bind(today).all()).results;
  const byDay = new Map();
  for (const r of rows) {
    if (!byDay.has(r.day)) byDay.set(r.day, []);
    if (!byDay.get(r.day).includes(r.time)) byDay.get(r.day).push(r.time);
  }
  if (!byDay.size) return [t(lang, 'infoNoClasses')];
  const at = lang === 'en' ? 'at' : 'בשעה';
  const and = lang === 'en' ? ' and ' : ' ו';
  return [t(lang, 'infoScheduleIntro'), ...[...byDay].map(([day, times]) => t(lang, 'infoDay', {
    day: DAY_NAMES[lang][day],
    times: times.map((x) => `${at} ${timeText(lang, x)}`).join(and),
  }))];
}
const DAY_NAMES = {
  he: ['ביום ראשון', 'ביום שני', 'ביום שלישי', 'ביום רביעי', 'ביום חמישי', 'ביום שישי', 'בשבת'],
  en: ['On Sunday', 'On Monday', 'On Tuesday', 'On Wednesday', 'On Thursday', 'On Friday', 'On Saturday'],
};

export async function infoStep(env, ctx, state, value, clock, nowIso) {
  const db = env.DB;
  const lang = state.lang;
  if (state.step === 'cbRecord') {
    // Back from recording (or Yemot asking again): the name is there.
    await db.prepare('UPDATE callbacks SET recorded = 1 WHERE num = ?1').bind(state.cbNum).run();
    return answer(play(say([t(lang, 'cbThanks')])), HANGUP);
  }
  // state.step === 'info'
  if (value === '1') return infoMenu(state, await scheduleText(db, lang, clock.date));
  if (value === '2' && state.phone) {
    const open = await db.prepare('SELECT num FROM callbacks WHERE phone = ?1 AND done_at IS NULL').bind(state.phone).first();
    if (open) return infoMenu(state, [t(lang, 'cbAlready')]);
    const folder = callbacksFolder(env);
    // The next number and the row in ONE statement, so two callers at the same moment never get
    // the same number.
    const row = await db.prepare(`INSERT INTO callbacks (num, phone, name, file, lang, created_at)
      SELECT n, ?1, ?2, ?3 || '/c' || printf('%04d', n), ?4, ?5 FROM (SELECT COALESCE(MAX(num), 0) + 1 AS n FROM callbacks)
      RETURNING num AS n`).bind(state.phone, state.name || '', folder, lang, nowIso).first();
    const name = 'c' + String(row.n).padStart(4, '0');
    note(env, ctx, state, 'callback_request', { num: row.n, trial: Boolean(state.name) });
    state.cbNum = row.n;
    state.step = 'cbRecord';
    state.q += 1;
    // Record into the file the Worker chose: no menu after it (no), kept if she hangs up (yes),
    // not appended (empty), at most MAX_SECONDS. Field order as yemot-router2 builds it
  // (lib/response-functions.js, makeRecordModeRead); how it behaves on the real line [לאמת].
    return `read=${say([t(lang, 'cbAsk')])}=q${state.q},no,record,${folder},${name},no,yes,,,${MAX_SECONDS}`;
  }
  return answer(play(say([t(lang, 'infoGoodbye')])), HANGUP);
}

export const INFO_STEPS = ['info', 'cbRecord'];

// ---------- the teacher, key 9 ----------

export async function openCallbacks(db) {
  return (await db.prepare('SELECT num, phone, name, file, recorded, created_at FROM callbacks WHERE done_at IS NULL ORDER BY created_at, num').all()).results;
}

// Said right after her code when there are requests.
export async function callbacksNotice(db) {
  const n = (await openCallbacks(db)).length;
  return n === 0 ? null : n === 1 ? a('cbCountOne') : a('cbCount', { n });
}

const digits = (phone) => String(phone).split('').join(' ');

function requestedWhen(iso, today) {
  const day = israelNow(new Date(iso)).date;
  return day === today ? 'היום' : 'ב' + dayText('he', day, today);
}

export async function teacherCallbacks(env, state, clock, menu) {
  state.cbs = (await openCallbacks(env.DB)).map((c) => ({ num: c.num, phone: c.phone, name: c.name, file: c.recorded ? c.file : '', at: c.created_at }));
  state.cbAt = 0;
  return callbackAsk(state, clock, menu);
}

function callbackAsk(state, clock, menu, before = []) {
  if (!state.cbs.length) return menu([...before, a('cbNone')]);
  const c = state.cbs[state.cbAt];
  const more = state.cbAt < state.cbs.length - 1;
  return ask(state, 'cbItem', [
    ...before,
    a('cbItem', { n: state.cbAt + 1, total: state.cbs.length, day: requestedWhen(c.at, clock.date) }),
    c.name ? a('cbTrial', { name: c.name }) : null,
    c.file ? recording(c.file) : a('cbNoName'),
    a('cbPhone', { phone: digits(c.phone) }),
    a('cbDone'),
    a('cbAgain'),
    more && a('cbNext'),
    a('back'),
  ], { allowed: [1, 2, ...(more ? [3] : [])], allowEmpty: true });
}

export async function teacherCallbacksStep(env, ctx, state, value, clock, nowIso, menu) {
  const c = state.cbs[state.cbAt];
  if (value === '1') {
    await env.DB.prepare('UPDATE callbacks SET done_at = ?2 WHERE num = ?1 AND done_at IS NULL').bind(c.num, nowIso).run();
    note(env, ctx, state, 'callback_done', { num: c.num, phone: c.phone });
    state.cbs.splice(state.cbAt, 1);
    if (state.cbAt >= state.cbs.length) return menu([a('cbMarked')]);
    return callbackAsk(state, clock, menu, [a('cbMarked')]);
  }
  if (value === '2') return callbackAsk(state, clock, menu);
  if (value === '3' && state.cbAt < state.cbs.length - 1) {
    state.cbAt += 1;
    return callbackAsk(state, clock, menu);
  }
  return menu();
}
