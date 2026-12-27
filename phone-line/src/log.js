// The line's event log. Two layers:
//   1. events table in D1, kept a year: the things worth asking about later (a cancellation, a
//      make-up, the teacher's changes, a tzintuk, an error). Seen on /logs/ (handleLogs below).
//   2. console.log, kept 3 days in Cloudflare's Workers Logs: every step of every call (trace()).
// Writing the log never breaks the line: a failed write is only a console line.
import { refusePassword } from './password-guard.js';

export const KEEP_DAYS = 365;

// kind -> level when not given. Anything not listed is 'info'.
const LEVEL = {
  error: 'error', tzintuk_failed: 'error',
  unknown_caller: 'warn', admin_code_wrong: 'warn', admin_locked: 'warn', cancel_late: 'warn',
  makeup_taken: 'warn', makeup_no_right: 'warn', takeback_blocked: 'warn', special_full: 'warn', special_closed: 'warn', special_cancel_late: 'warn', upload_password: 'warn', password_locked: 'warn', upload_invalid: 'warn', tzintuk_skipped: 'warn',
};

// Writes one event. With ctx, the write runs after the answer to the line (waitUntil) and this
// returns at once; without ctx (tests, tzintuk already in waitUntil) it returns the write to await.
export function logEvent(env, ctx, { kind, level, callId = '', phone = '', name = '', detail = {}, at } = {}) {
  const row = {
    at: at || new Date().toISOString(),
    kind: String(kind || 'unknown'),
    level: level || LEVEL[kind] || 'info',
    callId: String(callId || ''), phone: String(phone || ''), name: String(name || ''),
    detail: JSON.stringify(detail || {}),
  };
  console.log(JSON.stringify({ event: row.kind, level: row.level, callId: row.callId, phone: row.phone, detail: detail || {} }));
  if (!env || !env.DB) return Promise.resolve();
  const p = env.DB.prepare('INSERT INTO events (at, kind, level, call_id, phone, name, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(row.at, row.kind, row.level, row.callId, row.phone, row.name, row.detail).run()
    .catch((e) => console.error('event log write failed', String(e)));
  if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(p); return Promise.resolve(); }
  return p;
}

// An event inside a call: who is calling comes from the call's state.
export function note(env, ctx, state, kind, detail = {}, level) {
  if (state.demo) return Promise.resolve(); // the teacher's demo saves nothing, and logs nothing
  const teacher = state.role === 'admin';
  return logEvent(env, ctx, {
    kind, level, detail, callId: state.callId, phone: state.phone,
    name: teacher ? 'המורה' : state.name,
  });
}

// A class in the log: its date and time as the studio knows them.
export const classDetail = (c) => ({ classId: c.classId, date: c.when || c.date, time: c.time });

// Every request of a call, in Workers Logs only (3 days): enough to follow one call key by key.
export function trace(fields) {
  console.log(JSON.stringify({ trace: 'call', ...fields }));
}

// One step of a call in the events table (the log must show what happened
// in a call even when nothing changed): the question that was asked, what she pressed, and what
// the line said back, in words. Kind 'step': shown only in one call's view ("כל השיחה").
// The teacher's code is never written; her demo logs nothing (like note()).
export function stepLog(env, ctx, state, { asked, pressed, body }) {
  if (!state || state.demo) return Promise.resolve();
  return logEvent(env, ctx, {
    kind: 'step', callId: state.callId, phone: state.phone,
    name: state.role === 'admin' ? 'המורה' : state.name || '',
    detail: { asked, pressed: asked === 'code' ? '****' : pressed, said: spoken(body) },
  });
}

