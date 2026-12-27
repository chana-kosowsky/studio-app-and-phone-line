// The studio app's log: one text file a month, logs\YYYY-MM.log in the
// mirror folder (Documents\StudioDemo\logs), kept 12 months.
// What goes in: the app opening and closing (version, Windows), saving that failed, restoring
// from the second copy, USB backups and restores, the list for the line, and every error with
// its technical detail. Never names, phones, amounts or notes: only kinds, ids and messages, so
// the file is safe to copy to a USB stick for the developer (Settings -> "Saving the log").
// Writing the log never throws: a log that cannot be written must not break the app.
// No Electron dependency, so it is tested with plain Node.
const fs = require('fs');
const path = require('path');

const KEEP_MONTHS = 12;
const FILE_RX = /^\d{4}-\d{2}\.log$/;
const MAX_DETAIL = 4000; // characters of detail per line (a stack trace is enough at that)

const pad = (n) => String(n).padStart(2, '0');
// Local time: the studio computer's clock is Israel time, and that is what the teacher remembers.
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const monthOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

function createLog(dir, { now = () => new Date() } = {}) {
  let pruned = '';

  function write(level, kind, detail) {
    try {
      const d = now();
      fs.mkdirSync(dir, { recursive: true });
      let text = '';
      if (detail !== undefined && detail !== null && detail !== '') {
        text = typeof detail === 'string' ? detail : JSON.stringify(detail);
        if (text.length > MAX_DETAIL) text = text.slice(0, MAX_DETAIL) + '…';
        text = ' ' + text.replace(/\r?\n/g, ' ⏎ ');
      }
      fs.appendFileSync(path.join(dir, monthOf(d) + '.log'), `${stamp(d)} [${level}] ${kind}${text}\n`, 'utf8');
      if (pruned !== monthOf(d)) { pruned = monthOf(d); prune(d); }
    } catch { /* the log is never worth breaking the app for */ }
  }

  // Keeps this month and the 11 before it.
  function prune(d) {
    const oldest = new Date(d.getFullYear(), d.getMonth() - (KEEP_MONTHS - 1), 1);
    const keepFrom = monthOf(oldest);
    for (const f of fs.readdirSync(dir)) {
      if (FILE_RX.test(f) && f.slice(0, 7) < keepFrom) {
        try { fs.unlinkSync(path.join(dir, f)); } catch { /* try again next month */ }
      }
    }
  }

  // All months, oldest first, as one text (for "Saving the log").
  function readAll() {
    try {
      return fs.readdirSync(dir).filter((f) => FILE_RX.test(f)).sort()
        .map((f) => `===== ${f} =====\n` + fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    } catch {
      return '';
    }
  }

  return {
    dir,
    info: (kind, detail) => write('info', kind, detail),
    warn: (kind, detail) => write('warn', kind, detail),
    error: (kind, detail) => write('error', kind, detail),
    readAll,
  };
}

// An error as one short, useful object (the message and the first lines of the stack).
function errorDetail(e, extra = {}) {
  const stack = String((e && e.stack) || '').split('\n').slice(0, 8).join('\n');
  return { message: String((e && e.message) || e || ''), stack, ...extra };
}

module.exports = { createLog, errorDetail, KEEP_MONTHS };
