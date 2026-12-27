// The Yemot HaMashiach "api" extension protocol.
// A request carries the call's parameters (query string, or a form body with api_url_post=yes);
// the answer is plain text commands joined by '&', with at most one read=, always last.

// All parameters of a request. Yemot sends every value collected so far in the call; a name
// can appear more than once, and the last one counts.
export async function readParams(request) {
  const url = new URL(request.url);
  const params = new URLSearchParams(url.search);
  if (request.method === 'POST') {
    const type = request.headers.get('content-type') || '';
    const body = await request.text();
    if (body && !type.includes('json')) for (const [k, v] of new URLSearchParams(body)) params.append(k, v);
  }
  return params;
}

export function last(params, name) {
  const all = params.getAll(name);
  return all.length ? all[all.length - 1] : undefined;
}

// Caller ID -> the Israeli form the studio app stores ('05...', '0X...'). '' when hidden or odd.
export function normalizePhone(raw) {
  let p = String(raw || '').replace(/[^\d+]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00972')) p = '0' + p.slice(5);
  else if (p.startsWith('972')) p = '0' + p.slice(3);
  return /^0\d{8,9}$/.test(p) ? p : '';
}

// One spoken text (TTS). Yemot uses . - " ' & | as separators, and = , inside read=: never in a text.
export function tts(s) {
  return 't-' + String(s).replace(/[.\-"'&|=,:]/g, ' ').replace(/\s+/g, ' ').trim();
}

// A recorded file among the sentences, e.g. recording('/3/0007') -> f-/3/0007 (no extension).
export function recording(path) {
  return { file: String(path).replace(/[^\w/]/g, '') };
}

// Several sentences, each spoken in turn (or a recording(), played). Empty ones are left out.
export function say(sentences) {
  return sentences
    .filter((s) => s && (typeof s === 'object' || String(s).trim()))
    .map((s) => (typeof s === 'object' ? 'f-' + s.file : tts(s)))
    .join('.');
}

// read=<what to play>=<input fields>. Field order as yemot-router2 builds it:
// name, use existing, max digits, min digits, seconds to wait, playback mode, block *, block 0,
// replace char, allowed keys, tries, allow empty, value when empty, keyboard lock.
export function read(prompt, name, { max = 1, min = 1, wait = 10, allowed = [], allowEmpty = false } = {}) {
  const fields = [name, 'no', max, min, wait, 'No', 'yes', 'no', '', allowed.join('.'), '', allowEmpty ? 'Ok' : '', allowEmpty ? 'None' : '', ''];
  return `read=${prompt}=${fields.join(',')}`;
}

export function play(prompt) {
  return `id_list_message=${prompt}`;
}

export const HANGUP = 'go_to_folder=hangup';

export function goTo(folder) {
  return `go_to_folder=${folder}`;
}

export function answer(...commands) {
  return commands.filter(Boolean).join('&');
}

export function textResponse(body) {
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
