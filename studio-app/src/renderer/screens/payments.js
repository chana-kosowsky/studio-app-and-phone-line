window.Screens = window.Screens || {};

// Payments: record a payment (who, how much, how) and a monthly list with a total.
// The app only records payments; it never collects money.
window.Screens.payments = (() => {
  const { el, bdi } = ui;
  const METHODS = ['cash', 'checks', 'transfer', 'other'];

  const view = { month: null, draft: null, errors: {}, query: '', focus: null };

  function newDraft(studentId = null) {
    return { studentId, amount: '', date: fmt.todayISO(), method: 'cash', note: '' };
  }

  function onEnter() {
    Object.assign(view, { month: fmt.todayISO().slice(0, 7), draft: newDraft(), errors: {}, query: '', focus: null, warnedAmount: null, amountWarning: null, editing: null });
  }

  // Called from the student card: open this screen with the student already chosen.
  function preselect(studentId, ctx) {
    onEnter();
    selectStudent(studentId, ctx, { rerender: false });
  }

  function selectStudent(studentId, ctx, { rerender = true } = {}) {
    view.draft.studentId = studentId;
    view.query = '';
    view.warnedAmount = null;
    view.amountWarning = null;
    delete view.errors.studentId;
    const s = ctx.data.students.find((x) => x.id === studentId);
    if (s && !view.draft.amount) {
      const { balance } = billing.studentBalance(s, ctx.data, fmt.todayISO());
      if (balance > 0) view.draft.amount = String(balance);
    }
    view.focus = 'amount';
    if (rerender) ctx.rerender();
  }

  const monthLabel = (ym) => fmt.monthLabel(ym, i18n.lang);
  const shiftMonth = fmt.shiftMonth;

  function studentName(data, id) {
    const s = data.students.find((x) => x.id === id);
    return s ? s.name : t('pay.unknownStudent');
  }

  // ---------- form ----------
  function studentPicker(ctx) {
    const data = ctx.data;
    const today = fmt.todayISO();
    const chosen = data.students.find((s) => s.id === view.draft.studentId);

    if (chosen) {
      const { balance } = billing.studentBalance(chosen, data, today);
      return el('div', { class: 'picked' },
        el('div', {},
          el('div', { class: 'picked-name' }, chosen.name),
          el('div', { class: 'picked-meta' },
            balance > 0 ? [t('students.owes', { amount: '' }), bdi(fmt.money(balance))]
              : balance < 0 ? [t('students.credit', { amount: '' }), bdi(fmt.money(-balance))]
                : t('students.paid')),
        ),
        el('button', {
          class: 'btn btn-secondary btn-small', type: 'button', 'data-key': 'studentId',
          onclick: () => { view.draft.studentId = null; view.draft.amount = ''; view.focus = 'studentSearch'; ctx.rerender(); },
        }, t('pay.change')),
      );
    }

    const input = el('input', {
      class: 'input', type: 'search', id: 'f-studentSearch', 'data-key': 'studentSearch', value: view.query,
      placeholder: t('pay.studentSearch'), autocomplete: 'off',
      'aria-invalid': view.errors.studentId ? 'true' : null,
    });
    const results = el('div', { class: 'suggestions' });

    const fill = () => {
      results.replaceChildren();
      const q = view.query.trim().toLowerCase();
      if (!q) return;
      const matches = data.students
        .filter((s) => fmt.matchesSearch(s, q))
        .sort((a, b) => a.name.localeCompare(b.name, 'he'))
        .slice(0, 6);
      if (!matches.length) {
        results.append(el('p', { class: 'field-help' }, t('pay.noMatch')));
        return;
      }
      for (const s of matches) {
        const left = roster.hasLeft(s, today);
        results.append(el('button', { class: 'suggestion', type: 'button', onclick: () => selectStudent(s.id, ctx) },
          el('span', {}, s.name),
          left && el('span', { class: 'pill' }, t('pay.left')),
        ));
      }
    };

    input.addEventListener('input', () => { view.query = input.value; fill(); });
    // Enter picks the first match
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = results.querySelector('.suggestion');
      if (first) first.click();
    });
    fill();
    return el('div', { class: 'picker' }, input, results);
  }

  function field(key, label, control, { optional = false, help = null } = {}) {
    const error = view.errors[key];
    return el('div', { class: 'field' + (error ? ' has-error' : '') },
      el('label', { class: 'field-label', for: 'f-' + key }, label,
        optional && el('span', { class: 'optional' }, ' ' + t('student.optional'))),
      help && el('p', { class: 'field-help' }, help),
      control,
      error && el('p', { class: 'field-error' }, error),
    );
  }

  function input(key, attrs = {}) {
    const node = el('input', {
      class: 'input', type: 'text', id: 'f-' + key, 'data-key': key, value: view.draft[key] ?? '', autocomplete: 'off',
      'aria-invalid': view.errors[key] ? 'true' : null, ...attrs,
    });
    node.addEventListener('input', () => { view.draft[key] = node.value; });
    return node;
  }

  // More than 1,000 and more than 3 times what she owes.
  const LARGE_AMOUNT = 1000;
  function isUnusual(amount, balance) {
    return amount > LARGE_AMOUNT && amount > 3 * Math.max(balance, 0);
  }

  function save(ctx) {
    const d = view.draft;
    const errors = {};
    if (!d.studentId) errors.studentId = t('pay.err.student');
    const amount = Number(String(d.amount).replace(/[,\s₪]/g, ''));
    if (!(amount > 0)) errors.amount = t('pay.err.amount');
    if (!d.date) errors.date = t('pay.err.date');
    else if (!schedule.isDate(d.date)) errors.date = t('common.err.badDate');
    view.errors = errors;
    if (Object.keys(errors).length) {
      view.focus = errors.studentId ? 'studentSearch' : Object.keys(errors)[0];
      ctx.rerender();
      return;
    }
    // An unusually large amount (a typo like 20000 for 200): warn once, the second click saves.
    const s = ctx.data.students.find((x) => x.id === d.studentId);
    // While editing, her balance does not count the payment being changed.
    const editing = view.editing ? ctx.data.payments.find((p) => p.id === view.editing) : null;
    const { balance: rawBalance } = billing.studentBalance(s, ctx.data, fmt.todayISO());
    const balance = editing && editing.studentId === d.studentId ? rawBalance + Number(editing.amount) : rawBalance;
    if (isUnusual(amount, balance) && view.warnedAmount !== amount) {
      view.warnedAmount = amount;
      view.amountWarning = { amount, balance };
      ctx.rerender();
      return;
    }
    // The payment being edited was removed meanwhile (e.g. a restore): never record it as a new one.
    if (view.editing && !editing) { ui.toast(t('pay.editGone')); cancelEdit(ctx); return; }
    if (editing) {
      saveEdit(ctx, editing, { studentId: d.studentId, amount, date: d.date, method: d.method, note: d.note.trim() });
      return;
    }
    const payment = {
      id: model.newId('p'), studentId: d.studentId, amount, date: d.date,
      method: d.method, note: d.note.trim(), createdAt: new Date().toISOString(),
    };
    ctx.update((data) => { data.payments.push(payment); }, { render: false });
    ui.toast(t('pay.saved'));
    // Show the month of the new payment; keep method and date for quick entry of several payments.
    Object.assign(view, {
      month: d.date.slice(0, 7), draft: { ...newDraft(), date: d.date, method: d.method }, errors: {}, focus: 'studentSearch',
      warnedAmount: null, amountWarning: null,
    });
    ctx.rerender();
  }

  // ---------- editing a payment ----------
  // The form fills with the payment; saving asks first and names every change.
  function startEdit(p, ctx) {
    Object.assign(view, {
      editing: p.id, errors: {}, query: '', focus: 'amount', warnedAmount: null, amountWarning: null,
      draft: { studentId: p.studentId, amount: String(p.amount), date: p.date, method: p.method || 'other', note: p.note || '' },
    });
    view.editSnapshot = JSON.stringify(view.draft);
    ctx.rerender();
  }

  function cancelEdit(ctx) {
    Object.assign(view, {
      editing: null, draft: { ...newDraft(), date: view.draft.date, method: view.draft.method },
      errors: {}, focus: 'studentSearch', warnedAmount: null, amountWarning: null,
    });
    ctx.rerender();
  }

  // 'Amount: 200 ₪ ← 250 ₪' for each field the edit changes (none: nothing changed).
  function changeLines(before, after, data) {
    const arrow = i18n.lang === 'he' ? ' ← ' : ' → ';
    const method = (m) => t('pay.method.' + (METHODS.includes(m) ? m : 'other'));
    const fields = [
      ['student', studentName(data, before.studentId), studentName(data, after.studentId)],
      ['amount', fmt.money(before.amount), fmt.money(after.amount)],
      ['date', fmt.date(before.date), fmt.date(after.date)],
      ['method', method(before.method), method(after.method)],
      ['note', before.note || '', after.note || ''],
    ];
    return fields.filter(([, a, b]) => a !== b).map(([key, a, b]) => t('pay.field.' + key) + ': ' + (a || '—') + arrow + (b || '—'));
  }

  async function saveEdit(ctx, before, after) {
    const lines = changeLines(before, after, ctx.data);
    if (!lines.length) {
      ui.toast(t('pay.editNothing'));
      cancelEdit(ctx);
      return;
    }
    const ok = await ui.confirm({
      message: [t('pay.editConfirm', { name: studentName(ctx.data, before.studentId), date: fmt.date(before.date) }), ...lines].join('\n'),
      confirmLabel: t('pay.editSave'),
    });
    if (!ok) return;
    let found = false;
    ctx.update((data) => {
      const p = data.payments.find((x) => x.id === before.id);
      if (p) { found = true; Object.assign(p, after, { updatedAt: new Date().toISOString() }); }
    }, { render: false });
    ui.toast(found ? t('pay.edited') : t('pay.editGone'));
    view.month = after.date.slice(0, 7);
    cancelEdit(ctx);
  }

  function renderForm(ctx) {
    const d = view.draft;
    // Shown only while the amount is still the one that was warned about.
    const warning = view.amountWarning && Number(String(d.amount).replace(/[,\s₪]/g, '')) === view.amountWarning.amount
      ? view.amountWarning : null;
    const form = el('form', { class: 'panel form', novalidate: true },
      el('h2', {}, view.editing ? t('pay.editTitle') : t('pay.formTitle')),
      field('studentId', t('pay.student'), studentPicker(ctx)),
      el('div', { class: 'field-row' },
        field('amount', t('pay.amount'), input('amount', { inputmode: 'decimal', dir: 'ltr' })),
        field('date', t('pay.date'), input('date', { type: 'date' })),
      ),
      el('div', { class: 'field' },
        el('div', { class: 'field-label' }, t('pay.method')),
        el('div', { class: 'segmented', role: 'radiogroup' },
          ...METHODS.map((m) => el('button', {
            class: 'segment' + (d.method === m ? ' is-active' : ''), type: 'button', role: 'radio',
            'aria-checked': d.method === m ? 'true' : 'false',
            onclick: () => { d.method = m; ctx.rerender(); },
          }, t('pay.method.' + m))),
        ),
      ),
      field('note', t('pay.note'), input('note'), { optional: true, help: t('pay.noteHelp') }),
      warning && el('p', { class: 'text-warning' }, warning.balance > 0
        ? t('pay.largeWarn', { amount: fmt.money(warning.amount), balance: fmt.money(warning.balance) })
        : t('pay.largeWarnNoDebt', { amount: fmt.money(warning.amount) })),
      el('div', { class: 'form-actions' },
        el('button', { class: 'btn btn-primary', type: 'submit' }, warning ? t('pay.saveAnyway') : view.editing ? t('pay.editSave') : t('pay.save')),
        view.editing && el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => cancelEdit(ctx) }, t('pay.editCancel'))),
    );
    form.addEventListener('submit', (e) => { e.preventDefault(); save(ctx); });
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName === 'BUTTON' || e.target.id === 'f-studentSearch') return;
      e.preventDefault();
      const fields = [...form.querySelectorAll('input')];
      const i = fields.indexOf(e.target);
      if (i >= 0 && i < fields.length - 1) fields[i + 1].focus();
      else save(ctx);
    });
    return form;
  }

  // ---------- monthly list ----------
  async function remove(p, ctx) {
    const ok = await ui.confirm({
      message: t('pay.deleteConfirm', { name: studentName(ctx.data, p.studentId), amount: fmt.money(p.amount), date: fmt.date(p.date) }),
      confirmLabel: t('pay.delete'),
      danger: true,
    });
    if (!ok) return;
    if (view.editing === p.id) Object.assign(view, { editing: null, draft: newDraft(), errors: {} });
    ctx.update((data) => { data.payments = data.payments.filter((x) => x.id !== p.id); });
    ui.toast(t('pay.deleted'));
  }

  function renderMonth(ctx) {
    const data = ctx.data;
    const rows = data.payments
      .filter((p) => p.date && p.date.startsWith(view.month))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    const total = rows.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const isCurrent = view.month >= fmt.todayISO().slice(0, 7);

    const nav = el('div', { class: 'month-nav' },
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.month = shiftMonth(view.month, -1); ctx.rerender(); } }, t('pay.prevMonth')),
      el('div', { class: 'month-title' }, monthLabel(view.month)),
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: isCurrent, onclick: () => { view.month = shiftMonth(view.month, 1); ctx.rerender(); } }, t('pay.nextMonth')),
    );

    const totalLine = el('div', { class: 'month-total' },
      el('span', {}, t('pay.monthTotal', { month: monthLabel(view.month) })),
      el('strong', {}, bdi(fmt.money(total))));

    let body;
    if (!rows.length) {
      body = el('p', { class: 'empty' }, t('pay.emptyMonth'));
    } else {
      const hasNotes = rows.some((p) => p.note);
      body = el('table', { class: 'table' },
        el('thead', {}, el('tr', {},
          el('th', {}, t('pay.col.date')), el('th', {}, t('pay.col.student')), el('th', {}, t('pay.col.method')),
          hasNotes && el('th', {}, t('pay.col.note')), el('th', { class: 'num' }, t('pay.col.amount')), el('th', {}))),
        el('tbody', {}, ...rows.map((p) => el('tr', { class: view.editing === p.id ? 'is-editing' : null },
          el('td', {}, bdi(fmt.date(p.date))),
          el('td', { class: 'strong' }, studentName(data, p.studentId)),
          el('td', {}, t('pay.method.' + (METHODS.includes(p.method) ? p.method : 'other'))),
          hasNotes && el('td', { class: 'muted wrap' }, p.note || ''),
          el('td', { class: 'num' }, bdi(fmt.money(p.amount))),
          el('td', { class: 'actions' },
            el('button', { class: 'btn-link', type: 'button', onclick: () => startEdit(p, ctx) }, t('pay.edit')),
            el('button', { class: 'btn-link-danger', type: 'button', onclick: () => remove(p, ctx) }, t('pay.delete'))),
        ))),
      );
    }

    return el('section', { class: 'panel month-panel' }, nav, totalLine, body);
  }

  // A payment being edited with changes not saved yet: leaving the screen asks first.
  const hasUnsaved = () => Boolean(view.editing) && Boolean(view.draft) && JSON.stringify(view.draft) !== view.editSnapshot;

  return {
    onEnter,
    preselect,
    hasUnsaved,
    render(root, ctx) {
      if (!view.draft) onEnter();
      root.append(el('div', { class: 'two-col' }, renderForm(ctx), renderMonth(ctx)));
      const key = view.focus;
      view.focus = null;
      if (key) setTimeout(() => { const n = root.querySelector(`[data-key="${key}"]`); if (n) n.focus(); }, 0);
    },
    devView(name, ctx) {
      if (name === 'pick' && ctx.data.students[2]) { preselect(ctx.data.students[2].id, ctx); ctx.rerender(); }
    },
  };
})();
