// The teacher's menu, key 0: classes with sign-up (special.js).
//   1..8  a class: who signed up (and who by phone, to add in the app), then
//         1 a tzintuk to every student not in it yet · 2 close sign-up / open it again ·
//         3 take someone out
//   9     open a new one: kind, date (DDMM), time (HHMM), for hypopressive the second meeting
//         (may be left for later), then a tzintuk to everyone?
// A tzintuk goes out only from here: never by itself on an upload.
import { a } from './words.js';
import { ask, keys } from './steps.js';
import { minutesUntil, weekday, addDays } from './when.js';
import { loadSpecials, setOpen, openByPhone, specialPlain, onWhen, removeByTeacher } from './special.js';
import { specialOpened, activeIds } from './notify.js';
import { LINE_PREFIX } from './lessons.js';
import { note } from '../log.js';

const STEPS = ['spMenu', 'spItem', 'spRemove', 'spType', 'spDate', 'spTime', 'spDate2', 'spTime2', 'spConfirm', 'spNewTz'];
export const SPECIAL_STEPS = STEPS;

const digits = (phone) => String(phone).split('').join(' ');
async function names(db) {
  const rows = (await db.prepare('SELECT id, name FROM students').all()).results;
  const m = new Map(rows.map((r) => [r.id, r.name]));
  return (id) => m.get(id) || (String(id).startsWith(LINE_PREFIX) ? a('newName', { phone: digits(String(id).slice(LINE_PREFIX.length)) }) : '');
}

// Who could still get a tzintuk for it: on the line, not on a trial, not in it.
async function others(db, ev, today) {
  return (await activeIds(db, today)).filter((id) => !ev.members.has(id));
}

const stateWord = (ev) => (ev.regOpen && !ev.started ? (ev.taken >= ev.capacity ? a('spFullState') : a('spOpenState')) : a('spClosedState'));

export async function specialsMenu(env, state, clock, before = []) {
  const list = (await loadSpecials(env.DB, clock)).slice(0, 8);
  state.spList = list.map((ev) => ev.id);
  return ask(state, 'spMenu', [
    ...before,
    ...(list.length ? list.map((ev, i) => a('spItem', {
      what: specialPlain('he', ev, clock.date), n: ev.taken, cap: ev.capacity, state: stateWord(ev), k: i + 1,
    })) : [a('spNone')]),
    a('spNew'),
    a('back'),
  ], { allowed: [...keys(list.length), 9], allowEmpty: true });
}

async function detail(env, state, clock, ev, before = []) {
  const nameOf = await names(env.DB);
  state.spId = ev.id;
  const byApp = [...ev.participants].filter((id) => ev.members.has(id)).map(nameOf).sort((x, y) => x.localeCompare(y, 'he'));
  const byPhone = [...ev.phoneIn].filter((id) => !ev.participants.has(id) && ev.members.has(id)).map(nameOf);
  const left = [...ev.cancelled].map(nameOf);
  const n = (await others(env.DB, ev, clock.date)).length;
  return ask(state, 'spItem', [
    ...before,
    a('spWho', { what: specialPlain('he', ev, clock.date), n: ev.taken, cap: ev.capacity }),
    ...(ev.taken ? [...byApp, ...byPhone.map((name) => a('spByPhone', { name })), ev.outsiders > 0 && a('spOutsiders', { n: ev.outsiders })] : [a('spNobody')]),
    ...left.map((name) => a('spLeft', { name })),
    byPhone.length > 0 && a('spAddInApp'),
    n > 0 && a('spTzintuk', { n }),
    ev.regOpen ? a('spClose') : a('spReopen'),
    ev.members.size > 0 && a('spRemove'),
    a('back'),
  ], { allowed: [...(n > 0 ? [1] : []), 2, ...(ev.members.size > 0 ? [3] : [])], allowEmpty: true });
}

// 'DDMM' -> the next such date from today ('' when not a real date).
function dateFrom(value, today) {
  if (!/^\d{4}$/.test(value)) return '';
  const day = Number(value.slice(0, 2));
  const month = Number(value.slice(2, 4));
  const year = Number(today.slice(0, 4));
  const make = (y) => {
    const d = new Date(Date.UTC(y, month - 1, day));
    return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d.toISOString().slice(0, 10) : '';
  };
  const first = make(year);
  if (!first) return '';
  return first >= today ? first : make(year + 1);
}
const timeFrom = (value) => {
  const time = `${String(value).slice(0, 2)}:${String(value).slice(2, 4)}`;
  return /^\d{4}$/.test(value) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : '';
};

const askDate = (state, step, before = []) => ask(state, step, [...before, a(step === 'spDate2' ? 'spDate2' : 'spDate')], { max: 4, min: 4, wait: 15, allowEmpty: true });
const askTime = (state, step, before = []) => ask(state, step, [...before, a('spTime')], { max: 4, min: 4, wait: 15, allowEmpty: true });

function confirm(state, clock) {
  const n = state.spNew;
  const first = onWhen('he', n.date, n.time, clock.date);
  return ask(state, 'spConfirm', [
    n.type === 'special'
      ? a('spAskSpecial', { when: first })
      : a('spAskHypo', { first, second: n.date2 ? a('spAskSecond', { second: onWhen('he', n.date2, n.time2, clock.date) }) : a('spAskNoSecond') }),
    a('askBack'),
  ], { allowed: [1, 2], allowEmpty: true });
}

