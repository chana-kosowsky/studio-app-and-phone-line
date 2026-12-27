const { app, BrowserWindow, ipcMain, dialog, Menu, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { createStorage, resolveDirs, writeAtomic } = require('./storage');
const os = require('os');
const backupCrypto = require('./backup-crypto');
const { createLog, errorDetail } = require('./app-log');

// Dev-only screenshot mode: electron . --shot [--lang=en] [--screen=students] [--out=shots/x.png]
const args = process.argv.slice(1);
const arg = (name) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return null;
  return hit.includes('=') ? hit.split('=').slice(1).join('=') : true;
};
const SHOT = !app.isPackaged && arg('shot');
const SHOT_SIZE = SHOT && typeof arg('size') === 'string' ? arg('size').split('x').map(Number) : null;

// Date fields follow the browser locale. en-GB keeps DD/MM/YYYY when the app is in English
// (Hebrew pages already show DD/MM/YYYY).
app.commandLine.appendSwitch('lang', 'en-GB');
// The development copy (npm start / הפעלה.bat) and the built exe are separate apps: each has its own
// "one copy at a time" lock, so the built exe can be tried while the development copy is open.
// The phone-line test copy (--line-test) is a third one, with its own lock and data.
const LINE_TEST = !app.isPackaged && arg('line-test');
if (!app.isPackaged) app.setPath('userData', app.getPath('userData') + (LINE_TEST ? ' (line test)' : ' (dev)'));
// Windows groups taskbar buttons by this id: the app's own, not Electron's.
if (process.platform === 'win32') app.setAppUserModelId('com.example.studiodemo');

let win;
let storage; // created once the app is ready (the folders depend on Electron's app paths)
// The log (app-log.js): logs\YYYY-MM.log in the mirror folder. Until the folders are known
// (the first moments), nothing is written.
let log = { info() {}, warn() {}, error() {}, readAll: () => '', dir: '' };

// An error anywhere in this process: written to the log, and the window shows the teacher
// "something did not work, contact the person who looks after the app" (app.js).
function mainError(kind, e) {
  log.error(kind, errorDetail(e));
  if (win && !win.isDestroyed()) win.webContents.send('app:error');
}
process.on('uncaughtException', (e) => mainError('main.uncaught', e));
process.on('unhandledRejection', (e) => mainError('main.unhandledRejection', e));

// Closing: the page gets a chance to save first. If saving failed it asks the teacher
// what to do, and the window closes only when the page answers "close".
let allowClose = false;
let closeTimer = null;

function createWindow() {
  win = new BrowserWindow({
    // Screenshot mode may ask for another size (--size=960x1000) to check smaller screens.
    width: SHOT_SIZE ? SHOT_SIZE[0] : 1366,
    height: SHOT_SIZE ? SHOT_SIZE[1] : 768,
    // Half a 1280-wide screen fits (Windows + arrow); styles.css has the narrow layout.
    minWidth: SHOT_SIZE ? 600 : 640,
    minHeight: 640,
    show: false,
    backgroundColor: '#F3F6F7',
    title: 'Studio Demo',
    icon: path.join(__dirname, 'app-icon.png'), // taskbar and window (scripts/make-images.js)
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);

  win.on('close', (e) => {
    if (allowClose) return;
    e.preventDefault();
    win.webContents.send('app:closing');
    // If the page does not answer at all (it is stuck), do not keep the window open forever.
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { allowClose = true; if (!win.isDestroyed()) win.close(); }, 8000);
  });

  // The page crashed or froze: the log says when and why.
  win.webContents.on('render-process-gone', (_e, details) => log.error('window.gone', { reason: details.reason, exitCode: details.exitCode }));
  win.on('unresponsive', () => log.warn('window.unresponsive'));
  win.on('responsive', () => log.info('window.responsive'));

  // Block navigation away from the app and any new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const query = {};
  if (SHOT) {
    query.shot = '1';
    if (arg('lang')) query.lang = arg('lang');
    if (arg('screen')) query.screen = arg('screen');
    if (arg('view')) query.view = arg('view');
  }
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { query });

  win.once('ready-to-show', () => {
    if (!SHOT) win.maximize();
    win.show();
  });

  if (SHOT) {
    // Safety net: a screenshot run that never finishes loading is closed after 45 seconds.
    const safety = setTimeout(() => { console.log('screenshot timed out'); app.exit(1); }, 45000);
    app.on('quit', () => clearTimeout(safety));
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        // Optional test script run inside the page before the screenshot: --exec=path/to/test.js
        if (typeof arg('exec') === 'string') {
          const code = fs.readFileSync(path.resolve(arg('exec')), 'utf8');
          const result = await win.webContents.executeJavaScript(code).catch((e) => 'EXEC ERROR: ' + e.message);
          console.log('exec result:', typeof result === 'string' ? result : JSON.stringify(result));
        }
        const img = await win.webContents.capturePage();
        const out = path.resolve(typeof arg('out') === 'string' ? arg('out') : 'shots/screen.png');
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, img.toPNG());
        console.log('screenshot saved:', out);
        win.close(); // same path as a user closing the window (the page saves, then answers)
      }, 800);
    });
  }
}

// ---------- IPC: data ----------
ipcMain.handle('data:load', () => {
  const result = storage.load();
  // Anything but the usual: the data came from the second copy or a backup, or could not be read.
  if (result.source === 'unreadable') log.error('data.unreadable');
  else if (!['primary', 'new'].includes(result.source)) log.warn('data.loadedFrom', { source: result.source });
  else log.info('data.loaded', { source: result.source, savedAt: result.data && result.data.savedAt, version: result.data && result.data.version });
  // version: from package.json, shown in Settings so it is clear which version is installed.
  return { ...result, dirs: storage.dirs, backupsDir: storage.backupsDir, logsDir: log.dir, version: app.getVersion() };
});

