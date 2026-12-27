// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=today --exec=scripts/ui-tests/today-flow.js
// Covers the Today screen and the diary appointment dialog.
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

  // Go to the next weekday that has group classes (today may be Shabbat or a holiday).
  for (let i = 0; i < 7 && !$$('.day-item.is-group .btn-link-danger').length; i++) {
    clickText(t('today.nextDay'));
    await wait(40);
  }
  check($$('.day-item.is-group').length > 0, 'a day with group classes is shown');

  // 1. Add a private lesson: empty form refused, then saved and listed by time
  clickText(t('appt.add'));
  await wait(40);
  $('.modal').requestSubmit();
  await wait(40);
  check($$('.modal .field-error').length >= 2, 'empty appointment refused');
  type('#a-name', 'בדיקת יומן');
  type('#a-time', '06:15');
  $('.modal').requestSubmit();
  await wait(100);
  const first = $('.day-item');
  check(first.classList.contains('is-appt') && first.textContent.includes('בדיקת יומן') && first.textContent.includes(t('appt.type.private')),
    'appointment saved, first in the day (06:15)');

  // 2. Edit, then delete it
  clickText(t('appt.editTitle'), first);
  await wait(40);
  type('#a-name', 'בדיקת יומן 2');
  $('.modal').requestSubmit();
  await wait(100);
  check($('.day-item').textContent.includes('בדיקת יומן 2'), 'appointment edited');
  clickText(t('appt.editTitle'), $('.day-item'));
  await wait(40);
  clickText(t('appt.delete'), $('.modal'));
  await wait(60);
  $('.modal .btn-danger').click();
  await wait(100);
  check(!$$('.day-item').some((d) => d.textContent.includes('בדיקת יומן')), 'appointment deleted');

  // 2b. An appointment at the same time as a group class: warned first, saved on second click
  const classTime = $$('.day-item.is-group').find((d) => !d.classList.contains('is-off')).querySelector('.day-time').textContent;
  clickText(t('appt.add'));
  await wait(40);
  type('#a-name', 'בדיקת התנגשות');
  type('#a-time', classTime);
  $('.modal').requestSubmit();
  await wait(60);
  check($('.modal') && $('.modal .text-warning'), 'overlap with a class is warned');
  $('.modal').requestSubmit();
  await wait(100);
  const clashItem = $$('.day-item').find((d) => d.textContent.includes('בדיקת התנגשות'));
  check(Boolean(clashItem), 'saved after "save anyway"');
  clickText(t('appt.editTitle'), clashItem);
  await wait(40);
  clickText(t('appt.delete'), $('.modal'));
  await wait(60);
  $('.modal .btn-danger').click();
  await wait(100);

  // 2c. No appointments on Shabbat (the diary does not show Shabbat)
  clickText(t('appt.add'));
  await wait(40);
  const today0 = fmt.todayISO();
  type('#a-name', 'בדיקת שבת');
  type('#a-date', schedule.addDays(today0, ((6 - schedule.weekday(today0) + 7) % 7) || 7));
  type('#a-time', '10:00');
  $('.modal').requestSubmit();
  await wait(50);
  check($$('.modal .field-error').some((e) => e.textContent === t('appt.err.shabbat')), 'appointment on Shabbat refused');
  clickText(t('common.cancel'), $('.modal'));
  await wait(40);

  // 3. Cancel a group class from Today, then restore
  const group = $$('.day-item.is-group').find((d) => d.querySelector('.btn-link-danger'));
  const time = group.querySelector('.day-time').textContent;
  group.querySelector('.btn-link-danger').click();
  await wait(40);
  $$('.modal .choice')[0].click();
  await wait(30);
  $('.modal .btn-danger').click();
  await wait(100);
  const after = $$('.day-item').find((d) => d.querySelector('.day-time').textContent === time);
  check(after.classList.contains('is-off'), 'class cancelled from Today');
  clickText(t('classes.restore'), after);
  await wait(100);
  check(!$$('.day-item').find((d) => d.querySelector('.day-time').textContent === time).classList.contains('is-off'), 'class restored');

  // 4. The diary week shows the same day's group classes
  $$('.nav-item')[5].click();
  await wait(80);
  check($$('.diary-item.is-group').length > 0, 'diary shows group classes');

  return results.join(' | ');
})();
