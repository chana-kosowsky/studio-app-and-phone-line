// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=students --exec=scripts/ui-tests/students-flow.js
// Returns a summary string; throws on failure.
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

  const before = $$('.list-row').length;

  // 1. Empty form -> errors shown, nothing saved
  clickText(t('students.add'));
  await wait(50);
  clickText(t('student.save'));
  await wait(50);
  check($$('.field-error').length >= 2, 'empty form shows errors');

  // Unique numbers and names each run, so the test can be repeated on the same data.
  const n = String(Date.now()).slice(-7);
  const phoneA = '050' + n;
  const phoneB = '052' + String((Number(n) + 1) % 1e7).padStart(7, '0');
  const nameA = 'בדיקה ' + n;

  // 2. Fill and "save and add another"
  type('#f-name', nameA);
  type('#f-phone', '050-' + n);
  $('[data-key^="class-"]:not(:disabled)').click();
  await wait(50);
  clickText(t('student.saveAndNew'));
  await wait(50);
  check($('#f-name').value === '', 'form cleared after save-and-add');

  // 3. Duplicate phone -> error naming the other student
  type('#f-name', 'בדיקה שנייה');
  type('#f-phone', phoneA);
  clickText(t('student.save'));
  await wait(50);
  check($$('.field-error').some((e) => e.textContent.includes(nameA)), 'duplicate phone rejected');

  // 4. Fix phone with +972 format -> saved, back to list
  type('#f-phone', '+972 ' + phoneB.slice(1));
  clickText(t('student.save'));
  await wait(450); // let auto-save run
  check($$('.list-row').length === before + 2, 'two students added to list');

  // 5. Search by phone digits
  type('.search', phoneB.slice(3));
  await wait(50);
  check($$('.list-row').length === 1 && $('.list-row').textContent.includes('052-' + phoneB.slice(3)), 'search by phone, +972 normalized');
  // 5b. Phone search from the first digit: two digits of the new student's number find her,
  // and every row shown has those digits in one of its numbers.
  const two = phoneB.slice(4, 6);
  type('.search', two);
  await wait(50);
  const shown = $$('.list-row').map((r) => r.querySelector('.list-row-title').textContent);
  const people = window.__studioDebugData().students;
  check(shown.length > 0 && shown.includes(people.find((s) => s.phone === phoneB).name) &&
    shown.every((name) => people.some((s) => s.name === name && [s.phone, s.phone2].some((p) => p && p.includes(two)))),
  'phone search works from 2 digits');
  type('.search', '');

  // 6. Plan history on an existing student: change, cancel the change, leave, undo leaving
  const data = window.__studioDebugData();
  const today = fmt.todayISO();
  const byId = (id) => data.students.find((s) => s.id === id);
  const openByPhone = async (s) => {
    type('.search', s.phone);
    await wait(50);
    $('.list-row').click();
    await wait(50);
  };
  const m = data.students.find((s) => roster.planIdNow(s, today) === 'monthly' && !roster.leaveDate(s) &&
    roster.periods(s).length === 1 && roster.startDate(s) < today && data.payments.some((p) => p.studentId === s.id));
  await openByPhone(m);
  clickText(t('plan.change'));
  await wait(50);
  $('.modal').requestSubmit();
  await wait(100);
  const renewal = billing.nextRenewal(m, data.settings, today, data);
  check(roster.periods(byId(m.id)).length === 2 && roster.upcomingPeriod(byId(m.id), today).from === renewal,
    'plan change starts at the next renewal');
  check($$('.plan-row').length === 2 && $('.plan-panel').textContent.includes(t('plan.upcoming')), 'history shows the coming plan');
  clickText(t('plan.cancelChange'));
  await wait(100);
  check(roster.periods(byId(m.id)).length === 1, 'scheduled change cancelled');
  clickText(t('plan.leave'));
  await wait(50);
  $('.modal').requestSubmit();
  await wait(100);
  check(roster.leaveDate(byId(m.id)) === today && roster.classIdsFrom(byId(m.id), today).length === 0, 'leaving frees her places');
  // She left today, so the card has one "coming back" button that asks what happened.
  check(!$$('button').some((b) => b.textContent.trim() === t('plan.undoLeave')), 'one "coming back" button, no "undo leaving"');
  clickText(t('plan.return'));
  await wait(50);
  $('.modal').requestSubmit();
  await wait(50);
  check($('.modal .field-error') && $('.modal .field-error').textContent === t('plan.err.returnChoice'), 'must choose what happened');
  clickText(t('plan.returnMistake') + t('plan.returnMistakeHelp'));
  await wait(50);
  $('.modal').requestSubmit();
  await wait(100);
  check(roster.leaveDate(byId(m.id)) === '' && roster.periods(byId(m.id)).length === 1, 'entered by mistake: the plan simply continues');
  clickText(t('plan.leave'));
  await wait(50);
  $('.modal').requestSubmit();
  await wait(100);
  clickText(t('plan.return'));
  await wait(50);
  clickText(t('plan.returnBreak') + t('plan.returnBreakHelp'));
  await wait(50);
  type('#f-returnDate', schedule.addDays(today, 3));
  $('.modal').requestSubmit();
  await wait(100);
  const ps = roster.periods(byId(m.id));
  check(ps.length === 2 && ps[0].to === today && ps[1].from === schedule.addDays(today, 3), 'after a break: a new plan from the date she comes back');
  clickText(t('student.back'));
  await wait(50);

  // 7. Trial student signs up today: the trial price is deducted only until the end of the week
  // after the trial week (billing.trialOffsetUntil); the window says which. Classes can be chosen.
  const tr = data.students.find((s) => roster.planIdNow(s, today) === 'trial' && !roster.leaveDate(s) && roster.startDate(s) < today);
  const until = billing.trialOffsetUntil(roster.startDate(tr));
  const deducted = today <= until;
  await openByPhone(tr);
  check(!$('[data-key^="class-"]'), 'no class picker on a trial');
  clickText(t('plan.signUp'));
  await wait(50);
  const said = t(deducted ? 'plan.signUpOffset' : 'plan.signUpNoOffset', { date: fmt.date(until) });
  check($('.modal').textContent.includes(said), 'the sign-up window says whether the trial price is deducted');
  $('.modal').requestSubmit();
  await wait(100);
  check(roster.planIdNow(byId(tr.id), today) !== 'trial', 'signed up');
  check($$('.charges-list li').some((li) => li.textContent.includes(t('charge.trialOffset'))) === deducted,
    deducted ? 'trial price deducted in the charges list' : 'trial too long ago: not deducted');
  check(Boolean($('[data-key^="class-"]')), 'class picker appears after signing up');
  clickText(t('student.back'));
  await wait(50);
  type('.search', '');

  // 8. The same number in "phone" and "second phone" is refused
  clickText(t('students.add'));
  await wait(50);
  const phoneC = '053' + n;
  type('#f-name', 'בדיקת מחיקה ' + n);
  type('#f-phone', phoneC);
  type('#f-phone2', '053-' + n);
  clickText(t('student.save'));
  await wait(50);
  check($$('.field-error').some((e) => e.textContent === t('student.err.phoneSame')), 'same number in both fields refused');

  // 9. Leaving a changed form asks first; "cancel" keeps the form
  $$('.nav-item')[0].click();
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes(t('leave.unsaved')), 'leaving with unsaved changes asks');
  clickText(t('common.cancel'));
  await wait(50);
  check($('#f-name') && $('#f-name').value === 'בדיקת מחיקה ' + n, 'cancel keeps the form');
  type('#f-phone2', '');
  clickText(t('student.save'));
  await wait(450);

  // 10. A student with no payments can be deleted (added by mistake)
  type('.search', phoneC);
  await wait(50);
  $('.list-row').click();
  await wait(50);
  check(!$('.modal'), 'opening a saved card does not ask');
  clickText(t('student.delete'));
  await wait(50);
  // With a debt, the question says how much is deleted with her.
  check($('.modal').textContent.includes(t('student.deleteDebt', { amount: '0000' }).split('0000')[0].trim()), 'the delete question shows her debt');
  $('.modal .btn-danger').click();
  await wait(100);
  check(!window.__studioDebugData().students.some((s) => s.phone === phoneC), 'student deleted');
  // ...but not one with payments
  type('.search', '');
  await openByPhone(m);
  check(!$$('button').some((b) => b.textContent.trim() === t('student.delete')), 'no delete for a student with payments');
  clickText(t('student.back'));
  await wait(50);

  // 11. A trial that ran out (30 days) is under "left", with "sign up" and no "undo leaving"
  const lapsed = data.students.find((s) => roster.isLapsedTrial(s, today));
  check(Boolean(lapsed), 'an old trial moved to "left" by itself');
  $$('.tab')[1].click();
  await wait(50);
  await openByPhone(lapsed);
  check($$('button').some((b) => b.textContent.trim() === t('plan.signUp')) &&
    !$$('button').some((b) => b.textContent.trim() === t('plan.undoLeave')), 'a lapsed trial can sign up');
  clickText(t('student.back'));
  await wait(50);
  type('.search', '');

  return results.join(' | ');
})();
