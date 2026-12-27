// The password of the upload page and the log page, with a limit on guessing: after MAX_TRIES
// wrong passwords from one internet address, that address is refused for WINDOW_MIN minutes, even
// with the right password. Other addresses are not affected, so nobody can lock the teacher out.
import { samePassword } from './upload.js';
import { logEvent } from './log.js';

export const MAX_TRIES = 10;
export const WINDOW_MIN = 15;

// null when the password is right; otherwise the answer to send back (401 or 429).
export async function refusePassword(request, env, header, now = new Date()) {
  const who = addressOf(request);
  const cutoff = new Date(now.getTime() - WINDOW_MIN * 60e3).toISOString();
  // Counted before the password is checked, in one step: many guesses sent together all count.
  const [, counted] = await env.DB.batch([
    env.DB.prepare('DELETE FROM password_tries WHERE since <= ?1').bind(cutoff),
    env.DB.prepare(`INSERT INTO password_tries (who, n, since) VALUES (?1, 1, ?2)
      ON CONFLICT (who) DO UPDATE SET n = n + 1 RETURNING n`).bind(who, now.toISOString()),
  ]);
  const n = counted.results[0].n;
  if (n > MAX_TRIES) {
    if (n === MAX_TRIES + 1) await logEvent(env, null, { kind: 'password_locked', detail: { address: who } });
    return answer('locked', 429);
  }
  if (samePassword(request.headers.get(header), env.UPLOAD_PASSWORD)) {
    await env.DB.prepare('DELETE FROM password_tries WHERE who = ?1').bind(who).run();
    return null;
  }
  await new Promise((r) => setTimeout(r, 1000)); // slows down guessing
  return answer('password', 401);
}

// Cloudflare sets this header itself; a visitor cannot fake it. One home can use many IPv6
// addresses, all with the same first four groups, so only those are kept.
export function addressOf(request) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (!ip.includes(':')) return ip;
  const [left, right] = ip.toLowerCase().split('::');
  const a = left ? left.split(':') : [];
  const b = right ? right.split(':') : [];
  const all = right === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

function answer(error, status) {
  return new Response(JSON.stringify({ ok: false, error }), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
