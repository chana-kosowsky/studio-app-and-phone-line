window.Screens = window.Screens || {};

// Today: one day in detail. Each group class with its regular students and cancel / move buttons,
// plus the private / hypopressive appointments. Navigate to another day.
window.Screens.today = (() => {
  const { el, bdi } = ui;
  const view = { date: null };

  function onEnter() {
    view.date = fmt.todayISO();
  }

  // Open a specific date (from the diary).
  function showDate(iso) {
    view.date = iso;
  }

  // Who was (or will be) in the group on that very date.
  const regulars = (data, classId, iso) => roster.regularsOn(data, classId, iso);

  function render(root, ctx) {
    if (!view.date) onEnter();
    const data = ctx.data;
    const today = fmt.todayISO();
    const iso = view.date;
    const items = schedule.dayItems(data, iso);
    const holiday = schedule.holidayOn(iso, data);
    const actions = Screens.classes.actions;

    const bar = el('div', { class: 'classes-bar' },
      el('div', { class: 'month-nav' },
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.date = schedule.addDays(iso, -1); ctx.rerender(); } }, t('today.prevDay')),
        el('div', { class: 'month-title' }, fmt.dayName(schedule.weekday(iso), i18n.lang), ' ', bdi(fmt.date(iso))),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.date = schedule.addDays(iso, 1); ctx.rerender(); } }, t('today.nextDay')),
        iso !== today && el('button', { class: 'btn-link', type: 'button', onclick: () => { onEnter(); ctx.rerender(); } }, t('today.backToToday'))),
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => apptDialog.open(ctx, { date: iso }) }, t('appt.add')),
    );

    const list = el('div', { class: 'day-list' });
    // Lessons nobody has paid for yet: private, or someone from outside in hypopressive
    // (the full list is on the Debts screen).
    const unpaid = billing.unpaidLessons(data, today);
    if (unpaid.length && iso === today) {
      const sum = unpaid.reduce((n, u) => n + u.amount, 0);
      list.append(el('div', { class: 'banner banner-info' },
        el('span', {}, unpaid.length === 1
          ? t('today.unpaidOne', { name: unpaid[0].name, type: t('appt.type.' + unpaid[0].appt.type), date: fmt.date(unpaid[0].date).slice(0, 5) })
          : t('today.unpaidMany', { n: unpaid.length }), ' ', bdi(fmt.money(sum))),
        el('div', { class: 'banner-actions' },
          el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => ctx.go('debts') }, t('today.unpaidShow')))));
    }
    if (holiday) list.append(el('div', { class: 'banner banner-warning' }, el('span', {}, t('today.holiday', { name: t('holiday.' + holiday) }))));

    // On a whole-day holiday the banner says it all; a part-day closing (erev Tisha B'Av evening) shows per class.
    const shown = items.filter((it) => !(holiday && it.status === 'holiday'));
    if (!shown.length && !holiday) list.append(el('p', { class: 'empty' }, t('today.empty')));

    for (const it of shown) {
      if (it.kind === 'appt') {
        list.append(el('article', { class: 'day-item is-appt' },
          el('div', { class: 'day-time' }, bdi(it.time)),
          el('div', { class: 'day-body' },
            el('div', { class: 'day-title' }, apptDialog.apptName(data, it.appt),
              it.meeting && el('span', { class: 'pill pill-inline' }, t('appt.meetingN', { n: it.meeting }))),
            el('div', { class: 'day-sub' }, billing.isEvent(it.appt) ? '' : t('appt.type.' + it.appt.type),
              apptDialog.priceLine(it.appt) && [billing.isEvent(it.appt) ? '' : ' · ', apptDialog.priceLine(it.appt)],
              it.appt.notes ? ' · ' + it.appt.notes : ''),
            // A class with sign-up: who is coming
            billing.isEvent(it.appt) && (it.appt.participants || []).length > 0 && el('div', { class: 'day-names' },
              ...apptDialog.participantNames(data, it.appt).map((p) => (p.id
                ? el('button', { class: 'name-chip', type: 'button', onclick: () => { ctx.go('students'); Screens.students.openById(p.id, ctx); } }, p.name)
                : el('span', { class: 'name-chip is-outside' }, p.name))))),
          el('div', { class: 'day-actions' },
            unpaid.some((u) => u.key === it.appt.id) &&
              el('button', { class: 'btn-link', type: 'button', onclick: () => apptDialog.markPaid(ctx, it.appt.id) }, t('appt.markPaid')),
            el('button', { class: 'btn-link', type: 'button', onclick: () => apptDialog.open(ctx, { appt: it.appt }) },
              t(billing.isEvent(it.appt) ? 'appt.editEventTitle' : 'appt.editTitle')))));
        continue;
      }
      const cls = it.cls;
      const people = regulars(data, cls.id, iso);
      const off = ['cancelled', 'movedAway', 'closed', 'holiday'].includes(it.status);
      // A class moved to this date can be moved again or cancelled here too.
      const canAct = (it.status === 'planned' || (it.status === 'movedHere' && Boolean(it.change))) && iso >= today;
      list.append(el('article', { class: 'day-item is-group' + (off ? ' is-off' : '') },
        el('div', { class: 'day-time' }, bdi(it.time)),
        el('div', { class: 'day-body' },
          el('div', { class: 'day-title' },
            el('button', { class: 'link', type: 'button', onclick: () => { ctx.go('classes'); Screens.classes.openById(cls.id, ctx); } }, t('today.group')),
            it.status !== 'planned' && el('span', { class: 'pill pill-inline' }, (it.status === 'holiday' ? t('holiday.' + schedule.holidayOn(it.date, ctx.data, it.time)) : t('classes.status.' + it.status)),
              it.status === 'movedAway' && it.change ? [' → ', bdi(`${fmt.date(it.change.newDate).slice(0, 5)} ${it.change.newTime}`)] : null,
              it.status === 'movedHere' && it.change ? [' ', t('classes.movedFrom', { date: fmt.date(it.change.date).slice(0, 5) })] : null,
              it.status === 'cancelled' && it.change && it.change.makeup ? [' · ', t('classes.makeupLater')] : null)),
          !off && el('div', { class: 'day-sub' }, t('today.regulars', { taken: people.length, cap: cls.capacity })),
          !off && (people.length
            ? el('div', { class: 'day-names' }, ...people.map((s) => el('button', {
              class: 'name-chip', type: 'button', onclick: () => { ctx.go('students'); Screens.students.openById(s.id, ctx); },
            }, s.name)))
            : el('div', { class: 'day-sub' }, t('today.noRegulars')))),
        el('div', { class: 'day-actions' },
          canAct && el('button', { class: 'btn-link', type: 'button', onclick: () => actions.moveDate(cls, it, ctx) }, t('classes.move')),
          canAct && el('button', { class: 'btn-link-danger', type: 'button', onclick: () => actions.cancelDate(cls, it, ctx) }, t('classes.cancel')),
          (it.status === 'cancelled' || it.status === 'movedAway' || it.status === 'movedHere') && it.change &&
            el('button', { class: 'btn-link', type: 'button', onclick: () => actions.restoreDate(it.change, ctx) }, t('classes.restore'))),
      ));
    }

    root.append(bar, list);
  }

  return {
    onEnter,
    showDate,
    render,
    devView(name, ctx) {
      // 'date:2026-11-23'
      if (name.startsWith('date:')) { view.date = name.slice(5); ctx.rerender(); }
    },
  };
})();
