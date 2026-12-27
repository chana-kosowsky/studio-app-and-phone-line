// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=debts --exec=scripts/ui-tests/debts-flow.js
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const results = [];
  const check = (cond, label) => {
    if (!cond) throw new Error('FAILED: ' + label);
    results.push('ok ' + label);
  };
  const money = (s) => Number(s.replace(/[^\d.-]/g, ''));

  // 1. Hero total = sum of the balance column on the "owing" tab
  const total = money($('.hero-number').textContent);
  const sum = $$('.debts-students .table tbody tr').map((tr) => money(tr.children[3].textContent)).reduce((a, b) => a + b, 0);
  // plus the private lessons nobody has paid for
  const privateSum = $$('.debts-private .table tbody tr').map((tr) => money(tr.children[2].textContent)).reduce((a, b) => a + b, 0);
  check(total === sum + privateSum && total > 0, `total ${total} matches rows`);

  // 1b. Explanations are hidden; the small arrow opens one, and again closes it
  check(!$('.hero-help') && !$('.stat-help'), 'explanations hidden at first');
  $$('.stat .help-toggle')[0].click();
  await wait(50);
  check($$('.stat-help').length === 1 && $$('.stat .help-toggle')[0].getAttribute('aria-expanded') === 'true', 'the arrow opens one explanation');
  $$('.stat .help-toggle')[0].click();
  await wait(50);
  check(!$('.stat-help'), 'the arrow closes it again');
  $('.hero .help-toggle').click();
  await wait(50);
  check($('.hero-help') !== null, 'the total has an explanation too');
  $('.hero .help-toggle').click();
  await wait(50);

  // 2. Rows sorted by balance, biggest first
  const balances = $$('.debts-students .table tbody tr').map((tr) => money(tr.children[3].textContent));
  check(balances.every((v, i) => i === 0 || balances[i - 1] >= v), 'sorted by debt');

  // 3. "Record payment" opens payments with the student chosen and the debt as amount
  const firstName = $('.debts-students .table tbody tr .link').textContent;
  const firstDebt = balances[0];
  $('.debts-students .table tbody tr .actions .btn').click();
  await wait(80);
  check($('.picked-name') && $('.picked-name').textContent === firstName, 'payment screen has the student');
  check(Number($('#f-amount').value) === firstDebt, 'amount prefilled with the debt');

  // 4. Back to debts, clicking a name opens her card
  $$('.nav-item')[4].click();
  await wait(80);
  $('.debts-students .table tbody tr .link').click();
  await wait(80);
  check($('#f-name') && $('#f-name').value === firstName, 'name opens the student card');

  return results.join(' | ');
})();
