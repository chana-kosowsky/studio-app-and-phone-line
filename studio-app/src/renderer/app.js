// App shell: loading/saving data, navigation, language, banners, closing.
(() => {
  const { el } = ui;
  const SAVE_DELAY_MS = 400;
  const RETRY_MS = 10000; // after a failed save, try again this often

  const SCREENS = ['today', 'students', 'classes', 'payments', 'debts', 'diary', 'backup', 'settings', 'help'];

  const params = new URLSearchParams(location.search); // used by dev screenshot mode only
  const state = {
    data: null,
    screen: params.get('screen') || 'today',
    dirty: false,
    saveTimer: null,
    retryTimer: null,
    inflight: null,       // the save that is running now (a Promise), if any
    saveProblem: null,    // null | 'partial' (saved in one place only) | 'failed' (not saved)
    // Nothing may be changed or saved:
    //   'loadFailed' the information could not be opened (only a restore is offered)
    //   'tooNew'     the information was saved by a newer version of the app
    blocked: null,
    startupNotice: null,  // 'mirror' | 'mirrorNewer' | 'backup'
    dirs: null,
    backupsDir: null,
    version: '',
    logsDir: '',
    appError: false,      // something went wrong: "contact the person who looks after the app"
  };

  // ---------- saving ----------
  // "Saved ✓" fades after a few seconds, like the other messages; "Saving..." and a failure stay.
  let savedTimer = null;
  function setSaveStatus(kind) {
    const node = document.getElementById('save-status');
    clearTimeout(savedTimer);
    node.className = 'save-status' + (kind === 'failed' ? ' is-failed' : '');
    node.textContent = kind ? t('save.' + kind) : '';
    if (kind === 'saved') savedTimer = setTimeout(() => { node.textContent = ''; }, 4000);
  }

  function saveNow() {
    clearTimeout(state.saveTimer);
    clearTimeout(state.retryTimer);
    if (state.blocked || !state.dirty) return state.inflight || Promise.resolve();
    // One save at a time; a change made meanwhile is saved right after.
    if (state.inflight) return state.inflight.then(() => saveNow());
    state.dirty = false;
    setSaveStatus('saving');
    state.inflight = (async () => {
      let res;
      try {
        res = await window.studio.save(state.data);
      } catch (e) {
        res = { ok: false, error: String(e && e.message) };
      }
      state.inflight = null;
      if (res && res.ok) {
        setSaveProblem(res.partial ? 'partial' : null);
        setSaveStatus(state.dirty ? 'saving' : 'saved');
      } else {
        state.dirty = true;
        setSaveProblem('failed');
        setSaveStatus('failed');
        state.retryTimer = setTimeout(saveNow, RETRY_MS);
      }
    })();
    return state.inflight;
  }

  // Wait until everything is saved (or the save failed).
  async function flushSave() {
    if (state.inflight) await state.inflight;
    if (state.dirty) await saveNow();
  }

  function setSaveProblem(kind) {
    if (state.saveProblem === kind) return;
    state.saveProblem = kind;
    renderSaveBanner();
  }

  function renderSaveBanner() {
    const box = document.getElementById('banners');
    const old = box.querySelector('[data-banner="save"]');
    if (old) old.remove();
    if (!state.saveProblem) return;
    const b = state.saveProblem === 'failed'
      ? ui.banner({ message: t('save.failedDetail'), kind: 'danger', actionLabel: t('save.backupNow'), onAction: () => Screens.backup.backupToUsb(ctx) })
      : ui.banner({ message: t('save.partialDetail'), kind: 'warning', actionLabel: t('save.backupNow'), onAction: () => Screens.backup.backupToUsb(ctx) });
    b.dataset.banner = 'save';
    box.prepend(b);
  }

  // Every change to the data goes through here: mutate, re-render, save shortly after.
  function update(mutator, { render: doRender = true } = {}) {
    if (state.blocked) return;
    mutator(state.data);
    roster.expireTrials(state.data, fmt.todayISO()); // e.g. a trial entered with an old date
    state.dirty = true;
    setSaveStatus('saving');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
    if (doRender) render();
  }

  // Replace all data (restore from backup). `newData` is already checked and upgraded.
  // Returns true when it was saved.
  async function replaceData(newData) {
    state.data = newData;
    roster.expireTrials(state.data, fmt.todayISO());
    state.blocked = null;
    state.startupNotice = null;
    state.dirty = true;
    await flushSave();
    i18n.setLang(state.data.settings.lang);
    render();
    return !state.dirty;
  }

  // Automated test runs only (dev screenshot mode): let test scripts read the data.
  if (params.get('shot') === '1') window.__studioDebugData = () => state.data;

  // ---------- closing ----------
  // The window asks before it closes. Save first; if that fails, ask the teacher.
  window.studio.onCloseRequest(async () => {
    if (state.blocked) return window.studio.answerClose(true);
    window.studio.answerClose('wait'); // the page is alive; a slow save must not be cut off
    await flushSave();
    if (!state.dirty) return window.studio.answerClose(true);
    window.studio.answerClose(false);
    const answer = await ui.choose({
      message: t('close.unsaved'),
      options: [
        { value: 'usb', label: t('close.backupFirst'), kind: 'primary' },
        { value: 'stay', label: t('close.stay') },
        { value: 'discard', label: t('close.discard'), kind: 'danger' },
      ],
    });
    if (answer === 'discard') return window.studio.answerClose(true);
    if (answer === 'usb' && await Screens.backup.backupToUsb(ctx)) window.studio.answerClose(true);
  });

  // Last resort if the window goes away some other way (for example Windows shutting down).
  window.addEventListener('beforeunload', () => {
    if (state.dirty && !state.blocked) window.studio.saveSync(state.data);
  });

  // ---------- rendering ----------
  function renderNav() {
    const nav = document.getElementById('nav');
    nav.replaceChildren(
      icons.logo(),
      ...(state.blocked ? [] : SCREENS.map((id) =>
        el('button', {
          class: 'nav-item' + (id === state.screen ? ' is-active' : ''),
          type: 'button',
          'aria-current': id === state.screen ? 'page' : null,
          onclick: () => go(id),
        }, icons.icon(id), el('span', {}, t('nav.' + id))),
      )),
    );
  }

  function renderBanners() {
    const box = document.getElementById('banners');
    box.replaceChildren();
    if (state.blocked) return;
    if (state.startupNotice) {
      const key = { mirror: 'startup.restoredMirror', mirrorNewer: 'startup.newerMirror', backup: 'startup.restoredBackup' }[state.startupNotice];
      box.append(ui.banner({
        message: t(key), kind: 'info', dismissLabel: t('common.gotIt'),
        onDismiss: () => { state.startupNotice = null; },
      }));
    }
    const last = state.data.settings.lastUsbBackup || state.data.createdAt;
    if (fmt.daysSince(last) >= 7 && state.screen !== 'backup') {
      box.append(ui.banner({
        message: t('backup.reminder'), kind: 'warning',
        actionLabel: t('backup.reminderAction'), onAction: () => go('backup'),
      }));
    }
    // The phone line's key: a month before it expires (line-key.js).
    const keyState = lineKey.reminder(state.data, fmt.todayISO());
    if (keyState) {
      box.append(ui.banner({
        message: t(keyState === 'expired' ? 'lineKey.expired' : 'lineKey.soon', { date: fmt.date(lineKey.expires(state.data)) }),
        kind: keyState === 'expired' ? 'danger' : 'warning',
        actionLabel: t('lineKey.action'), onAction: () => Screens.settings.askLineKey(ctx),
      }));
    }
    // Changes the phone line has not heard of yet (line-export.js): a gentle reminder, with the
    // phone way for what can be done by phone right away.
    const waiting = lineExport.pending(state.data);
    if (waiting && state.screen !== 'backup') {
      box.append(ui.banner({
        message: [t('lineSync.pending'), ...waiting.phone.map((k) => t('lineSync.phone.' + k))].join(' '),
        kind: 'info', actionLabel: t('lineSync.action'), onAction: () => go('backup'),
      }));
    }
    renderSaveBanner();
    renderErrorBanner();
  }

  // ---------- errors ----------
  // Any error in the page (or in the main process, app:error) is written to the log with its
  // details, and the teacher sees one quiet message until she closes it.
  function renderErrorBanner() {
    const box = document.getElementById('banners');
    const old = box.querySelector('[data-banner="error"]');
    if (old) old.remove();
    if (!state.appError) return;
    const b = ui.banner({ message: t('appError.message'), kind: 'danger', dismissLabel: t('common.gotIt'), onDismiss: () => { state.appError = false; } });
    b.dataset.banner = 'error';
    box.append(b);
  }

  let lastLogged = '';
  function appError(kind, e, { logged = false } = {}) {
    const detail = {
      message: String((e && e.message) || e || ''),
      stack: String((e && e.stack) || '').split('\n').slice(0, 8).join('\n'),
      screen: state.screen,
    };
    // The same error over and over (e.g. on every render) is written once.
    const key = kind + detail.message;
    if (!logged && key !== lastLogged) { lastLogged = key; if (window.studio && window.studio.log) window.studio.log('error', kind, detail); }
    if (state.appError) return;
    state.appError = true;
    try { renderErrorBanner(); } catch { /* the banner itself must never throw again */ }
  }
  window.addEventListener('error', (ev) => appError('page.error', ev.error || ev.message));
  window.addEventListener('unhandledrejection', (ev) => appError('page.unhandledRejection', ev.reason));
  if (window.studio && window.studio.onMainError) window.studio.onMainError(() => appError('main.error', '', { logged: true })); // main.js wrote it already

  // Shown instead of every screen when nothing may be changed.
  function renderBlocked(content) {
    if (state.blocked === 'tooNew') {
      content.append(el('section', { class: 'panel blocked' },
        el('h2', {}, t('blocked.tooNewTitle')),
        el('p', {}, t('blocked.tooNewText'))));
      return;
    }
    content.append(el('section', { class: 'panel blocked' },
      el('h2', {}, t('blocked.loadFailedTitle')),
      el('p', {}, t('blocked.loadFailedText')),
      state.dirs && el('p', { class: 'path' }, ui.bdi(state.dirs.primary)),
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => Screens.backup.restore(ctx, { blocked: true }) }, t('blocked.restoreButton'))));
  }

  function render() {
    document.title = t('app.name');
    document.getElementById('lang-toggle').textContent = t('lang.switch');
    document.getElementById('lang-toggle').hidden = Boolean(state.blocked);
    document.getElementById('screen-title').textContent = state.blocked ? t('blocked.title') : t('nav.' + state.screen);
    document.getElementById('topbar-date').textContent = fmt.longToday(i18n.lang);
    renderNav();
    renderBanners();
    const content = document.getElementById('content');
    content.replaceChildren();
    if (state.blocked) return renderBlocked(content);
    const screen = window.Screens[state.screen] || window.Screens.placeholder;
    screen.render(content, ctx);
  }

  // A screen with a form that was changed and not saved (screen.hasUnsaved) asks before leaving.
  // Resolves to true when it is fine to leave.
  async function okToLeave() {
    const current = window.Screens[state.screen];
    if (!current || !current.hasUnsaved || !current.hasUnsaved()) return true;
    return ui.confirm({ message: t('leave.unsaved'), confirmLabel: t('leave.discard'), danger: true });
  }

  // keepState: the caller already prepared the screen (e.g. payments.preselect).
  // Without unsaved changes this runs at once (callers may prepare the new screen right after).
  async function go(id, { keepState = false } = {}) {
    const current = window.Screens[state.screen];
    if (current && current.hasUnsaved && current.hasUnsaved() && !(await okToLeave())) return false;
    const screen = window.Screens[id];
    if (!keepState && screen && screen.onEnter) screen.onEnter();
    state.screen = id;
    render();
    document.getElementById('scroll').scrollTop = 0;
    return true;
  }

  // What screens receive.
  const ctx = {
    get data() { return state.data; },
    get dirs() { return state.dirs; },
    get backupsDir() { return state.backupsDir; },
    get version() { return state.version; },
    get logsDir() { return state.logsDir; },
    update,
    replaceData,
    go,
    okToLeave,
    rerender: () => render(),
  };

  // ---------- start ----------
  document.getElementById('lang-toggle').addEventListener('click', () => {
    const next = i18n.lang === 'he' ? 'en' : 'he';
    i18n.setLang(next);
    update((d) => { d.settings.lang = next; });
  });

  function startBlocked(kind) {
    state.blocked = kind;
    state.data = model.createInitialData(); // placeholder only: never saved while blocked
    i18n.setLang(params.get('lang') || 'he');
    render();
  }

  async function start() {
    let res;
    try {
      res = await window.studio.load();
    } catch {
      res = null;
    }
    if (res) {
      state.dirs = res.dirs;
      state.backupsDir = res.backupsDir;
      state.version = res.version || '';
      state.logsDir = res.logsDir || '';
    }
    if (!res || res.source === 'unreadable') return startBlocked('loadFailed');

    if (res.data) {
      if (model.isTooNew(res.data)) return startBlocked('tooNew');
      const versionBefore = res.data.version;
      // Keep the information as it was before a format upgrade (a way back if anything looks wrong).
      if (versionBefore < model.DATA_VERSION) window.studio.preRestoreCopy(JSON.parse(JSON.stringify(res.data)), 'before-upgrade');
      try {
        state.data = model.migrate(res.data);
      } catch {
        return startBlocked('loadFailed');
      }
      if (state.data.version !== versionBefore) state.dirty = true; // save the upgraded format
      // Trials that ran out (30 days without signing up) move to "left".
      if (roster.expireTrials(state.data, fmt.todayISO())) state.dirty = true;
      if (res.source === 'mirror' || res.source === 'mirrorNewer' || res.source === 'backup') {
        state.startupNotice = res.source;
        state.dirty = true; // write the restored data back to both locations
      }
    } else {
      state.data = model.createInitialData();
      state.dirty = true;
    }

    i18n.setLang(params.get('lang') || state.data.settings.lang);
    render();
    const devScreen = window.Screens[state.screen];
    if (params.get('view') && devScreen && devScreen.devView) devScreen.devView(params.get('view'), ctx);
    if (state.dirty) saveNow();
  }

  start();
})();
