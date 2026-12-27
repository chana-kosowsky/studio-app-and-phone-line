// Shared by the call tests: a local in-memory D1 with the schema, the studio's list uploaded
// before every test, and a simulated Yemot call. Not a test file itself (no .test.js).
// Fixed clock: Sunday 22/11/2026, 10:00 in Israel.
import { before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { getPlatformProxy } from 'wrangler';
import { statements } from '../../src/upload.js';
import { handleCall } from '../../src/ivr/call.js';

const require = createRequire(import.meta.url);
const lineExport = require('../../../studio-app/src/renderer/line-export.js');
const model = require('../../../studio-app/src/renderer/model.js');

export const TODAY = '2026-11-22';
export const NOW = new Date('2026-11-22T08:00:00Z'); // 10:00 in Israel
export const at = (hhmm) => new Date(`2026-11-22T${String(Number(hhmm.slice(0, 2)) - 2).padStart(2, '0')}:${hhmm.slice(3)}:00Z`);

// The studio's data: default 14 classes (c1 Sun 09:15 ... c14 Thu 20:30, 7 places each).
export function studioData() {
  const d = model.createInitialData();
  d.createdAt = '2026-01-01T00:00:00Z';
  const st = (id, name, phone, classIds, extra = {}) => d.students.push({
    id, name, phone, phone2: '', periods: [{ planId: 'monthly', from: '2026-01-01', to: '' }],
    enrollments: classIds.map((classId) => ({ classId, from: '2026-01-01', to: '' })), ...extra,
  });
  st('dana', 'דנה', '0501111111', ['c5', 'c13']);         // Mon 20:30, Thu 09:15
  st('rina', 'רינה', '0502222222', ['c2']);               // Sun 20:30
  st('leah', 'לאה', '0509999999', []);                    // no regular class
  for (let i = 1; i <= 7; i++) st('f' + i, 'מלאה ' + i, '05030000' + String(i).padStart(2, '0'), ['c8']); // Tue 20:30 full
  st('gone', 'עזבה', '0500000010', ['c2'], { periods: [{ planId: 'monthly', from: '2026-01-01', to: '2026-11-01' }] });
  d.classChanges = [
    { id: 'x1', classId: 'c5', date: '2026-11-23', type: 'move', newDate: '2026-11-24', newTime: '19:00' },
    { id: 'x2', classId: 'c13', date: '2026-11-26', type: 'cancel' },
  ];
  return d;
}

let proxy;
export let db;
export let env;

function schemaStatements() {
  return fs.readdirSync('schema').filter((f) => f.endsWith('.sql')).sort()
    .flatMap((f) => fs.readFileSync(path.join('schema', f), 'utf8').replace(/--[^\n]*/g, '').split(';'))
    .map((s) => s.trim()).filter(Boolean);
}

before(async () => {
  proxy = await getPlatformProxy({ persist: false });
  db = proxy.env.DB;
  for (const sql of schemaStatements()) await db.prepare(sql).run();
  env = { DB: db, MESSAGES_FOLDER: '/3', ADMIN_PHONES: '0521234567, 0779999999', ADMIN_CODE: '4321' };
});
// What calls left running after their answer (waitUntil: log writes, tzintukim). Settled before the
// next test clears the tables, and before the local D1 closes: a write still in flight then made a
// later test fail or hang.
const pending = [];
const settle = async () => { while (pending.length) await Promise.allSettled(pending.splice(0)); };
after(async () => { await settle(); await proxy.dispose(); });

beforeEach(async () => {
  await settle();
  for (const tb of ['cancellations', 'bookings', 'waitlist', 'admin_changes', 'call_state', 'messages', 'prompts', 'events', 'line_students', 'callbacks', 'special_classes', 'special_signups', 'special_state', 'class_rosters', 'password_tries']) await db.prepare(`DELETE FROM ${tb}`).run();
  await uploadStudio(studioData());
});

// The studio's list, uploaded as the upload page does.
export async function uploadStudio(data) {
  const file = lineExport.buildLineExport(data, TODAY, { now: '2026-11-22T07:00:00Z' });
  const list = statements(file, '2026-11-22T07:30:00Z');
  await db.batch(list.map((s) => db.prepare(s.sql).bind(...s.params)));
}

// A call as Yemot makes it: every request repeats all the answers collected so far.
let callNo = 0;
export const spokenAll = [];
export function newCall(phone, now = NOW) {
  const id = 'call-' + ++callNo;
  const answers = [];
  let expected = null;
  const waits = [];
  return {
    id,
    waits,
    async send(value, { repeat = false } = {}) {
      if (value !== undefined && !repeat) answers.push([expected, value]);
      const body = new URLSearchParams([['ApiCallId', id], ['ApiPhone', phone], ['ApiTime', String(Math.floor(now / 1000))], ...answers]);
      const req = new Request('https://line.test/ivr/secret', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString(),
      });
      const res = await handleCall(req, env, { waitUntil: (p) => { waits.push(p); pending.push(p); } }, { now });
      const raw = await res.text();
      const r = parse(raw);
      if (r.input) expected = r.input;
      spokenAll.push(raw);
      return r;
    },
  };
}

// Reads Yemot commands back: what is said, what input is asked for, where the call goes.
export function parse(raw) {
  const out = { raw, say: [], input: null, allowed: [], hangup: false, goTo: null };
  for (const cmd of raw.split('&')) {
    const [name, prompt, fields] = cmd.split('=');
    if (name === 'read' || name === 'id_list_message') {
      out.say.push(...prompt.split('.').map((p) => p.replace(/^t-/, '')));
      if (name === 'read') {
        const f = fields.split(',');
        out.input = f[0];
        out.allowed = f[9] ? f[9].split('.') : [];
      }
    }
    if (name === 'go_to_folder') { if (prompt === 'hangup') out.hangup = true; else out.goTo = prompt; }
  }
  out.text = out.say.join(' | ');
  return out;
}

// Make-up rights (lessons.js): n cancellations of hers on past Sundays (15/11, 8/11, ...), each
// good for a make-up until a month later, so every class in the two weeks of the tests.
export async function giveRights(studentId, n = 1) {
  const dates = ['2026-11-15', '2026-11-08', '2026-11-01', '2026-10-25'];
  for (const date of dates.slice(0, n)) {
    await db.prepare("INSERT INTO cancellations VALUES (?1, 'c1', ?2, 'x')").bind(studentId, date).run();
  }
}

export const rows = async (sql, ...p) => (await db.prepare(sql).bind(...p).all()).results;

