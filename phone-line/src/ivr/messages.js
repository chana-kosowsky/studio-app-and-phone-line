// The teacher's messages. See schema/0003_messages.sql.
// The Worker names each recording itself and keeps the list in D1, so nothing here needs the
// Yemot API key: if the key expires or Yemot's API is down, the messages still work.
// "Delete" hides a message; the file stays on Yemot's server and can be brought back.
//
// Student (key 3): newest first, one at a time. 1 again, 2 next, 0 main menu; nothing pressed
//   = the next message (after the last one: the main menu).
// Teacher (key 6): 1 record (then: a tzintuk to every student? 1 yes, 2 no) · 2 hear them one by one, 1 deletes the one just heard · 3 bring back
//   the last one she deleted.
import { recording, say } from './protocol.js';
import { israelNow, dayText } from './when.js';
import { a, t } from './words.js';
import { ask } from './steps.js';
import { note } from '../log.js';
import { activeCount, newMessage } from './notify.js';

const DEFAULT_FOLDER = '/3';

export const folderOf = (env) => String(env.MESSAGES_FOLDER || DEFAULT_FOLDER).replace(/\/+$/, '');

export async function activeMessages(db) {
  return (await db.prepare('SELECT num, file, recorded_at FROM messages WHERE hidden_at IS NULL ORDER BY recorded_at DESC, num DESC').all()).results;
}

async function lastHidden(db) {
  return db.prepare('SELECT num, file FROM messages WHERE hidden_at IS NOT NULL ORDER BY hidden_at DESC, num DESC LIMIT 1').first();
}

// ---------- the student ----------

// Key 3. `back(before)` returns to her main menu.
export async function studentMessagesStart(env, state, back) {
  const list = await activeMessages(env.DB);
  if (!list.length) return back([t(state.lang, 'msgNone')]);
  state.msgs = list.map((m) => m.file);
  state.msgAt = 0;
  return studentAsk(state, [t(state.lang, list.length === 1 ? 'msgOne' : 'msgMany', { n: list.length })]);
}

function studentAsk(state, before = []) {
  const lang = state.lang;
  const more = state.msgAt < state.msgs.length - 1;
  return ask(state, 'msg', [
    ...before,
    recording(state.msgs[state.msgAt]),
    t(lang, 'msgAgain'),
    more && t(lang, 'msgNext'),
    t(lang, 'msgBack'),
  ], { allowed: [1, ...(more ? [2] : []), 0], allowEmpty: true, wait: 5 });
}

export function studentMessagesStep(state, value, back) {
  if (value === '1') return studentAsk(state);
  if (value === '0') return back();
  if (state.msgAt < state.msgs.length - 1) {
    state.msgAt += 1;
    return studentAsk(state);
  }
  return back();
}

// ---------- the teacher ----------

// Key 6 in her menu. `menu(before)` returns to the teacher's menu.
export async function teacherMessagesMenu(env, state, before = []) {
  const hidden = await lastHidden(env.DB);
  return ask(state, 'msgMenu', [...before, a('msgRec'), a('msgHear'), hidden && a('msgRestore'), a('back')],
    { allowed: [1, 2, ...(hidden ? [3] : [])], allowEmpty: true });
}

// The answer to the messages menu; null = back to her menu.
export async function teacherMessagesChoice(env, state, value, clock, menu) {
  if (value === '1') {
    const row = await env.DB.prepare('SELECT COALESCE(MAX(num), 0) + 1 AS n FROM messages').first();
    state.recNum = row.n;
    state.recFile = `${folderOf(env)}/${String(row.n).padStart(4, '0')}`;
    state.step = 'record';
    state.q += 1;
    // Record into the file the Worker chose. Yemot's own menu after recording (listen / save /
    // record again) is kept; hanging up before the end saves nothing (field 7 = no), so a row in
    // `messages` always has a file [לאמת on the real line].
    const [folder, name] = [folderOf(env), state.recFile.slice(folderOf(env).length + 1)];
    return `read=${say([a('recAsk')])}=q${state.q},no,record,${folder},${name},,no,no,,`;
  }
  if (value === '2') {
    state.msgs = (await activeMessages(env.DB)).map((m) => ({ num: m.num, file: m.file, at: m.recorded_at }));
    state.msgAt = 0;
    return teacherAsk(state, clock, menu);
  }
  if (value === '3') {
    const hidden = await lastHidden(env.DB);
    if (!hidden) return menu();
    state.restore = hidden.num;
    return ask(state, 'msgRestoreConfirm', [a('msgRestoreIntro'), recording(hidden.file), a('msgRestoreAsk'), a('askBack')],
      { allowed: [1, 2], allowEmpty: true });
  }
  return menu();
}

