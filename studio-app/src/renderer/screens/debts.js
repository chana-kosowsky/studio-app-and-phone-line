window.Screens = window.Screens || {};

// Debts: how much money is owed to the teacher, in total and per student,
// plus the expected income for the current month.
window.Screens.debts = (() => {
  const { el, bdi } = ui;
  const view = { tab: 'owing', open: new Set() }; // open: which explanations are shown

  function onEnter() {
    view.tab = 'owing';
  }

  // The last day of a month ('2026-11' -> '2026-11-30').
  function endOfMonth(ym) {
    return schedule.addDays(billing.addMonths(ym + '-01', 1), -1);
  }

  function monthName(ym) {
    const [y, m] = ym.split('-').map(Number);
    return new Intl.DateTimeFormat(i18n.lang === 'en' ? 'en-GB' : 'he-IL', { month: 'long' }).format(new Date(y, m - 1, 1));
  }

  function render(root, ctx) {
    const data = ctx.data;
    const today = fmt.todayISO();
    const ym = today.slice(0, 7);
    const monthEnd = endOfMonth(ym);

    const paid = billing.paidByStudent(data.payments);
    const rows = data.students.map((s) => ({
      s,
      left: roster.hasLeft(s, today),
      ...billing.studentBalance(s, data, today, paid),
    }));
    const owing = rows.filter((r) => r.balance > 0).sort((a, b) => b.balance - a.balance);
    // Lessons not paid by someone who is not one of her students (hers are in her balance):
    // private lessons, and someone from outside in hypopressive.
    const unpaid = billing.unpaidLessons(data, today);
    const unpaidSum = unpaid.reduce((sum, u) => sum + u.amount, 0);
    const totalOwed = owing.reduce((sum, r) => sum + r.balance, 0) + unpaidSum;
    const totalCredit = rows.filter((r) => r.balance < 0).reduce((sum, r) => sum - r.balance, 0);

    // Expected this month: every charge dated in the current month, including later this month,
    // and every private lesson and hypopressive place this month (paid or not; a student's are among her
    // charges, so those are left out there).
    let expected = billing.lessonsIn(data, ym);
    for (const s of data.students) {
      for (const c of billing.chargeSchedule(s, data.settings, monthEnd, data)) {
        if (c.date.startsWith(ym) && c.kind !== 'private' && c.kind !== 'hypopressive') expected += c.amount;
      }
    }
    const received = data.payments
      .filter((p) => p.date && p.date.startsWith(ym))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0) + billing.lessonsPaidIn(data, ym);

    // ---------- top ----------
    // Each box explains itself only on request: a small arrow opens the explanation.
    const toggle = (id) => el('button', {
      class: 'help-toggle' + (view.open.has(id) ? ' is-open' : ''), type: 'button',
      'aria-expanded': view.open.has(id) ? 'true' : 'false', 'aria-label': t('debts.explain'), title: t('debts.explain'),
      onclick: () => { if (view.open.has(id)) view.open.delete(id); else view.open.add(id); ctx.rerender(); },
    }, icons.icon('chevron'));
    const help = (id, text, cls) => view.open.has(id) && el('div', { class: cls }, text);

    const hero = el('section', { class: 'hero' },
      el('div', { class: 'hero-label' }, t('debts.totalLabel'), toggle('total')),
      el('div', { class: 'hero-number' }, bdi(fmt.money(totalOwed))),
      el('div', { class: 'hero-sub' },
        owing.length === 0 && !unpaid.length ? t('debts.noneOwing')
          : [
            owing.length === 0 ? null : owing.length === 1 ? t('debts.owingOneShort') : t('debts.owingCountShort', { n: owing.length }),
            owing.length && unpaid.length ? ' · ' : null,
            !unpaid.length ? null : unpaid.length === 1 ? t('debts.privateOneShort') : t('debts.privateCountShort', { n: unpaid.length }),
          ]),
      help('total', t('debts.totalHelp'), 'hero-help'),
    );

    const stat = (id, label, value, text) => el('div', { class: 'stat' },
      el('div', { class: 'stat-label' }, label, toggle(id)),
      el('div', { class: 'stat-value' }, bdi(fmt.money(value))),
      help(id, text, 'stat-help'));

    const stats = el('div', { class: 'stats' },
      stat('expected', t('debts.expected', { month: monthName(ym) }), expected, t('debts.expectedHelp')),
      stat('received', t('debts.received', { month: monthName(ym) }), received, t('debts.receivedHelp')),
      totalCredit > 0 && stat('credits', t('debts.credits'), totalCredit, t('debts.creditsHelp')),
    );

    // ---------- table ----------
    const tabs = el('div', { class: 'tabs', role: 'tablist' },
      ...[['owing', t('debts.tabOwing', { n: owing.length })], ['all', t('debts.tabAll', { n: rows.length })]].map(([id, label]) =>
        el('button', {
          class: 'tab' + (view.tab === id ? ' is-active' : ''), type: 'button', role: 'tab',
          'aria-selected': view.tab === id ? 'true' : 'false',
          onclick: () => { view.tab = id; ctx.rerender(); },
        }, label)),
    );

    const list = view.tab === 'owing'
      ? owing
      : rows.slice().sort((a, b) => b.balance - a.balance || a.s.name.localeCompare(b.s.name, 'he'));

    let body;
    if (!list.length) {
      body = el('p', { class: 'empty' }, view.tab === 'owing' ? t('debts.noneOwing') : t('debts.emptyAll'));
    } else {
      body = el('table', { class: 'table' },
        el('thead', {}, el('tr', {},
          el('th', {}, t('debts.col.student')),
          el('th', { class: 'num' }, t('debts.col.charges')),
          el('th', { class: 'num' }, t('debts.col.paid')),
          el('th', { class: 'num' }, t('debts.col.balance')),
          el('th', {}))),
        el('tbody', {}, ...list.map((r) => el('tr', {},
          el('td', { class: 'strong' },
            el('button', { class: 'link', type: 'button', onclick: () => openStudent(r.s.id, ctx) }, r.s.name),
            r.left && el('span', { class: 'pill pill-inline' }, t('debts.left'))),
          // Opening debt is part of what she had to pay.
          el('td', { class: 'num muted' }, bdi(fmt.money(r.charges + r.opening))),
          el('td', { class: 'num muted' }, bdi(fmt.money(r.paid))),
          el('td', { class: 'num ' + (r.balance > 0 ? 'text-danger' : r.balance < 0 ? 'text-success' : '') },
            bdi(fmt.money(Math.abs(r.balance))),
            r.balance < 0 && el('span', { class: 'muted small' }, ' ' + t('students.credit', { amount: '' }).trim())),
          el('td', { class: 'actions' },
            r.balance > 0 && el('button', {
              class: 'btn btn-secondary btn-small', type: 'button',
              onclick: () => { Screens.payments.preselect(r.s.id, ctx); ctx.go('payments', { keepState: true }); },
            }, t('debts.pay'))),
        ))),
      );
    }

    // ---------- private lessons not paid ----------
    const privatePanel = unpaid.length > 0 && el('section', { class: 'panel wide debts-private' },
      el('h2', {}, t('debts.privateTitle')),
      el('table', { class: 'table' },
        el('thead', {}, el('tr', {},
          el('th', {}, t('debts.col.date')),
          el('th', {}, t('debts.col.name')),
          el('th', { class: 'num' }, t('debts.col.amount')),
          el('th', {}))),
        el('tbody', {}, ...unpaid.map((u) => el('tr', {},
          el('td', { class: 'muted' }, bdi(fmt.date(u.date)), ' ', bdi(u.time)),
          el('td', { class: 'strong' },
            el('button', { class: 'link', type: 'button', onclick: () => apptDialog.open(ctx, { appt: u.appt }) }, u.name),
            el('span', { class: 'muted small' }, ' · ' + t('appt.type.' + u.appt.type))),
          el('td', { class: 'num text-danger' }, bdi(fmt.money(u.amount))),
          el('td', { class: 'actions' },
            el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => apptDialog.markPaid(ctx, u.key) }, t('appt.markPaid'))))))));

    root.append(
      el('div', { class: 'debts-top' }, hero, stats),
      privatePanel,
      el('section', { class: 'panel wide debts-students' }, tabs, body),
    );
  }

  function openStudent(id, ctx) {
    ctx.go('students');
    Screens.students.openById(id, ctx);
  }

  // Screenshots (--view=help): every explanation open.
  function devView(name, ctx) {
    if (name === 'help') { view.open = new Set(['total', 'expected', 'received', 'credits']); ctx.rerender(); }
  }

  return { onEnter, render, devView };
})();
