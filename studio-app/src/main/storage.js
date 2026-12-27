// File storage for the studio app.
// Primary copy: hidden "data" folder next to the exe (travels with the app folder).
// Mirror copy: Documents\StudioDemo (survives deletion of the app folder) + daily backups.
//
// createStorage(dirs) has no Electron dependency, so it can be tested with plain Node.
// resolveDirs() picks the real folders and needs Electron's `app`.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { validateData } = require('../renderer/validate.js');

const DATA_FILE = 'data.json';
const KEEP_DAILY_BACKUPS = 30;
const KEEP_SAFETY_COPIES = 20;
const DAILY_RX = /^\d{4}-\d{2}-\d{2}\.json$/;

function resolveDirs() {
  const { app } = require('electron');
  if (!app.isPackaged) {
    // Development: keep everything inside the project, never touch the real Documents folder.
    // Automated screenshot/test runs (--shot) use their own folder, so they never touch
    // the data of a copy someone has open for trying things out.
    // The phone-line test copy (--line-test) starts empty: only the developer's own
    // numbers go in, so its "list for the line" never carries the made-up phones of .dev-data.
    const folder = process.argv.includes('--shot') ? '.test-data'
      : process.argv.includes('--line-test') ? '.line-test-data' : '.dev-data';
    const dev = path.join(__dirname, '..', '..', folder);
    return { primary: path.join(dev, 'data'), mirror: path.join(dev, 'mirror') };
  }
  // The folder of "Studio Demo.exe" (the app is a folder). PORTABLE_EXECUTABLE_DIR
  // was set by the earlier one-file (portable) build; kept so such a copy still finds its data.
  const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'));
  return {
    primary: path.join(exeDir, 'data'),
    mirror: path.join(app.getPath('documents'), 'StudioDemo'),
  };
}

// Windows: an antivirus or the search indexer may hold a file for a moment. Try again briefly.
const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
// Short on purpose: this blocks the app while it waits (at most 100 + 200 ms per file).
function withRetry(fn, attempts = 3, delayMs = 100) {
  for (let i = 1; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (i >= attempts || !RETRY_CODES.has(e.code)) throw e;
      sleepSync(delayMs * i);
    }
  }
}

// Write to a temp file, flush to disk, then rename over the target,
// so a power cut mid-write never leaves a half-written data file.
function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  try {
    const fd = withRetry(() => fs.openSync(tmp, 'w'));
    try {
      fs.writeSync(fd, text, null, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    withRetry(() => fs.renameSync(tmp, file));
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* nothing to clean up */ }
    throw e;
  }
}

function isValidData(obj) {
  return validateData(obj).length === 0;
}