function recordedWhen(iso, today) {
  const day = israelNow(new Date(iso)).date;
  return day === today ? 'היום' : 'ב' + dayText('he', day, today);
}

function teacherAsk(state, clock, menu, before = []) {
  if (!state.msgs.length) return menu([...before, a('msgNoneLeft')]);
  const m = state.msgs[state.msgAt];
  const more = state.msgAt < state.msgs.length - 1;
  return ask(state, 'msgItem', [
    ...before,
    a('msgItem', { n: state.msgAt + 1, total: state.msgs.length, day: recordedWhen(m.at, clock.date) }),
    recording(m.file),
    a('msgDelete'),
    a('msgAgain'),
    more && a('msgNext'),
    a('back'),
  ], { allowed: [1, 2, ...(more ? [3] : [])], allowEmpty: true });
}

export async function teacherMessagesStep(env, ctx, state, value, clock, nowIso, menu) {
  switch (state.step) {
    case 'record':
      // Back from recording: the file is there. INSERT OR IGNORE: a repeated request adds nothing.
      await env.DB.prepare('INSERT OR IGNORE INTO messages (num, file, recorded_at) VALUES (?1, ?2, ?3)')
        .bind(state.recNum, state.recFile, nowIso).run();
      note(env, ctx, state, 'msg_record', { num: state.recNum, file: state.recFile });
      // A tzintuk to everyone? Asked every time; nothing pressed = no tzintuk.
      return ask(state, 'msgTzintuk', [a('recSaved'), a('msgTzAsk', { n: await activeCount(env.DB, clock.date) }), a('msgTzNo')],
        { allowed: [1, 2], allowEmpty: true });

    case 'msgTzintuk':
      if (value !== '1') return menu([a('msgTzNone')]);
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(newMessage(env, clock.date, state.recNum));
      note(env, ctx, state, 'msg_tzintuk', { num: state.recNum });
      return menu([a('msgTzSent')]);

    case 'msgItem': {
      const m = state.msgs[state.msgAt];
      if (value === '1') {
        await env.DB.prepare('UPDATE messages SET hidden_at = ?2 WHERE num = ?1 AND hidden_at IS NULL').bind(m.num, nowIso).run();
        note(env, ctx, state, 'msg_delete', { num: m.num });
        state.msgs.splice(state.msgAt, 1);
        if (state.msgAt >= state.msgs.length) return menu([a('msgDeleted')]);
        return teacherAsk(state, clock, menu, [a('msgDeleted')]);
      }
      if (value === '2') return teacherAsk(state, clock, menu);
      if (value === '3' && state.msgAt < state.msgs.length - 1) {
        state.msgAt += 1;
        return teacherAsk(state, clock, menu);
      }
      return menu();
    }

    case 'msgRestoreConfirm':
      if (value !== '1') return menu();
      await env.DB.prepare('UPDATE messages SET hidden_at = NULL WHERE num = ?1').bind(state.restore).run();
      note(env, ctx, state, 'msg_restore', { num: state.restore });
      return menu([a('msgRestored')]);

    default:
      return menu();
  }
}

export const TEACHER_MESSAGE_STEPS = ['record', 'msgTzintuk', 'msgItem', 'msgRestoreConfirm'];
