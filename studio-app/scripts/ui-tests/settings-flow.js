// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=settings --exec=scripts/ui-tests/settings-flow.js
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const type = (sel, value) => {
    const i = $(sel);
    i.value = value;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const results = [];
  const check = (cond, label) => {
    if (!cond) throw new Error('FAILED: ' + label);
    results.push('ok ' + label);
  };
  const money = (s) => Number(s.replace(/[^\d.-]/g, ''));
  const totalDebt = async () => {
    $$('.nav-item')[4].click(); // debts
    await wait(80);
    const v = money($('.hero-number').textContent);
    $$('.nav-item')[7].click(); // back to settings
    await wait(80);
    return v;
  };

  const debtBefore = await totalDebt();

  // 1. Monthly price -> 250 from next year: current price and current debts unchanged
  const nextYear = `${Number(fmt.todayISO().slice(0, 4)) + 1}-01-01`;
  const monthlyRow = $$('.price-row')[0];
  monthlyRow.querySelector('.btn-link').click();
  await wait(40);
  type('#p-price', '250');
  type('#p-from', nextYear);
  $('.price-form').requestSubmit();
  await wait(450);
  const row = $$('.price-row')[0];
  check(money(row.querySelector('.price-value').textContent) === 200, 'current price stays 200');
  check(row.querySelector('.price-history .is-upcoming') !== null, 'future price listed as upcoming');
  check(await totalDebt() === debtBefore, 'debts unchanged by a future price');

  // 2. Price from today changes the price shown
  $$('.price-row')[2].querySelector('.btn-link').click(); // trial
  await wait(40);
  type('#p-price', '70');
  $('.price-form').requestSubmit();
  await wait(100);
  check(money($$('.price-row')[2].querySelector('.price-value').textContent) === 70, 'trial price from today is 70');

  // 3. Closed days: a 3-day range shows as one line; the days are closed in Today
  const from = schedule.addDays(fmt.todayISO(), 30);
  type('#c-from', from);
  type('#c-to', schedule.addDays(from, 2));
  type('#c-note', 'חופשת בדיקה');
  $('.closed-form').requestSubmit();
  await wait(100);
  check($$('.closed-list li').length === 1 && $('.closed-list li').textContent.includes('חופשת בדיקה'), 'range shown as one line');
  const stored = ctxData().closedDays.filter((d) => d.note === 'חופשת בדיקה');
  check(stored.length === 1 && stored[0].from === from && stored[0].to === schedule.addDays(from, 2), 'stored as one range');
  check(schedule.skipReason({ id: 'x', day: schedule.weekday(schedule.addDays(from, 1)), time: '10:00' }, schedule.addDays(from, 1), ctxData()) === 'closed',
    'a day inside the range is closed');

  // 4. Remove them (with confirmation)
  $('.closed-list .btn-link-danger').click();
  await wait(50);
  $('.modal .btn-danger').click();
  await wait(100);
  check($$('.closed-list li').length === 0, 'closed days removed');

  // 5. Fixed holidays have no switch; extra days can be added and removed
  check($$('.switch').length === 0, 'no switches on fixed holidays');
  const purimRow = () => $$('.holiday-list li').find((li) => li.textContent.includes(t('holiday.purim')));
  [...purimRow().querySelectorAll('button')].find((b) => b.textContent === t('set.extraAdd')).click();
  await wait(60);
  check(ctxData().settings.extraHolidays.includes('purim') && purimRow().classList.contains('is-closed'), 'Purim added as closed');
  const purimDate = schedule.nextExtraDate('purim', fmt.todayISO());
  check(schedule.holidayOn(purimDate, ctxData()) === 'purim', 'Purim date is now closed');
  [...purimRow().querySelectorAll('button')].find((b) => b.textContent === t('set.extraRemove')).click();
  await wait(60);
  check(!ctxData().settings.extraHolidays.includes('purim'), 'Purim removed');

  const modalButton = (text) => [...$('.modal').querySelectorAll('button')].find((b) => b.textContent.trim() === text);

  // 6. A long closed range (more than 90 days) asks first; cancelling adds nothing
  const rangesBefore = ctxData().closedDays.length;
  const far = schedule.addDays(fmt.todayISO(), 60);
  type('#c-from', far);
  type('#c-to', schedule.addDays(far, 199));
  $('.closed-form').requestSubmit();
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes('200'), 'a long range asks first, with the number of days');
  modalButton(t('common.cancel')).click();
  await wait(50);
  check(ctxData().closedDays.length === rangesBefore, 'cancelled: nothing added');

  // 7. A price change entered by mistake can be deleted
  const monthlyPrices = () => ctxData().settings.plans.find((p) => p.id === 'monthly').prices;
  check(monthlyPrices().some((h) => h.from === nextYear), 'the future price is stored');
  $$('.price-row')[0].querySelector('.price-history .btn-link-danger').click();
  await wait(50);
  $('.modal .btn-danger').click();
  await wait(100);
  check(!monthlyPrices().some((h) => h.from === nextYear) && monthlyPrices().length >= 1, 'price change deleted, the first price stays');

  // 8. Plan name and length: a new length applies only from its date
  const quarterly = () => ctxData().settings.plans.find((p) => p.id === 'quarterly');
  [...$$('.price-row')[1].querySelectorAll('button')].find((b) => b.textContent === t('set.editPlan')).click();
  await wait(50);
  type('#pl-nameHe', 'מנוי רבעוני');
  type('#pl-lessons', '16');
  type('#pl-from', nextYear);
  $('.price-form').requestSubmit();
  await wait(100);
  check(quarterly().nameHe === 'מנוי רבעוני' && $$('.price-row')[1].textContent.includes('מנוי רבעוני'), 'plan renamed');
  check(billing.lessonsAt(quarterly(), fmt.todayISO()) === 12 && billing.lessonsAt(quarterly(), nextYear) === 16, 'new length only from its date');
  $$('.price-row')[1].querySelector('.price-history .btn-link-danger').click();
  await wait(50);
  $('.modal .btn-danger').click();
  await wait(100);
  check(billing.lessonsAt(quarterly(), nextYear) === 12, 'length change deleted');

  // 9. A price from a date that already passed: asks first, saying by how much the charges change
  const past = billing.addMonths(fmt.todayISO(), -3);
  const monthlyCount = () => ctxData().settings.plans.find((p) => p.id === 'monthly').prices.length;
  const pricesBefore = monthlyCount();
  $$('.price-row')[0].querySelector('.btn-link').click();
  await wait(40);
  type('#p-price', '260');
  type('#p-from', past);
  $('.price-form').requestSubmit();
  await wait(80);
  const pastAsk = $('.modal') ? $('.modal').textContent : '';
  check(pastAsk.includes(fmt.date(past)) && pastAsk.includes(t('set.pastPriceUp', { amount: '' }).trim()), 'a past date asks, with how much the charges go up');
  modalButton(t('common.cancel')).click();
  await wait(50);
  check(monthlyCount() === pricesBefore, 'cancelled: price not saved');
  $('.price-form').requestSubmit();
  await wait(80);
  $('.modal .btn-primary').click();
  await wait(150);
  check(monthlyCount() === pricesBefore + 1, 'confirmed: price saved');
  $$('.price-row')[0].querySelector('.price-history .btn-link-danger').click();
  await wait(50);
  $('.modal .btn-danger').click();
  await wait(100);

  // The phone line key: a month before it expires, a reminder with a button for the new date.
  const today = fmt.todayISO();
  const keyBanner = () => $$('.banner').find((b) => b.textContent.includes(t('lineKey.action')));
  check($('.line-key-row') && $('.line-key-row').textContent.includes(fmt.date(lineKey.expires(ctxData()))), 'settings shows the key date');
  ctxData().settings.lineKeyExpires = new Date(Date.parse(today + 'T12:00:00Z') + 10 * 864e5).toISOString().slice(0, 10);
  $$('.nav-item')[0].click(); await wait(60);
  check(Boolean(keyBanner()), 'reminder shown 10 days before');
  check(keyBanner().className.includes('banner-warning'), 'a warning, not yet an error');
  [...keyBanner().querySelectorAll('button')].find((b) => b.textContent === t('lineKey.action')).click();
  await wait(50);
  check($('.modal #f-linekey') === document.activeElement, 'dialog opens with the date field focused');
  type('#f-linekey', today);
  $('.modal .btn-primary').click(); await wait(50);
  check($('.modal .field-error').textContent === t('lineKey.err.past'), 'today is refused');
  const next = lineKey.addMonths(today, 12);
  type('#f-linekey', next);
  $('.modal .btn-primary').click(); await wait(120);
  check(!$('.modal'), 'dialog closed');
  check(ctxData().settings.lineKeyExpires === next, 'new date saved');
  check(!keyBanner(), 'reminder gone');
  // Expired: shown as an error
  ctxData().settings.lineKeyExpires = new Date(Date.parse(today + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
  $$('.nav-item')[7].click(); await wait(60);
  check(keyBanner() && keyBanner().className.includes('banner-danger'), 'expired key: an error banner');
  // From Settings, "change the date" opens the same dialog; Esc closes it
  [...$$('.line-key-row button')][0].click(); await wait(40);
  check(Boolean($('.modal #f-linekey')), 'settings button opens the dialog');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await wait(40);
  check(!$('.modal'), 'Esc closes it');
  ctxData().settings.lineKeyExpires = next;

  function ctxData() {
    return window.__studioDebugData();
  }

  return results.join(' | ');
})();
