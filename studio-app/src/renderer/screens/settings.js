window.Screens = window.Screens || {};

// Settings: prices and plan lengths (changes apply from a date), plan names, closed days,
// extra holidays, where the data is.
window.Screens.settings = (() => {
  const { el, bdi } = ui;
  // editing: which price row has its "change price" form open ('monthly' | 'quarterly' | 'trial' | null)
  // planEditing: which plan has its "name and length" form open
  const view = { editing: null, priceDraft: null, priceErrors: {}, planEditing: null, planDraft: null, planErrors: {}, closedDraft: null, closedErrors: {} };

  function onEnter() {
    Object.assign(view, {
      editing: null, priceDraft: null, priceErrors: {}, planEditing: null, planDraft: null, planErrors: {},
      closedDraft: newClosedDraft(), closedErrors: {},
    });
  }

  function newClosedDraft() {
    return { from: '', to: '', note: '' };
  }

  // ---------- prices ----------
  function priceRows(data) {
    const s = data.settings;
    return [
      ...s.plans.map((p) => ({ id: p.id, name: i18n.lang === 'en' ? p.nameEn : p.nameHe, history: p.prices || [], fallback: p.price })),
      { id: 'trial', name: t('set.trial'), history: s.trialPrices || [], fallback: s.trialPrice },
      { id: 'hypo', name: t('set.hypo'), history: s.hypoPrices || [], fallback: s.hypoPrice },
    ];
  }

  function addPrice(data, rowId, from, price) {
    const target = priceTarget(data, rowId);
    const key = priceKey(rowId);
    const list = (target[key] || []).filter((h) => h.from !== from); // same date: replace
    list.push({ from, price });
    list.sort((a, b) => a.from.localeCompare(b.from));
    target[key] = list;
  }

  async function savePrice(ctx, row) {
    const d = view.priceDraft;
    const errors = {};
    const price = Number(String(d.price).replace(/[,\s₪]/g, ''));
    if (!(price >= 0) || String(d.price).trim() === '') errors.price = t('set.err.price');
    if (!d.from) errors.from = t('set.err.from');
    else if (!schedule.isDate(d.from)) errors.from = t('common.err.badDate');
    view.priceErrors = errors;
    if (Object.keys(errors).length) { ctx.rerender(); return; }

    // A date that already passed changes charges already made (the right thing when a price rise
    // was entered late). Say by how much, and ask.
    const today = fmt.todayISO();
    if (d.from <= today) {
      const after = { settings: JSON.parse(JSON.stringify(ctx.data.settings)) };
      addPrice(after, row.id, d.from, price);
      const total = (settings) => ctx.data.students.reduce((n, s) => n + billing.totalCharges(s, settings, today, { ...ctx.data, settings }), 0);
      const diff = total(after.settings) - total(ctx.data.settings);
      if (diff !== 0) {
        const change = t(diff > 0 ? 'set.pastPriceUp' : 'set.pastPriceDown', { amount: fmt.money(Math.abs(diff)) });
        const ok = await ui.confirm({ message: t('set.pastPriceConfirm', { date: fmt.date(d.from), change }), confirmLabel: t('set.pastPriceSave') });
        if (!ok) return;
      }
    }

    ctx.update((data) => {
      addPrice(data, row.id, d.from, price);
      refreshCurrent(data, row.id);
    }, { render: false });
    Object.assign(view, { editing: null, priceDraft: null, priceErrors: {} });
    ui.toast(t('set.priceSaved'));
    ctx.rerender();
  }

  // The plan (or the settings, for the trial lesson and hypopressive) a price row belongs to.
  const OWN = { trial: ['trialPrices', 'trialPrice'], hypo: ['hypoPrices', 'hypoPrice'] };
  const priceTarget = (data, rowId) => (OWN[rowId] ? data.settings : data.settings.plans.find((p) => p.id === rowId));
  const priceKey = (rowId) => (OWN[rowId] ? OWN[rowId][0] : 'prices');

  // Keep the "current" fields (shown on screen) in step with their history.
  function refreshCurrent(data, rowId) {
    const today = fmt.todayISO();
    const target = priceTarget(data, rowId);
    const current = billing.priceAt(target[priceKey(rowId)], 0, today);
    if (OWN[rowId]) data.settings[OWN[rowId][1]] = current; else target.price = current;
    if (!OWN[rowId]) target.lessons = billing.lessonsAt(target, today);
  }

  // A price change entered by mistake: the dates from then on go back to the price before it.
  async function removePrice(ctx, row, h) {
    const ok = await ui.confirm({
      message: t('set.priceRemoveConfirm', { name: row.name, date: fmt.date(h.from), price: fmt.money(h.price) }),
      confirmLabel: t('set.historyRemove'),
      danger: true,
    });
    if (!ok) return;
    ctx.update((data) => {
      const target = priceTarget(data, row.id);
      target[priceKey(row.id)] = target[priceKey(row.id)].filter((x) => x.from !== h.from);
      refreshCurrent(data, row.id);
    });
    ui.toast(t('set.priceRemoved'));
  }

  async function removeLength(ctx, row, h) {
    const ok = await ui.confirm({
      message: t('set.lengthRemoveConfirm', { name: row.name, date: fmt.date(h.from), months: lessonsText(h.lessons) }),
      confirmLabel: t('set.historyRemove'),
      danger: true,
    });
    if (!ok) return;
    ctx.update((data) => {
      const plan = priceTarget(data, row.id);
      plan.lessonsHistory = plan.lessonsHistory.filter((x) => x.from !== h.from);
      refreshCurrent(data, row.id);
    });
    ui.toast(t('set.lengthRemoved'));
  }

  const lessonsText = (n) => t('set.lessons', { n });

  // ---------- plan name and length ----------
  function openPlanEdit(ctx, row) {
    const plan = priceTarget(ctx.data, row.id);
    Object.assign(view, {
      editing: null, planEditing: row.id, planErrors: {},
      planDraft: { nameHe: plan.nameHe, nameEn: plan.nameEn, lessons: String(billing.lessonsAt(plan, fmt.todayISO())), from: fmt.todayISO() },
    });
    ctx.rerender();
  }

  function savePlan(ctx, row) {
    const d = view.planDraft;
    const today = fmt.todayISO();
    const plan = priceTarget(ctx.data, row.id);
    const errors = {};
    if (!d.nameHe.trim()) errors.nameHe = t('set.err.planName');
    if (!d.nameEn.trim()) errors.nameEn = t('set.err.planName');
    const lessons = Number(d.lessons);
    if (!Number.isInteger(lessons) || lessons < 1 || lessons > 52) errors.lessons = t('set.err.lessons');
    const lengthChanged = !errors.lessons && lessons !== billing.lessonsAt(plan, d.from && schedule.isDate(d.from) ? d.from : today);
    if (lengthChanged && !d.from) errors.from = t('set.err.from');
    else if (lengthChanged && !schedule.isDate(d.from)) errors.from = t('common.err.badDate');
    view.planErrors = errors;
    if (Object.keys(errors).length) { ctx.rerender(); return; }

    ctx.update((data) => {
      const p = priceTarget(data, row.id);
      p.nameHe = d.nameHe.trim();
      p.nameEn = d.nameEn.trim();
      if (lengthChanged) {
        const list = (p.lessonsHistory || [{ from: '2000-01-01', lessons: p.lessons }]).filter((h) => h.from !== d.from);
        list.push({ from: d.from, lessons });
        p.lessonsHistory = list.sort((a, b) => a.from.localeCompare(b.from));
      }
      refreshCurrent(data, row.id);
    }, { render: false });
    Object.assign(view, { planEditing: null, planDraft: null, planErrors: {} });
    ui.toast(t('set.planSaved'));
    ctx.rerender();
  }

  function planForm(ctx, row) {
    const d = view.planDraft;
    const input = (key, attrs) => {
      const n = el('input', { class: 'input', id: 'pl-' + key, value: d[key], autocomplete: 'off', 'aria-invalid': view.planErrors[key] ? 'true' : null, ...attrs });
      n.addEventListener('input', () => { d[key] = n.value; });
      return n;
    };
    const field = (key, label, control, help) => el('div', { class: 'field' },
      el('label', { class: 'field-label', for: 'pl-' + key }, label), help && el('p', { class: 'field-help' }, help), control,
      view.planErrors[key] && el('p', { class: 'field-error' }, view.planErrors[key]));
    const form = el('form', { class: 'price-form', novalidate: true },
      el('div', { class: 'field-row' },
        field('nameHe', t('set.planNameHe'), input('nameHe', { dir: 'rtl' })),
        field('nameEn', t('set.planNameEn'), input('nameEn', { dir: 'ltr' }))),
      el('div', { class: 'field-row' },
        field('lessons', t('set.planLessons'), input('lessons', { type: 'number', min: '1', max: '52', dir: 'ltr', class: 'input input-short' })),
        field('from', t('set.lengthFrom'), input('from', { type: 'date' }))),
      el('p', { class: 'field-help' }, t('set.lengthHelp')),
      el('div', { class: 'form-actions' },
        el('button', { class: 'btn btn-primary btn-small', type: 'submit' }, t('set.savePlan')),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.planEditing = null; ctx.rerender(); } }, t('common.cancel'))));
    form.addEventListener('submit', (e) => { e.preventDefault(); savePlan(ctx, row); });
    setTimeout(() => { const n = document.getElementById('pl-nameHe'); if (n && !Object.keys(view.planErrors).length) n.focus(); }, 0);
    return form;
  }

  function renderPrices(ctx) {
    const today = fmt.todayISO();
    const rows = priceRows(ctx.data);
    return el('section', { class: 'panel' },
      el('h2', {}, t('set.pricesTitle')),
      el('p', { class: 'field-help' }, t('set.pricesHelp')),
      el('div', { class: 'price-list' }, ...rows.map((row) => {
        const current = billing.priceAt(row.history, row.fallback, today);
        const plan = OWN[row.id] ? null : priceTarget(ctx.data, row.id);
        const canRemove = row.history.length > 1; // the first price always stays
        const shown = row.history.filter((h) => h.from > '2000-01-01'); // real changes only
        const lengths = plan ? (plan.lessonsHistory || []).filter((h) => h.from > '2000-01-01') : [];
        const isOpen = view.editing === row.id;
        const isPlanOpen = view.planEditing === row.id;
        const upcoming = (h) => h.from > today && el('span', { class: 'pill pill-inline' }, t('set.priceUpcoming'));
        return el('div', { class: 'price-row' },
          el('div', { class: 'price-main' },
            el('span', { class: 'price-name' }, row.name,
              plan && el('span', { class: 'price-length' }, lessonsText(billing.lessonsAt(plan, today)))),
            el('span', { class: 'price-value' }, bdi(fmt.money(current))),
            !isOpen && !isPlanOpen && el('span', { class: 'price-actions' },
              el('button', {
                class: 'btn-link', type: 'button',
                onclick: () => { Object.assign(view, { editing: row.id, planEditing: null, priceDraft: { price: '', from: today }, priceErrors: {} }); ctx.rerender(); },
              }, t('set.changePrice')),
              plan && el('button', { class: 'btn-link', type: 'button', onclick: () => openPlanEdit(ctx, row) }, t('set.editPlan')))),
          (shown.length > 0 || lengths.length > 0) && el('ul', { class: 'price-history' },
            ...shown.map((h) => el('li', { class: h.from > today ? 'is-upcoming' : '' },
              el('span', {}, t('set.priceFrom'), bdi(fmt.date(h.from)), ': ', bdi(fmt.money(h.price)), upcoming(h)),
              canRemove && el('button', { class: 'btn-link-danger', type: 'button', onclick: () => removePrice(ctx, row, h) }, t('set.historyRemove')))),
            ...lengths.map((h) => el('li', { class: h.from > today ? 'is-upcoming' : '' },
              el('span', {}, t('set.lengthFromLine'), bdi(fmt.date(h.from)), ': ', lessonsText(h.lessons), upcoming(h)),
              el('button', { class: 'btn-link-danger', type: 'button', onclick: () => removeLength(ctx, row, h) }, t('set.historyRemove'))))),
          isOpen && priceForm(ctx, row),
          isPlanOpen && planForm(ctx, row));
      })),
    );
  }

  function priceForm(ctx, row) {
    const d = view.priceDraft;
    const input = (key, attrs) => {
      const n = el('input', { class: 'input', id: 'p-' + key, value: d[key], autocomplete: 'off', 'aria-invalid': view.priceErrors[key] ? 'true' : null, ...attrs });
      n.addEventListener('input', () => { d[key] = n.value; });
      return n;
    };
    const field = (key, label, control) => el('div', { class: 'field' },
      el('label', { class: 'field-label', for: 'p-' + key }, label), control,
      view.priceErrors[key] && el('p', { class: 'field-error' }, view.priceErrors[key]));
    const form = el('form', { class: 'price-form', novalidate: true },
      field('price', t('set.newPrice'), input('price', { inputmode: 'decimal', dir: 'ltr' })),
      field('from', t('set.fromDate'), input('from', { type: 'date' })),
      el('div', { class: 'form-actions' },
        el('button', { class: 'btn btn-primary btn-small', type: 'submit' }, t('set.savePrice')),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { view.editing = null; ctx.rerender(); } }, t('common.cancel'))));
    form.addEventListener('submit', (e) => { e.preventDefault(); savePrice(ctx, row); });
    setTimeout(() => { const n = document.getElementById('p-price'); if (n && !view.priceErrors.from) n.focus(); }, 0);
    return form;
  }

  // ---------- closed days ----------
  // Each record is one range { id, from, to, note } (`to` inclusive).
  // A range longer than this asks first (a typo in the year would close years of classes).
  const LONG_CLOSED_DAYS = 90;

  function rangeText(r) {
    return r.from === r.to ? fmt.date(r.from) : `${fmt.date(r.from)} – ${fmt.date(r.to)}`;
  }

  function daysBetween(from, to) {
    return Math.round((new Date(to + 'T12:00:00Z') - new Date(from + 'T12:00:00Z')) / 864e5) + 1;
  }

  async function addClosed(ctx) {
    const d = view.closedDraft;
    const errors = {};
    if (!d.from) errors.from = t('set.err.from');
    else if (!schedule.isDate(d.from)) errors.from = t('common.err.badDate');
    if (d.to && !schedule.isDate(d.to)) errors.to = t('common.err.badDate');
    const to = d.to || d.from;
    if (!errors.from && !errors.to && to < d.from) errors.to = t('set.err.closedTo');
    view.closedErrors = errors;
    if (Object.keys(errors).length) { ctx.rerender(); return; }
    const days = daysBetween(d.from, to);
    if (days > LONG_CLOSED_DAYS) {
      const ok = await ui.confirm({
        message: t('set.closedLongConfirm', { days, range: rangeText({ from: d.from, to }) }),
        confirmLabel: t('set.closedAdd'),
      });
      if (!ok) return;
    }
    ctx.update((data) => {
      data.closedDays.push({ id: model.newId('d'), from: d.from, to, note: d.note.trim() });
    }, { render: false });
    Object.assign(view, { closedDraft: newClosedDraft(), closedErrors: {} });
    ui.toast(t('set.closedAdded'));
    ctx.rerender();
  }

  async function removeClosed(ctx, r) {
    const ok = await ui.confirm({
      message: t('set.closedRemoveConfirm', { range: rangeText(r) }),
      confirmLabel: t('set.closedRemove'),
      danger: true,
    });
    if (!ok) return;
    ctx.update((data) => { data.closedDays = data.closedDays.filter((c) => c.id !== r.id); });
    ui.toast(t('set.closedRemoved'));
  }

  function renderClosed(ctx) {
    const d = view.closedDraft;
    const today = fmt.todayISO();
    const input = (key, attrs) => {
      const n = el('input', { class: 'input', id: 'c-' + key, value: d[key], autocomplete: 'off', 'aria-invalid': view.closedErrors[key] ? 'true' : null, ...attrs });
      n.addEventListener('input', () => { d[key] = n.value; });
      return n;
    };
    const field = (key, label, control, optional) => el('div', { class: 'field' },
      el('label', { class: 'field-label', for: 'c-' + key }, label, optional && el('span', { class: 'optional' }, ' ' + t('student.optional'))), control,
      view.closedErrors[key] && el('p', { class: 'field-error' }, view.closedErrors[key]));

    const form = el('form', { class: 'closed-form', novalidate: true },
      field('from', t('set.closedFrom'), input('from', { type: 'date' })),
      field('to', t('set.closedTo'), input('to', { type: 'date' }), true),
      field('note', t('set.closedNote'), input('note', { placeholder: t('set.closedNoteHelp') }), true),
      el('button', { class: 'btn btn-primary btn-small', type: 'submit' }, t('set.closedAdd')));
    form.addEventListener('submit', (e) => { e.preventDefault(); addClosed(ctx); });

    const ranges = ctx.data.closedDays.slice().sort((a, b) => b.from.localeCompare(a.from)); // newest first
    return el('section', { class: 'panel' },
      el('h2', {}, t('set.closedTitle')),
      el('p', { class: 'field-help' }, t('set.closedHelp')),
      form,
      ranges.length
        ? el('ul', { class: 'closed-list' }, ...ranges.map((r) => el('li', { class: r.to < today ? 'is-past' : '' },
          el('span', { class: 'closed-range' }, bdi(rangeText(r))),
          el('span', { class: 'muted' }, r.note),
          el('button', { class: 'btn-link-danger', type: 'button', onclick: () => removeClosed(ctx, r) }, t('set.closedRemove')))))
        : el('p', { class: 'field-help' }, t('set.closedEmpty')),
    );
  }

  // ---------- holidays ----------
  function renderHolidays(ctx) {
    // Fixed holidays: shown for information only, always closed.
    return el('section', { class: 'panel' },
      el('h2', {}, t('set.holidaysTitle')),
      el('p', { class: 'field-help' }, t('set.holidaysHelp')),
      el('ul', { class: 'holiday-list' }, ...schedule.HOLIDAY_GROUPS.map((g) => el('li', {},
        el('div', {},
          el('div', { class: 'holiday-name' }, t('holiday.' + g)),
          el('div', { class: 'field-help' }, t('set.hg.' + g))),
        el('span', { class: 'pill' }, t('set.alwaysClosed'))))),
    );
  }

  // Extra special days the teacher may choose to close on.
  function renderExtraHolidays(ctx) {
    const added = ctx.data.settings.extraHolidays || [];
    const today = fmt.todayISO();
    return el('section', { class: 'panel' },
      el('h2', {}, t('set.extraTitle')),
      el('p', { class: 'field-help' }, t('set.extraHelp')),
      el('ul', { class: 'holiday-list' }, ...schedule.EXTRA_HOLIDAYS.map((key) => {
        const isClosed = added.includes(key);
        const next = schedule.nextExtraDate(key, today);
        const name = t('holiday.' + key);
        return el('li', { class: isClosed ? 'is-closed' : '' },
          el('div', {},
            el('div', { class: 'holiday-name' }, name, isClosed && el('span', { class: 'pill pill-inline pill-closed' }, t('set.extraIsClosed'))),
            next && el('div', { class: 'field-help' }, t('set.extraNext'), bdi(fmt.date(next)))),
          el('button', {
            class: isClosed ? 'btn-link' : 'btn btn-secondary btn-small', type: 'button',
            onclick: () => {
              ctx.update((data) => {
                const list = data.settings.extraHolidays || [];
                data.settings.extraHolidays = isClosed ? list.filter((x) => x !== key) : [...list, key];
              });
              ui.toast(t(isClosed ? 'set.extraRemoved' : 'set.extraAdded', { name }));
            },
          }, isClosed ? t('set.extraRemove') : t('set.extraAdd')));
      })),
    );
  }

  // ---------- the phone line's key (line-key.js) ----------
  // The dialog for the new expiry date: from the reminder banner, or from the row below.
  function askLineKey(ctx) {
    const modalRoot = document.getElementById('modal-root');
    const st = { value: '', error: null };
    const close = () => { document.removeEventListener('keydown', onKey); modalRoot.replaceChildren(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const draw = () => {
      const input = el('input', { class: 'input', type: 'date', id: 'f-linekey', value: st.value, 'aria-invalid': st.error ? 'true' : null });
      input.addEventListener('input', () => { st.value = input.value; });
      const form = el('form', { class: 'modal', role: 'dialog', 'aria-modal': 'true', novalidate: true },
        el('h2', {}, t('lineKey.title')),
        el('p', { class: 'field-help' }, t('lineKey.help')),
        el('div', { class: 'field' },
          el('label', { class: 'field-label', for: 'f-linekey' }, t('lineKey.date')), input,
          st.error && el('p', { class: 'field-error' }, st.error)),
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn btn-primary', type: 'submit' }, t('lineKey.save')),
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: close }, t('common.cancel'))));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const problem = lineKey.checkNewDate(st.value, fmt.todayISO());
        if (problem) { st.error = t(problem); return draw(); }
        close();
        ctx.update((data) => { data.settings.lineKeyExpires = st.value; });
        ui.toast(t('lineKey.saved'));
      });
      modalRoot.replaceChildren(el('div', { class: 'modal-backdrop' }, form));
      document.getElementById('f-linekey').focus();
    };
    document.addEventListener('keydown', onKey);
    draw();
  }

  function renderLineKey(ctx) {
    return el('section', { class: 'panel' },
      el('h2', {}, t('set.lineKeyTitle')),
      el('p', { class: 'field-help' }, t('set.lineKeyHelp')),
      el('div', { class: 'line-key-row' },
        el('span', {}, t('set.lineKeyExpires', { date: '' }), bdi(fmt.date(lineKey.expires(ctx.data)))),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => askLineKey(ctx) }, t('set.lineKeyChange'))));
  }

  // ---------- data location ----------
  function renderData(ctx) {
    const dirs = ctx.dirs || {};
    const line = (label, path) => el('div', { class: 'data-line' }, el('div', { class: 'field-label' }, label), el('p', { class: 'path' }, bdi(path || '')));
    return el('section', { class: 'panel' },
      el('h2', {}, t('set.dataTitle')),
      el('p', { class: 'field-help' }, t('set.dataHelp')),
      line(t('set.dataPrimary'), dirs.primary),
      line(t('set.dataMirror'), dirs.mirror),
      line(t('set.dataBackups'), ctx.backupsDir),
      ctx.version && el('p', { class: 'field-help' }, t('set.version', { version: '' }), bdi(ctx.version)));
  }

  // ---------- for maintenance: the app's log (src/main/app-log.js) ----------
  async function saveLog() {
    const res = await window.studio.saveLogAs(t('set.maintFileName', { date: fmt.fileDate(fmt.todayISO()) }));
    if (res.canceled) return;
    ui.toast(res.ok ? t('set.maintSaved') : t('set.maintFailed'));
  }

  // Where the phone line keeps its log (src/log.js in phone-line/), for whoever maintains the system.
  const LINE_LOGS_URL = 'https://studio-line.example.com/logs/';

  function renderMaintenance(ctx) {
    return el('section', { class: 'panel' },
      el('h2', {}, t('set.maintTitle')),
      el('p', { class: 'field-help' }, t('set.maintHelp')),
      ctx.logsDir && el('div', { class: 'data-line' }, el('div', { class: 'field-label' }, t('set.maintFolder')), el('p', { class: 'path' }, bdi(ctx.logsDir))),
      el('div', { class: 'data-line' }, el('div', { class: 'field-label' }, t('set.maintLine')), el('p', { class: 'path' }, bdi(LINE_LOGS_URL)),
        el('p', { class: 'field-help' }, t('set.maintLineHelp'))),
      el('div', {}, el('button', { class: 'btn btn-secondary', type: 'button', onclick: saveLog }, t('set.maintSave'))));
  }

  return {
    onEnter,
    askLineKey,
    render(root, ctx) {
      if (!view.closedDraft) onEnter();
      root.append(el('div', { class: 'settings-grid' },
        el('div', { class: 'stack' }, renderPrices(ctx), renderClosed(ctx), renderLineKey(ctx), renderData(ctx), renderMaintenance(ctx)),
        el('div', { class: 'stack' }, renderExtraHolidays(ctx), renderHolidays(ctx))));
    },
  };
})();