function tryRead(file) {
  try {
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isValidData(obj) ? obj : null;
  } catch {
    return null;
  }
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function dayStamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function createStorage(dirs, { hideDir = defaultHideDir } = {}) {
  const backupsDir = path.join(dirs.mirror, 'backups');
  const primaryFile = path.join(dirs.primary, DATA_FILE);
  const mirrorFile = path.join(dirs.mirror, DATA_FILE);

  function ensureDir(dir, hidden = false) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      if (hidden) hideDir(dir);
    }
  }

  // A daily backup named after a date still to come was made while the computer clock was set
  // ahead (testing). It is not "the latest": it holds whatever was done then, not the real state.
  const isFutureDay = (f) => f.slice(0, 10) > dayStamp(new Date());

  // The newest daily backup, not counting future-dated ones (unless there is nothing else).
  function latestBackupFile() {
    if (!fs.existsSync(backupsDir)) return null;
    const all = fs.readdirSync(backupsDir).filter((f) => DAILY_RX.test(f)).sort();
    const files = all.some((f) => !isFutureDay(f)) ? all.filter((f) => !isFutureDay(f)) : all;
    return files.length ? path.join(backupsDir, files[files.length - 1]) : null;
  }

  // Future-dated daily backups are moved aside (renamed future-dated-<day>.json, the newest
  // KEEP_SAFETY_COPIES kept), so they neither take one of the 30 places nor block the real
  // backup of that day when it comes.
  function setAsideFutureDays() {
    for (const f of fs.readdirSync(backupsDir).filter((x) => DAILY_RX.test(x) && isFutureDay(x))) {
      let target = path.join(backupsDir, 'future-dated-' + f);
      for (let n = 2; fs.existsSync(target); n++) target = path.join(backupsDir, 'future-dated-' + f.slice(0, 10) + '-' + n + '.json');
      fs.renameSync(path.join(backupsDir, f), target);
    }
    pruneCopies('future-dated');
  }

  // Keep a copy of a file that is about to be passed over, so nothing is ever thrown away
  // without a trace. Never blocks loading.
  function keepCopy(file, label) {
    try {
      if (!fs.existsSync(file)) return;
      ensureDir(backupsDir);
      // Opening the app again with the same damaged file must not pile up identical copies.
      const content = fs.readFileSync(file);
      const same = fs.readdirSync(backupsDir)
        .filter((f) => f.startsWith(label + '-'))
        .some((f) => content.equals(fs.readFileSync(path.join(backupsDir, f))));
      if (same) return;
      // Two copies made in the same moment (both places damaged) must not overwrite each other.
      let target = path.join(backupsDir, `${label}-${stamp()}.json`);
      for (let n = 2; fs.existsSync(target); n++) target = path.join(backupsDir, `${label}-${stamp()}-${n}.json`);
      fs.copyFileSync(file, target);
      if (label !== 'damaged-copy') pruneCopies(label);
    } catch { /* best effort */ }
  }

  // Returns { data, source }. source:
  //   'primary'     the file next to the app (the normal case)
  //   'mirror'      the file next to the app is missing or damaged; the Documents copy was used
  //   'mirrorNewer' both are fine, but the Documents copy was saved later, so it was used
  //   'backup'      both are missing or damaged; the latest daily backup was used
  //   'unreadable'  files exist but none could be read (data: null). Never start fresh then.
  //   'new'         first run (data: null)
  function load() {
    const primary = tryRead(primaryFile);
    const mirror = tryRead(mirrorFile);

    if (primary && mirror) {
      // A save can succeed in one place only; then the two copies differ. Use the newer one.
      if ((mirror.savedAt || '') > (primary.savedAt || '')) {
        keepCopy(primaryFile, 'older-copy');
        return { data: mirror, source: 'mirrorNewer' };
      }
      return { data: primary, source: 'primary' };
    }
    if (primary) return { data: primary, source: 'primary' };
    if (mirror) {
      keepCopy(primaryFile, 'damaged-copy'); // if it exists, it was unreadable
      return { data: mirror, source: 'mirror' };
    }

    const backup = latestBackupFile();
    const fromBackup = backup && tryRead(backup);
    if (fromBackup) {
      keepCopy(primaryFile, 'damaged-copy');
      keepCopy(mirrorFile, 'damaged-copy');
      return { data: fromBackup, source: 'backup' };
    }

    if (fs.existsSync(primaryFile) || fs.existsSync(mirrorFile) || backup) {
      keepCopy(primaryFile, 'damaged-copy');
      keepCopy(mirrorFile, 'damaged-copy');
      return { data: null, source: 'unreadable' };
    }
    return { data: null, source: 'new' };
  }

  // Daily backup = the information as it was at the END of each day the app was used.
  // On the first save of a new day, the copy still holding the last day's state is kept as
  // backups/<that day>.json before it is overwritten. The last 30 such days are kept.
  function keepEndOfDayCopy() {
    if (!fs.existsSync(mirrorFile)) return;
    const lastDay = dayStamp(fs.statSync(mirrorFile).mtime);
    if (lastDay === dayStamp(new Date())) return; // already saved today: nothing to keep yet
    ensureDir(backupsDir);
    setAsideFutureDays();
    const file = path.join(backupsDir, lastDay + '.json');
    if (!fs.existsSync(file)) fs.copyFileSync(mirrorFile, file);
    const all = fs.readdirSync(backupsDir).filter((f) => DAILY_RX.test(f)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - KEEP_DAILY_BACKUPS))) {
      fs.unlinkSync(path.join(backupsDir, old));
    }
  }

  // Saves to both locations. Throws only if BOTH writes fail.
  // Returns { ok: true, partial, failed: ['primary' | 'mirror'] }.
  function save(data) {
    const problems = validateData(data);
    if (problems.length) throw new Error('invalid data: ' + problems.slice(0, 5).join(', '));
    const text = JSON.stringify({ ...data, savedAt: new Date().toISOString() }, null, 1);
    const failed = [];
    const errors = [];

    try {
      ensureDir(dirs.primary, true);
      writeAtomic(primaryFile, text);
    } catch (e) {
      failed.push('primary');
      errors.push(e);
    }
    try {
      ensureDir(dirs.mirror);
      try {
        keepEndOfDayCopy();
      } catch {
        // A failed daily copy must never block saving today's work.
      }
      writeAtomic(mirrorFile, text);
    } catch (e) {
      failed.push('mirror');
      errors.push(e);
    }

    if (failed.length === 2) throw errors[0];
    return { ok: true, partial: failed.length > 0, failed };
  }

  // Copies kept for safety (before a restore, before an upgrade, an older copy passed over on load)
  // are kept for a while, not forever: the newest KEEP_SAFETY_COPIES of each kind stay.
  // Damaged copies are never deleted (they are rare and may be needed to recover something).
  function pruneCopies(label) {
    try {
      const all = fs.readdirSync(backupsDir).filter((f) => f.startsWith(label + '-')).sort(); // names hold an ISO time
      for (const old of all.slice(0, Math.max(0, all.length - KEEP_SAFETY_COPIES))) fs.unlinkSync(path.join(backupsDir, old));
    } catch { /* best effort */ }
  }

  // Copy of the data kept before a restore replaces it, or before an upgrade to a new data format.
  function savePreRestoreCopy(data, label = 'before-restore') {
    const safe = /^[a-z-]{1,30}$/.test(label) ? label : 'before-restore';
    ensureDir(backupsDir);
    writeAtomic(path.join(backupsDir, `${safe}-${stamp()}.json`), JSON.stringify(data, null, 1));
    pruneCopies(safe);
  }

  return { dirs, backupsDir, load, save, savePreRestoreCopy };
}

function defaultHideDir(dir) {
  if (process.platform === 'win32') execFile('attrib', ['+h', dir], () => {});
}

module.exports = { createStorage, resolveDirs, writeAtomic, isValidData };
