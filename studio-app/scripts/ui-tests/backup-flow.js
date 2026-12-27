// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=backup --exec=scripts/ui-tests/backup-flow.js
// The backup password: changing it keeps the earlier one, both can be seen, and the
// "show" toggle reveals what was typed. (Saving to a USB drive opens a Windows window,
// which cannot run here; encryption itself is tested in backup-crypto.test.js.)
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const type = (sel, value) => {
    const i = $(sel);
    i.value = value;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clickText = (text, scope = document) => {
    const b = [...scope.querySelectorAll('button')].find((x) => x.textContent.trim() === text);
    if (!b) throw new Error('button not found: ' + text);
    b.click();
  };
  const results = [];
  const check = (cond, label) => {
    if (!cond) throw new Error('FAILED: ' + label);
    results.push('ok ' + label);
  };
  const data = window.__studioDebugData();

  // A password chosen earlier (as after the first USB backup).
  data.settings.usbPassword = 'first1';
  data.settings.usbPasswordSetOn = '2026-01-01';
  data.settings.usbPasswordHistory = [];
  $$('.nav-item')[0].click(); await wait(50);
  $$('.nav-item')[6].click(); await wait(80);

  // 1. Change it: the dialog warns that older backups keep the old password
  clickText(t('backup.pwChange'));
  await wait(50);
  check($('.modal').textContent.includes(t('backup.pwChangeWarn')), 'change warns about older backups');
  type('#f-pw', 'second2');
  check($('#f-pw').type === 'password', 'typed password hidden at first');
  clickText(t('backup.pwShowTyped'), $('.modal'));
  await wait(30);
  check($('#f-pw').type === 'text' && $('#f-pw').value === 'second2', '"show" reveals what was typed');
  type('#f-pw2', 'second2');
  $('.modal').requestSubmit();
  await wait(100);
  check(data.settings.usbPassword === 'second2', 'new password saved');
  check(data.settings.usbPasswordHistory.length === 1 && data.settings.usbPasswordHistory[0].password === 'first1', 'old password kept');

  // 2. "Show" lists the current and the earlier passwords
  clickText(t('backup.pwShow'));
  await wait(50);
  const box = $('.pw-wrap').textContent;
  check(box.includes('second2') && box.includes('first1') && box.includes(t('backup.pwOld')), 'current and earlier passwords shown');
  clickText(t('backup.pwHide'));
  await wait(30);
  check(!$('.pw-wrap').textContent.includes('first1'), 'hidden again');

  return results.join(' | ');
})();
