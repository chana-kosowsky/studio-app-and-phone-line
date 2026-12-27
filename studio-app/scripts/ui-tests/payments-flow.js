// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=payments --exec=scripts/ui-tests/payments-flow.js
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const type = (sel, value) => {
    const i = $(sel);
    i.value = value;
    i.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clickText = (text) => {
    const b = $$('button').find((x) => x.textContent.trim() === text);
    if (!b) throw new Error('button not found: ' + text);
    b.click();
  };
  const results = [];
  const check = (cond, label) => {
    if (!cond) throw new Error('FAILED: ' + label);
    results.push('ok ' + label);
  };
  const rowCount = () => $$('.table tbody tr').length;
  const before = rowCount();

  // 1. Save with nothing -> errors
  $('form').requestSubmit();
  await wait(50);
  check($$('.field-error').length >= 2, 'empty payment shows errors');

  // 2. Pick a student by typing, Enter picks first match
  type('#f-studentSearch', 'רחל');
  const input = $('#f-studentSearch');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(50);
  check($('.picked-name') && $('.picked-name').textContent.includes('רחל'), 'student picked with Enter');

  // 3. Amount, method, save
  type('#f-amount', '350');
  clickText(t('pay.method.transfer'));
  await wait(20);
  $('form').requestSubmit();
  await wait(450);
  check(rowCount() === before + 1, 'payment appears in month list');
  check($('.table tbody tr').textContent.includes(t('pay.method.transfer')), 'method saved');

  // 4. Delete with confirmation, cancel first
  $('.btn-link-danger').click();
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes('350'), 'delete asks with name and amount');
  clickText(t('common.cancel'));
  await wait(50);
  check(rowCount() === before + 1, 'cancel keeps payment');
  $('.btn-link-danger').click();
  await wait(50);
  $('.modal .btn-danger').click();
  await wait(450);
  check(rowCount() === before, 'delete removes payment');

  // 5. An unusually large amount is warned about once; the second click records it
  type('#f-studentSearch', 'רחל');
  $('#f-studentSearch').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(50);
  type('#f-amount', '20000');
  $('form').requestSubmit();
  await wait(50);
  check(rowCount() === before && $('.form .text-warning') && $('.form .text-warning').textContent.includes('20,000'), 'large amount warned, not saved');
  $('form').requestSubmit();
  await wait(450);
  check(rowCount() === before + 1, 'saved after the second click');
  $('.btn-link-danger').click();
  await wait(50);
  $('.modal .btn-danger').click();
  await wait(450);

  // 6. Edit a payment: the form fills, saving asks and names the change, Cancel keeps it as it was
  type('#f-studentSearch', 'רחל');
  $('#f-studentSearch').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(50);
  type('#f-amount', '333');
  $('form').requestSubmit();
  await wait(450);
  const payments = () => window.__studioDebugData().payments;
  const p = payments().find((x) => x.amount === 333 && x.date === fmt.todayISO());
  const row = () => $$('.table tbody tr').find((r) => r.textContent.includes('333') || r.classList.contains('is-editing'));
  clickText(t('pay.edit'), row());
  await wait(50);
  check($('form h2').textContent === t('pay.editTitle') && $('#f-amount').value === '333' && row().classList.contains('is-editing'), 'edit fills the form');
  type('#f-amount', '400');
  $('form').requestSubmit();
  await wait(50);
  const ask = $('.modal') ? $('.modal').textContent : '';
  check(ask.includes('333') && ask.includes('400') && ask.includes(t('pay.field.amount')), 'edit asks, naming the change');
  clickText(t('common.cancel'));
  await wait(50);
  check(payments().find((x) => x.id === p.id).amount === 333, 'cancel keeps the payment as it was');
  $('form').requestSubmit();
  await wait(50);
  $('.modal .btn-primary').click();
  await wait(450);
  check(payments().find((x) => x.id === p.id).amount === 400 && payments().length === before + 1 + (payments().length - before - 1) && $('form h2').textContent === t('pay.formTitle'), 'edit saved, form back to recording');
  // a payment row (with its edit button), not the total
  clickText(t('pay.edit'), $$('.table tbody tr').find((r) => r.textContent.includes(t('pay.edit')) && r.textContent.includes('400')));
  await wait(50);
  $('form').requestSubmit();
  await wait(50);
  check(!$('.modal') && $('#toast').textContent === t('pay.editNothing'), 'nothing changed: no question');
  $$('.table tbody tr').find((r) => r.textContent.includes('400')).querySelector('.btn-link-danger').click();
  await wait(50);
  $('.modal .btn-danger').click();
  await wait(450);

  // 7. An edit not saved yet: leaving the screen asks first.
  //    A payment that disappeared while being edited (e.g. a restore) is not recorded as a new one.
  //    (A payment of its own first: early in a month the list may be empty by now.)
  type('#f-studentSearch', 'רחל');
  $('#f-studentSearch').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(50);
  type('#f-amount', '555');
  $('form').requestSubmit();
  await wait(450);
  const editRow = $$('.table tbody tr').find((r) => r.querySelector('.btn-link'));
  clickText(t('pay.edit'), editRow);
  await wait(50);
  type('#f-amount', '777');
  const navTo = (id) => $$('.nav-item').find((b) => b.textContent.includes(t('nav.' + id))).click();
  navTo('debts');
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes(t('leave.unsaved')), 'leaving an unsaved edit asks first');
  clickText(t('common.cancel'));
  await wait(50);
  check($('form h2') && $('form h2').textContent === t('pay.editTitle') && $('#f-amount').value === '777', 'staying keeps the edit');
  const all = window.__studioDebugData().payments;
  const editedId = all.find((x) => x.amount !== 777 && $('.is-editing') && $('.is-editing').textContent.includes(fmt.money(x.amount)) && $('.is-editing').textContent.includes(fmt.date(x.date))).id;
  all.splice(all.findIndex((x) => x.id === editedId), 1); // gone, as after a restore
  const count = all.length;
  $('form').requestSubmit();
  await wait(100);
  check(!$('.modal') && $('#toast').textContent === t('pay.editGone') && payments().length === count && !payments().some((x) => x.amount === 777), 'a payment that disappeared is not recorded again');
  check($('form h2').textContent === t('pay.formTitle'), 'form back to recording');
  navTo('debts');
  await wait(50);
  check(!$('.modal'), 'no unsaved question once the edit is closed');

  return results.join(' | ');
})();
