window.Screens = window.Screens || {};

// Diary: one week, a column per day, everything in it by time —
// group classes (cancelled / moved shown as such) and private / hypopressive appointments.
window.Screens.diary = (() => {
  const { el, bdi } = ui;
  const view = { week: null };

  function onEnter() {
    view.week = schedule.weekStart(fmt.todayISO());
  }

  const shortDate = (iso) => fmt.date(iso).slice(0, 5);

  function render(root, ctx) {
    if (!view.week) onEnter();
    const data = ctx.data;
    const today = fmt.todayISO();
    const days = [0, 1, 2, 3, 4, 5].map((i) => schedule.addDays(view.week, i)); // Sunday..Friday
    const isThisWeek = view.week === schedule.weekStart(today);

    const bar = el('div', { class: 'classes-bar' },
      el('div', { class: 'month-nav' },
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.week = schedule.addDays(view.week, -7); ctx.rerender(); } }, t('diary.prevWeek')),
        el('div', { class: 'month-title' }, bdi(`${shortDate(days[0])} – ${shortDate(days[5])}`)),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.week = schedule.addDays(view.week, 7); ctx.rerender(); } }, t('diary.nextWeek')),
        !isThisWeek && el('button', { class: 'btn-link', type: 'button', onclick: () => { onEnter(); ctx.rerender(); } }, t('diary.thisWeek'))),
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => apptDialog.open(ctx, { date: today >= days[0] && today <= days[5] ? today : days[0] }) }, t('appt.add')),
    );

    const legend = el('div', { class: 'legend' },
      el('span', { class: 'legend-item legend-group' }, t('diary.legendGroup')),
      el('span', { class: 'legend-item legend-appt' }, t('diary.legendPrivate')));

    const grid = el('div', { class: 'week diary-week', style: '--cols:6' },
      ...days.map((iso) => {
        const items = schedule.dayItems(data, iso);
        const holiday = schedule.holidayOn(iso, data);
        return el('div', { class: 'week-day' + (iso === today ? ' is-today' : '') },
          el('button', {
            class: 'week-day-name diary-day-name', type: 'button',
            onclick: () => { Screens.today.showDate(iso); ctx.go('today', { keepState: true }); },
          }, fmt.dayName(schedule.weekday(iso), i18n.lang), ' ', bdi(shortDate(iso))),
          holiday && el('div', { class: 'diary-holiday' }, t('holiday.' + holiday)),
          ...items.filter((it) => !(holiday && it.status === 'holiday')).map((it) => item(it, ctx)),
          !items.length && !holiday && el('div', { class: 'diary-empty' }, t('diary.empty')),
        );
      }));

    root.append(bar, legend, grid);
  }

  function item(it, ctx) {
    if (it.kind === 'appt') {
      return el('button', { class: 'diary-item is-appt', type: 'button', onclick: () => apptDialog.open(ctx, { appt: it.appt }) },
        el('span', { class: 'diary-time' }, bdi(it.time)),
        el('span', { class: 'diary-title' }, apptDialog.apptName(ctx.data, it.appt)),
        el('span', { class: 'diary-sub' }, billing.isEvent(it.appt)
          ? [it.meeting ? t('appt.meetingN', { n: it.meeting }) + ' · ' : '', t('appt.taken', { n: (it.appt.participants || []).length, cap: it.appt.capacity || '?' })]
          : t('appt.type.' + it.appt.type)));
    }
    const off = ['cancelled', 'movedAway', 'closed', 'holiday'].includes(it.status);
    return el('button', {
      class: 'diary-item is-group' + (off ? ' is-off' : '') + (it.status === 'movedHere' ? ' is-moved' : ''), type: 'button',
      onclick: () => { ctx.go('classes'); Screens.classes.openById(it.cls.id, ctx); },
    },
    el('span', { class: 'diary-time' }, bdi(it.time)),
    el('span', { class: 'diary-title' }, t('diary.group')),
    it.status !== 'planned' && el('span', { class: 'diary-sub' }, (it.status === 'holiday' ? t('holiday.' + schedule.holidayOn(it.date, ctx.data, it.time)) : t('classes.status.' + it.status))));
  }

  return { onEnter, render };
})();