// Saving happens after every change, and a failed save is tried again every 10 seconds:
// the log gets a line only when the result changes (failed, saved in one place only, fine again).
let lastSave = 'ok';
function logSave(res) {
  const now = !res.ok ? 'failed' : res.partial ? 'partial' : 'ok';
  if (now === lastSave) return res;
  if (now === 'failed') log.error('data.saveFailed', { error: res.error });
  else if (now === 'partial') log.warn('data.savedInOnePlace', { failed: res.failed });
  else log.info('data.saveOkAgain');
  lastSave = now;
  return res;
}

ipcMain.handle('data:save', (_e, data) => {
  try {
    return logSave(storage.save(data));
  } catch (e) {
    return logSave({ ok: false, error: String(e && e.message) });
  }
});

// Synchronous save, used only when the window is closing with unsaved changes.
ipcMain.on('data:saveSync', (e, data) => {
  try {
    e.returnValue = logSave(storage.save(data));
  } catch (err) {
    e.returnValue = logSave({ ok: false, error: String(err && err.message) });
  }
});

// ---------- IPC: files chosen by the user (USB backup, restore, export) ----------
// password (optional): the file is encrypted with it (the USB backup).
// purpose: 'usbBackup' or 'lineList', for the log only.
ipcMain.handle('file:saveAs', async (_e, { defaultName, text, password, pwDate, purpose }) => {
  const what = String(purpose || 'file').slice(0, 30);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: defaultName,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    writeAtomic(filePath, password ? backupCrypto.encrypt(text, password, { pwDate }) : text);
    log.info(what + '.saved', { filePath, bytes: text.length, encrypted: Boolean(password) });
    return { ok: true, filePath };
  } catch (e) {
    log.error(what + '.saveFailed', { filePath, error: String(e && e.message) });
    return { ok: false, error: String(e && e.message) };
  }
});

// "Saving the log" (Settings): every month's log in one text file, for the developer.
ipcMain.handle('log:saveAs', async (_e, defaultName) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: defaultName,
    filters: [{ name: 'Text', extensions: ['txt'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    const head = `Studio Demo ${app.getVersion()} · Windows ${os.release()} · ${new Date().toString()}\n\n`;
    writeAtomic(filePath, head + log.readAll());
    log.info('log.saved', { filePath });
    return { ok: true, filePath };
  } catch (e) {
    return { ok: false, error: String(e && e.message) };
  }
});

// A line from the page: an error there, or something it did (a restore). Checked and kept short.
const LEVELS = new Set(['info', 'warn', 'error']);
ipcMain.on('log:write', (_e, level, kind, detail) => {
  if (!LEVELS.has(level) || typeof kind !== 'string') return;
  log[level](kind.slice(0, 60), detail);
});

// A data file is well under 1 MB; anything this big is not ours (and would only freeze the app).
const MAX_OPEN_BYTES = 20 * 1024 * 1024;

ipcMain.handle('file:open', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePaths.length) return { ok: false, canceled: true };
  try {
    if (fs.statSync(filePaths[0]).size > MAX_OPEN_BYTES) {
      log.warn('file.openTooBig', { filePath: filePaths[0] });
      return { ok: false, filePath: filePaths[0], error: 'too big' };
    }
    log.info('file.opened', { filePath: filePaths[0] });
    return { ok: true, filePath: filePaths[0], text: fs.readFileSync(filePaths[0], 'utf8') };
  } catch (e) {
    log.error('file.openFailed', { filePath: filePaths[0], error: String(e && e.message) });
    return { ok: false, error: String(e && e.message) };
  }
});

// Open a password-protected backup: { ok, text } or { ok: false, reason: 'wrongPassword' | 'invalid' }
// A wrong password is normal (each saved password is tried in turn): only 'invalid' is logged.
ipcMain.handle('file:decrypt', (_e, { text, password }) => {
  const res = backupCrypto.decrypt(text, password);
  if (!res.ok && res.reason === 'invalid') log.warn('backup.decryptInvalid');
  return res;
});

ipcMain.handle('data:preRestoreCopy', (_e, data, label) => {
  try {
    storage.savePreRestoreCopy(data, label);
    log.info('data.copyBefore', { label: label || 'before-restore' });
    return { ok: true };
  } catch (e) {
    log.error('data.copyBeforeFailed', { label: label || 'before-restore', error: String(e && e.message) });
    return { ok: false, error: String(e && e.message) };
  }
});

// The page's answer to 'app:closing':
//   'wait' = got it, still saving (stops the "page is stuck" timer)
//   true = close now, false = stay open (it shows a question).
ipcMain.on('app:closeAnswer', (_e, close) => {
  clearTimeout(closeTimer);
  if (close !== true || !win || win.isDestroyed()) return;
  allowClose = true;
  win.close();
});

// One copy of the app at a time, so two windows never write the same data file.
// Opening it again just brings the existing window to the front.
if (!SHOT && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    // The app never needs the camera, microphone, notifications or anything else: refuse all.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    storage = createStorage(resolveDirs());
    log = createLog(path.join(storage.dirs.mirror, 'logs'));
    log.info('app.start', {
      version: app.getVersion(), windows: os.release(), electron: process.versions.electron,
      packaged: app.isPackaged, folder: storage.dirs.primary,
    });
    createWindow();
  });
}
app.on('window-all-closed', () => app.quit());
app.on('quit', () => log.info('app.quit'));