// One step of key 0. `menu(before)` = back to her menu; `later(promise)` = after the answer.
export async function specialStep(env, ctx, state, value, clock, nowIso, menu, later) {
  const db = env.DB;
  const empty = value === 'None' || value === '';
  const find = async (id) => (await loadSpecials(db, clock)).find((x) => x.id === id);
  switch (state.step) {
    case 'spMenu': {
      if (empty) return menu();
      if (value === '9') return ask(state, 'spType', [a('spType')], { allowed: [1, 2], allowEmpty: true });
      const ev = await find(state.spList[Number(value) - 1]);
      return ev ? detail(env, state, clock, ev) : specialsMenu(env, state, clock);
    }
    case 'spItem': {
      const ev = await find(state.spId);
      if (empty || !ev) return specialsMenu(env, state, clock);
      if (value === '1') {
        later(specialOpened(env, ev, clock.date));
        note(env, ctx, state, 'admin_special_tzintuk', { event: ev.id, type: ev.type, date: ev.date, time: ev.time });
        return specialsMenu(env, state, clock, [a('spTzSent')]);
      }
      if (value === '2') {
        await setOpen(db, ev, !ev.regOpen, nowIso);
        note(env, ctx, state, ev.regOpen ? 'admin_special_close' : 'admin_special_reopen', { event: ev.id, type: ev.type, date: ev.date, time: ev.time });
        return specialsMenu(env, state, clock, [a(ev.regOpen ? 'spClosedDone' : 'spReopenedDone')]);
      }
      if (value === '3' && ev.members.size > 0) {
        const nameOf = await names(db);
        const list = [...ev.members].map((id) => ({ id, name: nameOf(id) })).sort((x, y) => x.name.localeCompare(y.name, 'he')).slice(0, 8);
        state.spOffered = list.map((m) => m.id);
        return ask(state, 'spRemove', [...list.map((m, i) => a('spRemoveItem', { name: m.name, k: i + 1 })), a('back')],
          { allowed: keys(list.length), allowEmpty: true });
      }
      return specialsMenu(env, state, clock);
    }
    case 'spRemove': {
      const ev = await find(state.spId);
      const id = (state.spOffered || [])[Number(value) - 1];
      if (empty || !ev || !id) return ev ? detail(env, state, clock, ev) : specialsMenu(env, state, clock);
      const name = (await names(db))(id);
      const inApp = ev.participants.has(id);
      if (ev.members.has(id)) {
        await removeByTeacher(db, ev, id, nowIso);
        note(env, ctx, state, 'admin_special_remove', { event: ev.id, type: ev.type, date: ev.date, time: ev.time, student: name, inApp });
      }
      const after = await find(ev.id);
      const done = [a('spRemoved', { name }), inApp && a('spRemoveInApp')];
      return after ? detail(env, state, clock, after, done) : specialsMenu(env, state, clock, done);
    }
    case 'spType':
      if (empty) return menu();
      state.spNew = { type: value === '2' ? 'hypopressive' : 'special' };
      return askDate(state, 'spDate');
    case 'spDate':
    case 'spDate2': {
      const second = state.step === 'spDate2';
      if (empty) return second ? confirm(state, clock) : menu();
      const date = dateFrom(value, clock.date);
      if (!date) return askDate(state, state.step, [a('spBadDate')]);
      if (weekday(date) === 6) return askDate(state, state.step, [a('spShabbat')]);
      if (second && date <= state.spNew.date) return askDate(state, state.step, [a('spSecondBefore')]);
      state.spNew[second ? 'date2' : 'date'] = date;
      return askTime(state, second ? 'spTime2' : 'spTime');
    }
    case 'spTime':
    case 'spTime2': {
      const second = state.step === 'spTime2';
      // No time for the second meeting: the same as skipping it.
      if (empty && second) { state.spNew.date2 = ''; return confirm(state, clock); }
      if (empty) return menu();
      const time = timeFrom(value);
      if (!time) return askTime(state, state.step, [a('moveBadTime')]);
      if (!second && minutesUntil(clock, state.spNew.date, time) <= 0) return menu([a('spPast')]);
      state.spNew[second ? 'time2' : 'time'] = time;
      if (!second && state.spNew.type === 'hypopressive') return askDate(state, 'spDate2');
      return confirm(state, clock);
    }
    case 'spConfirm': {
      if (value !== '1') return menu();
      const id = await openByPhone(db, state.spNew, nowIso);
      note(env, ctx, state, 'admin_special_open', { event: id, ...state.spNew });
      const ev = await find(id);
      state.spId = id;
      const n = ev ? (await others(db, ev, clock.date)).length : 0;
      return ask(state, 'spNewTz', [a('spOpened'), a('spInApp'), n > 0 && a('spTzintuk', { n }), a('msgTzNo')],
        { allowed: [1, 2], allowEmpty: true });
    }
    case 'spNewTz': {
      if (value !== '1') return menu();
      const ev = await find(state.spId);
      if (ev) {
        later(specialOpened(env, ev, clock.date));
        note(env, ctx, state, 'admin_special_tzintuk', { event: ev.id, type: ev.type, date: ev.date, time: ev.time });
      }
      return menu([a('spTzSent')]);
    }
    default:
      return menu();
  }
}
