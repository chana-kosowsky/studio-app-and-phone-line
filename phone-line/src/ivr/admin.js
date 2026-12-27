// The teacher's menu.
// She calls from her own number (secret ADMIN_PHONES, one or more, comma separated) and types a
// 4-digit code (secret ADMIN_CODE). Three wrong codes end the call. Then:
//   1 who is coming to a class (names) · 2 free places · 3 cancel one date of a class, or bring
//   back a date she cancelled (the studio app never hears of it, so the phone is the only way) ·
//   4 move one date of a class · 5 add or remove a student in a class by phone number ·
//   6 the messages for the students: record, hear and delete, bring back (messages.js) ·
//   7 hear the students' menu as a demo (nothing saved; key 9 there brings her back here) ·
//   8 record the line's fixed sentences in her own voice (prompts.js) ·
//   9 the requests to talk to her, left on the info line (info.js) ·
//   0 classes with sign-up: who signed up, a tzintuk, close / open, open a new one (special-admin.js).
// Her changes go to admin_changes and stay until that date has passed (uploads keep them).
import { normalizePhone, say, play, answer, HANGUP } from './protocol.js';
import { classText, minutesUntil, addDays, weekday, toMinutes, fullDateText } from './when.js';
import { keyReminder } from '../key-expiry.js';
import { a } from './words.js';
import { cancelPlace, isHers, loadWindow, adminCancelled, addLineStudent, LINE_PREFIX } from './lessons.js';
import { ask, keys, brief, classesNow, fresh, page, languageQuestion } from './steps.js';
import { placeFreed, classChanged } from './notify.js';
import { samePassword } from '../upload.js';
import { promptsStart, promptsStep, PROMPT_STEPS } from './prompts.js';
import { note, classDetail } from '../log.js';
import { teacherMessagesMenu, teacherMessagesChoice, teacherMessagesStep, TEACHER_MESSAGE_STEPS } from './messages.js';
import { teacherCallbacks, teacherCallbacksStep, callbacksNotice } from './info.js';
import { specialsMenu, specialStep, SPECIAL_STEPS } from './special-admin.js';

const PAGE = 4; // classes read per page; short, so the voice starts sooner
const MAX_TRIES = 3;
const SESSION_MINUTES = 45; // a class that started less than this ago still shows in "who is coming"

export function isTeacherPhone(env, phone) {
  if (!phone || !env.ADMIN_PHONES) return false;
  return String(env.ADMIN_PHONES).split(',').map((p) => normalizePhone(p)).includes(phone);
}

export function adminStart(state) {
  return ask(state, 'code', [a('code')], { max: 4, min: 4 });
}

function menu(state, before = []) {
  return ask(state, 'menu', [...before, a('title'), a('m1'), a('m2'), a('m3'), a('m4'), a('m5'), a('m6'), a('m7'), a('m8'), a('m9'), a('m0')],
    { allowed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] });
}

// Back from the demo of the students' menu.
export function adminMenu(state, before = []) {
  state.role = 'admin';
  state.lang = 'he';
  delete state.demo;
  return menu(state, before);
}

// The classes she can pick: from today on (still running, for "who is coming"; not started yet,
// for changes).
function pickable(list, clock, startedOk) {
  return list.filter((c) => minutesUntil(clock, c.when, c.time) > (startedOk ? -SESSION_MINUTES : 0));
}

async function pickList(env, state, clock, purpose, pageNo, before = []) {
  let all = pickable(await classesNow(env, clock), clock, purpose === 'who' || purpose === 'person');
  if (purpose === 'cancel') {
    // Her own cancelled dates are offered too, to bring them back.
    all = all.concat(adminCancelled(await loadWindow(env.DB, clock.date), clock))
      .sort((x, y) => x.when.localeCompare(y.when) || x.time.localeCompare(y.time));
  }
  if (!all.length) return menu(state, [...before, a('noClasses')]);
  const { p, shown, more } = page(all, pageNo, PAGE);
  state.offered = shown.map((c) => ({ ...brief(c), adminCancelled: Boolean(c.adminCancelled) }));
  state.page = p;
  state.purpose = purpose;
  return ask(state, 'pick', [
    ...before,
    ...shown.map((c, i) => a(c.adminCancelled ? 'restoreItem' : 'item', { when: classText('he', c.when, c.time, clock.date), n: i + 1 })),
    more && a('more'),
    a('back'),
  ], { allowed: [...keys(shown.length), ...(more ? [0] : [])], allowEmpty: true });
}

// A phone number read digit by digit.
const digits = (phone) => String(phone).split('').join(' ');

