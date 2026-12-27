// A student's call: who is calling, language, then the main menu:
//   1 cancel one of her classes (or a special class she signed up for, special.js) ·
//   2 book a make-up (or wait for a place in a full class) ·
//   3 the teacher's messages, played by the Worker from its own list (messages.js) ·
//   4 sign up for a class with sign-up, only while one is open for her (special.js).
//
// How the steps hold together: every question has its own input name (q1, q2, ...). The call's
// step, language and the classes just read out are kept in call_state by the call's id, so the
// next request knows what "2" means. A request without the expected answer (Yemot asking again)
// gets the same answer as before, so nothing is done twice.
import { readParams, last, normalizePhone, say, play, answer, textResponse, HANGUP } from './protocol.js';
import { israelNow, classText } from './when.js';
import { t } from './words.js';
import {
  loadWindow, classesInWindow, herClasses, makeupChoices, noticesFor,
  takePlace, cancelPlace, joinWaitlist, findCaller, makeupRights, freeRights, canMakeUp, takeBackBlocked, rightUsed,
} from './lessons.js';
import { ask, keys, brief, classesNow, fresh, page, languageQuestion } from './steps.js';
import { placeFreed } from './notify.js';
import { isTeacherPhone, adminStart, adminStep, adminMenu } from './admin.js';
import { studentMessagesStart, studentMessagesStep } from './messages.js';
import { infoMenu, infoStep, INFO_STEPS } from './info.js';
import { loadSpecials, canJoin, canLeave, signUp, leave, specialText, specialPlain, onWhen } from './special.js';
import { applyRecordings, recordedPrompts } from './prompts.js';
import { logEvent, note, trace, stepLog, errorDetail, pruneEvents, classDetail } from '../log.js';

const PAGE = 4;          // classes read per page (keys 1-4; 9 and 0 have other jobs). Short, so the voice starts sooner
const MAX_NOTICES = 3;   // changes read at the start of the call, then "and N more"

export async function handleCall(request, env, ctx, { now = new Date() } = {}) {
  const params = await readParams(request);
  if (last(params, 'hangup') === 'yes') return textResponse('');
  const callId = last(params, 'ApiCallId') || '';
  const phone = normalizePhone(last(params, 'ApiPhone'));
  let lang = 'he';
  let where = 'start';
  try {
    const clock = israelNow(now);
    const nowIso = now.toISOString();
    // What a student hears: her recorded sentences instead of the computer voice (prompts.js).
    // The teacher's own menu is left as it is.
    const out = async (body, teacher) => textResponse(teacher ? body : applyRecordings(body, await recordedPrompts(env.DB), env));
    const state = callId ? await loadState(env.DB, callId) : null;
    if (!state) {
      trace({ callId, phone, step: 'start' });
      const first = await start(env, ctx, callId, phone, clock, nowIso);
      if (callId) stepLog(env, ctx, await loadState(env.DB, callId), { asked: 'start', pressed: '', body: first });
      return out(first, isTeacherPhone(env, phone));
    }
    where = state.step;
    lang = state.lang || 'he';
    let value = last(params, 'q' + state.q);
    // Back from recording: whatever Yemot sends for the recording's input, the recording ended.
    if (value === undefined && (state.step === 'record' || state.step === 'pRecording' || state.step === 'cbRecord')) value = '';
    // Every key pressed, in Workers Logs only (3 days). The teacher's code is never written.
    trace({ callId, phone, role: state.role || 'student', step: state.step, q: state.q, value: state.step === 'code' ? '****' : value });
    if (value === undefined) return out(state.last, state.role === 'admin'); // asked again: same answer
    const asked = state.step;
    const body = state.role === 'admin'
      ? await adminStep(env, ctx, state, value, clock, nowIso)
      : await step(env, ctx, state, value, clock, nowIso);
    stepLog(env, ctx, state, { asked, pressed: value, body });
    return out(await reply(env, callId, state, nowIso, body), state.role === 'admin');
  } catch (e) {
    console.error('call error', e && e.stack);
    logEvent(env, ctx, { kind: 'error', callId, phone, detail: errorDetail(e, { where: 'call', step: where }) });
    return textResponse(answer(play(say([t(lang, 'error')])), HANGUP));
  }
}

