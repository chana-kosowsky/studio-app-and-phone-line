// The teacher's recordings of the line's fixed sentences (prompts.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, env, newCall, rows } from './helpers.js';
import { PROMPTS, PHONE_PROMPTS, applyRecordings } from '../../src/ivr/prompts.js';
import { tts } from '../../src/ivr/protocol.js';
import { t } from '../../src/ivr/words.js';

const TEACHER = '0521234567';
const DANA = '0501111111';

async function promptsMenu() {
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  return { call, first: await call.send('8') };
}

test('every sentence on the list exists, has no name, date or number in it, and is said somewhere', () => {
  assert.equal(PROMPTS.length, 79);
  assert.equal(PHONE_PROMPTS.length, 41, 'the teacher records only the Hebrew ones by phone');
  assert.ok(PHONE_PROMPTS.every((p) => p.lang === 'he' || p.id === 'en_chooseLangKeys'));
  assert.equal(new Set(PROMPTS.map((p) => p.id)).size, PROMPTS.length);
  for (const p of PROMPTS) {
    const text = t(p.lang, p.key);
    assert.notEqual(text, p.key, p.id);
    assert.doesNotMatch(text, /\{/, p.id);
  }
  assert.equal(t('he', 'chooseLang'), 'הגעת לסטודיו הדגמה שלום וברוכה הבאה');
});

test('key 8: the line says when the sentence is heard, reads it, and offers to record', async () => {
  const { first } = await promptsMenu();
  assert.deepEqual(first.say.slice(1, 6), [
    'משפט 1 מתוך 41 נשמע הפתיחה בתחילת כל שיחה',
    'המשפט הוא',
    'הגעת לסטודיו הדגמה שלום וברוכה הבאה',
    'המשפט הזה נשמע עכשיו בקול ממוחשב',
    'להקלטה הקישי 1',
  ]);
  assert.match(first.say[0], /^כאן מקליטים את המשפטים/);
  assert.deepEqual(first.allowed, ['1', '3']);
});

test('recording a sentence: its own file name, kept only after it ended, then the next one', async () => {
  const { call } = await promptsMenu();
  const rec = await call.send('1');
  assert.match(rec.raw, /^read=t-אמרי את המשפט אחרי הצליל ובסיום הקישי סולמית=q\d+,no,record,\/8,he_chooseLang,,no,no,,$/);
  assert.equal((await rows('SELECT * FROM prompts')).length, 0);
  const next = await call.send(undefined, { repeat: true }); // back from recording, whatever Yemot sends
  assert.equal(next.say[0], 'ההקלטה נשמרה');
  assert.equal(next.say[1], 'משפט 2 מתוך 41 נשמע אחרי הפתיחה');
  assert.deepEqual(await rows('SELECT id, file FROM prompts'), [{ id: 'he_chooseLang', file: '/8/he_chooseLang' }]);
  // Next time she starts from the first sentence not recorded yet
  const again = await promptsMenu();
  assert.match(again.first.say[0], /^כבר הקלטת 1 משפטים/);
  assert.match(again.first.say[1], /^משפט 2 מתוך 41/);
});

test('listen, skip, delete', async () => {
  await db.prepare("INSERT INTO prompts VALUES ('he_chooseLang', '/8/he_chooseLang', 'x')").run();
  const call = newCall(TEACHER);
  await call.send();
  await call.send('4321');
  await call.send('8'); // starts at 2
  const skipped = await call.send('3');
  assert.match(skipped.say[0], /^משפט 3 מתוך 41 נשמע אחרי הפתיחה באנגלית/);
  // back to sentence 1 is not offered by number: she reaches it by its turn; here we test on it directly
  const call2 = newCall(TEACHER);
  await call2.send();
  await call2.send('4321');
  await db.prepare('DELETE FROM prompts').run();
  await db.prepare("INSERT INTO prompts VALUES ('he_menu3', '/8/he_menu3', 'x')").run();
  for (const p of PROMPTS) if (p.id !== 'he_menu3') await db.prepare("INSERT INTO prompts VALUES (?1, ?2, 'x')").bind(p.id, '/8/' + p.id).run();
  const all = await call2.send('8');
  assert.match(all.say[0], /^כל המשפטים הוקלטו/);
  assert.deepEqual(all.allowed, ['1', '2', '3', '4']);
  const heard = await call2.send('2');
  assert.deepEqual(heard.say.slice(0, 2), ['זו ההקלטה שלך', 'f-/8/he_chooseLang']);
  const del = await call2.send('4');
  assert.equal(del.say[0], 'ההקלטה נמחקה המשפט יישמע בקול ממוחשב');
  assert.equal((await rows("SELECT * FROM prompts WHERE id = 'he_chooseLang'")).length, 0);
  assert.match((await call2.send('None')).text, /^תפריט מנהלת/);
});

test('a student hears the recordings, the opening sound first; what was not recorded stays in the computer voice', async () => {
  await db.prepare("INSERT INTO prompts VALUES ('he_chooseLang', '/8/he_chooseLang', 'x'), ('he_menu', '/8/he_menu', 'x')").run();
  try {
    env.OPENING_SOUND = '/8/bell';
    const call = newCall(DANA);
    const first = await call.send();
    assert.deepEqual(first.say, ['f-/8/bell', 'f-/8/he_chooseLang', 'לעברית הקישי 1', 'For English press 2']);
    const menu = await call.send('1');
    assert.deepEqual(menu.say.slice(-3), ['f-/8/he_menu', 'לקביעת שיעור השלמה הקישי 2', 'לשמיעת הודעות מהמורה הקישי 3']);
    assert.ok(menu.say.includes('שלום דנה'), 'her name stays in the computer voice');
    // "asked again" gets the same answer, with the recordings too
    const again = await call.send(undefined, { repeat: true });
    assert.equal(again.raw, menu.raw);
  } finally {
    delete env.OPENING_SOUND;
  }
});

test('the teacher\'s own menu is never swapped; her demo of the students\' menu is', async () => {
  await db.prepare("INSERT INTO prompts VALUES ('he_menu', '/8/he_menu', 'x')").run();
  const call = newCall(TEACHER);
  await call.send();
  const menu = await call.send('4321');
  assert.ok(!menu.raw.includes('f-/8/'));
  await call.send('7');
  const demo = await call.send('1');
  assert.ok(demo.say.includes('f-/8/he_menu'), demo.text);
});

test('applyRecordings leaves the input fields of read= alone', () => {
  const body = `id_list_message=${tts('שלום')}&read=${tts(t('he', 'menu'))}.${tts(t('he', 'menu2'))}=q3,no,1,1,10,No,yes,no,,1.2.3,,,,`;
  const out = applyRecordings(body, [{ id: 'he_menu', file: '/8/he_menu' }], {});
  assert.equal(out, `id_list_message=t-שלום&read=f-/8/he_menu.${tts(t('he', 'menu2'))}=q3,no,1,1,10,No,yes,no,,1.2.3,,,,`);
});
