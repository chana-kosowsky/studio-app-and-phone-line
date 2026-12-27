window.Screens = window.Screens || {};

// Students: searchable list (active / left) and the student card (add / edit).
// Plan history and dated group places live in roster.js; this screen only shows and changes them.
window.Screens.students = (() => {
  const { el, bdi } = ui;

  // Screen state survives re-renders; reset when the user navigates here from another screen.
  const view = { mode: 'list', id: null, tab: 'active', query: '', draft: null, errors: {}, focus: null };

  function onEnter() {
    Object.assign(view, { mode: 'list', id: null, query: '', draft: null, errors: {}, focus: null });
  }

  // ---------- helpers ----------
  const normalizePhone = fmt.phoneDigits;

  function formatPhone(digits) {
    if (!digits) return '';
    if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    if (digits.length === 9) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
    return digits;
  }

  const dayName = (day) => fmt.dayName(day, i18n.lang);

  function planName(data, planId) {
    if (planId === 'trial') return t('plan.trial');
    const p = billing.findPlan(data.settings, planId);
    return p ? (i18n.lang === 'en' ? p.nameEn : p.nameHe) : '';
  }

  // Groups to choose from: not closed, by day and time.
  function sortedClasses(data, today) {
    return data.classes.filter((c) => schedule.notEnded(c, today))
      .sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
  }

  function classLabel(data, classId) {
    const c = data.classes.find((x) => x.id === classId);
    return c ? `${dayName(c.day)} ${c.time}` : '';
  }

  function statusPill(balance) {
    if (balance > 0) return el('span', { class: 'pill pill-danger' }, t('students.owes', { amount: '' }), bdi(fmt.money(balance)));
    if (balance < 0) return el('span', { class: 'pill pill-success' }, t('students.credit', { amount: '' }), bdi(fmt.money(-balance)));
    return el('span', { class: 'pill pill-success' }, t('students.paid'));
  }

  // ---------- list ----------
  function renderList(root, ctx) {
    const data = ctx.data;
    const today = fmt.todayISO();
    const active = data.students.filter((s) => !roster.hasLeft(s, today));
    const left = data.students.filter((s) => roster.hasLeft(s, today));
    // Balances once per render, not again on every key typed in the search.
    const paid = billing.paidByStudent(data.payments);
    const balances = new Map(data.students.map((s) => [s.id, billing.studentBalance(s, data, today, paid).balance]));

    const toolbar = el('div', { class: 'toolbar' });
    const search = el('input', {
      class: 'input search', type: 'search', value: view.query,
      placeholder: t('students.search'), 'aria-label': t('students.search'),
    });
    toolbar.append(
      search,
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => openNew(ctx) }, t('students.add')),
    );

    const tabs = el('div', { class: 'tabs', role: 'tablist' },
      tabButton('active', t('students.tabActive', { n: active.length }), ctx),
      tabButton('left', t('students.tabLeft', { n: left.length }), ctx),
    );

    const listBox = el('div', { class: 'list' });
    const fillList = () => {
      listBox.replaceChildren();
      const pool = view.tab === 'active' ? active : left;
      const rows = pool
        .filter((s) => fmt.matchesSearch(s, view.query))
        .sort((a, b) => a.name.localeCompare(b.name, 'he'));

      if (!pool.length) {
        listBox.append(el('div', { class: 'empty-state' },
          el('p', {}, view.tab === 'active' ? t('students.empty') : t('students.emptyLeft')),
          view.tab === 'active' && el('button', { class: 'btn btn-primary', type: 'button', onclick: () => openNew(ctx) }, t('students.add')),
        ));
        return;
      }
      if (!rows.length) {
        listBox.append(el('p', { class: 'empty' }, t('students.noResults')));
        return;
      }
      for (const s of rows) listBox.append(studentRow(s, data, today, ctx, balances.get(s.id)));
    };

    search.addEventListener('input', () => {
      view.query = search.value;
      fillList();
    });

    fillList();
    root.append(toolbar, tabs, listBox);
    if (!view.focus) setTimeout(() => search.focus(), 0);
  }

  function tabButton(id, label, ctx) {
    return el('button', {
      class: 'tab' + (view.tab === id ? ' is-active' : ''), type: 'button', role: 'tab',
      'aria-selected': view.tab === id ? 'true' : 'false',
      onclick: () => { view.tab = id; ctx.rerender(); },
    }, label);
  }

  function studentRow(s, data, today, ctx, balance) {
    const classes = roster.classIdsFrom(s, today).map((id) => classLabel(data, id)).filter(Boolean);
    const meta = [planName(data, roster.planIdNow(s, today)), classes.length ? classes.join(' · ') : t('students.noClasses')];
    return el('button', { class: 'list-row', type: 'button', onclick: () => openEdit(s.id, ctx) },
      el('div', { class: 'list-row-main' },
        el('div', { class: 'list-row-title' }, s.name),
        el('div', { class: 'list-row-meta' }, bdi(formatPhone(s.phone)), el('span', { class: 'sep' }), meta.join(' · ')),
      ),
      roster.hasLeft(s, today)
        ? el('span', { class: 'pill' }, t('students.leftOn', { date: '' }), bdi(fmt.date(roster.leaveDate(s))))
        : statusPill(balance),
    );
  }

  // Every charge so far, newest first, so the teacher sees why a package cost 80.
  function chargesList(student, data, today) {
    const charges = billing.chargeSchedule(student, data.settings, today, data).reverse();
    const label = (c) => {
      if (c.kind === 'trial') return t('charge.trial');
      if (c.kind === 'trialOffset') return t('charge.trialOffset');
      if (c.kind === 'topup') return t('charge.topup', { cap: fmt.money(c.cap), lessons: c.lessons });
      if (c.kind === 'private') return t('charge.private');
      if (c.kind === 'hypopressive') return t('charge.hypo');
      return planName(data, c.planId);
    };
    const next = billing.nextCharge(student, data, today);
    return el('div', { class: 'charges' },
      next && el('div', { class: 'next-charge' },
        el('div', { class: 'next-charge-row' },
          el('span', { class: 'next-charge-label' }, t('student.nextCharge')),
          el('span', {}, bdi(fmt.date(next.date))),
          el('span', { class: 'charge-amount' }, bdi(fmt.money(next.amount))),
        ),
        el('p', { class: 'field-help' }, t('student.nextChargeHelp')),
      ),
      el('h3', { class: 'charges-title' }, t('student.chargesTitle')),
      charges.length
        ? el('ul', { class: 'charges-list' }, ...charges.map((c) => el('li', { class: c.kind === 'topup' || c.kind === 'trialOffset' ? 'is-topup' : '' },
          el('span', { class: 'charge-date' }, bdi(fmt.date(c.date))),
          el('span', { class: 'charge-label' }, label(c)),
          el('span', { class: 'charge-amount' }, bdi(fmt.money(c.amount))),
        )))
        : el('p', { class: 'field-help' }, t('student.chargesEmpty')),
    );
  }

  // ---------- plan history and plan actions (existing students) ----------
  function planPanel(s, ctx) {
    const data = ctx.data;
    const today = fmt.todayISO();
    const list = roster.periods(s);
    const rows = [];
    list.forEach((p, i) => {
      const prev = list[i - 1];
      if (prev && prev.to && prev.to < p.from) {
        rows.push(el('li', { class: 'plan-row is-break' }, el('span', {}, t('plan.break')),
          el('span', { class: 'plan-dates' }, bdi(`${fmt.date(prev.to)} – ${fmt.date(schedule.addDays(p.from, -1))}`))));
      }
      const upcoming = p.from > today;
      rows.push(el('li', { class: 'plan-row' + (roster.periodOn(s, today) === p || (upcoming && i === list.length - 1) ? ' is-current' : '') },
        el('span', { class: 'plan-name' }, planName(data, p.planId),
          upcoming && el('span', { class: 'pill pill-inline' }, t('plan.upcoming'))),
        el('span', { class: 'plan-dates' }, p.to
          ? bdi(`${fmt.date(p.from)} – ${fmt.date(schedule.addDays(p.to, -1))}`)
          : [t('plan.since', { date: '' }), bdi(fmt.date(p.from))])));
    });

    const left = roster.hasLeft(s, today);
    const leaving = roster.leaveDate(s);
    const now = roster.periodOn(s, today);
    const nowPlan = roster.planIdNow(s, today);
    const scheduled = roster.upcomingPeriod(s, today);
    const action = (label, fn, kind = 'btn-link') => el('button', { class: kind, type: 'button', onclick: fn }, label);
    const actions = [];
    const lapsedTrial = roster.isLapsedTrial(s, today);
    if (lapsedTrial) {
      // A trial that ran out: she can still sign up (the trial price is taken off the first charge).
      actions.push(action(t('plan.signUp'), () => signUpAfterTrialDialog(s, ctx), 'btn btn-secondary btn-small'));
    } else if (left) {
      // One button; the dialog asks what happened (a real break, or leaving entered by mistake).
      actions.push(action(t('plan.return'), () => returnDialog(s, ctx), 'btn btn-secondary btn-small'));
    } else {
      if (nowPlan === 'trial') actions.push(action(t('plan.signUp'), () => signUpDialog(s, ctx), 'btn btn-secondary btn-small'));
      else if (now && !leaving) actions.push(action(t('plan.change'), () => changeDialog(s, ctx), 'btn btn-secondary btn-small'));
      if (scheduled && now && scheduled.from === now.to) actions.push(action(t('plan.cancelChange'), () => cancelChange(s, ctx)));
      actions.push(action(t('plan.fix'), () => fixDialog(s, ctx)));
      if (leaving) actions.push(action(t('plan.undoLeave'), () => undoLeave(s, ctx)));
      else actions.push(action(t('plan.leave'), () => leaveDialog(s, ctx), 'btn-link-danger'));
    }

    return el('section', { class: 'panel summary plan-panel' },
      el('h2', {}, t('plan.title')),
      el('ul', { class: 'plan-list' }, ...rows),
      leaving && !left && el('p', { class: 'text-warning' }, t('plan.leavingOn', { date: '' }), bdi(fmt.date(leaving))),
      lapsedTrial && el('p', { class: 'field-help' }, t('plan.trialLapsed', { days: roster.TRIAL_DAYS })),
      !left && nowPlan === 'trial' && roster.trialEnd(s) && el('p', { class: 'field-help' },
        t('plan.trialEnds', { date: '' }), bdi(fmt.date(roster.trialEnd(s)))),
      el('div', { class: 'plan-actions' }, ...actions));
  }

  // A small form in a dialog: optional plan choice and/or date, help text, one main button.
  // fields.plans: plan ids to choose from; fields.date: { label, value, min }.
  // onSave({ planId, date }) returns an error text or null (done).
  function planDialog(ctx, { title, help, plans, planId, date, submitLabel, danger = false, onSave }) {
    const modalRoot = document.getElementById('modal-root');
    const st = { planId: planId || (plans && plans[0]) || null, date: date ? date.value : '', error: null };
    const close = () => { document.removeEventListener('keydown', onKey); modalRoot.replaceChildren(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const draw = () => {
      const dateIn = date && el('input', { class: 'input input-short', type: 'date', id: 'f-planDate', value: st.date, min: date.min || null });
      // A help text that depends on the date follows it as it is typed (no redraw: keeps the focus).
      const helpEl = help && el('p', { class: 'field-help' }, typeof help === 'function' ? help(st) : help);
      if (dateIn) dateIn.addEventListener('input', () => {
        st.date = dateIn.value;
        if (typeof help === 'function') helpEl.textContent = help(st);
      });
      const form = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', novalidate: true },
        el('h2', {}, title),
        plans && el('div', { class: 'field' },
          el('div', { class: 'field-label' }, t('student.plan')),
          el('div', { class: 'segmented', role: 'radiogroup' }, ...plans.map((id) => el('button', {
            class: 'segment' + (st.planId === id ? ' is-active' : ''), type: 'button', role: 'radio',
            'aria-checked': st.planId === id ? 'true' : 'false',
            onclick: () => { st.planId = id; draw(); },
          }, planName(ctx.data, id))))),
        dateIn && el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'f-planDate' }, date.label), dateIn),
        helpEl,
        st.error && el('p', { class: 'field-error' }, st.error),
        el('div', { class: 'modal-actions' },
          el('button', { class: danger ? 'btn btn-danger' : 'btn btn-primary', type: 'submit' }, submitLabel),
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: close }, t('common.cancel'))));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (date && !st.date) { st.error = t('plan.err.date'); return draw(); }
        if (date && !schedule.isDate(st.date)) { st.error = t('common.err.badDate'); return draw(); }
        if (date && date.min && st.date < date.min) { st.error = t('plan.err.dateMin', { date: fmt.date(date.min) }); return draw(); }
        const err = onSave(st);
        if (err) { st.error = err; return draw(); }
        close();
      });
      modalRoot.replaceChildren(el('div', { class: 'modal-backdrop' }, form));
      (dateIn || form.querySelector('.segment.is-active') || form.querySelector('button')).focus();
    };
    document.addEventListener('keydown', onKey);
    draw();
  }

  const subscriptionPlans = (data) => data.settings.plans.map((p) => p.id);
  const changeStudent = (ctx, id, fn) => ctx.update((d) => fn(d.students.find((x) => x.id === id)));

  function changeDialog(s, ctx) {
    const today = fmt.todayISO();
    const from = billing.nextRenewal(s, ctx.data.settings, today, ctx.data);
    const current = roster.periodOn(s, today).planId;
    // The first charge of the new plan, worked out on a copy (the change itself is not saved yet).
    const firstChargeOf = (planId) => {
      if (!planId || !from) return null;
      const copy = JSON.parse(JSON.stringify(s));
      roster.changePlan(copy, planId, from);
      return billing.nextCharge(copy, ctx.data, schedule.addDays(from, -1));
    };
    const firstCharge = (planId) => {
      const c = firstChargeOf(planId);
      return c ? t('plan.changeFirst', { amount: fmt.money(c.amount), date: fmt.date(c.date) }) : '';
    };
    planDialog(ctx, {
      title: t('plan.changeTitle', { name: s.name }),
      plans: subscriptionPlans(ctx.data).filter((id) => id !== current),
      help: (st) => [t('plan.changeHelp', { date: fmt.date(from), current: planName(ctx.data, current) }), firstCharge(st.planId)]
        .filter(Boolean).join(' '),
      submitLabel: t('plan.changeSave'),
      onSave: (st) => {
        const first = firstChargeOf(st.planId);
        changeStudent(ctx, s.id, (x) => roster.changePlan(x, st.planId, from));
        ui.toast(first
          ? t('plan.changedFirst', { date: fmt.date(from), amount: fmt.money(first.amount) })
          : t('plan.changed', { date: fmt.date(from) }));
        return null;
      },
    });
  }

  // Sign-up help: whether the trial price is deducted, by the chosen start date
  // (billing.trialOffsetUntil: the end of the week after the trial lesson's week).
  const trialHelp = (s) => (st) => {
    const trial = roster.periods(s).filter((p) => p.planId === 'trial').pop();
    if (!trial) return t('plan.signUpHelp');
    const until = billing.trialOffsetUntil(trial.from);
    const offset = !st.date || st.date <= until
      ? t('plan.signUpOffset', { date: fmt.date(until) })
      : t('plan.signUpNoOffset', { date: fmt.date(until) });
    return offset + ' ' + t('plan.signUpHelp');
  };

  function signUpDialog(s, ctx) {
    const today = fmt.todayISO();
    const trial = roster.periodOn(s, today) || roster.lastPeriod(s);
    planDialog(ctx, {
      title: t('plan.signUpTitle', { name: s.name }),
      plans: subscriptionPlans(ctx.data),
      date: { label: t('plan.signUpDate'), value: today > trial.from ? today : schedule.addDays(trial.from, 1), min: schedule.addDays(trial.from, 1) },
      help: trialHelp(s),
      submitLabel: t('plan.signUpSave'),
      onSave: (st) => {
        changeStudent(ctx, s.id, (x) => roster.changePlan(x, st.planId, st.date));
        ui.toast(t('plan.signedUp'));
        view.focus = 'classes';
        return null;
      },
    });
  }

  function fixDialog(s, ctx) {
    const today = fmt.todayISO();
    const target = roster.periodOn(s, today) || roster.lastPeriod(s);
    planDialog(ctx, {
      title: t('plan.fixTitle'),
      plans: [...subscriptionPlans(ctx.data), 'trial'],
      planId: target.planId,
      date: { label: t('plan.fixDate'), value: target.from },
      help: t('plan.fixHelp'),
      submitLabel: t('plan.fixSave'),
      onSave: (st) => {
        const copy = JSON.parse(JSON.stringify(s));
        const err = roster.fixPeriod(copy, target.from, st.planId, st.date);
        if (err) return t('plan.err.' + err);
        changeStudent(ctx, s.id, (x) => roster.fixPeriod(x, target.from, st.planId, st.date));
        ui.toast(t('plan.fixed'));
        return null;
      },
    });
  }

  function leaveDialog(s, ctx) {
    const today = fmt.todayISO();
    const last = roster.lastPeriod(s);
    planDialog(ctx, {
      title: t('plan.leaveTitle', { name: s.name }),
      date: { label: t('plan.leaveDate'), value: today < last.from ? last.from : today, min: last.from },
      help: t('plan.leaveHelp'),
      submitLabel: t('plan.leaveSave'),
      danger: true,
      onSave: (st) => {
        changeStudent(ctx, s.id, (x) => roster.leave(x, st.date));
        ui.toast(t('plan.leftSaved', { date: fmt.date(st.date) }));
        return null;
      },
    });
  }

  // Signing up after a trial that already ran out (30 days): a plan from the chosen date.
  // The trial price is not taken off any more (more than a week after the trial). Classes are chosen after saving.
  function signUpAfterTrialDialog(s, ctx) {
    const today = fmt.todayISO();
    const left = roster.leaveDate(s);
    const plans = subscriptionPlans(ctx.data);
    planDialog(ctx, {
      title: t('plan.signUpTitle', { name: s.name }),
      plans,
      date: { label: t('plan.signUpDate'), value: today > left ? today : left, min: left },
      help: trialHelp(s),
      submitLabel: t('plan.signUpSave'),
      onSave: (st) => {
        changeStudent(ctx, s.id, (x) => roster.comeBack(x, st.planId, st.date, []));
        ui.toast(t('plan.signedUp'));
        view.focus = 'classes';
        return null;
      },
    });
  }

  // A student who left comes back. The teacher says what happened, in her own words:
  //   'break'   she stopped coming and is back: a new plan from the date she returns
  //             (the months away are not charged) - roster.comeBack.
  //   'mistake' she never left, the leaving was entered by mistake: her plan simply continues,
  //             and the time since then is charged - roster.undoLeave.
  function returnDialog(s, ctx) {
    const modalRoot = document.getElementById('modal-root');
    const data = ctx.data;
    const today = fmt.todayISO();
    const left = roster.leaveDate(s);
    const last = roster.lastPeriod(s);
    const plans = subscriptionPlans(data);
    const st = { choice: null, planId: plans.includes(last.planId) ? last.planId : plans[0], date: today > left ? today : left, error: null };
    const close = () => { document.removeEventListener('keydown', onKey); modalRoot.replaceChildren(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };

    // What "it was a mistake" would add: the charges since she left, and groups that are full now.
    const copy = JSON.parse(JSON.stringify(s));
    roster.undoLeave(copy);
    const extra = billing.totalCharges(copy, data.settings, today, data) - billing.totalCharges(s, data.settings, today, data);
    const full = roster.classIdsAtLeave(s).filter((id) => {
      const c = data.classes.find((x) => x.id === id);
      return c && roster.seatsTaken(data, id, today, s.id) >= c.capacity;
    }).map((id) => classLabel(data, id));

    const choice = (id, title, help) => el('button', {
      class: 'choice' + (st.choice === id ? ' is-active' : ''), type: 'button', role: 'radio',
      'aria-checked': st.choice === id ? 'true' : 'false',
      onclick: () => { st.choice = id; st.error = null; draw(); },
    }, el('span', { class: 'choice-title' }, title), el('span', { class: 'choice-help' }, help));

    const draw = () => {
      const dateIn = el('input', { class: 'input input-short', type: 'date', id: 'f-returnDate', value: st.date, min: left });
      dateIn.addEventListener('input', () => { st.date = dateIn.value; });
      const form = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', novalidate: true },
        el('h2', {}, t('plan.returnTitle', { name: s.name })),
        el('div', { class: 'choice-list', role: 'radiogroup' },
          choice('break', t('plan.returnBreak'), t('plan.returnBreakHelp')),
          choice('mistake', t('plan.returnMistake'), t('plan.returnMistakeHelp'))),
        st.choice === 'break' && [
          el('div', { class: 'field' },
            el('div', { class: 'field-label' }, t('student.plan')),
            el('div', { class: 'segmented', role: 'radiogroup' }, ...plans.map((id) => el('button', {
              class: 'segment' + (st.planId === id ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': st.planId === id ? 'true' : 'false',
              onclick: () => { st.planId = id; draw(); },
            }, planName(data, id))))),
          el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'f-returnDate' }, t('plan.comeBackDate')), dateIn),
          el('p', { class: 'field-help' }, t('plan.returnBreakClasses')),
        ],
        st.choice === 'mistake' && extra > 0 && el('p', { class: 'text-warning' },
          t('plan.returnMistakeCharges', { date: fmt.date(left), amount: fmt.money(extra) })),
        st.choice === 'mistake' && full.length > 0 && el('p', { class: 'text-warning' },
          t('plan.returnMistakeFull', { list: full.join(', ') })),
        st.error && el('p', { class: 'field-error' }, st.error),
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn btn-primary', type: 'submit' }, t('plan.returnSave')),
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: close }, t('common.cancel'))));

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!st.choice) { st.error = t('plan.err.returnChoice'); return draw(); }
        if (st.choice === 'mistake') {
          close();
          ctx.update((d) => { const x = d.students.find((y) => y.id === s.id); roster.undoLeave(x); roster.followClassEnds(x, d.classes); });
          ui.toast(t('plan.leaveUndone'));
          return;
        }
        if (!st.date) { st.error = t('plan.err.date'); return draw(); }
        if (!schedule.isDate(st.date)) { st.error = t('common.err.badDate'); return draw(); }
        if (st.date < left) { st.error = t('plan.err.dateMin', { date: fmt.date(left) }); return draw(); }
        close();
        // The groups she had, where there is still a free place.
        const wanted = roster.classIdsAtLeave(s).filter((id) => {
          const c = data.classes.find((x) => x.id === id);
          return c && schedule.notEnded(c, st.date) && roster.seatsTaken(data, id, st.date, s.id) < c.capacity;
        });
        changeStudent(ctx, s.id, (x) => { roster.comeBack(x, st.planId, st.date, wanted); roster.followClassEnds(x, data.classes); });
        ui.toast(t('plan.cameBack'));
      });
      modalRoot.replaceChildren(el('div', { class: 'modal-backdrop' }, form));
      (form.querySelector('.choice.is-active') || form.querySelector('.choice')).focus();
    };
    document.addEventListener('keydown', onKey);
    draw();
  }

  // Leaving that is still to come (she has not left yet): cancel it.
  async function undoLeave(s, ctx) {
    const ok = await ui.confirm({
      message: t('plan.undoLeaveConfirm', { name: s.name, date: fmt.date(roster.leaveDate(s)) }),
      confirmLabel: t('plan.undoLeave'),
    });
    if (!ok) return;
    ctx.update((d) => { const x = d.students.find((y) => y.id === s.id); roster.undoLeave(x); roster.followClassEnds(x, d.classes); });
    ui.toast(t('plan.leaveUndone'));
  }

  function cancelChange(s, ctx) {
    changeStudent(ctx, s.id, (x) => roster.cancelChange(x, fmt.todayISO()));
    ui.toast(t('plan.changeCancelled'));
  }

  // ---------- form ----------
  function emptyDraft() {
    return {
      id: null, name: '', phone: '', phone2: '', planId: 'monthly', startDate: fmt.todayISO(),
      classIds: [], openingBalance: '', notes: '',
    };
  }

  // The draft as it was when the form opened, to know whether anything was changed.
  let snapshot = null;
  const takeSnapshot = () => { snapshot = JSON.stringify(view.draft); };
  const hasUnsaved = () => view.mode === 'edit' && Boolean(view.draft) && JSON.stringify(view.draft) !== snapshot;

  function openNew(ctx) {
    Object.assign(view, { mode: 'edit', id: null, draft: emptyDraft(), errors: {}, focus: 'name' });
    takeSnapshot();
    ctx.rerender();
  }

  function openEdit(id, ctx) {
    const s = ctx.data.students.find((x) => x.id === id);
    if (!s) return;
    view.draft = {
      id: s.id, name: s.name, notes: s.notes || '',
      phone: formatPhone(s.phone), phone2: formatPhone(s.phone2),
      openingBalance: s.openingBalance ? String(s.openingBalance) : '',
      classIds: roster.classIdsFrom(s, fmt.todayISO()),
    };
    Object.assign(view, { mode: 'edit', id, errors: {}, focus: 'name' });
    takeSnapshot();
    ctx.rerender();
  }

  function backToList(ctx) {
    Object.assign(view, { mode: 'list', id: null, draft: null, errors: {}, focus: null });
    snapshot = null;
    ctx.rerender();
  }

  // Only a student with no payments can be deleted (one added by mistake). Otherwise: leaving.
  // With a debt, the question says so: deleting a real student would lose it.
  async function removeStudent(s, ctx) {
    const owes = billing.studentBalance(s, ctx.data, fmt.todayISO()).balance;
    const ok = await ui.confirm({
      message: t('student.deleteConfirm', { name: s.name })
        + (owes > 0 ? ' ' + t('student.deleteDebt', { amount: fmt.money(owes) }) : ''),
      confirmLabel: t('student.delete'),
      danger: true,
    });
    if (!ok) return;
    ctx.update((d) => { d.students = d.students.filter((x) => x.id !== s.id); }, { render: false });
    ui.toast(t('student.deleted', { name: s.name }));
    backToList(ctx);
  }

  function validate(draft, data) {
    const errors = {};
    if (!draft.name.trim()) errors.name = t('student.err.name');
    const phone = normalizePhone(draft.phone);
    const phone2 = normalizePhone(draft.phone2);
    if (!phone) errors.phone = t('student.err.phone');
    else if (phone.length < 9 || phone.length > 10) errors.phone = t('student.err.phoneInvalid');
    if (phone2 && (phone2.length < 9 || phone2.length > 10)) errors.phone2 = t('student.err.phoneInvalid');
    else if (phone2 && phone2 === phone) errors.phone2 = t('student.err.phoneSame');

    // The phone line identifies callers by number, so a number may belong to one student only.
    for (const [key, num] of [['phone', phone], ['phone2', phone2]]) {
      if (!num || errors[key]) continue;
      const other = data.students.find((s) => s.id !== draft.id && (s.phone === num || s.phone2 === num));
      if (other) errors[key] = t('student.err.phoneTaken', { name: other.name });
    }

    if (!draft.id && !draft.startDate) errors.startDate = t('student.err.startDate');
    else if (!draft.id && !schedule.isDate(draft.startDate)) errors.startDate = t('common.err.badDate');
    const opening = String(draft.openingBalance).replace(/[,\s₪]/g, '');
    if (opening && !/^-?\d+(\.\d+)?$/.test(opening)) errors.openingBalance = t('student.err.amount');
    return { errors, phone, phone2, opening: opening ? Number(opening) : 0 };
  }

  function save(ctx, { addAnother = false } = {}) {
    const draft = view.draft;
    const { errors, phone, phone2, opening } = validate(draft, ctx.data);
    view.errors = errors;
    if (Object.keys(errors).length) {
      view.focus = Object.keys(errors)[0];
      ctx.rerender();
      return;
    }

    const today = fmt.todayISO();
    const isNew = !draft.id;
    const personal = { name: draft.name.trim(), phone, phone2: phone2 || '', openingBalance: opening, notes: draft.notes.trim() };

    if (isNew) {
      const trial = draft.planId === 'trial';
      const record = {
        id: model.newId('s'), ...personal, createdAt: new Date().toISOString(),
        periods: [{ planId: draft.planId, from: draft.startDate, to: '' }],
        enrollments: trial ? [] : draft.classIds.map((classId) => ({ classId, from: draft.startDate, to: '' })),
      };
      ctx.update((d) => {
        roster.followClassEnds(record, d.classes); // a group that moves or ends later
        d.students.push(record);
      }, { render: false });
    } else {
      ctx.update((d) => {
        const s = d.students.find((x) => x.id === draft.id);
        Object.assign(s, personal);
        // A change of groups applies from today (or from her first day, if she has not started yet).
        const before = roster.classIdsFrom(s, today).slice().sort().join();
        if (before !== draft.classIds.slice().sort().join()) {
          const start = roster.startDate(s);
          roster.setClasses(s, draft.classIds, start > today ? start : today);
          roster.followClassEnds(s, d.classes);
        }
      }, { render: false });
    }

    if (isNew && addAnother) {
      ui.toast(t('student.added', { name: personal.name }));
      Object.assign(view, { draft: { ...emptyDraft(), planId: draft.planId, startDate: draft.startDate }, errors: {}, focus: 'name' });
      takeSnapshot();
      ctx.rerender();
    } else {
      ui.toast(t('student.saved'));
      backToList(ctx);
    }
  }

  function field(key, label, input, { optional = false, help = null } = {}) {
    const error = view.errors[key];
    input.id = 'f-' + key;
    input.dataset.key = key;
    if (error) input.setAttribute('aria-invalid', 'true');
    return el('div', { class: 'field' + (error ? ' has-error' : '') },
      el('label', { class: 'field-label', for: input.id }, label, optional && el('span', { class: 'optional' }, ' ' + t('student.optional'))),
      help && el('p', { class: 'field-help' }, help),
      input,
      error && el('p', { class: 'field-error' }, error),
    );
  }

  function textInput(key, attrs = {}) {
    const input = el('input', { class: 'input', type: 'text', value: view.draft[key] ?? '', autocomplete: 'off', ...attrs });
    input.addEventListener('input', () => { view.draft[key] = input.value; });
    return input;
  }

  // Regular groups, by day. Places count students holding a place from `asOf` on.
  function classPicker(ctx, draft, asOf, help) {
    const data = ctx.data;
    const byDay = new Map();
    for (const c of sortedClasses(data, asOf)) {
      if (!byDay.has(c.day)) byDay.set(c.day, []);
      byDay.get(c.day).push(c);
    }
    return el('div', { class: 'field', 'data-key': 'classes', tabindex: '-1' },
      el('div', { class: 'field-label' }, t('student.classes')),
      el('p', { class: 'field-help' }, help),
      el('div', { class: 'class-grid' },
        ...[...byDay.entries()].map(([day, list]) => el('div', { class: 'class-day' },
          el('div', { class: 'class-day-name' }, dayName(day)),
          el('div', { class: 'class-chips' }, ...list.map((c) => {
            const selected = draft.classIds.includes(c.id);
            const taken = roster.seatsTaken(data, c.id, asOf, draft.id) + (selected ? 1 : 0);
            const full = !selected && taken >= c.capacity;
            return el('button', {
              class: 'chip' + (selected ? ' is-selected' : '') + (full ? ' is-full' : ''),
              type: 'button', 'aria-pressed': selected ? 'true' : 'false', disabled: full,
              'data-key': 'class-' + c.id,
              onclick: () => {
                draft.classIds = selected ? draft.classIds.filter((x) => x !== c.id) : [...draft.classIds, c.id];
                view.focus = 'class-' + c.id;
                ctx.rerender();
              },
            },
            el('span', { class: 'chip-time' }, bdi(c.time)),
            el('span', { class: 'chip-seats' }, full ? t('student.classFull') : bdi(t('student.seats', { taken, cap: c.capacity }))));
          })),
        )),
      ),
    );
  }

  function renderForm(root, ctx) {
    const data = ctx.data;
    const draft = view.draft;
    const isNew = !draft.id;
    const today = fmt.todayISO();
    const saved = isNew ? null : data.students.find((s) => s.id === draft.id);

    const header = el('div', { class: 'form-header' },
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { if (await ctx.okToLeave()) backToList(ctx); } }, t('student.back')),
      el('h2', {}, isNew ? t('student.newTitle') : draft.name),
    );

    // New student: plan and start date. Existing: plan changes go through the plan panel.
    let planBlock = null;
    let classesBlock = null;
    if (isNew) {
      const planOptions = [...data.settings.plans.map((p) => p.id), 'trial'];
      planBlock = [
        el('div', { class: 'field' }, el('div', { class: 'field-label' }, t('student.plan')),
          el('div', { class: 'segmented', role: 'radiogroup' },
            ...planOptions.map((id) => el('button', {
              class: 'segment' + (draft.planId === id ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': draft.planId === id ? 'true' : 'false', 'data-key': 'planId',
              onclick: () => { draft.planId = id; view.focus = 'planId'; ctx.rerender(); },
            }, planName(data, id))))),
        field('startDate', draft.planId === 'trial' ? t('student.trialDate') : t('student.startDate'), textInput('startDate', { type: 'date', class: 'input input-short' }),
          { help: draft.planId === 'trial' ? null : t('student.startHelp') }),
      ];
      if (draft.planId !== 'trial') {
        const asOf = draft.startDate && draft.startDate > today ? draft.startDate : today;
        classesBlock = classPicker(ctx, draft, asOf, t('student.classesHelp'));
      }
    } else {
      const left = roster.hasLeft(saved, today);
      const onTrial = roster.planIdNow(saved, today) === 'trial';
      if (left) classesBlock = el('p', { class: 'field-help' }, t('student.classesLeft'));
      else if (onTrial) classesBlock = el('p', { class: 'field-help' }, t('student.classesTrial'));
      else {
        const start = roster.startDate(saved);
        const asOf = start > today ? start : today;
        classesBlock = classPicker(ctx, draft, asOf, t('student.classesFromToday'));
      }
    }

    // Account summary (existing students only)
    let side = null;
    if (!isNew) {
      const b = billing.studentBalance(saved, data, today);
      const line = (label, amount, strong) => el('div', { class: 'summary-line' + (strong ? ' is-total' : '') },
        el('span', {}, label), bdi(fmt.money(amount)));
      side = el('div', { class: 'side-stack' },
        planPanel(saved, ctx),
        el('aside', { class: 'panel summary' },
          el('h2', {}, t('student.summaryTitle')),
          b.opening ? line(t('student.summaryOpening'), b.opening) : null,
          line(t('student.summaryCharges'), b.charges),
          line(t('student.summaryPaid'), b.paid),
          b.balance < 0
            ? line(t('students.credit', { amount: '' }).trim(), -b.balance, true)
            : line(t('student.summaryBalance'), b.balance, true),
          statusPill(b.balance),
          el('button', {
            class: 'btn btn-secondary btn-small', type: 'button',
            onclick: () => { Screens.payments.preselect(draft.id, ctx); ctx.go('payments', { keepState: true }); },
          }, t('student.addPayment')),
          chargesList(saved, data, today),
        ),
        // Added by mistake (no payments yet): can be deleted. Otherwise she is marked as leaving.
        !data.payments.some((p) => p.studentId === saved.id) && el('section', { class: 'panel summary delete-panel' },
          el('div', { class: 'danger-zone' },
            el('p', { class: 'field-help' }, t('student.deleteHelp')),
            el('button', { class: 'btn btn-secondary btn-small btn-danger-outline', type: 'button', onclick: () => removeStudent(saved, ctx) }, t('student.delete')))));
    }

    const form = el('form', { class: 'panel form', novalidate: true },
      field('name', t('student.name'), textInput('name')),
      el('div', { class: 'field-row' },
        field('phone', t('student.phone'), textInput('phone', { inputmode: 'tel', dir: 'ltr' })),
        field('phone2', t('student.phone2'), textInput('phone2', { inputmode: 'tel', dir: 'ltr' }), { optional: true }),
      ),
      planBlock,
      classesBlock,
      field('openingBalance', t('student.openingBalance'), textInput('openingBalance', { inputmode: 'decimal', dir: 'ltr', class: 'input input-short' }),
        { optional: true, help: t('student.openingHelp') }),
      field('notes', t('student.notes'), (() => {
        const ta = el('textarea', { class: 'input textarea', rows: '3' }, draft.notes);
        ta.addEventListener('input', () => { draft.notes = ta.value; });
        return ta;
      })(), { optional: true }),
      el('div', { class: 'form-actions' },
        el('button', { class: 'btn btn-primary', type: 'submit' }, t('student.save')),
        isNew && el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => save(ctx, { addAnother: true }) }, t('student.saveAndNew')),
      ),
    ); // el() skips null/false children

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      save(ctx);
    });

    // Enter moves to the next field; Enter on the last text field saves.
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'BUTTON') return;
      e.preventDefault();
      const fields = [...form.querySelectorAll('input')];
      const i = fields.indexOf(e.target);
      if (i >= 0 && i < fields.length - 1) fields[i + 1].focus();
      else save(ctx);
    });

    root.append(header, el('div', { class: 'form-layout' }, form, side));

    const focusKey = view.focus;
    view.focus = null;
    if (focusKey) {
      setTimeout(() => {
        const target = root.querySelector(`[data-key="${focusKey}"]`);
        if (target) target.focus();
      }, 0);
    }
  }

  // Dev screenshot mode only: open a view directly ('new' or 'edit' = first student).
  function devView(name, ctx) {
    if (name === 'new') openNew(ctx);
    // 'edit' = first student, 'edit4' = fifth student
    const s = name.startsWith('edit') && ctx.data.students[Number(name.slice(4)) || 0];
    if (s) openEdit(s.id, ctx);
  }

  return {
    onEnter,
    devView,
    hasUnsaved,
    openById: openEdit,
    render(root, ctx) {
      if (view.mode === 'edit' && view.draft) renderForm(root, ctx);
      else renderList(root, ctx);
    },
  };
})();
