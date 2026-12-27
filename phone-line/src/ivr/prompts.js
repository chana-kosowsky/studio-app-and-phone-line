// The line's fixed sentences, recorded by the teacher.
// She records them by phone: her menu, key 8, one sentence after another (the line first says
// when the sentence is heard and reads it in the computer voice). A recorded sentence is played
// from its file everywhere a student hears it; one she did not record (or deleted) stays in the
// computer voice. Sentences with a name, a date or a number are never recorded.
//
// How it works: the answers are built as before, in TTS. Just before an answer goes to a
// student, applyRecordings() swaps every TTS piece that is exactly a recorded sentence for its
// file, and puts the opening sound (OPENING_SOUND) before the opening sentence.
// The teacher's own menu is never swapped (she hears what to say, not her recording).
import { tts, say, recording } from './protocol.js';
import { t, a } from './words.js';
import { ask } from './steps.js';
import { note } from '../log.js';

const DEFAULT_FOLDER = '/8';
export const promptsFolder = (env) => String(env.PROMPTS_FOLDER || DEFAULT_FOLDER).replace(/\/+$/, '');

// In the order the teacher records them. `when`: said to her before the sentence (no punctuation).
export const PROMPTS = [
  { lang: 'he', key: 'chooseLang', when: 'הפתיחה בתחילת כל שיחה' },
  { lang: 'he', key: 'chooseLangKeys', when: 'אחרי הפתיחה' },
  { lang: 'en', key: 'chooseLangKeys', when: 'אחרי הפתיחה באנגלית' },
  { lang: 'he', key: 'menu', when: 'בתפריט הראשי' },
  { lang: 'he', key: 'menu2', when: 'בתפריט הראשי' },
  { lang: 'he', key: 'menu3', when: 'בתפריט הראשי' },
  { lang: 'he', key: 'cancelConfirmBack', when: 'בשאלת האישור לפני ביטול שיעור' },
  { lang: 'he', key: 'back', when: 'בסוף כל רשימת שיעורים' },
  { lang: 'he', key: 'makeupMore', when: 'כשיש יותר משמונה שיעורים ברשימה' },
  { lang: 'he', key: 'makeupFull', when: 'בסוף רשימת שיעורי ההשלמה' },
  { lang: 'he', key: 'fullIntro', when: 'לפני רשימת השיעורים המלאים' },
  { lang: 'he', key: 'cancelNone', when: 'כשמתאמנת רוצה לבטל ואין לה שיעורים' },
  { lang: 'he', key: 'makeupNone', when: 'כשאין מקום פנוי לשיעור השלמה' },
  { lang: 'he', key: 'fullNone', when: 'כשאין שיעורים מלאים' },
  { lang: 'he', key: 'cancelTooLate', when: 'כשמתאמנת מנסה לבטל אחרי הזמן' },
  { lang: 'he', key: 'makeupTaken', when: 'כשמישהי אחרת תפסה את המקום האחרון באותו רגע' },
  { lang: 'he', key: 'fullNowOpen', when: 'כשמתאמנת ביקשה צינתוק ובינתיים התפנה מקום' },
  { lang: 'he', key: 'msgOne', when: 'לפני ההודעה כשיש הודעה אחת' },
  { lang: 'he', key: 'msgNone', when: 'כשמתאמנת מקישה 3 ואין הודעות' },
  { lang: 'he', key: 'msgAgain', when: 'אחרי כל הודעה' },
  { lang: 'he', key: 'msgNext', when: 'אחרי הודעה כשיש עוד הודעות' },
  { lang: 'he', key: 'msgBack', when: 'אחרי כל הודעה' },
  { lang: 'he', key: 'makeupNoRight', when: 'כשמתאמנת רוצה השלמה ולא ביטלה שיעור' },
  { lang: 'he', key: 'makeupRule', when: 'אחרי המשפט הקודם' },
  { lang: 'he', key: 'notRegisteredHelp', when: 'בקו המידע כשמתקשרים ממספר שלא רשום' },
  { lang: 'he', key: 'infoMenu1', when: 'בתפריט של קו המידע' },
  { lang: 'he', key: 'infoMenu2', when: 'בתפריט של קו המידע' },
  { lang: 'he', key: 'infoHidden', when: 'בקו המידע כשהמספר חסוי' },
  { lang: 'he', key: 'infoBye', when: 'בסוף התפריט של קו המידע' },
  { lang: 'he', key: 'infoScheduleIntro', when: 'לפני מערכת השעות בקו המידע' },
  { lang: 'he', key: 'cbAsk', when: 'כשמשאירים שם בקו המידע' },
  { lang: 'he', key: 'cbThanks', when: 'אחרי שהשאירו שם' },
  { lang: 'he', key: 'cbAlready', when: 'כשמי שכבר השאירה שם מנסה שוב' },
  { lang: 'he', key: 'infoGoodbye', when: 'בסוף שיחה בקו המידע' },
  { lang: 'he', key: 'menu4Many', when: 'בתפריט הראשי כשיש כמה שיעורים פתוחים להרשמה' },
  { lang: 'he', key: 'specialCancelRule', when: 'לפני הרשמה לשיעור מיוחד' },
  { lang: 'he', key: 'hypoNoCancel', when: 'לפני הרשמה להיפופרסיב' },
  { lang: 'he', key: 'specialYes', when: 'לפני הרשמה לשיעור מיוחד או להיפופרסיב' },
  { lang: 'he', key: 'specialFull', when: 'כשמנסים להירשם לשיעור מלא' },
  { lang: 'he', key: 'specialClosed', when: 'כשמנסים להירשם וההרשמה נסגרה' },
  { lang: 'he', key: 'takeBackPast', when: 'כשמתאמנת רוצה לחזור לשיעור שביטלה אחרי שכבר השלימה אותו' },
].map((p) => ({ ...p, id: `${p.lang}_${p.key}` }));