// An answer to Yemot, as words: [text, '[הקלטה /3/0001]', '[ניתוק]', ...].
// Taken before recordings replace the fixed sentences, so it is always the sentence itself.
export function spoken(body) {
  const out = [];
  const part = (p) => {
    if (!p) return;
    if (p.startsWith('t-')) out.push(p.slice(2));
    else if (p.startsWith('f-')) out.push(`[הקלטה ${p.slice(2)}]`);
    else out.push(`[${p}]`);
  };
  for (const cmd of String(body || '').split('&')) {
    const m = /^(read|id_list_message)=([^=]*)(=.*)?$/s.exec(cmd);
    if (m) {
      m[2].split('.').forEach(part);
      if (m[1] === 'read' && /^=[^,]*,[^,]*,record,/.test(m[3] || '')) out.push('[הקלטה]');
    } else if (cmd === 'go_to_folder=hangup') out.push('[ניתוק]');
    else if (cmd.startsWith('go_to_folder=')) out.push(`[מעבר לשלוחה ${cmd.slice(13)}]`);
  }
  return out;
}

// An error, short enough for a row and still useful: the message and the first lines of the stack.
export function errorDetail(e, extra = {}) {
  const stack = String((e && e.stack) || e || '').split('\n').slice(0, 6).join('\n');
  return { message: String((e && e.message) || e || ''), stack, ...extra };
}

export async function pruneEvents(db, nowIso) {
  await db.prepare('DELETE FROM events WHERE at < ?1').bind(new Date(Date.parse(nowIso) - KEEP_DAYS * 864e5).toISOString()).run();
}

// ---------- the /logs/ page's data ----------
// GET /api/logs?kind=a,b&level=...&phone=...&call=...&before=<id>&limit=100, header x-logs-password.
// Newest first; `before` is the smallest id of the page already shown (the next page).
// One call (callId): oldest first, as it happened, with its steps; `after` is the largest id shown.
// Without callId the steps of calls are left out (kind 'step', stepLog()).
export async function listEvents(db, { kind = '', level = '', phone = '', callId = '', before = 0, after = 0, limit = 100 } = {}) {
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', '?' + params.length)); };
  const kinds = String(kind || '').split(',').filter(Boolean).slice(0, 20);
  if (kinds.length) {
    const marks = kinds.map((k) => { params.push(k); return '?' + params.length; });
    where.push(`kind IN (${marks.join(', ')})`);
  }
  if (callId) add('call_id = ?', callId);
  else if (!kinds.includes('step')) where.push("kind <> 'step'");
  if (level) add('level = ?', level);
  if (phone) add('phone LIKE ?', '%' + phone + '%');
  if (before > 0 && !callId) add('id < ?', before);
  if (after > 0 && callId) add('id > ?', after);
  const n = Math.min(Math.max(Number(limit) || 100, 1), 500);
  params.push(n + 1);
  const sql = `SELECT id, at, kind, level, call_id, phone, name, detail FROM events
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id ${callId ? 'ASC' : 'DESC'} LIMIT ?${params.length}`;
  const rows = (await db.prepare(sql).bind(...params).all()).results;
  const more = rows.length > n;
  const list = rows.slice(0, n).map((r) => ({ ...r, detail: safeJson(r.detail) }));
  return { events: list, next: more ? list[list.length - 1].id : 0 };
}

const safeJson = (s) => { try { return JSON.parse(s); } catch { return {}; } };

export async function handleLogs(request, env) {
  if (request.method !== 'GET') return json({ ok: false, error: 'method' }, 405);
  const refused = await refusePassword(request, env, 'x-logs-password');
  if (refused) return refused;
  const q = new URL(request.url).searchParams;
  const digits = (q.get('phone') || '').replace(/\D/g, '');
  const r = await listEvents(env.DB, {
    kind: (q.get('kind') || '').replace(/[^a-z_,]/g, ''),
    callId: (q.get('call') || '').slice(0, 100),
    level: ['info', 'warn', 'error'].includes(q.get('level')) ? q.get('level') : '',
    phone: digits,
    before: Number(q.get('before')) || 0,
    after: Number(q.get('after')) || 0,
    limit: Number(q.get('limit')) || 100,
  });
  return json({ ok: true, ...r });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
