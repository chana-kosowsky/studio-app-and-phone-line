// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=diary --exec=scripts/ui-tests/diary-flow.js
// Private lessons: price, "paid on the spot", linking one of her students, and "paid" on Debts.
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
  const data = () => window.__studioDebugData();
  const money = (s) => Number(s.replace(/[^\d.-]/g, ''));
  // A past weekday that is not Shabbat, so the lesson is already owed.
  let past = schedule.addDays(fmt.todayISO(), -3);
  if (schedule.weekday(past) === 6) past = schedule.addDays(past, -1);
  // Submit; a clash warning asks once more.
  const submit = async () => {
    $('.modal .btn-primary').click();
    await wait(60);
    if ($('.modal .text-warning')) { $('.modal .btn-primary').click(); await wait(60); }
  };

  // 1. A new private lesson starts with the last price; a missing price is an error
  clickText(t('appt.add'));
  await wait(60);
  check($('#a-price') && $('#a-price').value === '180', 'price starts with the last one used');
  type('#a-name', 'בדיקה חיצונית');
  type('#a-date', past);
  type('#a-time', '07:00');
  type('#a-price', '');
  $('.modal .btn-primary').click();
  await wait(60);
  check($('#a-price').getAttribute('aria-invalid') === 'true', 'missing price is an error');
  type('#a-price', '99');
  check([...$$('.modal .segment')].find((b) => b.textContent === t('appt.unpaid')).classList.contains('is-active'), 'not paid by default');
  await submit();
  const outside = data().diary.find((a) => a.name === 'בדיקה חיצונית');
  check(outside && outside.price === 99 && outside.paid === false && !outside.studentId, 'saved with its price, not paid');

  // 2. Hypopressive has no price
  clickText(t('appt.add'));
  await wait(60);
  clickText(t('appt.type.hypopressive'));
  await wait(40);
  check(!$('#a-price'), 'no price for hypopressive');
  clickText(t('common.cancel'));
  await wait(40);

  // 3. Linking one of her students: typing her name offers her
  const student = data().students.find((s) => !roster.hasLeft(s, fmt.todayISO()));
  const before = billing.studentBalance(student, data(), fmt.todayISO()).balance;
  clickText(t('appt.add'));
  await wait(60);
  type('#a-name', student.name.slice(0, 4));
  await wait(40);
  const pick = $$('.modal .suggestion').find((b) => b.textContent === student.name);
  check(Boolean(pick), 'her name is offered');
  pick.click();
  await wait(60);
  check($('.modal .picked-name') && $('.modal .picked-name').textContent === student.name, 'she is linked');
  check($('.modal').textContent.includes(t('appt.unpaidLinkedHelp', { name: student.name })), 'says it goes into her debt');
  type('#a-date', past);
  type('#a-time', '07:00');
  type('#a-price', '120');
  await submit();
  const linked = data().diary.find((a) => a.studentId === student.id && a.price === 120);
  check(Boolean(linked), 'saved linked to her');
  check(billing.studentBalance(student, data(), fmt.todayISO()).balance === before + 120, 'her debt went up by 120');

  // 4. Paid on the spot: out of her debt
  if (schedule.weekStart(past) < schedule.weekStart(fmt.todayISO())) {
    clickText(t('diary.prevWeek'));
    await wait(60);
  }
  const item = $$('.diary-item.is-appt').find((b) => b.textContent.includes(student.name) && b.textContent.includes('07:00'));
  check(Boolean(item), 'the lesson is in the diary');
  item.click();
  await wait(60);
  clickText(t('appt.paid'));
  await wait(40);
  await submit();
  check(billing.studentBalance(student, data(), fmt.todayISO()).balance === before, 'paid on the spot: her debt is back');

  // 5. Debts: the lesson from outside is listed; "paid" takes it off the total
  $$('.nav-item')[4].click();
  await wait(80);
  const total = money($('.hero-number').textContent);
  const row = $$('.table tbody tr').find((tr) => tr.textContent.includes('בדיקה חיצונית'));
  check(Boolean(row), 'listed under private lessons not paid');
  clickText(t('appt.markPaid'), row);
  await wait(80);
  check(!$$('.table tbody tr').some((tr) => tr.textContent.includes('בדיקה חיצונית')), 'gone after "paid"');
  check(money($('.hero-number').textContent) === total - 99, 'total went down by 99');
  check(data().diary.find((a) => a.name === 'בדיקה חיצונית').paidOn === fmt.todayISO(), 'paid today');

  // 6. A special class with sign-up: places, a participant, and how the students hear of it
  $$('.nav-item')[5].click(); // the diary
  await wait(80);
  let ahead = schedule.addDays(fmt.todayISO(), 2);
  if (schedule.weekday(ahead) === 6) ahead = schedule.addDays(ahead, 1);
  clickText(t('appt.add'));
  await wait(60);
  clickText(t('appt.type.special'));
  await wait(40);
  check($('#a-capacity').value === '7' && !$('#a-name') && !$('#a-price'), 'special: 7 places, no name, no price');
  type('#a-date', ahead);
  type('#a-time', '07:00');
  const someone = data().students.find((s) => !roster.hasLeft(s, fmt.todayISO()) && s.id !== student.id);
  type('#a-who', someone.name); // the full name: several students share a first name
  await wait(40);
  $('#a-who').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(60);
  check($('.modal .participant') && $('.modal .participant').textContent.includes(someone.name), 'Enter adds the first match');
  await submit();
  check($('.modal') && $('.modal').textContent.includes(t('appt.eventLineNote')), 'a new class says how the students hear of it');
  clickText(t('appt.understood'));
  await wait(40);
  const sp = data().diary.find((a) => a.type === 'special' && a.date === ahead && a.time === '07:00');
  check(sp && sp.open === true && sp.capacity === 7 && sp.participants.length === 1 && sp.participants[0].studentId === someone.id, 'saved: open, 7 places, her as a participant');

  // 7. Hypopressive: two meetings, one of hers and one from outside
  const hisBefore = billing.studentBalance(someone, data(), fmt.todayISO()).balance;
  clickText(t('appt.add'));
  await wait(60);
  clickText(t('appt.type.hypopressive'));
  await wait(40);
  check($('#a-capacity').value === '3' && $('#a-date2'), 'hypopressive: 3 places, a second meeting');
  type('#a-date', past);
  type('#a-time', '07:00');
  type('#a-date2', schedule.addDays(past, 1) === ahead || schedule.weekday(schedule.addDays(past, 1)) === 6 ? schedule.addDays(past, 2) : schedule.addDays(past, 1));
  type('#a-time2', '07:00');
  type('#a-who', someone.name); // the full name: several students share a first name
  await wait(40);
  $('#a-who').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(60);
  type('#a-who', 'אורחת בדיקה');
  await wait(40);
  clickText(t('appt.addOutside', { name: 'אורחת בדיקה' }));
  await wait(60);
  check($$('.modal .participant').length === 2, 'two participants');
  await submit();
  clickText(t('appt.understood'));
  await wait(40);
  check(billing.studentBalance(someone, data(), fmt.todayISO()).balance === hisBefore + 350, 'her debt went up by 350');

  // 8. Debts: the one from outside is listed under lessons not paid; "paid" takes it off
  $$('.nav-item')[4].click();
  await wait(80);
  const guest = $$('.debts-private .table tbody tr').find((tr) => tr.textContent.includes('אורחת בדיקה'));
  check(guest && guest.textContent.includes(t('appt.type.hypopressive')), 'listed with its kind');
  clickText(t('appt.markPaid'), guest);
  await wait(80);
  check(!$$('.debts-private .table tbody tr').some((tr) => tr.textContent.includes('אורחת בדיקה')), 'gone after "paid"');

  // 9. Closing sign-up and removing a participant
  const hy = data().diary.find((a) => a.type === 'hypopressive' && a.date === past && a.time === '07:00');
  $$('.nav-item')[0].click();
  await wait(60);
  Screens.today.showDate(past);
  $$('.nav-item')[5].click();
  await wait(60);
  if (schedule.weekStart(past) < schedule.weekStart(fmt.todayISO())) { clickText(t('diary.prevWeek')); await wait(60); }
  const card = $$('.diary-item.is-appt').find((b) => b.textContent.includes(t('appt.type.hypopressive')) && b.textContent.includes('07:00'));
  check(card && card.textContent.includes(t('appt.taken', { n: 2, cap: 3 })), 'the diary shows 2 of 3');
  card.click();
  await wait(60);
  clickText(t('appt.regClosed'));
  await wait(40);
  clickText(t('appt.removeParticipant'), $$('.modal .participant').find((li) => li.textContent.includes(someone.name)));
  await wait(40);
  await submit();
  const after = data().diary.find((a) => a.id === hy.id);
  check(after.open === false && after.participants.length === 1 && after.participants[0].name === 'אורחת בדיקה', 'closed, and she was removed');
  check(billing.studentBalance(someone, data(), fmt.todayISO()).balance === hisBefore, 'her debt is back');

  return results.join(' | ');
})();
