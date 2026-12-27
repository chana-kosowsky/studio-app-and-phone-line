// Helpers shared by the student's call (call.js) and the teacher's menu (admin.js).
import { read, say } from './protocol.js';
import { loadWindow, classesInWindow } from './lessons.js';
import { t } from './words.js';

// A question: the next input name (q1, q2, ...) and what the next request will be about.
export function ask(state, step, sentences, opts) {
  state.q += 1;
  state.step = step;
  return read(say(sentences), 'q' + state.q, opts);
}

export const keys = (n) => Array.from({ length: n }, (_, i) => i + 1);

// What is kept of a class read out, to find it again on the next request.
export const brief = (c) => ({ classId: c.classId, date: c.date, when: c.when, time: c.time });

export async function classesNow(env, clock) {
  return classesInWindow(await loadWindow(env.DB, clock.date));
}

// The class again, as it is now (another caller may have changed it since it was read out).
export async function fresh(db, pick, clock) {
  const list = classesInWindow(await loadWindow(db, clock.date));
  return list.find((c) => c.classId === pick.classId && c.date === pick.date) || null;
}

// One page of a list of classes: up to `size` items on keys 1..size, 0 for the next page.
export function page(list, pageNo, size = 8) {
  const p = pageNo * size < list.length ? pageNo : 0;
  const shown = list.slice(p * size, p * size + size);
  return { p, shown, more: list.length > (p + 1) * size };
}

// The first question of a student's call (also of the teacher's demo of it).
export function languageQuestion(state) {
  return ask(state, 'lang', [t('he', 'chooseLang'), t('he', 'chooseLangKeys'), t('en', 'chooseLangKeys')],
    { allowed: [1, 2], allowEmpty: true, wait: 5 });
}
