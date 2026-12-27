// Simulates a phone call on this computer, with the line's own code (src/ivr/call.js) and a local
// in-memory D1 loaded with a list file the studio app saved. Nothing is sent to the live line.
// What is not simulated: Yemot itself (the voice, the recordings, timing).
//
//   node scripts/simulate-call.mjs <list.json> <phone> [keys...] [--sql "<statement>"]... [--at 2026-12-08T10:00]
//
// keys: what she presses, one per question ("1", "2", ... ; "-" = presses nothing).
// --sql: run before the call, for what was done on the live line (e.g. her cancellation).
// Prints, for each step, what the line says and which keys it accepts, then the log of the call.
import fs from 'node:fs';
import path from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { statements } from '../src/upload.js';
import { handleCall } from '../src/ivr/call.js';

const args = process.argv.slice(2);
const sqls = [];
let at = null;
const rest = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--sql') sqls.push(args[++i]);
  else if (args[i] === '--at') at = args[++i];
  else rest.push(args[i]);
}
const [file, phone, ...keys] = rest;
if (!file || !phone) {
  console.log('usage: node scripts/simulate-call.mjs <list.json> <phone> [keys...] [--sql "..."] [--at YYYY-MM-DDTHH:MM]');
  process.exit(1);
}
// --at is Israel time; winter = UTC+2 (enough for a simulation).
const now = at ? new Date(Date.parse(at + ':00Z') - 2 * 3600e3) : new Date();

// The line's own log lines (JSON) are left out of the printed call.
const print = console.log;
console.log = (...x) => { if (!String(x[0]).startsWith('{')) print(...x); };

const proxy = await getPlatformProxy({ persist: false });
const db = proxy.env.DB;
try {
  const schema = fs.readdirSync('schema').filter((f) => f.endsWith('.sql')).sort()
    .flatMap((f) => fs.readFileSync(path.join('schema', f), 'utf8').replace(/--[^\n]*/g, '').split(';'))
    .map((s) => s.trim()).filter(Boolean);
  for (const sql of schema) await db.prepare(sql).run();
  const list = statements(JSON.parse(fs.readFileSync(file, 'utf8')), now.toISOString());
  await db.batch(list.map((s) => db.prepare(s.sql).bind(...s.params)));
  for (const sql of sqls) await db.prepare(sql).run();

  const env = { DB: db, MESSAGES_FOLDER: '/3' };
  const answers = [];
  const waits = [];
  let expected = null;
  const send = async (value) => {
    if (value !== undefined) answers.push([expected, value === '-' ? 'None' : value]);
    const body = new URLSearchParams([['ApiCallId', 'sim-1'], ['ApiPhone', phone], ['ApiTime', String(Math.floor(now / 1000))], ...answers]);
    const req = new Request('https://line.local/ivr/x', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    const raw = await (await handleCall(req, env, { waitUntil: (p) => waits.push(p) }, { now })).text();
    const read = /(?:^|&)read=([^=]*)=([^,]*),(?:[^,]*,){8}([^,]*)/.exec(raw);
    expected = read ? read[2] : null;
    const said = raw.split('&').flatMap((c) => {
      const m = /^(?:read|id_list_message)=([^=]*)/.exec(c);
      if (m) return m[1].split('.').map((p) => (p.startsWith('t-') ? p.slice(2) : `[${p}]`));
      if (c === 'go_to_folder=hangup') return ['[ניתוק]'];
      return c.startsWith('go_to_folder=') ? [`[${c}]`] : [];
    });
    return { said, keys: read ? read[3] : '' };
  };

  let r = await send();
  console.log('\n=== תחילת השיחה');
  r.said.forEach((s) => console.log('  ' + s));
  for (const k of keys) {
    r = await send(k);
    console.log(`\n=== הקישה ${k === '-' ? '(כלום)' : k}`);
    r.said.forEach((s) => console.log('  ' + s));
    if (r.keys) console.log(`  (מקשים: ${r.keys})`);
  }
  await Promise.allSettled(waits);
  const ev = (await db.prepare("SELECT kind, detail FROM events WHERE kind <> 'step' ORDER BY id").all()).results;
  console.log('\n=== ביומן');
  for (const e of ev) console.log(`  ${e.kind} ${e.detail}`);
} finally {
  await proxy.dispose();
}
