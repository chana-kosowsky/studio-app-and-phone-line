// Run inside the app page (dev screenshot mode):
//   npx electron . --shot --screen=classes --exec=scripts/ui-tests/classes-flow.js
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
  const cards = () => $$('.class-card').length;
  const before = cards();

  // 1. New group at an existing day+time is refused (Monday 20:30 exists)
  clickText(t('classes.add'));
  await wait(50);
  clickText(fmt.dayName(1, i18n.lang));
  await wait(30);
  type('#f-time', '20:30');
  $('form').requestSubmit();
  await wait(50);
  check($('.field-error') && $('.field-error').textContent.includes('20:30'), 'duplicate day+time refused');

  // 2. A free slot is accepted and appears in the week
  type('#f-time', '18:00');
  $('form').requestSubmit();
  await wait(450);
  check(cards() === before + 1, 'new group appears in the schedule');
  const card = $$('.class-card').find((c) => c.textContent.includes('18:00'));
  check(card && card.textContent.includes('0/7'), 'new group is empty, 0/7');

  // 3. Capacity below the booked students is refused (first full card)
  $$('.class-card').find((c) => c.classList.contains('is-full')).click();
  await wait(50);
  check(!$('#f-capacity'), 'permanent-change form is closed at first');
  clickText(t('classes.editOpen'));
  await wait(50);
  type('#f-capacity', '3');
  $('form').requestSubmit();
  await wait(50);
  check($('.field-error') !== null, 'capacity below booked students refused');

  // 3b. Cancel the first upcoming date, then restore it
  const rows = () => $$('.upcoming-row');
  check(rows().length >= 1, 'next two weeks are listed');
  rows()[0].querySelector('.btn-link-danger').click();
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes(t('classes.phoneNote')), 'cancel asks and reminds about the phone line');
  check($('.modal').textContent.includes(t('classes.noMakeupHelp')) && $('.modal').textContent.includes(t('classes.makeupHelp')),
    'both choices are explained');
  $('.modal .btn-danger').click();
  await wait(50);
  check($('.modal .field-error') && $('.modal .field-error').textContent === t('classes.err.makeupChoice'), 'no choice: asks to choose');
  $$('.modal .choice')[1].click(); // will make it up
  await wait(30);
  $('.modal .btn-danger').click();
  await wait(100);
  check(rows()[0].classList.contains('occ-cancelled') && rows()[0].textContent.includes(t('classes.makeupLater')),
    'date marked cancelled, to be made up');
  const madeUp = window.__studioDebugData().classChanges.find((c) => c.type === 'cancel');
  check(madeUp && madeUp.makeup === true, 'stored as made up');
  clickText(t('classes.restore'));
  await wait(100);
  check(rows()[0].classList.contains('occ-planned'), 'restore puts it back');
  rows()[0].querySelector('.btn-link-danger').click();
  await wait(50);
  $$('.modal .choice')[0].click(); // will not make it up
  await wait(30);
  $('.modal .btn-danger').click();
  await wait(100);
  const notMadeUp = window.__studioDebugData().classChanges.find((c) => c.type === 'cancel');
  check(rows()[0].classList.contains('occ-cancelled') && !rows()[0].textContent.includes(t('classes.makeupLater')) && notMadeUp && !notMadeUp.makeup,
    'not made up: cancelled, no make-up mark');
  clickText(t('classes.restore'));
  await wait(100);

  // 3c. Move the first date to the next day at 07:00
  rows()[0].querySelector('.btn-link').click();
  await wait(50);
  const from = $('#f-newDate').value;
  const next = schedule.addDays(from, 1);
  type('#f-newDate', next);
  type('#f-newTime', '07:00');
  $('.modal').requestSubmit();
  await wait(100);
  check(rows().some((r) => r.classList.contains('occ-movedAway')) && rows().some((r) => r.classList.contains('occ-movedHere') && r.textContent.includes('07:00')),
    'move shows old date crossed out and the new date');
  clickText(t('classes.restore'));
  await wait(100);
  check(!rows().some((r) => r.classList.contains('occ-movedHere')), 'undo move');

  // 3d. A date in the past is refused; Shabbat is warned about, the second click moves
  rows()[0].querySelector('.btn-link').click();
  await wait(50);
  type('#f-newDate', schedule.addDays(fmt.todayISO(), -1));
  $('.modal').requestSubmit();
  await wait(50);
  check($('.modal .field-error') && $('.modal .field-error').textContent === t('classes.err.pastDate'), 'move to a past date refused');
  const today0 = fmt.todayISO();
  const saturday = schedule.addDays(today0, ((6 - schedule.weekday(today0) + 7) % 7) || 7);
  type('#f-newDate', saturday);
  type('#f-newTime', '07:00');
  $('.modal').requestSubmit();
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes(t('classes.shabbatWarn')), 'Shabbat warned');
  $('.modal').requestSubmit();
  await wait(100);
  check(rows().some((r) => r.classList.contains('occ-movedHere')), 'moved anyway after the warning');

  // 3e. Cancel it on its new date: its usual date shows as cancelled, and "Restore" brings it back
  rows().find((r) => r.classList.contains('occ-movedHere')).querySelector('.btn-link-danger').click();
  await wait(50);
  $$('.modal .choice')[0].click();
  await wait(30);
  $('.modal .btn-danger').click();
  await wait(100);
  check(!rows().some((r) => r.classList.contains('occ-movedHere')) && rows()[0].classList.contains('occ-cancelled'),
    'moved class cancelled from its new date');
  clickText(t('classes.restore'));
  await wait(100);
  check(rows()[0].classList.contains('occ-planned'), 'restored to its usual day');

  // 4. Close a group with students: confirm, students are unbooked
  const studentsBefore = ctxStudentsIn();
  $('.btn-danger-outline').click();
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes(String(studentsBefore)), 'close asks, naming how many students');
  $('.modal .btn-danger').click();
  await wait(450);
  check(cards() === before, 'closed group left the schedule');

  // 5. Permanent change of day and time from a date: the old group ends, a new one starts
  const data = window.__studioDebugData();
  const today = fmt.todayISO();
  const changeFrom = schedule.addDays(today, 7);
  const withStudents = $$('.class-card').find((c) => !c.classList.contains('is-full') && !/\b0\//.test(c.textContent));
  withStudents.click();
  await wait(50);
  const title = $('.form-header h2').textContent;
  const oldId = data.classes.find((c) => title.includes(c.time) && title.includes(fmt.dayName(c.day, i18n.lang)) && schedule.notEnded(c, today)).id;
  const people = roster.seatHolders(data, oldId, today).length;
  const inItToday = roster.regularsOn(data, oldId, today).length; // seat holders who have already started
  clickText(t('classes.editOpen'));
  await wait(50);
  clickText(fmt.dayName(5, i18n.lang));
  await wait(30);
  type('#f-time', '10:00');
  type('#f-from', changeFrom);
  // A cancel already set after the change date: another weekday, so it is dropped - after asking
  let cancelDate = changeFrom;
  while (schedule.weekday(cancelDate) !== data.classes.find((c) => c.id === oldId).day) cancelDate = schedule.addDays(cancelDate, 1);
  data.classChanges.push({ id: 'x-ui-drop', classId: oldId, date: cancelDate, type: 'cancel', createdAt: new Date().toISOString() });
  $('form').requestSubmit();
  await wait(50);
  check($('.modal') && $('.modal').textContent.includes(fmt.date(cancelDate).slice(0, 5)), 'a cancel on a date the new day does not have: asks, naming the date');
  $('.modal .btn-secondary').click();
  await wait(50);
  check(!data.classes.find((c) => c.id === oldId).endDate && data.classChanges.some((c) => c.id === 'x-ui-drop'), 'cancel changes nothing');
  $('form').requestSubmit();
  await wait(50);
  $('.modal .btn-primary').click();
  await wait(450);
  check(!data.classChanges.some((c) => c.id === 'x-ui-drop'), 'after saving, the cancel is removed');
  const old = data.classes.find((c) => c.id === oldId);
  const neu = data.classes.find((c) => c.day === 5 && c.time === '10:00');
  check(old.endDate === changeFrom && neu && neu.startDate === changeFrom, 'old group ends and new one starts on the chosen date');
  check(roster.seatHolders(data, neu.id, today).length === people && roster.regularsOn(data, oldId, today).length === inItToday,
    'students move to the new group from that date, still in the old one until then');
  check($$('.class-card').some((c) => c.textContent.includes('10:00') && c.querySelector('.class-note')), 'new group shows its start date');

  function ctxStudentsIn() {
    const m = $('.class-side h2').textContent.match(/\d+/);
    return m ? Number(m[0]) : -1;
  }

  return results.join(' | ');
})();
