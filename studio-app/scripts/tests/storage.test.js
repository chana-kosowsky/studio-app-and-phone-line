// Storage tests: loading the right copy, saving to both places, daily backups.
// Runs with plain Node in a temporary folder; never touches real data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStorage } = require('../../src/main/storage.js');
const model = require('../../src/renderer/model.js');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilates-storage-'));
  const dirs = { primary: path.join(root, 'app', 'data'), mirror: path.join(root, 'docs') };
  const storage = createStorage(dirs, { hideDir: () => {} });
  const file = (which) => path.join(which === 'primary' ? dirs.primary : dirs.mirror, 'data.json');
  const write = (which, obj) => {
    fs.mkdirSync(path.dirname(file(which)), { recursive: true });
    fs.writeFileSync(file(which), typeof obj === 'string' ? obj : JSON.stringify(obj));
  };
  const backups = () => (fs.existsSync(storage.backupsDir) ? fs.readdirSync(storage.backupsDir).sort() : []);
  return { root, dirs, storage, file, write, backups };
}

// A day relative to today, as the daily backups are named (local date).
function day(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const sample = (savedAt, name = 'רחל') => {
  const d = model.createInitialData();
  d.students.push({ id: 's1', name, periods: [{ planId: 'monthly', from: '2026-01-01', to: '' }], enrollments: [] });
  if (savedAt) d.savedAt = savedAt;
  return d;
};

test('first run: nothing on disk -> new', () => {
  const { storage } = setup();
  assert.deepEqual(storage.load(), { data: null, source: 'new' });
});

test('save writes both copies with savedAt, and load reads the file next to the app', () => {
  const { storage, file } = setup();
  const res = storage.save(sample());
  assert.deepEqual(res, { ok: true, partial: false, failed: [] });
  const p = JSON.parse(fs.readFileSync(file('primary'), 'utf8'));
  const m = JSON.parse(fs.readFileSync(file('mirror'), 'utf8'));
  assert.ok(p.savedAt);
  assert.deepEqual(p, m);
  const loaded = storage.load();
  assert.equal(loaded.source, 'primary');
  assert.equal(loaded.data.students[0].name, 'רחל');
});

test('both copies fine but Documents is newer -> the newer one is used, the older one kept', () => {
  const { storage, write, backups } = setup();
  write('primary', sample('2026-11-18T08:00:00.000Z', 'ישן'));
  write('mirror', sample('2026-11-18T09:00:00.000Z', 'חדש'));
  const loaded = storage.load();
  assert.equal(loaded.source, 'mirrorNewer');
  assert.equal(loaded.data.students[0].name, 'חדש');
  assert.ok(backups().some((f) => f.startsWith('older-copy-')));
});

test('the copy next to the app is newer -> it is used', () => {
  const { storage, write } = setup();
  write('primary', sample('2026-11-18T09:00:00.000Z', 'חדש'));
  write('mirror', sample('2026-11-18T08:00:00.000Z', 'ישן'));
  assert.equal(storage.load().source, 'primary');
});

test('files from before savedAt existed: the file next to the app wins', () => {
  const { storage, write } = setup();
  write('primary', sample(null, 'ראשי'));
  write('mirror', sample(null, 'מראה'));
  assert.equal(storage.load().data.students[0].name, 'ראשי');
});

test('file next to the app missing or damaged -> Documents copy, damaged file kept', () => {
  const { storage, write, backups } = setup();
  write('primary', '{"version":2,"stud');
  write('mirror', sample('2026-11-18T09:00:00.000Z'));
  assert.equal(storage.load().source, 'mirror');
  assert.ok(backups().some((f) => f.startsWith('damaged-copy-')));
});

test('a file that parses but is missing parts is treated as damaged', () => {
  const { storage, write } = setup();
  write('primary', { version: 2, students: [] }); // no settings, payments, classes
  write('mirror', sample('2026-11-18T09:00:00.000Z'));
  assert.equal(storage.load().source, 'mirror');
});

test('both damaged -> latest daily backup', () => {
  const { storage, write, dirs } = setup();
  write('primary', 'garbage');
  write('mirror', 'garbage');
  const b = path.join(dirs.mirror, 'backups');
  fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(path.join(b, day(-2) + '.json'), JSON.stringify(sample(null, 'שישה עשר')));
  fs.writeFileSync(path.join(b, day(-1) + '.json'), JSON.stringify(sample(null, 'שבעה עשר')));
  const loaded = storage.load();
  assert.equal(loaded.source, 'backup');
  assert.equal(loaded.data.students[0].name, 'שבעה עשר');
});

test('everything damaged -> unreadable, never "new", and the damaged files are kept', () => {
  const { storage, write, backups } = setup();
  write('primary', 'garbage');
  write('mirror', 'other garbage');
  assert.deepEqual(storage.load(), { data: null, source: 'unreadable' });
  assert.equal(backups().filter((f) => f.startsWith('damaged-copy-')).length, 2);
});

test('save refuses broken data', () => {
  const { storage, file } = setup();
  assert.throws(() => storage.save({ version: 2, students: [] }), /invalid data/);
  assert.equal(fs.existsSync(file('primary')), false);
});

test('one place fails -> saved in the other, reported as partial', () => {
  const { storage, dirs, file } = setup();
  // A file where the folder should be: the folder cannot be created.
  fs.mkdirSync(path.dirname(dirs.primary), { recursive: true });
  fs.writeFileSync(dirs.primary, 'not a folder');
  const res = storage.save(sample());
  assert.deepEqual(res, { ok: true, partial: true, failed: ['primary'] });
  assert.ok(fs.existsSync(file('mirror')));
});

test('both places fail -> throws', () => {
  const { storage, dirs } = setup();
  fs.mkdirSync(path.dirname(dirs.primary), { recursive: true });
  fs.writeFileSync(dirs.primary, 'x');
  fs.writeFileSync(dirs.mirror, 'x');
  assert.throws(() => storage.save(sample()));
});

test('no .tmp file is left behind after a save', () => {
  const { storage, dirs } = setup();
  storage.save(sample());
  assert.deepEqual(fs.readdirSync(dirs.primary), ['data.json']);
});

test('daily backup: first save of a new day keeps yesterday; only 30 days are kept', () => {
  const { storage, file, backups, dirs } = setup();
  storage.save(sample(null, 'אתמול'));
  const yesterday = new Date(Date.now() - 864e5);
  fs.utimesSync(file('mirror'), yesterday, yesterday);
  const b = path.join(dirs.mirror, 'backups');
  fs.mkdirSync(b, { recursive: true });
  for (let i = 1; i <= 31; i++) fs.writeFileSync(path.join(b, `2025-01-${String(i).padStart(2, '0')}.json`), '{}');
  storage.save(sample(null, 'היום'));
  const daily = backups().filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
  assert.equal(daily.length, 30);
  const p = (n) => String(n).padStart(2, '0');
  const y = `${yesterday.getFullYear()}-${p(yesterday.getMonth() + 1)}-${p(yesterday.getDate())}.json`;
  assert.ok(daily.includes(y));
  assert.equal(JSON.parse(fs.readFileSync(path.join(b, y), 'utf8')).students[0].name, 'אתמול');
});

test('the same damaged file is copied once, not on every start', () => {
  const { storage, write, backups } = setup();
  write('primary', 'garbage');
  write('mirror', 'garbage');
  storage.load();
  storage.load();
  assert.equal(backups().filter((f) => f.startsWith('damaged-copy-')).length, 1);
});

test('safety copies (before a restore) are kept for a while, not forever: the newest 20 stay', () => {
  const { storage, backups } = setup();
  fs.mkdirSync(storage.backupsDir, { recursive: true });
  // 24 older copies already there, then one more is made.
  for (let i = 0; i < 24; i++) {
    fs.writeFileSync(path.join(storage.backupsDir, `before-restore-2020-01-${String(i + 1).padStart(2, '0')}T00-00-00-000Z.json`), '{}');
  }
  fs.writeFileSync(path.join(storage.backupsDir, 'damaged-copy-2020-01-01T00-00-00-000Z.json'), 'x');
  storage.savePreRestoreCopy(sample());
  const kept = backups().filter((f) => f.startsWith('before-restore-'));
  assert.equal(kept.length, 20);
  assert.equal(kept.includes('before-restore-2020-01-01T00-00-00-000Z.json'), false, 'the oldest went first');
  assert.ok(backups().includes('damaged-copy-2020-01-01T00-00-00-000Z.json'), 'damaged copies are never deleted');
});

test('a daily backup from a clock set ahead is not taken as the latest one', () => {
  const { storage, write, dirs } = setup();
  write('primary', 'garbage');
  write('mirror', 'garbage');
  const b = path.join(dirs.mirror, 'backups');
  fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(path.join(b, day(-1) + '.json'), JSON.stringify(sample(null, 'אתמול')));
  fs.writeFileSync(path.join(b, day(200) + '.json'), JSON.stringify(sample(null, 'בדיקה בעתיד')));
  assert.equal(storage.load().data.students[0].name, 'אתמול');
});

test('a future-dated daily backup is set aside: it takes no place among the 30 and is not lost', () => {
  const { storage, write, file, backups, dirs } = setup();
  write('primary', sample(null, 'אתמול'));
  write('mirror', sample(null, 'אתמול'));
  const yesterday = new Date(Date.now() - 864e5);
  fs.utimesSync(file('mirror'), yesterday, yesterday);
  const b = path.join(dirs.mirror, 'backups');
  fs.mkdirSync(b, { recursive: true });
  for (let i = 2; i <= 32; i++) fs.writeFileSync(path.join(b, day(-i) + '.json'), '{}');
  fs.writeFileSync(path.join(b, day(200) + '.json'), JSON.stringify(sample(null, 'בדיקה בעתיד')));
  storage.save(sample(null, 'היום'));
  const daily = backups().filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
  assert.equal(daily.length, 30);
  assert.ok(daily.includes(day(-1) + '.json'));
  assert.ok(!daily.includes(day(200) + '.json'));
  assert.ok(backups().includes('future-dated-' + day(200) + '.json'));
});