// A student added by phone has no name until the studio's list has her: her number instead.
const shownName = (id, name) => name || (String(id).startsWith(LINE_PREFIX) ? a('newName', { phone: digits(String(id).slice(LINE_PREFIX.length)) }) : '');
const nameOf = (names, id) => shownName(id, names.get(id));

async function studentNames(db) {
  const rows = (await db.prepare('SELECT id, name FROM students').all()).results;
  return new Map(rows.map((r) => [r.id, r.name]));
}

// Who is coming: regulars who did not cancel, then make-ups, then who cancelled.
async function whoIsComing(env, state, clock, c) {
  const names = await studentNames(env.DB);
  const when = classText('he', c.when, c.time, clock.date);
  const coming = [...c.regulars].filter((id) => !c.cancelled.has(id)).map((id) => nameOf(names, id)).sort((x, y) => x.localeCompare(y, 'he'));
  const makeups = [...c.booked].map((id) => nameOf(names, id)).sort((x, y) => x.localeCompare(y, 'he'));
  const cancelled = [...c.cancelled].map((id) => nameOf(names, id)).sort((x, y) => x.localeCompare(y, 'he'));
  if (!coming.length && !makeups.length) return menu(state, [a('whoNone', { when }), ...cancelled.map((name) => a('whoCancelled', { name }))]);
  return menu(state, [
    a('who', { when, n: c.taken, cap: c.capacity }),
    ...coming,
    ...makeups.map((name) => a('whoMakeup', { name })),
    ...cancelled.map((name) => a('whoCancelled', { name })),
  ]);
}

async function freePlaces(env, state, clock, pageNo) {
  const all = pickable(await classesNow(env, clock), clock, false);
  if (!all.length) return menu(state, [a('noClasses')]);
  const { p, shown, more } = page(all, pageNo, PAGE);
  state.page = p;
  return ask(state, 'free', [
    ...shown.map((c) => {
      const when = classText('he', c.when, c.time, clock.date);
      return c.free === 0 ? a('freeNone', { when }) : c.free === 1 ? a('freeOne', { when }) : a('freeMany', { when, n: c.free });
    }),
    more && a('more'),
    a('back'),
  ], { allowed: more ? [0] : [], allowEmpty: true, wait: 5 });
}

// The date of weekday `day` (1 = Sunday ... 6 = Friday) in the class's own week; a day already
// gone that week means the next week.
export function newDateFor(when, day, today) {
  const sunday = addDays(when, -weekday(when));
  let d = addDays(sunday, day - 1);
  if (d < today) d = addDays(d, 7);
  return d;
}

async function moveCheck(env, clock, c, date, time) {
  const notes = [];
  const others = (await classesNow(env, clock)).filter((x) => !(x.classId === c.classId && x.date === c.date) && x.when === date);
  if (others.some((x) => Math.abs(toMinutes(x.time) - toMinutes(time)) < SESSION_MINUTES)) notes.push(a('moveClash'));
  const closed = await env.DB.prepare('SELECT reason, from_time FROM closed_days WHERE date = ?1').bind(date).first();
  if (closed && (!closed.from_time || time >= closed.from_time)) notes.push(a('moveClosed'));
  return notes;
}

