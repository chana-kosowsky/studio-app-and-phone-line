// The teacher's messages: recorded by the teacher, listed in D1, played by the Worker.
// Run: npm test. Clock: Sunday 22/11/2026, 10:00 in Israel (helpers.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, newCall, rows } from './helpers.js';

const TEACHER = '0521234567';
const DANA = '0501111111';

async function teacher() {
  const call = newCall(TEACHER);
  await call.send();
  assert.match((await call.send('4321')).text, /תפריט מנהלת/);
  return call;
}

async function student(lang = '1') {
  const call = newCall(DANA);
  await call.send();
  await call.send(lang);
  return call;
}

async function twoMessages() {
  await db.prepare(`INSERT INTO messages (num, file, recorded_at) VALUES
    (1, '/3/0001', '2026-11-20T09:00:00Z'), (2, '/3/0002', '2026-11-22T07:00:00Z')`).run();
}

test('the teacher records: the Worker names the file, and the list is kept only after the recording ended', async () => {
  const call = await teacher();
  const sub = await call.send('6');
  assert.deepEqual(sub.say, ['להקלטת הודעה חדשה הקישי 1', 'לשמיעת ההודעות ולמחיקתן הקישי 2', 'אם לא תקישי כלום תחזרי לתפריט']);
  assert.deepEqual(sub.allowed, ['1', '2']);
  const rec = await call.send('1');
  assert.match(rec.raw, /^read=t-הקליטי את ההודעה אחרי הצליל ובסיום הקישי סולמית=q\d+,no,record,\/3,0001,,no,no,,$/);
  assert.equal((await rows('SELECT * FROM messages')).length, 0, 'nothing kept while recording');
  const done = await call.send('ok');
  assert.match(done.text, /^ההודעה נשמרה \| לשליחת צינתוק לכל \d+ המתאמנות/);
  assert.deepEqual(await rows('SELECT num, file, hidden_at FROM messages'), [{ num: 1, file: '/3/0001', hidden_at: null }]);

  // A call that hangs up while recording keeps nothing; the next recording takes the same name.
  const cut = await teacher();
  await cut.send('6');
  assert.match((await cut.send('1')).raw, /record,\/3,0002,/);
  const again = await teacher();
  await again.send('6');
  assert.match((await again.send('1')).raw, /record,\/3,0002,/);
  // Back from recording even if Yemot sends no value for it
  const back = await again.send(undefined, { repeat: true });
  assert.match(back.text, /^ההודעה נשמרה \| לשליחת צינתוק/);
  assert.equal((await rows('SELECT * FROM messages')).length, 2);
});

test('a student hears the messages newest first, one at a time; nothing pressed = the next one', async () => {
  await twoMessages();
  const call = await student();
  const first = await call.send('3');
  assert.deepEqual(first.say, ['יש 2 הודעות מהמורה מהחדשה לישנה', 'f-/3/0002', 'לשמיעה חוזרת הקישי 1', 'להודעה הבאה הקישי 2', 'לחזרה לתפריט הראשי הקישי 0']);
  assert.deepEqual(first.allowed, ['1', '2', '0']);
  const again = await call.send('1');
  assert.equal(again.say[0], 'f-/3/0002');
  const next = await call.send('None');
  assert.deepEqual(next.say, ['f-/3/0001', 'לשמיעה חוזרת הקישי 1', 'לחזרה לתפריט הראשי הקישי 0']);
  assert.deepEqual(next.allowed, ['1', '0']);
  const menu = await call.send('None');
  assert.match(menu.text, /^לביטול שיעור הקישי 1/);
  // 0 goes back at any time; 2 is the next one
  await call.send('3');
  assert.equal((await call.send('2')).say[0], 'f-/3/0001');
  await call.send('3');
  assert.match((await call.send('0')).text, /^לביטול שיעור הקישי 1/);
});

test('in English too', async () => {
  await twoMessages();
  const call = await student('2');
  const first = await call.send('3');
  assert.deepEqual(first.say, ['There are 2 messages from the teacher newest first', 'f-/3/0002', 'To hear it again press 1', 'For the next message press 2', 'To go back to the main menu press 0']);
});

test('the teacher hears them one by one and deletes one; students no longer hear it; she can bring it back', async () => {
  await twoMessages();
  const call = await teacher();
  await call.send('6');
  const first = await call.send('2');
  assert.deepEqual(first.say, ['הודעה 1 מתוך 2 הוקלטה היום', 'f-/3/0002', 'למחיקת ההודעה הזו הקישי 1', 'לשמיעה חוזרת הקישי 2', 'להודעה הבאה הקישי 3', 'אם לא תקישי כלום תחזרי לתפריט']);
  const deleted = await call.send('1');
  assert.deepEqual(deleted.say.slice(0, 3), ['ההודעה נמחקה', 'הודעה 1 מתוך 1 הוקלטה ביום שישי 20 בנובמבר', 'f-/3/0001']);
  assert.deepEqual(deleted.allowed, ['1', '2']);
  assert.deepEqual(await rows('SELECT num FROM messages WHERE hidden_at IS NOT NULL'), [{ num: 2 }]);
  assert.match((await call.send('None')).text, /^תפריט מנהלת/);

  const st = await student();
  const heard = await st.send('3');
  assert.deepEqual(heard.say.slice(0, 2), ['יש הודעה אחת מהמורה', 'f-/3/0001']);

  // Bring it back: she hears it first, then confirms
  const sub = await call.send('6');
  assert.deepEqual(sub.allowed, ['1', '2', '3']);
  assert.ok(sub.say.includes('להחזרת ההודעה האחרונה שמחקת הקישי 3'));
  const ask = await call.send('3');
  assert.deepEqual(ask.say, ['זו ההודעה האחרונה שמחקת', 'f-/3/0002', 'להחזרת ההודעה הזו למתאמנות הקישי 1', 'לחזרה לתפריט הקישי 2']);
  const restored = await call.send('1');
  assert.match(restored.text, /^ההודעה חזרה המתאמנות ישמעו אותה שוב \| תפריט מנהלת/);
  assert.equal((await rows('SELECT * FROM messages WHERE hidden_at IS NOT NULL')).length, 0);
});

test('deleting the last message, and no messages at all', async () => {
  const call = await teacher();
  await call.send('6');
  assert.match((await call.send('2')).text, /^אין הודעות \| תפריט מנהלת/);
  await db.prepare("INSERT INTO messages (num, file, recorded_at) VALUES (1, '/3/0001', '2026-11-22T07:00:00Z')").run();
  await call.send('6');
  const item = await call.send('2');
  assert.deepEqual(item.allowed, ['1', '2']);
  assert.match((await call.send('1')).text, /^ההודעה נמחקה \| תפריט מנהלת/);
  const st = await student();
  assert.match((await st.send('3')).text, /^אין כרגע הודעות מהמורה/);
});

test('the teacher\'s demo of the students\' menu plays the real messages', async () => {
  await twoMessages();
  const call = await teacher();
  await call.send('7');
  await call.send('1');
  const msgs = await call.send('3');
  assert.equal(msgs.say[1], 'f-/3/0002');
  await call.send('0');
  assert.match((await call.send('9')).text, /^תפריט מנהלת/);
});
