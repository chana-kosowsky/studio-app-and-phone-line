window.Screens = window.Screens || {};

// Classes, in two tabs:
// - Schedule: the week at a glance (time + occupancy only). A class opens its details:
//   edit day/time/places, cancel or move one date in the next two weeks, regular students, close the group.
// - Monthly count: how many classes took place per class in a month.
window.Screens.classes = (() => {
  const { el, bdi } = ui;
  const DAYS = [0, 1, 2, 3, 4, 5]; // Sunday..Friday (no classes on Shabbat)

  const view = { tab: 'schedule', mode: 'week', id: null, month: null, draft: null, errors: {} };

  function onEnter() {
    Object.assign(view, { tab: 'schedule', mode: 'week', id: null, month: fmt.todayISO().slice(0, 7), draft: null, errors: {} });
  }

  const day = (d) => fmt.dayName(d, i18n.lang);
  const shortDate = (iso) => fmt.date(iso).slice(0, 5); // DD/MM
  const FSI = String.fromCharCode(0x2068); // first-strong isolate, closed by PDI
  const PDI = String.fromCharCode(0x2069);

  // Students holding a place in the group (in it now, or joining later). Same count everywhere.
  const regulars = (data, classId, today) => roster.seatHolders(data, classId, today);

  // Groups that are not closed (including ones that start later or end at a coming date).
  function activeClasses(data, today = fmt.todayISO()) {
    return data.classes.filter((c) => schedule.notEnded(c, today))
      .sort((a, b) => a.day - b.day || a.time.localeCompare(b.time) || (a.startDate || '').localeCompare(b.startDate || ''));
  }

  // "from 23/11" for a group that starts later, "until 22/11" for one that ends at a coming date.
  function rangeNote(c, today) {
    if (c.startDate && c.startDate > today) return t('classes.startsOn', { date: shortDate(c.startDate) });
    if (c.endDate) return t('classes.endsOn', { date: shortDate(schedule.addDays(c.endDate, -1)) });
    return null;
  }

  const shiftMonth = fmt.shiftMonth;

  function tabs(ctx) {
    return el('div', { class: 'tabs', role: 'tablist' },
      ...[['schedule', t('classes.tabSchedule')], ['count', t('classes.tabCount')]].map(([id, label]) =>
        el('button', {
          class: 'tab' + (view.tab === id ? ' is-active' : ''), type: 'button', role: 'tab',
          'aria-selected': view.tab === id ? 'true' : 'false',
          onclick: () => { view.tab = id; ctx.rerender(); },
        }, label)));
  }

  // ---------- tab: schedule ----------
  function renderSchedule(root, ctx) {
    const data = ctx.data;
    const today = fmt.todayISO();
    const classes = activeClasses(data);

    const head = el('div', { class: 'classes-bar' },
      tabs(ctx),
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => openNew(ctx) }, t('classes.add')));

    if (!classes.length) {
      root.append(head, el('p', { class: 'empty' }, t('classes.empty')));
      return;
    }

    const usedDays = DAYS.filter((d) => classes.some((c) => c.day === d));
    const grid = el('div', { class: 'week', style: `--cols:${usedDays.length}` },
      ...usedDays.map((d) => el('div', { class: 'week-day' },
        el('div', { class: 'week-day-name' }, day(d)),
        ...classes.filter((c) => c.day === d).map((c) => {
          const taken = regulars(data, c.id, today).length;
          const full = taken >= c.capacity;
          const note = rangeNote(c, today);
          return el('button', { class: 'class-card' + (full ? ' is-full' : ''), type: 'button', onclick: () => openEdit(c.id, ctx) },
            el('span', { class: 'class-time' }, bdi(c.time)),
            note && el('span', { class: 'class-note' }, bdi(note)),
            el('span', { class: 'class-seats' }, full ? t('classes.full') : bdi(`${taken}/${c.capacity}`)),
            el('span', { class: 'seat-bar' }, el('span', { style: `width:${Math.min(100, (taken / c.capacity) * 100)}%` })));
        }),
      )));

    root.append(head, grid);
  }

  // ---------- tab: monthly count ----------
  function renderCount(root, ctx) {
    const data = ctx.data;
    const today = fmt.todayISO();
    // Every group that existed during the month (also one closed or replaced during it).
    const first = view.month + '-01';
    const last = view.month + '-31';
    const classes = data.classes
      .filter((c) => { const r = schedule.classRange(c, data); return r.from <= last && r.to > first; })
      .sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
    const isCurrent = view.month >= today.slice(0, 7);

    const rows = classes.map((c) => {
      const occ = schedule.monthOccurrences(c, view.month, data, today);
      return {
        c,
        held: occ.filter((o) => o.status === 'held').length,
        planned: occ.filter((o) => o.status === 'planned').length,
        skipped: occ.filter((o) => ['holiday', 'closed', 'cancelled'].includes(o.status)).length,
      };
    }).filter((r) => r.held + r.planned + r.skipped > 0);
    const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
    const holidays = schedule.holidaysInMonth(view.month, classes, data);

    root.append(
      el('div', { class: 'classes-bar' }, tabs(ctx)),
      el('section', { class: 'panel wide' },
        el('div', { class: 'month-nav' },
          el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.month = shiftMonth(view.month, -1); ctx.rerender(); } }, t('pay.prevMonth')),
          el('div', { class: 'month-title' }, fmt.monthLabel(view.month, i18n.lang)),
          el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: isCurrent, onclick: () => { view.month = shiftMonth(view.month, 1); ctx.rerender(); } }, t('pay.nextMonth'))),
        el('p', { class: 'field-help' }, t('classes.countHelp')),
        holidays.length > 0 && el('p', { class: 'field-help' }, t('classes.holidaysLine'),
          holidays.map((h, i) => [i ? ', ' : '', t('holiday.' + h.key), ' ', bdi(shortDate(h.date))]).flat()),
        el('table', { class: 'table' },
          el('thead', {}, el('tr', {},
            el('th', {}, t('classes.col.class')),
            el('th', { class: 'num' }, t('classes.col.held')),
            el('th', { class: 'num' }, t('classes.col.planned')),
            el('th', { class: 'num' }, t('classes.col.skipped')))),
          el('tbody', {},
            ...rows.map((r) => el('tr', {},
              el('td', {}, day(r.c.day), ' ', bdi(r.c.time),
                (r.c.endDate || r.c.startDate) && el('span', { class: 'muted small' }, ' ', bdi(rangeLabel(r.c, data)))),
              el('td', { class: 'num' }, r.held),
              el('td', { class: 'num muted' }, r.planned || ''),
              el('td', { class: 'num muted' }, r.skipped || ''))),
            el('tr', { class: 'total-row' },
              el('td', {}, t('classes.totalRow')),
              el('td', { class: 'num' }, sum('held')),
              el('td', { class: 'num muted' }, sum('planned') || ''),
              el('td', { class: 'num muted' }, sum('skipped') || ''))),
        ),
      ),
    );
  }

  // '(23/11 – 21/12)' style dates of a group that started or ended at some point
  function rangeLabel(c, data) {
    const r = schedule.classRange(c, data);
    const fromTxt = c.startDate ? shortDate(r.from) : '';
    const toTxt = c.endDate ? shortDate(schedule.addDays(c.endDate, -1)) : '';
    return `(${fromTxt} – ${toTxt})`;
  }

  // ---------- class details ----------
  function openNew(ctx) {
    Object.assign(view, { mode: 'edit', id: null, errors: {}, draft: { id: null, day: 0, time: '', capacity: '7', startDate: fmt.todayISO() } });
    ctx.rerender();
  }

  function openEdit(id, ctx) {
    const c = ctx.data.classes.find((x) => x.id === id);
    if (!c) return;
    Object.assign(view, { mode: 'edit', id, errors: {}, editOpen: false, draft: { ...c, capacity: String(c.capacity), from: fmt.todayISO() } });
    ctx.rerender();
  }

  function back(ctx) {
    Object.assign(view, { mode: 'week', id: null, draft: null, errors: {}, editOpen: false });
    ctx.rerender();
  }

  async function save(ctx) {
    if (view.saving) return;
    const d = view.draft;
    const data = ctx.data;
    const today = fmt.todayISO();
    const errors = {};
    const time = String(d.time || '').trim();
    if (!fmt.isTime(time)) errors.time = t('classes.err.time');
    const capacity = Number(d.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 20) errors.capacity = t('classes.err.capacity');
    else if (d.id) {
      const n = regulars(data, d.id, today).length;
      if (capacity < n) errors.capacity = t('classes.err.capacityBelow', { n });
    }
    // A different day or time is a permanent change from a chosen date: the classes before it
    // stay as they were (counted, cancelled, moved), so the old group ends and a new one starts.
    const old = d.id ? data.classes.find((x) => x.id === d.id) : null;
    const slotChanged = old && (Number(d.day) !== old.day || time !== old.time);
    const oldFrom = old ? schedule.classRange(old, data).from : '';
    const from = old ? d.from : (d.startDate || today);
    if (!old && d.startDate && !schedule.isDate(d.startDate)) errors.startDate = t('common.err.badDate');
    if (slotChanged && !d.from) errors.from = t('classes.err.from');
    else if (slotChanged && !schedule.isDate(d.from)) errors.from = t('common.err.badDate');
    else if (slotChanged && old.endDate && d.from >= old.endDate) errors.from = t('classes.err.fromAfterEnd');
    const splits = slotChanged && !errors.from && d.from > oldFrom; // else: no class happened yet, edit in place

    const checkDate = from && from > today ? from : today;
    if (!errors.time && activeClasses(data, checkDate).some((c) => c.id !== d.id && c.day === Number(d.day) && c.time === time)) {
      errors.time = t('classes.err.taken', { day: day(Number(d.day)), time });
    }
    view.errors = errors;
    if (Object.keys(errors).length) { ctx.rerender(); return; }

    // A different weekday: cancels and moves already set for dates from then on are dropped (those
    // dates no longer exist). Say which, so she can set them again on the new day.
    const dayChanged = old && Number(d.day) !== old.day;
    const dropFrom = splits ? d.from : '';
    const dropped = dayChanged ? (data.classChanges || []).filter((c) => c.classId === old.id && c.date >= dropFrom) : [];
    if (dropped.length) {
      view.saving = true;
      const ok = await ui.confirm({
        // Each date isolated (FSI ... PDI) so a list of dates keeps its order in Hebrew.
        message: t('classes.dropChanges', { dates: dropped.map((c) => c.date).sort().map((x) => FSI + shortDate(x) + PDI).join(', ') }),
        confirmLabel: t('classes.dropChangesSave'),
      }).finally(() => { view.saving = false; });
      if (!ok) return;
    }

    const isNew = !d.id;
    ctx.update((dd) => {
      if (isNew) {
        dd.classes.push({ id: model.newId('c'), day: Number(d.day), time, capacity, active: true, startDate: from });
        return;
      }
      const cls = dd.classes.find((x) => x.id === d.id);
      if (!splits) {
        if (dayChanged) schedule.carryChanges(dd, cls.id, '', null);
        Object.assign(cls, { day: Number(d.day), time, capacity });
        return;
      }
      const newId = model.newId('c');
      dd.classes.push({ id: newId, day: Number(d.day), time, capacity, active: true, startDate: d.from });
      cls.endDate = d.from;
      cls.nextId = newId; // places continue in the new group
      // Cancels and moves from that date on: to the new group if it is on the same weekday.
      schedule.carryChanges(dd, cls.id, d.from, cls.day === Number(d.day) ? newId : null);
      // Students move to the new group from that date.
      for (const s of dd.students) roster.followClassEnds(s, dd.classes);
    }, { render: false });
    ui.toast(isNew ? t('classes.created') : splits ? t('classes.savedFrom', { date: fmt.date(d.from) }) : t('classes.saved'));
    back(ctx);
  }

  async function closeGroup(ctx) {
    const c = ctx.data.classes.find((x) => x.id === view.id);
    const n = regulars(ctx.data, c.id, fmt.todayISO()).length;
    const vars = { day: day(c.day), time: c.time, n };
    const ok = await ui.confirm({
      message: n ? t('classes.closeConfirm', vars) : t('classes.closeConfirmEmpty', vars),
      confirmLabel: t('classes.close'),
      danger: true,
    });
    if (!ok) return;
    const today = fmt.todayISO();
    ctx.update((dd) => {
      const cls = dd.classes.find((x) => x.id === c.id);
      cls.active = false;
      cls.endDate = today;
      schedule.carryChanges(dd, cls.id, today, null); // cancels and moves of dates it no longer has
      // Places end today; history (who was in the group until now) is kept.
      for (const s of dd.students) roster.followClassEnds(s, dd.classes);
    }, { render: false });
    ui.toast(t('classes.closed'));
    back(ctx);
  }

  // Cancel one date. A class that was moved is cancelled on its new date: the move becomes a
  // cancel of the original date (so "Restore" there brings it back to its usual day and time).
  // The teacher says whether she will make it up (billing.js): not made up = the group's next
  // charge is a week later; made up together at another time = the charge stays.
  function cancelDate(cls, o, ctx) {
    const modalRoot = document.getElementById('modal-root');
    const st = { makeup: null, error: null };
    const close = () => { document.removeEventListener('keydown', onKey); modalRoot.replaceChildren(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const choice = (value, title, help) => el('button', {
      class: 'choice' + (st.makeup === value ? ' is-active' : ''), type: 'button', role: 'radio',
      'aria-checked': st.makeup === value ? 'true' : 'false',
      onclick: () => { st.makeup = value; st.error = null; draw(); },
    }, el('span', { class: 'choice-title' }, title), el('span', { class: 'choice-help' }, help));

    const draw = () => {
      const form = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', novalidate: true },
        el('h2', {}, t('classes.cancelTitle', { day: day(schedule.weekday(o.date)), date: shortDate(o.date), time: o.time })),
        el('p', { class: 'field-help' }, t('classes.cancelWhich')),
        el('div', { class: 'choice-list', role: 'radiogroup' },
          choice(false, t('classes.noMakeup'), t('classes.noMakeupHelp')),
          choice(true, t('classes.makeup'), t('classes.makeupHelp'))),
        el('p', { class: 'field-help' }, t('classes.phoneNote')),
        st.error && el('p', { class: 'field-error' }, st.error),
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn btn-danger', type: 'submit' }, t('classes.cancelButton')),
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: close }, t('common.cancel'))));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (st.makeup === null) { st.error = t('classes.err.makeupChoice'); return draw(); }
        close();
        const makeup = st.makeup;
        ctx.update((dd) => {
          if (o.status === 'movedHere' && o.change) {
            const c = dd.classChanges.find((x) => x.id === o.change.id);
            if (c) { c.type = 'cancel'; delete c.newDate; delete c.newTime; if (makeup) c.makeup = true; else delete c.makeup; }
            return;
          }
          dd.classChanges.push({ id: model.newId('x'), classId: cls.id, date: o.date, type: 'cancel', ...(makeup ? { makeup: true } : {}), createdAt: new Date().toISOString() });
        });
        ui.toast(t(makeup ? 'classes.cancelledMakeup' : 'classes.cancelled'));
      });
      modalRoot.replaceChildren(el('div', { class: 'modal-backdrop' }, form));
      (form.querySelector('.choice.is-active') || form.querySelector('.choice')).focus();
    };
    document.addEventListener('keydown', onKey);
    draw();
  }

  // Undo a cancel or a move
  function restoreDate(change, ctx) {
    ctx.update((dd) => { dd.classChanges = dd.classChanges.filter((c) => c.id !== change.id); });
    ui.toast(t('classes.restored'));
  }

  // What to say about a date the class is being moved to (Shabbat, holiday, closed day, clash).
  function warningText(w) {
    if (w.kind === 'holiday') return t('classes.holidayWarn', { name: t('holiday.' + w.key) });
    if (w.kind === 'closed') return w.note ? t('classes.closedWarnNote', { note: w.note }) : t('classes.closedWarn');
    return t('classes.' + w.kind + 'Warn');
  }

  // Move one date: small dialog with new date and time. A date in the past is refused;
  // Shabbat, a holiday, a closed day or another class at that time: warn once, the second click moves.
  // A class that was already moved (o.status 'movedHere') is moved again: its move is changed.
  function moveDate(cls, o, ctx) {
    const modalRoot = document.getElementById('modal-root');
    const state = { date: o.date, time: o.time, error: null, warnings: null };
    const close = () => { document.removeEventListener('keydown', onKey); modalRoot.replaceChildren(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const moved = o.status === 'movedHere' && o.change ? o.change : null;
    const origin = moved ? { date: moved.date, time: cls.time } : { date: o.date, time: o.time };

    const draw = () => {
      const dateIn = el('input', { class: 'input', type: 'date', id: 'f-newDate', value: state.date, min: fmt.todayISO() });
      const timeIn = el('input', { class: 'input', type: 'time', id: 'f-newTime', value: state.time, dir: 'ltr' });
      dateIn.addEventListener('input', () => { state.date = dateIn.value; state.warnings = null; });
      timeIn.addEventListener('input', () => { state.time = timeIn.value; state.warnings = null; });
      const submit = () => {
        if (!state.date) { state.error = t('classes.err.newDate'); return draw(); }
        if (!schedule.isDate(state.date)) { state.error = t('common.err.badDate'); return draw(); }
        if (state.date < fmt.todayISO()) { state.error = t('classes.err.pastDate'); return draw(); }
        if (!fmt.isTime(state.time)) { state.error = t('classes.err.time'); return draw(); }
        if (state.date === o.date && state.time === o.time) { state.error = t('classes.err.sameSlot'); return draw(); }
        const backHome = state.date === origin.date && state.time === origin.time;
        if (!state.warnings && !backHome) {
          const found = schedule.moveWarnings(ctx.data, state.date, state.time, { classId: cls.id, date: o.date });
          if (found.length) {
            state.warnings = found;
            state.error = null;
            return draw();
          }
        }
        close();
        ctx.update((dd) => {
          if (moved) {
            // Moved back to its usual day and time: the move is simply undone.
            if (backHome) { dd.classChanges = dd.classChanges.filter((c) => c.id !== moved.id); return; }
            const c = dd.classChanges.find((x) => x.id === moved.id);
            if (c) Object.assign(c, { newDate: state.date, newTime: state.time });
            return;
          }
          dd.classChanges.push({
            id: model.newId('x'), classId: cls.id, date: o.date, type: 'move',
            newDate: state.date, newTime: state.time, createdAt: new Date().toISOString(),
          });
        });
        ui.toast(backHome ? t('classes.restored') : t('classes.moved'));
      };
      const form = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', novalidate: true },
        el('h2', {}, t('classes.moveTitle', { day: day(schedule.weekday(o.date)), date: shortDate(o.date), time: o.time })),
        el('div', { class: 'field-row' },
          el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'f-newDate' }, t('classes.newDate')), dateIn),
          el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'f-newTime' }, t('classes.newTime')), timeIn)),
        state.error && el('p', { class: 'field-error' }, state.error),
        state.warnings && state.warnings.map((w) => el('p', { class: 'text-warning' }, warningText(w))),
        el('p', { class: 'field-help' }, t('classes.phoneNote')),
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn btn-primary', type: 'submit' }, state.warnings ? t('classes.moveAnyway') : t('classes.moveSave')),
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: close }, t('common.cancel'))));
      form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      modalRoot.replaceChildren(el('div', { class: 'modal-backdrop' }, form));
      dateIn.focus();
    };
    document.addEventListener('keydown', onKey);
    draw();
  }

  function upcomingList(cls, ctx) {
    const list = schedule.upcoming(cls, ctx.data, fmt.todayISO(), 14);
    if (!list.length) return el('p', { class: 'field-help' }, t('classes.upcomingEmpty'));
    return el('ul', { class: 'upcoming' }, ...list.map((o) => {
      // A class moved to this date can be moved again or cancelled here too.
      const canAct = o.status === 'planned' || (o.status === 'movedHere' && Boolean(o.change));
      const isChange = (o.status === 'cancelled' || o.status === 'movedAway' || o.status === 'movedHere') && o.change;
      return el('li', { class: 'upcoming-row occ-' + o.status },
        el('div', { class: 'upcoming-when' },
          el('span', { class: 'upcoming-date' }, day(schedule.weekday(o.date)), ' ', bdi(shortDate(o.date))),
          el('span', { class: 'upcoming-time' }, bdi(o.time))),
        el('div', { class: 'upcoming-status' },
          o.status === 'planned' ? '' : t('classes.status.' + o.status),
          o.status === 'movedAway' && o.change ? [' → ', bdi(`${shortDate(o.change.newDate)} ${o.change.newTime}`)] : null,
          o.status === 'movedHere' && o.change ? [' ', t('classes.movedFrom', { date: shortDate(o.change.date) })] : null,
          o.status === 'cancelled' && o.change && o.change.makeup ? [' · ', t('classes.makeupLater')] : null,
          o.status === 'holiday' ? [' (', t('holiday.' + schedule.holidayOn(o.date, ctx.data, o.time)), ')'] : null),
        el('div', { class: 'upcoming-actions' },
          canAct && el('button', { class: 'btn-link', type: 'button', onclick: () => moveDate(cls, o, ctx) }, t('classes.move')),
          canAct && el('button', { class: 'btn-link-danger', type: 'button', onclick: () => cancelDate(cls, o, ctx) }, t('classes.cancel')),
          isChange && el('button', { class: 'btn-link', type: 'button', onclick: () => restoreDate(o.change, ctx) }, t('classes.restore'))),
      );
    }));
  }

  function field(key, label, control) {
    const error = view.errors[key];
    return el('div', { class: 'field' + (error ? ' has-error' : '') },
      el('label', { class: 'field-label', for: 'f-' + key }, label), control,
      error && el('p', { class: 'field-error' }, error));
  }

  function input(key, attrs) {
    const node = el('input', {
      class: 'input input-short', id: 'f-' + key, value: view.draft[key] ?? '', autocomplete: 'off',
      'aria-invalid': view.errors[key] ? 'true' : null, ...attrs,
    });
    node.addEventListener('input', () => { view.draft[key] = node.value; });
    return node;
  }

  function renderDetails(root, ctx) {
    const data = ctx.data;
    const d = view.draft;
    const isNew = !d.id;
    const today = fmt.todayISO();

    const form = el('form', { class: 'panel form', novalidate: true },
      !isNew && el('h2', {}, t('classes.editTitle')),
      !isNew && el('p', { class: 'field-help' }, t('classes.editHelp')),
      field('day', t('classes.day'), el('div', { class: 'segmented', role: 'radiogroup' },
        ...DAYS.map((n) => el('button', {
          class: 'segment' + (Number(d.day) === n ? ' is-active' : ''), type: 'button', role: 'radio',
          'aria-checked': Number(d.day) === n ? 'true' : 'false',
          onclick: () => { d.day = n; ctx.rerender(); },
        }, day(n))))),
      el('div', { class: 'field-row' },
        field('time', t('classes.time'), input('time', { type: 'time', dir: 'ltr' })),
        field('capacity', t('classes.capacity'), input('capacity', { type: 'number', min: '1', max: '20', dir: 'ltr' }))),
      isNew && field('startDate', t('classes.startDate'), input('startDate', { type: 'date' })),
      !isNew && field('from', t('classes.changeFrom'), input('from', { type: 'date' })),
      !isNew && el('p', { class: 'field-help' }, t('classes.changeFromHelp')),
      el('div', { class: 'form-actions' }, el('button', { class: 'btn btn-primary', type: 'submit' }, t('classes.save'))),
    );
    form.addEventListener('submit', (e) => { e.preventDefault(); save(ctx); });

    let main = form;
    let side = null;
    if (!isNew) {
      const cls = data.classes.find((x) => x.id === d.id);
      const people = regulars(data, cls.id, today);
      // Upcoming dates first: that's what the teacher comes here for.
      // The permanent-change form stays closed until asked for, so it is not mixed up with
      // moving a single date. It opens by itself if saving failed (to show the errors).
      const showForm = view.editOpen || Object.keys(view.errors).length > 0;
      main = el('div', { class: 'stack' },
        el('section', { class: 'panel' }, el('h2', {}, t('classes.upcomingTitle')), upcomingList(cls, ctx)),
        showForm ? form : el('button', {
          class: 'btn btn-secondary', type: 'button',
          onclick: () => { view.editOpen = true; ctx.rerender(); },
        }, t('classes.editOpen')));
      side = el('aside', { class: 'panel summary class-side' },
        el('h2', {}, t('classes.studentsTitle', { taken: people.length, cap: cls.capacity })),
        people.length
          ? el('ul', { class: 'name-list' }, ...people.map((s) => {
            const joins = roster.joinsOn(s, cls.id, today);
            return el('li', {},
              el('button', { class: 'link', type: 'button', onclick: () => { ctx.go('students'); Screens.students.openById(s.id, ctx); } }, s.name),
              joins && el('span', { class: 'muted small' }, ' ', t('classes.joinsOn', { date: shortDate(joins) })));
          }))
          : el('p', { class: 'field-help' }, t('classes.noStudents')),
        el('p', { class: 'field-help' }, t('classes.studentsHelp')),
        el('div', { class: 'danger-zone' },
          el('p', { class: 'field-help' }, t('classes.closeHelp')),
          el('button', { class: 'btn btn-secondary btn-small btn-danger-outline', type: 'button', onclick: () => closeGroup(ctx) }, t('classes.close'))),
      );
    }

    root.append(
      el('div', { class: 'form-header' },
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => back(ctx) }, t('classes.back')),
        el('h2', {}, isNew ? t('classes.newTitle') : [day(d.day), ' ', bdi(d.time)])),
      el('div', { class: 'form-layout' }, main, side),
    );
  }

  return {
    onEnter,
    openById: openEdit,
    // Shared with the Today and Diary screens: cancel / move / restore one date of a class.
    actions: { cancelDate, moveDate, restoreDate },
    render(root, ctx) {
      if (!view.month) onEnter();
      if (view.mode === 'edit' && view.draft) renderDetails(root, ctx);
      else if (view.tab === 'count') renderCount(root, ctx);
      else renderSchedule(root, ctx);
    },
    devView(name, ctx) {
      if (name === 'new') openNew(ctx);
      if (name === 'edit') openEdit(activeClasses(ctx.data)[2].id, ctx);
      if (name === 'count') { view.tab = 'count'; ctx.rerender(); }
      // the cancel window, for the next date of the first class that has one
      if (name === 'cancel') {
        for (const cls of activeClasses(ctx.data)) {
          const o = schedule.upcoming(cls, ctx.data, fmt.todayISO(), 14).find((x) => x.status === 'planned');
          if (o) return cancelDate(cls, o, ctx);
        }
      }
    },
  };
})();