// ---------- state ----------
async function loadState(db, callId) {
  const row = await db.prepare('SELECT data FROM call_state WHERE call_id = ?1').bind(callId).first();
  return row ? JSON.parse(row.data) : null;
}

async function reply(env, callId, state, nowIso, body) {
  state.last = body;
  await env.DB.prepare('INSERT OR REPLACE INTO call_state (call_id, data, updated_at) VALUES (?1, ?2, ?3)')
    .bind(callId, JSON.stringify(state), nowIso).run();
  return body;
}


// ---------- the steps ----------
async function start(env, ctx, callId, phone, clock, nowIso) {
  const db = env.DB;
  // Old calls are forgotten (a day is plenty for any call).
  await db.prepare('DELETE FROM call_state WHERE updated_at < ?1').bind(new Date(Date.parse(nowIso) - 864e5).toISOString()).run();
  await pruneEvents(db, nowIso); // the event log keeps a year
  if (isTeacherPhone(env, phone)) {
    const state = { q: 0, role: 'admin', lang: 'he', tries: 0, callId, phone };
    note(env, ctx, state, 'admin_call');
    const body = adminStart(state);
    return callId ? reply(env, callId, state, nowIso, body) : body;
  }
  const student = await findCaller(db, phone, clock.date);
  // Not registered (or a hidden number), or on a trial lesson: the info line (info.js).
  if (!student || student.trial) {
    if (!student) logEvent(env, ctx, { kind: 'unknown_caller', callId, phone, detail: { raw: phone ? '' : 'hidden or odd number' } });
    const state = { q: 0, info: true, name: student ? student.name : '', lang: 'he', noticed: false, callId, phone };
    if (student) note(env, ctx, state, 'info_call', { trial: true });
    const body = languageQuestion(state);
    return callId ? reply(env, callId, state, nowIso, body) : body;
  }
  const state = { q: 0, studentId: student.id, name: student.name, lang: 'he', noticed: false, callId, phone };
  note(env, ctx, state, 'call');
  const body = languageQuestion(state);
  if (!callId) return body;
  return reply(env, callId, state, nowIso, body);
}