// What the teacher records by phone (key 8): the Hebrew sentences and "For English press 2".
export const PHONE_PROMPTS = PROMPTS.slice();

// The English sentences too: recorded on a computer and uploaded as
// files, not by phone. The same sentences as the Hebrew ones, in the same order. Not "chooseLang":
// the opening is always in Hebrew.
PROMPTS.push(...PHONE_PROMPTS.filter((p) => p.lang === 'he' && p.key !== 'chooseLang' && p.key !== 'chooseLangKeys')
  .map((p) => ({ lang: 'en', key: p.key, when: p.when, id: 'en_' + p.key })));

export async function recordedPrompts(db) {
  return (await db.prepare('SELECT id, file FROM prompts').all()).results;
}

// The answer with recorded sentences played from their files (see the top of the file).
export function applyRecordings(body, rows, env) {
  const byText = new Map();
  for (const r of rows) {
    const p = PROMPTS.find((x) => x.id === r.id);
    if (p) byText.set(tts(t(p.lang, p.key)), 'f-' + r.file);
  }
  const opening = tts(t('he', 'chooseLang'));
  const sound = env.OPENING_SOUND ? 'f-' + String(env.OPENING_SOUND).replace(/[^\w/]/g, '') : null;
  if (!byText.size && !sound) return body;
  const swap = (prompt) => prompt.split('.').flatMap((part) => {
    const out = byText.get(part) || part;
    return part === opening && sound ? [sound, out] : [out];
  }).join('.');
  return body.split('&').map((cmd) => {
    const m = /^(read|id_list_message)=([^=]*)(.*)$/s.exec(cmd);
    return m ? `${m[1]}=${swap(m[2])}${m[3]}` : cmd;
  }).join('&');
}

// ---------- the teacher's menu, key 8 ----------

export async function promptsStart(env, state) {
  const rows = await recordedPrompts(env.DB);
  const done = new Set(rows.map((r) => r.id));
  const first = PHONE_PROMPTS.findIndex((p) => !done.has(p.id));
  state.pAt = first === -1 ? 0 : first;
  return promptAsk(env, state, [a(first === -1 ? 'pAllDone' : done.size ? 'pContinue' : 'pIntro', { n: done.size })]);
}

async function promptAsk(env, state, before = []) {
  const p = PHONE_PROMPTS[state.pAt];
  const row = await env.DB.prepare('SELECT file FROM prompts WHERE id = ?1').bind(p.id).first();
  const more = state.pAt < PHONE_PROMPTS.length - 1;
  return ask(state, 'pItem', [
    ...before,
    a('pItem', { n: state.pAt + 1, total: PHONE_PROMPTS.length, when: p.when }),
    a('pSentence'),
    t(p.lang, p.key),
    a(row ? 'pHasRecording' : 'pNoRecording'),
    a('pRecord'),
    row && a('pListen'),
    more && a('pNext'),
    row && a('pDelete'),
    a('back'),
  ], { allowed: [1, ...(row ? [2] : []), ...(more ? [3] : []), ...(row ? [4] : [])], allowEmpty: true });
}

// Answers in the prompts part of the teacher's menu. `menu(before)` returns to her menu.
export async function promptsStep(env, ctx, state, value, nowIso, menu) {
  const db = env.DB;
  const p = PHONE_PROMPTS[state.pAt];
  switch (state.step) {
    case 'pItem': {
      if (value === '1') {
        state.step = 'pRecording';
        state.q += 1;
        // Recorded under the sentence's own name; Yemot's menu after recording (listen / save /
        // record again) is kept; hanging up before the end saves nothing [לאמת on the real line].
        return `read=${say([a('pRecordAsk')])}=q${state.q},no,record,${promptsFolder(env)},${p.id},,no,no,,`;
      }
      if (value === '2') {
        const row = await db.prepare('SELECT file FROM prompts WHERE id = ?1').bind(p.id).first();
        return promptAsk(env, state, row ? [a('pYourRecording'), recording(row.file)] : []);
      }
      if (value === '3' && state.pAt < PHONE_PROMPTS.length - 1) {
        state.pAt += 1;
        return promptAsk(env, state);
      }
      if (value === '4') {
        await db.prepare('DELETE FROM prompts WHERE id = ?1').bind(p.id).run();
        note(env, ctx, state, 'prompt_delete', { id: p.id });
        return promptAsk(env, state, [a('pDeleted')]);
      }
      return menu();
    }
    case 'pRecording': {
      await db.prepare('INSERT OR REPLACE INTO prompts (id, file, recorded_at) VALUES (?1, ?2, ?3)')
        .bind(p.id, `${promptsFolder(env)}/${p.id}`, nowIso).run();
      note(env, ctx, state, 'prompt_record', { id: p.id });
      if (state.pAt < PHONE_PROMPTS.length - 1) {
        state.pAt += 1;
        return promptAsk(env, state, [a('pSaved')]);
      }
      return menu([a('pSaved'), a('pAllDone')]);
    }
    default:
      return menu();
  }
}

export const PROMPT_STEPS = ['pItem', 'pRecording'];
