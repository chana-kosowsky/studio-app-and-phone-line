window.Screens = window.Screens || {};

// Backup: a copy to a USB stick (password protected), the automatic daily backups, and restore.
window.Screens.backup = (() => {
  const { el, bdi } = ui;
  // Same value as KIND in src/main/backup-crypto.js: a password-protected USB backup.
  const ENCRYPTED_KIND = 'pilates-studio-backup-encrypted';
  const MIN_PASSWORD = 4;
  const view = { showPassword: false };

  // The password now and the ones before it (newest first), so an older backup can still be
  // opened: [{ password, from, to? }]. settings.usbPassword / usbPasswordSetOn = the current one,
  // settings.usbPasswordHistory = the earlier ones.
  function passwords(settings) {
    const s = settings || {};
    const now = s.usbPassword ? [{ password: s.usbPassword, from: s.usbPasswordSetOn || '' }] : [];
    return [...now, ...(s.usbPasswordHistory || []).slice().reverse()];
  }

  // A small dialog for the backup password.
  //   mode 'set':   choose a password (typed twice), with a warning to write it down.
  //                 change: a password already exists (say that older backups keep the old one).
  //   mode 'enter': type the password of a backup file (to restore it). check(pw) -> error text | null
  //                 pwDate: when the backup's password was chosen, if the file says.
  // Resolves to the password, or null when cancelled.
  function passwordDialog({ mode, change = false, fileName, pwDate, check }) {
    return new Promise((resolve) => {
      const modalRoot = document.getElementById('modal-root');
      const st = { pw: '', pw2: '', error: null, busy: false, show: false };
      const close = (result) => { document.removeEventListener('keydown', onKey); modalRoot.replaceChildren(); resolve(result); };
      const onKey = (e) => { if (e.key === 'Escape') close(null); };
      const input = (key, id) => {
        const n = el('input', { class: 'input', type: st.show ? 'text' : 'password', id, value: st[key], autocomplete: 'off', dir: 'ltr' });
        n.addEventListener('input', () => { st[key] = n.value; });
        return n;
      };
      // "Show": see what was typed (a password typed with the keyboard in the other language).
      const showToggle = () => el('button', {
        class: 'btn-link pw-toggle', type: 'button', 'aria-pressed': String(st.show),
        onclick: () => { st.show = !st.show; draw(); },
      }, st.show ? t('backup.pwHideTyped') : t('backup.pwShowTyped'));
      const help = mode === 'set' ? t('backup.pwSetHelp')
        : pwDate ? t('backup.pwEnterHelpDate', { file: fileName || '', date: fmt.date(pwDate) })
          : t('backup.pwEnterHelp', { file: fileName || '' });
      const draw = () => {
        const form = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', novalidate: true },
          el('h2', {}, mode === 'set' ? (change ? t('backup.pwChangeTitle') : t('backup.pwSetTitle')) : t('backup.pwEnterTitle')),
          el('p', { class: 'field-help' }, help),
          el('div', { class: 'field' },
            el('div', { class: 'pw-label-row' }, el('label', { class: 'field-label', for: 'f-pw' }, t('backup.pw')), showToggle()),
            input('pw', 'f-pw')),
          mode === 'set' && el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'f-pw2' }, t('backup.pwAgain')), input('pw2', 'f-pw2')),
          mode === 'set' && change && el('p', { class: 'field-help' }, t('backup.pwChangeWarn')),
          mode === 'set' && el('p', { class: 'text-warning' }, t('backup.pwWarn')),
          st.error && el('p', { class: 'field-error' }, st.error),
          el('div', { class: 'modal-actions' },
            el('button', { class: 'btn btn-primary', type: 'submit', disabled: st.busy }, mode === 'set' ? t('backup.pwSave') : t('backup.pwOpen')),
            el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => close(null) }, t('common.cancel'))));
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (st.busy) return;
          if (mode === 'set') {
            if (st.pw.length < MIN_PASSWORD) { st.error = t('backup.pwShort', { n: MIN_PASSWORD }); return draw(); }
            if (st.pw !== st.pw2) { st.error = t('backup.pwMismatch'); return draw(); }
            return close(st.pw);
          }
          if (!st.pw) { st.error = t('backup.pwMissing'); return draw(); }
          st.busy = true;
          const err = await check(st.pw);
          st.busy = false;
          if (err) { st.error = err; st.pw = ''; return draw(); }
          close(st.pw);
        });
        const focused = document.activeElement && document.activeElement.id;
        modalRoot.replaceChildren(el('div', { class: 'modal-backdrop' }, form));
        document.getElementById(focused === 'f-pw2' ? 'f-pw2' : 'f-pw').focus();
      };
      document.addEventListener('keydown', onKey);
      draw();
    });
  }

  // Choose (or change) the backup password. Returns true when one was saved.
  // The old password is kept in the history: backups already saved still need it.
  async function setPassword(ctx) {
    const change = Boolean(ctx.data.settings.usbPassword);
    const pw = await passwordDialog({ mode: 'set', change });
    if (!pw) return false;
    const today = fmt.todayISO();
    ctx.update((d) => {
      const s = d.settings;
      if (s.usbPassword && s.usbPassword !== pw) {
        s.usbPasswordHistory = [...(s.usbPasswordHistory || []), { password: s.usbPassword, from: s.usbPasswordSetOn || '', to: today }];
      }
      s.usbPassword = pw;
      s.usbPasswordSetOn = today;
    });
    ui.toast(t('backup.pwSaved'));
    return true;
  }

  // Returns true when the backup file was written. The first time, a password is chosen.
  async function backupToUsb(ctx) {
    if (!ctx.data.settings.usbPassword && !(await setPassword(ctx))) return false;
    const name = t('backup.fileName', { date: fmt.fileDate(fmt.todayISO()) });
    const s = ctx.data.settings;
    // backedUpAt: when this copy was made, shown by "check a backup file" (removed again on restore).
    const content = { ...ctx.data, backedUpAt: new Date().toISOString() };
    const res = await window.studio.saveFileAs(name, JSON.stringify(content, null, 1), s.usbPassword, s.usbPasswordSetOn || '', 'usbBackup');
    if (res.canceled) return false;
    if (res.ok) {
      ctx.update((d) => { d.settings.lastUsbBackup = new Date().toISOString(); });
      ui.toast(t('backup.usbDoneCounts', { students: ctx.data.students.length, payments: ctx.data.payments.length }));
      return true;
    }
    ui.toast(t('backup.usbFailed'));
    return false;
  }

  // A password-protected backup: try every password saved on this computer (now and before),
  // then ask. Returns the backup's text, or null (cancelled / not opened).
  async function openEncrypted(ctx, text, fileName) {
    for (const p of passwords(ctx.data && ctx.data.settings)) {
      const res = await window.studio.decryptBackup(text, p.password);
      if (res.ok) return res.text;
      if (res.reason === 'invalid') { ui.toast(t('backup.restoreInvalid')); return null; }
    }
    let pwDate = '';
    try { pwDate = JSON.parse(text).pwDate || ''; } catch { /* no date in the file */ }
    let opened = null;
    const pw = await passwordDialog({
      mode: 'enter', fileName, pwDate,
      check: async (password) => {
        const res = await window.studio.decryptBackup(text, password);
        if (res.ok) { opened = res.text; return null; }
        return res.reason === 'invalid' ? t('backup.restoreInvalid') : t('backup.pwWrong');
      },
    });
    return pw ? opened : null;
  }

  // Replace all the information with a backup file. Nothing changes until the file has been
  // fully checked and the teacher confirmed. `blocked`: the app could not open its own data,
  // so there is nothing current worth keeping a copy of.
  // Choose a backup file, open it (password if needed) and check it. Changes nothing.
  // Returns { fileName, data, backedUpAt } or null (cancelled, or a message was shown).
  async function readBackupFile(ctx) {
    const res = await window.studio.openFile();
    if (res.canceled) return null;
    const fileName = (res.filePath || '').split(/[\\/]/).pop();
    let raw = null;
    try {
      raw = res.ok ? JSON.parse(res.text) : null;
    } catch {
      raw = null;
    }
    // The file for the phone line is on the same USB stick: say clearly that it is not a backup.
    if (raw && raw.kind === lineExport.KIND) { ui.toast(t('line.notABackup')); return null; }
    if (raw && raw.kind === ENCRYPTED_KIND) {
      const text = await openEncrypted(ctx, res.text, fileName);
      if (text === null) return null;
      try {
        raw = JSON.parse(text);
      } catch {
        raw = null;
      }
    }
    const backedUpAt = (raw && raw.backedUpAt) || (raw && raw.savedAt) || '';
    const check = model.checkRestoreFile(raw);
    if (!check.ok) {
      const key = { notOurs: 'backup.restoreNotOurs', tooNew: 'backup.restoreTooNew' }[check.reason] || 'backup.restoreInvalid';
      if (check.problems) console.warn('restore file problems:', check.problems);
      window.studio.log('warn', 'restore.refused', { reason: check.reason || 'invalid', problems: (check.problems || []).slice(0, 10) });
      ui.toast(t(key));
      return null;
    }
    delete check.data.backedUpAt;
    return { fileName, data: check.data, backedUpAt };
  }

  // "What is in this backup?" - the file is encrypted, so it cannot be read in Notepad.
  async function inspect(ctx) {
    const file = await readBackupFile(ctx);
    if (!file) return;
    const d = file.data;
    const lastPay = d.payments.map((p) => p.date).filter(Boolean).sort().pop();
    const today = fmt.todayISO();
    const active = d.students.filter((s) => !roster.hasLeft(s, today)).length;
    const lines = [
      file.backedUpAt ? t('backup.inspectWhen', { date: fmt.date(file.backedUpAt), time: new Date(file.backedUpAt).toTimeString().slice(0, 5) }) : t('backup.inspectWhenUnknown'),
      t('backup.inspectStudents', { n: d.students.length, active }),
      t('backup.inspectPayments', { n: d.payments.length }) + (lastPay ? ' ' + t('backup.inspectLastPay', { date: fmt.date(lastPay) }) : ''),
      t('backup.inspectClasses', { n: d.classes.filter((c) => schedule.notEnded(c, today)).length, appts: (d.diary || []).length }),
    ];
    await ui.choose({
      message: [t('backup.inspectTitle', { file: file.fileName }), ...lines].join('\n'),
      options: [{ value: 'ok', label: t('common.close'), kind: 'primary' }],
    });
  }

  async function restore(ctx, { blocked = false } = {}) {
    const file = await readBackupFile(ctx);
    if (!file) return;
    const { fileName } = file;
    const check = { data: file.data };
    const ok = await ui.confirm({
      message: t('backup.restoreConfirm', { file: fileName }),
      confirmLabel: t('backup.restoreConfirmButton'),
      danger: true,
    });
    if (!ok) return;
    if (!blocked) {
      const copy = await window.studio.preRestoreCopy(ctx.data);
      if (!copy.ok) {
        ui.toast(t('backup.restoreFailed'));
        return;
      }
    }
    // Passwords chosen after this backup was made are kept (needed to open later backups).
    if (ctx.data && ctx.data.settings) model.keepUsbPasswords(check.data, ctx.data);
    const saved = await ctx.replaceData(check.data);
    window.studio.log(saved ? 'info' : 'error', saved ? 'restore.done' : 'restore.notSaved', { blocked, version: check.data.version, backedUpAt: file.backedUpAt });
    ui.toast(saved ? t('backup.restoreDone') : t('backup.restoreNotSaved'));
  }

  // The current password, and (when shown) the earlier ones with the dates they were in use:
  // a backup saved back then opens only with the password of its time.
  function passwordLine(ctx) {
    const s = ctx.data.settings;
    if (!s.usbPassword) return el('p', { class: 'field-help' }, t('backup.pwNone'));
    const old = (s.usbPasswordHistory || []).slice().reverse();
    const when = (p) => (p.from ? [fmt.date(p.from), ' – ', fmt.date(schedule.addDays(p.to, -1))].join('') : t('backup.pwUntil', { date: fmt.date(schedule.addDays(p.to, -1)) }));
    return el('div', { class: 'pw-wrap' },
      el('div', { class: 'pw-line' },
        el('span', {}, t('backup.pwIs')),
        view.showPassword ? bdi(s.usbPassword) : el('span', { class: 'muted' }, '••••••'),
        s.usbPasswordSetOn && el('span', { class: 'muted small' }, t('backup.pwSince', { date: '' }), bdi(fmt.date(s.usbPasswordSetOn))),
        el('button', { class: 'btn-link', type: 'button', onclick: () => { view.showPassword = !view.showPassword; ctx.rerender(); } },
          view.showPassword ? t('backup.pwHide') : t('backup.pwShow')),
        el('button', { class: 'btn-link', type: 'button', onclick: () => setPassword(ctx) }, t('backup.pwChange'))),
      view.showPassword && old.length > 0 && el('div', { class: 'pw-old' },
        el('div', { class: 'field-label' }, t('backup.pwOld')),
        el('p', { class: 'field-help' }, t('backup.pwOldHelp')),
        el('ul', {}, ...old.map((p) => el('li', {}, bdi(p.password), el('span', { class: 'muted small' }, bdi(when(p))))))));
  }

  // The file for the phone line, saved to the USB stick and uploaded in the computer room.
  async function saveForLine(ctx) {
    const today = fmt.todayISO();
    const file = lineExport.buildLineExport(ctx.data, today);
    const res = await window.studio.saveFileAs(t('line.fileName', { date: fmt.fileDate(today) }), JSON.stringify(file, null, 1), undefined, undefined, 'lineList');
    if (res.canceled) return false;
    if (!res.ok) { ui.toast(t('line.failed')); return false; }
    ctx.update((d) => { d.settings.lastLineExport = new Date().toISOString(); lineExport.markSaved(d); });
    ui.toast(t('line.done'));
    return true;
  }

  // Where the file is uploaded (the phone line's upload page). Shown as text: this computer is offline.
  const UPLOAD_URL = 'https://studio-line.example.com/upload/';

  function linePanel(ctx) {
    const today = fmt.todayISO();
    const sum = lineExport.summary(ctx.data, today);
    const last = ctx.data.settings.lastLineExport;
    return el('section', { class: 'panel' },
      el('h2', {}, t('line.title')),
      el('p', {}, t('line.help')),
      el('p', { class: 'field-help' }, t('line.contents', { students: sum.students, phones: sum.phones, classes: sum.classes, days: lineExport.HORIZON_DAYS })),
      el('p', { class: 'field-help' }, t('line.notIncluded')),
      el('p', { class: 'muted' }, last ? [t('line.last', { date: '' }), bdi(fmt.date(last))] : t('line.never')),
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => saveForLine(ctx) }, t('line.button')),
      el('div', { class: 'line-where' },
        el('div', { class: 'field-help' }, t('line.where')),
        el('p', { class: 'path' }, bdi(UPLOAD_URL))),
      el('p', { class: 'field-help' }, t('line.after')));
  }

  function render(root, ctx) {
    const last = ctx.data.settings.lastUsbBackup;
    root.append(
      el('section', { class: 'panel' },
        el('h2', {}, t('backup.usbTitle')),
        el('p', {}, t('backup.usbHelp')),
        el('p', { class: last ? 'muted' : 'text-warning' },
          last ? [t('backup.last', { date: '' }), bdi(fmt.date(last))] : t('backup.never')),
        el('div', { class: 'backup-actions' },
          el('button', { class: 'btn btn-primary', type: 'button', onclick: () => backupToUsb(ctx) }, t('backup.usbButton')),
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => inspect(ctx) }, t('backup.inspectButton'))),
        el('p', { class: 'field-help' }, t('backup.inspectHelp')),
        el('div', { class: 'pw-box' },
          el('h3', {}, t('backup.pwTitle')),
          el('p', { class: 'field-help' }, t('backup.pwHelp')),
          passwordLine(ctx)),
      ),
      linePanel(ctx),
      el('section', { class: 'panel' },
        el('h2', {}, t('backup.autoTitle')),
        el('p', {}, t('backup.autoHelp')),
        el('p', { class: 'path' }, bdi(ctx.backupsDir || '')),
      ),
      el('section', { class: 'panel' },
        el('h2', {}, t('backup.restoreTitle')),
        el('p', {}, t('backup.restoreHelp')),
        el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => restore(ctx) }, t('backup.restoreButton')),
      ),
    );
  }

  return { render, backupToUsb, restore, saveForLine, onEnter: () => { view.showPassword = false; } };
})();