async function step(env, ctx, state, value, clock, nowIso) {
  const db = env.DB;
  const empty = value === 'None' || value === '';
  if (state.info && INFO_STEPS.includes(state.step)) return infoStep(env, ctx, state, value, clock, nowIso);
  switch (state.step) {
    case 'lang':
      state.lang = value === '2' ? 'en' : 'he';
      return state.info ? infoMenu(state) : mainMenu(env, state, clock);

    case 'menu':
      if (value === '1') return cancelList(env, state, clock);
      if (value === '2') return makeupList(env, ctx, state, clock, 0);
      if (value === '3') return studentMessagesStart(env, state, (before) => mainMenu(env, state, clock, before));
      if (value === '4') return specialList(env, state, clock);
      if (value === '9' && state.demo) return adminMenu(state);
      return state.last;

    case 'specialPick': {
      if (empty) return mainMenu(env, state, clock);
      const id = state.offeredSpecials[Number(value) - 1];
      if (!id) return state.last;
      const ev = (await loadSpecials(db, clock)).find((x) => x.id === id);
      if (!ev) return mainMenu(env, state, clock, [t(state.lang, 'specialClosed')]);
      return specialAsk(state, ev, clock);
    }

    case 'specialConfirm': {
      if (value !== '1') return mainMenu(env, state, clock);
      if (state.demo) return mainMenu(env, state, clock, [t(state.lang, 'demoNotSaved')]);
      const ev = (await loadSpecials(db, clock)).find((x) => x.id === state.specialId);
      const lang = state.lang;
      if (ev && ev.members.has(state.studentId)) return mainMenu(env, state, clock, [t(lang, 'specialAlready', { what: specialText(lang, ev, clock.date) })]);
      const detail = ev ? { event: ev.id, type: ev.type, date: ev.date, time: ev.time } : { event: state.specialId };
      if (!ev || !ev.regOpen || ev.started) {
        note(env, ctx, state, 'special_closed', detail);
        return mainMenu(env, state, clock, [t(lang, 'specialClosed')]);
      }
      const ok = ev.taken < ev.capacity && (await signUp(db, ev, state.studentId, nowIso));
      note(env, ctx, state, ok ? 'special_signup' : 'special_full', { ...detail, taken: ev.taken + (ok ? 1 : 0), capacity: ev.capacity });
      return mainMenu(env, state, clock, [ok ? t(lang, 'specialDone', { what: specialText(lang, ev, clock.date) }) : t(lang, 'specialFull')]);
    }

    case 'msg':
      return studentMessagesStep(state, value, () => mainMenu(env, state, clock));

    case 'cancelPick': {
      if (empty) return mainMenu(env, state, clock);
      const pick = state.offered[Number(value) - 1];
      if (!pick) return state.last;
      state.pick = pick;
      return ask(state, 'cancelConfirm', [
        pick.special
          ? t(state.lang, 'cancelSpecialConfirm', { what: specialText(state.lang, pick, clock.date) })
          : t(state.lang, 'cancelConfirm', { when: classText(state.lang, pick.when, pick.time, clock.date) }),
        t(state.lang, 'cancelConfirmBack'),
      ], { allowed: [1, 2], allowEmpty: true });
    }

    case 'cancelConfirm': {
      if (value !== '1') return mainMenu(env, state, clock);
      if (state.demo) return mainMenu(env, state, clock, [t(state.lang, 'demoNotSaved')]);
      if (state.pick.special) {
        const ev = (await loadSpecials(db, clock)).find((x) => x.id === state.pick.special);
        const detail = { event: state.pick.special, type: state.pick.type, date: state.pick.date, time: state.pick.time };
        if (!ev || !canLeave(ev, state.studentId, clock)) {
          note(env, ctx, state, 'special_cancel_late', detail);
          return mainMenu(env, state, clock, [t(state.lang, 'cancelTooLate')]);
        }
        await leave(db, ev, state.studentId, nowIso);
        note(env, ctx, state, 'special_cancel', detail);
        return mainMenu(env, state, clock, [t(state.lang, 'cancelSpecialDone', { what: specialText(state.lang, ev, clock.date) })]);
      }
      const c = await fresh(db, state.pick, clock);
      const when = classText(state.lang, state.pick.when, state.pick.time, clock.date);
      if (!c || !herClasses([c], state.studentId, clock).length) {
        note(env, ctx, state, 'cancel_late', classDetail(state.pick));
        return mainMenu(env, state, clock, [t(state.lang, 'cancelTooLate')]);
      }
      await cancelPlace(db, state.studentId, c, nowIso);
      note(env, ctx, state, 'cancel', {
        ...classDetail(c), waiting: c.waiting.size,
        regular: c.regulars.has(state.studentId), freeAfter: Math.min(c.capacity, c.free + 1), capacity: c.capacity,
      });
      if (c.waiting.size && ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(placeFreed(env, c, clock));
      return mainMenu(env, state, clock, [t(state.lang, 'cancelDone', { when })]);
    }

    case 'makeupPick': {
      if (empty) return mainMenu(env, state, clock);
      if (value === '0') return makeupList(env, ctx, state, clock, state.page + 1);
      if (value === '9') return fullList(env, state, clock, 0);
      const pick = state.offered[Number(value) - 1];
      if (!pick) return state.last;
      return book(env, ctx, state, clock, nowIso, pick);
    }

    case 'fullPick': {
      if (empty) return mainMenu(env, state, clock);
      if (value === '0') return fullList(env, state, clock, state.page + 1);
      const pick = state.offered[Number(value) - 1];
      if (!pick) return state.last;
      if (state.demo) return mainMenu(env, state, clock, [t(state.lang, 'demoNotSaved')]);
      const c = await fresh(db, pick, clock);
      const when = classText(state.lang, pick.when, pick.time, clock.date);
      if (!c) {
        note(env, ctx, state, 'makeup_taken', classDetail(pick));
        return mainMenu(env, state, clock, [t(state.lang, 'makeupTaken')]);
      }
      if (c.free > 0) return book(env, ctx, state, clock, nowIso, pick, [t(state.lang, 'fullNowOpen')]);
      if (!(await mayJoin(env, state, clock, c))) {
        note(env, ctx, state, 'makeup_no_right', classDetail(c));
        return mainMenu(env, state, clock, [t(state.lang, 'makeupNoRight'), t(state.lang, 'makeupRule')]);
      }
      await joinWaitlist(db, state.studentId, c, nowIso);
      note(env, ctx, state, 'waitlist', classDetail(c));
      return mainMenu(env, state, clock, [t(state.lang, 'fullDone', { when })]);
    }

    default:
      return mainMenu(env, state, clock);
  }
}

// The main menu; the first time, with her name and what changed in her classes.
// In the teacher's demo: a demo notice instead, and 9 back to the teacher's menu.
async function mainMenu(env, state, clock, before = []) {
  const lang = state.lang;
  const intro = [];
  if (state.demo) {
    if (!state.noticed) intro.push(t(lang, 'demoWelcome'));
    state.noticed = true;
    const four = await menu4(env, state, clock);
    return ask(state, 'menu', [...before, ...intro, t(lang, 'menu'), t(lang, 'menu2'), t(lang, 'menu3'), four, t(lang, 'demoBack')],
      { allowed: [1, 2, 3, ...(four ? [4] : []), 9] });
  }
  if (!state.noticed) {
    state.noticed = true;
    intro.push(t(lang, 'welcome', { name: state.name }));
    const w = await loadWindow(env.DB, clock.date);
    const notices = noticesFor(w, classesInWindow(w), state.studentId, clock);
    for (const n of notices.slice(0, MAX_NOTICES)) {
      const when = classText(lang, n.date, n.time, clock.date);
      intro.push(n.kind === 'moved'
        ? t(lang, 'noticeMoved', { when, to: classText(lang, n.newDate, n.newTime, clock.date) })
        : t(lang, 'noticeCancelled', { when }));
    }
    if (notices.length > MAX_NOTICES) intro.push(t(lang, 'noticeMore', { n: notices.length - MAX_NOTICES }));
  }
  const four = await menu4(env, state, clock);
  return ask(state, 'menu', [...before, ...intro, t(lang, 'menu'), t(lang, 'menu2'), t(lang, 'menu3'), four],
    { allowed: [1, 2, 3, ...(four ? [4] : [])] });
}

// Key 4 in the menu, only while a class with sign-up is open for her: its name when there is one.
async function menu4(env, state, clock) {
  const open = (await loadSpecials(env.DB, clock)).filter((ev) => canJoin(ev, state.studentId));
  if (!open.length) return null;
  return open.length === 1 ? t(state.lang, 'menu4One', { what: specialText(state.lang, open[0], clock.date) }) : t(state.lang, 'menu4Many');
}

async function specialList(env, state, clock) {
  const lang = state.lang;
  const open = (await loadSpecials(env.DB, clock)).filter((ev) => canJoin(ev, state.studentId)).slice(0, 8);
  if (!open.length) return mainMenu(env, state, clock, [t(lang, 'specialClosed')]);
  if (open.length === 1) return specialAsk(state, open[0], clock);
  state.offeredSpecials = open.map((ev) => ev.id);
  return ask(state, 'specialPick', [
    ...open.map((ev, i) => t(lang, 'specialItem', { what: specialText(lang, ev, clock.date), n: i + 1 })),
    t(lang, 'back'),
  ], { allowed: keys(open.length), allowEmpty: true });
}

// What she signs up for, and a question. Hypopressive: both meetings, the price, and that it
// cannot be cancelled by phone. A special class: until when it can be cancelled.
function specialAsk(state, ev, clock) {
  const lang = state.lang;
  state.specialId = ev.id;
  const about = ev.type === 'hypopressive'
    ? [
      ev.date2
        ? t(lang, 'hypoTwo', { first: onWhen(lang, ev.date, ev.time, clock.date), second: onWhen(lang, ev.date2, ev.time2, clock.date) })
        : t(lang, 'hypoFirstOnly', { first: onWhen(lang, ev.date, ev.time, clock.date) }),
      ev.price > 0 && t(lang, 'hypoPrice', { price: ev.price }),
      t(lang, 'hypoNoCancel'),
    ]
    : [t(lang, 'specialAbout', { what: specialPlain(lang, ev, clock.date) }), t(lang, 'specialCancelRule')];
  return ask(state, 'specialConfirm', [...about, t(lang, 'specialYes'), t(lang, 'cancelConfirmBack')], { allowed: [1, 2], allowEmpty: true });
}


async function cancelList(env, state, clock) {
  const lang = state.lang;
  const list = await classesNow(env, clock);
  const mine = state.demo
    ? makeupChoices(list, state.studentId, clock).open.concat(makeupChoices(list, state.studentId, clock).full)
      .sort((x, y) => x.when.localeCompare(y.when) || x.time.localeCompare(y.time)).slice(0, 3)
    : herClasses(list, state.studentId, clock);
  // A special class she is in, until an hour before it (not hypopressive).
  const specials = state.demo ? [] : (await loadSpecials(env.DB, clock)).filter((ev) => canLeave(ev, state.studentId, clock));
  const offered = [
    ...mine.map(brief),
    ...specials.map((ev) => ({ special: ev.id, type: ev.type, date: ev.date, time: ev.time, when: ev.date })),
  ].sort((x, y) => x.when.localeCompare(y.when) || x.time.localeCompare(y.time)).slice(0, 9);
  if (!offered.length) return mainMenu(env, state, clock, [t(lang, 'cancelNone')]);
  state.offered = offered;
  return ask(state, 'cancelPick', [
    ...offered.map((c, i) => (c.special
      ? t(lang, 'cancelSpecialItem', { what: specialText(lang, c, clock.date), n: i + 1 })
      : t(lang, 'cancelItem', { when: classText(lang, c.when, c.time, clock.date), n: i + 1 }))),
    t(lang, 'back'),
  ], { allowed: keys(offered.length), allowEmpty: true });
}

// The classes she may join now: a make-up needs a right (one of her cancellations, up to a month
// back); taking back her own place that she cancelled needs none. The teacher's demo: no check.
// null = no right at all.
async function choices(env, state, clock) {
  const list = await classesNow(env, clock);
  const all = makeupChoices(list, state.studentId, clock);
  if (state.demo) return all;
  // Only rights still good today: one that ran out is no right.
  const free = freeRights(await makeupRights(env.DB, state.studentId, list, clock.date)).filter((d) => d >= clock.date);
  const ok = (c) => c.regulars.has(state.studentId) || canMakeUp(free, c.when);
  // Her own place back is not offered when the line would refuse it (a make-up of hers stands on
  // that cancellation): offering it and then saying no sounded bad. With
  // nothing left she hears that she needs to cancel first. book() still checks, for a race.
  const blocked = new Set();
  for (const c of [...all.open, ...all.full].filter((x) => x.regulars.has(state.studentId))) {
    if (await takeBackBlocked(env.DB, state.studentId, c, list, clock)) blocked.add(c);
  }
  const open = all.open.filter((c) => ok(c) && !blocked.has(c));
  const full = all.full.filter((c) => ok(c) && !blocked.has(c));
  if (!free.length && !open.length && !full.length) return null;
  return { open, full };
}

async function makeupList(env, ctx, state, clock, pageNo, before = []) {
  const lang = state.lang;
  const found = await choices(env, state, clock);
  if (!found) {
    note(env, ctx, state, 'makeup_no_right', { atMenu: true });
    return mainMenu(env, state, clock, [...before, t(lang, 'makeupNoRight'), t(lang, 'makeupRule')]);
  }
  const { open } = found;
  if (!open.length) return fullList(env, state, clock, 0, [...before, t(lang, 'makeupNone')]);
  const { p, shown, more } = page(open, pageNo, PAGE);
  state.offered = shown.map(brief);
  state.page = p;
  return ask(state, 'makeupPick', [
    ...before,
    ...shown.map((c, i) => t(lang, 'makeupItem', { when: classText(lang, c.when, c.time, clock.date), n: i + 1 })),
    more && t(lang, 'makeupMore'),
    t(lang, 'makeupFull'),
    t(lang, 'back'),
  ], { allowed: [...keys(shown.length), 9, ...(more ? [0] : [])], allowEmpty: true });
}

async function fullList(env, state, clock, pageNo, before = []) {
  const lang = state.lang;
  const found = await choices(env, state, clock);
  if (!found) return mainMenu(env, state, clock, [...before, t(lang, 'makeupNoRight'), t(lang, 'makeupRule')]);
  const { full } = found;
  if (!full.length) return mainMenu(env, state, clock, [...before, t(lang, 'fullNone')]);
  const { p, shown, more } = page(full, pageNo, PAGE);
  state.offered = shown.map(brief);
  state.page = p;
  return ask(state, 'fullPick', [
    ...before,
    t(lang, 'fullIntro'),
    ...shown.map((c, i) => t(lang, 'fullItem', { when: classText(lang, c.when, c.time, clock.date), n: i + 1 })),
    more && t(lang, 'makeupMore'),
    t(lang, 'back'),
  ], { allowed: [...keys(shown.length), ...(more ? [0] : [])], allowEmpty: true });
}

// Right now (not when the list was read): may she take this class? null = no. Otherwise what
// lets her, for the log: { own: true } (her own place back) or { right: the cancellation it is for }.
async function mayJoin(env, state, clock, c) {
  if (c.regulars.has(state.studentId)) return { own: true };
  const list = await classesNow(env, clock);
  const rights = await makeupRights(env.DB, state.studentId, list, clock.date);
  return canMakeUp(freeRights(rights), c.when) ? { right: rightUsed(rights, c.when) } : null;
}

async function book(env, ctx, state, clock, nowIso, pick, before = []) {
  const lang = state.lang;
  if (state.demo) return mainMenu(env, state, clock, [...before, t(lang, 'demoNotSaved')]);
  const when = classText(lang, pick.when, pick.time, clock.date);
  const c = await fresh(env.DB, pick, clock);
  const may = c && (await mayJoin(env, state, clock, c));
  if (c && !may) {
    note(env, ctx, state, 'makeup_no_right', classDetail(c));
    return mainMenu(env, state, clock, [t(lang, 'makeupNoRight'), t(lang, 'makeupRule')]);
  }
  // Her own place back: not if a make-up of hers stands on this cancellation.
  if (c && c.regulars.has(state.studentId)) {
    const blocked = await takeBackBlocked(env.DB, state.studentId, c, await classesNow(env, clock), clock);
    if (blocked) {
      note(env, ctx, state, 'takeback_blocked', { ...classDetail(c), makeup: blocked.makeup ? classDetail(blocked.makeup) : 'past' });
      return mainMenu(env, state, clock, [blocked.makeup
        ? t(lang, 'takeBackMakeup', { when: classText(lang, blocked.makeup.when, blocked.makeup.time, clock.date) })
        : t(lang, 'takeBackPast')]);
    }
  }
  const ok = c && (await takePlace(env.DB, state.studentId, c, nowIso));
  note(env, ctx, state, ok ? 'makeup' : 'makeup_taken', ok
    ? { ...classDetail(c), own: Boolean(may.own), right: may.right || null, freeAfter: Math.max(0, c.free - 1), capacity: c.capacity }
    : classDetail(c || pick));
  return mainMenu(env, state, clock, [...before, t(lang, ok ? 'makeupDone' : 'makeupTaken', { when })]);
}