export async function adminStep(env, ctx, state, value, clock, nowIso) {
  const db = env.DB;
  const empty = value === 'None' || value === '';
  const later = (p) => { if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p); };

  switch (state.step) {
    case 'code':
      if (samePassword(value, env.ADMIN_CODE)) {
        // A month before the Yemot key expires: said once, right after the code.
        const key = keyReminder(env, clock.date);
        return menu(state, [key && a(key.state === 'expired' ? 'keyExpired' : 'keySoon', { date: fullDateText('he', key.date) }), await callbacksNotice(db)]);
      }
      state.tries += 1;
      if (state.tries >= MAX_TRIES) {
        note(env, ctx, state, 'admin_locked', { tries: state.tries });
        return answer(play(say([a('locked')])), HANGUP);
      }
      note(env, ctx, state, 'admin_code_wrong', { tries: state.tries });
      return ask(state, 'code', [a('wrong'), a('code')], { max: 4, min: 4 });

    case 'menu':
      if (value === '1') return pickList(env, state, clock, 'who', 0);
      if (value === '2') return freePlaces(env, state, clock, 0);
      if (value === '3') return pickList(env, state, clock, 'cancel', 0);
      if (value === '4') return pickList(env, state, clock, 'move', 0);
      if (value === '5') return pickList(env, state, clock, 'person', 0);
      if (value === '6') return teacherMessagesMenu(env, state);
      if (value === '8') return promptsStart(env, state);
      if (value === '9') return teacherCallbacks(env, state, clock, (before) => menu(state, before));
      if (value === '0') return specialsMenu(env, state, clock);
      if (value === '7') {
        // The students' menu, as a demo: a student with no classes of her own, nothing is saved.
        Object.assign(state, { role: 'student', demo: true, studentId: '__demo__', name: '', noticed: false });
        return languageQuestion(state);
      }
      return state.last;

    case 'free':
      if (value === '0') return freePlaces(env, state, clock, state.page + 1);
      return menu(state);

    case 'pick': {
      if (empty) return menu(state);
      if (value === '0') return pickList(env, state, clock, state.purpose, state.page + 1);
      const pick = state.offered[Number(value) - 1];
      if (!pick) return state.last;
      state.pick = pick;
      if (pick.adminCancelled) {
        return ask(state, 'restoreConfirm', [a('restoreAsk', { when: classText('he', pick.when, pick.time, clock.date) }), a('askBack')],
          { allowed: [1, 2], allowEmpty: true });
      }
      const c = await fresh(db, pick, clock);
      if (!c) return menu(state, [a('noClasses')]);
      const when = classText('he', c.when, c.time, clock.date);
      if (state.purpose === 'who') return whoIsComing(env, state, clock, c);
      if (state.purpose === 'cancel') return ask(state, 'cancelConfirm', [a('cancelAsk', { when }), a('askBack')], { allowed: [1, 2], allowEmpty: true });
      if (state.purpose === 'move') return ask(state, 'moveDay', [a('moveDay')], { allowed: [1, 2, 3, 4, 5, 6], allowEmpty: true });
      return ask(state, 'phone', [a('phoneAsk')], { max: 10, min: 9, wait: 15, allowEmpty: true });
    }

    case 'cancelConfirm': {
      if (value !== '1') return menu(state);
      const c = await fresh(db, state.pick, clock);
      if (!c) return menu(state);
      await db.prepare(`INSERT OR REPLACE INTO admin_changes (class_id, date, status, new_date, new_time, created_at)
        VALUES (?1, ?2, 'cancelled', '', '', ?3)`).bind(c.classId, c.date, nowIso).run();
      note(env, ctx, state, 'admin_cancel', { ...classDetail(c), students: c.taken });
      later(classChanged(env, c, 'cancelled'));
      return menu(state, [a('cancelDone', { when: classText('he', c.when, c.time, clock.date) })]);
    }

    case 'restoreConfirm': {
      if (value !== '1') return menu(state);
      const { classId, date, when, time } = state.pick;
      await db.prepare("DELETE FROM admin_changes WHERE class_id = ?1 AND date = ?2 AND status = 'cancelled'").bind(classId, date).run();
      note(env, ctx, state, 'admin_restore', { classId, date: when, time });
      const c = await fresh(db, state.pick, clock);
      if (c) later(classChanged(env, c, 'restored'));
      return menu(state, [a('restoreDone', { when: classText('he', when, time, clock.date) })]);
    }

    case 'moveDay':
      if (empty) return menu(state);
      state.moveDay = Number(value);
      return ask(state, 'moveTime', [a('moveTime')], { max: 4, min: 4, wait: 15, allowEmpty: true });

    case 'moveTime': {
      if (empty) return menu(state);
      const time = `${value.slice(0, 2)}:${value.slice(2, 4)}`;
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return ask(state, 'moveTime', [a('moveBadTime'), a('moveTime')], { max: 4, min: 4, wait: 15, allowEmpty: true });
      const c = await fresh(db, state.pick, clock);
      if (!c) return menu(state);
      const date = newDateFor(c.when, state.moveDay, clock.date);
      if (minutesUntil(clock, date, time) <= 0) return menu(state, [a('movePast')]);
      if (date === c.when && time === c.time) return menu(state, [a('moveSame')]);
      state.move = { date, time };
      const notes = await moveCheck(env, clock, c, date, time);
      return ask(state, 'moveConfirm', [
        ...notes,
        a('moveAsk', { when: classText('he', c.when, c.time, clock.date), to: classText('he', date, time, clock.date) }),
        a('askBack'),
      ], { allowed: [1, 2], allowEmpty: true });
    }

    case 'moveConfirm': {
      if (value !== '1') return menu(state);
      const c = await fresh(db, state.pick, clock);
      if (!c) return menu(state);
      const { date, time } = state.move;
      const original = await db.prepare('SELECT date, time FROM occurrences WHERE class_id = ?1 AND date = ?2').bind(c.classId, c.date).first();
      if (original && original.date === date && original.time === time) {
        // Moved back to where the studio has it: the change is simply undone.
        await db.prepare('DELETE FROM admin_changes WHERE class_id = ?1 AND date = ?2').bind(c.classId, c.date).run();
      } else {
        await db.prepare(`INSERT OR REPLACE INTO admin_changes (class_id, date, status, new_date, new_time, created_at)
          VALUES (?1, ?2, 'moved', ?3, ?4, ?5)`).bind(c.classId, c.date, date, time, nowIso).run();
      }
      note(env, ctx, state, 'admin_move', { ...classDetail(c), toDate: date, toTime: time, back: Boolean(original && original.date === date && original.time === time) });
      later(classChanged(env, c, 'moved'));
      return menu(state, [a('moveDone', { to: classText('he', date, time, clock.date) })]);
    }

    case 'phone': {
      if (empty) return menu(state);
      const phone = normalizePhone(value);
      const s = phone && await db.prepare(`SELECT s.id, s.name FROM phones p JOIN students s ON s.id = p.student_id
        WHERE p.phone = ?1`).bind(phone).first();
      if (!s && !phone) return menu(state, [a('phoneUnknown')]);
      const c = await fresh(db, state.pick, clock);
      if (!c) return menu(state);
      if (!s) {
        // Not on the line yet: she can be added as a new student, in this class from this date on.
        state.newPhone = phone;
        return ask(state, 'newConfirm', [
          a('newAsk', { phone: digits(phone), when: classText('he', c.when, c.time, clock.date) }),
          a('askBack'),
        ], { allowed: [1, 2], allowEmpty: true });
      }
      state.person = { id: s.id, name: shownName(s.id, s.name), remove: isHers(c, s.id) };
      const when = classText('he', c.when, c.time, clock.date);
      return ask(state, 'personConfirm', [
        a(state.person.remove ? 'removeAsk' : 'addAsk', { name: state.person.name, when }),
        a('askBack'),
      ], { allowed: [1, 2], allowEmpty: true });
    }

    case 'personConfirm': {
      if (value !== '1') return menu(state);
      const c = await fresh(db, state.pick, clock);
      if (!c) return menu(state);
      const { id, name, remove } = state.person;
      if (remove) {
        await cancelPlace(db, id, c, nowIso);
        note(env, ctx, state, 'admin_remove', { ...classDetail(c), student: name, studentId: id });
        if (c.waiting.size) later(placeFreed(env, c, clock));
        return menu(state, [a('removeDone', { name })]);
      }
      // The teacher decides: she may add a student even to a full class.
      if (c.regulars.has(id)) {
        await db.prepare('DELETE FROM cancellations WHERE student_id = ?1 AND class_id = ?2 AND date = ?3').bind(id, c.classId, c.date).run();
      } else {
        // by_teacher: a place she gave, not a make-up that uses one of the student's cancellations.
        await db.prepare('INSERT OR IGNORE INTO bookings (student_id, class_id, date, created_at, by_teacher) VALUES (?1, ?2, ?3, ?4, 1)')
          .bind(id, c.classId, c.date, nowIso).run();
      }
      const after = await fresh(db, state.pick, clock);
      const n = after ? after.taken : c.taken + 1;
      note(env, ctx, state, 'admin_add', { ...classDetail(c), student: name, studentId: id, taken: n, capacity: c.capacity });
      return menu(state, [a('addDone', { name, n, cap: c.capacity }), n > c.capacity && a('addOver')]);
    }

    case 'newConfirm': {
      if (value !== '1') return menu(state);
      const c = await fresh(db, state.pick, clock);
      if (!c) return menu(state);
      const phone = state.newPhone;
      const known = await db.prepare('SELECT 1 FROM phones WHERE phone = ?1').bind(phone).first();
      if (known) return menu(state); // added meanwhile (another call): nothing to do
      const id = await addLineStudent(db, phone, c.classId, c.date, clock.date, nowIso);
      const after = await fresh(db, state.pick, clock);
      const n = after ? after.taken : c.taken + 1;
      note(env, ctx, state, 'admin_new_student', { ...classDetail(c), student: phone, studentId: id, taken: n, capacity: c.capacity });
      return menu(state, [a('newDone', { n, cap: c.capacity }), n > c.capacity && a('addOver'), a('newLater')]);
    }

    case 'cbItem':
      return teacherCallbacksStep(env, ctx, state, value, clock, nowIso, (before) => menu(state, before));

    case 'msgMenu':
      if (empty) return menu(state);
      return teacherMessagesChoice(env, state, value, clock, (before) => menu(state, before));

    default:
      if (SPECIAL_STEPS.includes(state.step)) {
        return specialStep(env, ctx, state, value, clock, nowIso, (before) => menu(state, before), later);
      }
      if (PROMPT_STEPS.includes(state.step)) {
        return promptsStep(env, ctx, state, value, nowIso, (before) => menu(state, before));
      }
      if (TEACHER_MESSAGE_STEPS.includes(state.step)) {
        return teacherMessagesStep(env, ctx, state, value, clock, nowIso, (before) => menu(state, before));
      }
      return menu(state);
  }
}
