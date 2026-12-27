// Dialog to add or edit something in the diary. Used by the Diary, Today and Debts screens.
//   private      a private lesson: name, price, "paid on the spot", optionally one of her students
//                (then an unpaid one goes into that student's debt; see billing.js).
//   special      a special class with sign-up: places, registration open/closed, participants.
//   hypopressive the same, with two meetings (an hour, then half an hour) and a price per
//                participant (settings); someone from outside is listed as not paid until paid.
// Classes with sign-up. Students sign up by phone too; the teacher
// hears who did and adds them here, so the charge goes in.
window.apptDialog = (() => {
  const { el, bdi } = ui;
  const TYPES = ['private', 'special', 'hypopressive'];
  const PLACES = { special: 7, hypopressive: 3 };
  const isEvent = (type) => type === 'special' || type === 'hypopressive';

  // The price of the private lesson saved most recently, to start a new one with.
  function lastPrice(data) {
    const list = (data.diary || []).filter((a) => a.type === 'private' && typeof a.price === 'number');
    list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    return list.length ? String(list[list.length - 1].price) : '';
  }

  // open(ctx, { appt }) to edit, open(ctx, { date }) to add
  function open(ctx, { appt = null, date = fmt.todayISO() } = {}) {
    const modalRoot = document.getElementById('modal-root');
    const data = ctx.data;
    if (!appt && schedule.weekday(date) === 6) date = schedule.addDays(date, 1); // "Today" on a Shabbat
    const d = appt
      ? {
        ...appt,
        price: typeof appt.price === 'number' ? String(appt.price) : '',
        paid: Boolean(appt.paid),
        studentId: appt.studentId || null,
        capacity: String(appt.capacity || PLACES[appt.type] || ''),
        open: appt.open !== false,
        participants: (appt.participants || []).map((p) => ({ ...p })),
        date2: appt.date2 || '', time2: appt.time2 || '',
      }
      : {
        type: 'private', name: '', date, time: '', notes: '', price: lastPrice(data), paid: false, studentId: null,
        capacity: '', open: true, participants: [], date2: '', time2: '',
      };
    let errors = {};
    let clash = null; // items overlapping the chosen dates and times, once warned
    let query = '';   // the "add a participant" search
    const close = () => { document.removeEventListener('keydown', onKey); modalRoot.replaceChildren(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const linked = () => (d.studentId && data.students.find((s) => s.id === d.studentId)) || null;
    const studentOf = (p) => (p.studentId && data.students.find((s) => s.id === p.studentId)) || null;
    const today = fmt.todayISO();

    const input = (key, attrs = {}) => {
      const n = el('input', { class: 'input', id: 'a-' + key, value: d[key] || '', autocomplete: 'off', 'aria-invalid': errors[key] ? 'true' : null, ...attrs });
      n.addEventListener('input', () => {
        d[key] = n.value;
        if (['date', 'time', 'date2', 'time2'].includes(key)) clash = null; // ask again for the new slot
      });
      return n;
    };

    const clashText = (items) => items.map((it) => (it.kind === 'class'
      ? `${t('diary.legendGroup')} ${it.time}`
      : `${apptName(data, it.appt)} ${it.time}`)).join(', ');
    const field = (key, label, control, help) => el('div', { class: 'field' },
      el('label', { class: 'field-label', for: 'a-' + key }, label), control,
      help && el('p', { class: 'field-help' }, help),
      errors[key] && el('p', { class: 'field-error' }, errors[key]));

    const segmented = (options, current, onPick) => el('div', { class: 'segmented', role: 'radiogroup' },
      ...options.map(([value, label]) => el('button', {
        class: 'segment' + (current === value ? ' is-active' : ''), type: 'button', role: 'radio',
        'aria-checked': current === value ? 'true' : 'false', onclick: () => onPick(value),
      }, label)));

    // ---------- private lesson ----------
    // Name: typed freely; matching students are offered, to link her.
    function nameField() {
      const s = linked();
      if (s) {
        return el('div', { class: 'field' },
          el('div', { class: 'field-label' }, t('appt.name')),
          el('div', { class: 'picked' },
            el('div', {},
              el('div', { class: 'picked-name' }, s.name),
              el('div', { class: 'picked-meta' }, t('appt.linkedMeta'))),
            el('button', {
              class: 'btn btn-secondary btn-small', type: 'button',
              onclick: () => { d.studentId = null; d.name = ''; draw(); },
            }, t('pay.change'))));
      }
      const n = input('name');
      const results = el('div', { class: 'suggestions' });
      const fill = () => {
        results.replaceChildren();
        const q = (d.name || '').trim().toLowerCase();
        if (q.length < 2) return;
        const matches = data.students
          .filter((x) => fmt.matchesSearch(x, q) && !roster.hasLeft(x, today))
          .sort((a, b) => a.name.localeCompare(b.name, 'he'))
          .slice(0, 4);
        if (!matches.length) return;
        results.append(el('p', { class: 'field-help' }, t('appt.isStudent')));
        for (const x of matches) {
          results.append(el('button', {
            class: 'suggestion', type: 'button',
            onclick: () => { d.studentId = x.id; d.name = x.name; draw(); },
          }, el('span', {}, x.name)));
        }
      };
      n.addEventListener('input', fill);
      fill();
      return el('div', { class: 'field' },
        el('label', { class: 'field-label', for: 'a-name' }, t('appt.name')),
        n, results,
        errors.name && el('p', { class: 'field-error' }, errors.name));
    }

    function paidHelp() {
      if (d.paid) return t('appt.paidHelp');
      const s = linked();
      return s ? t('appt.unpaidLinkedHelp', { name: s.name }) : t('appt.unpaidHelp');
    }

    function privateFields() {
      return [
        nameField(),
        el('div', { class: 'field-row' },
          field('date', t('appt.date'), input('date', { type: 'date' })),
          field('time', t('appt.time'), input('time', { type: 'time', dir: 'ltr' }))),
        el('div', { class: 'field-row' },
          field('price', t('appt.price'), input('price', { inputmode: 'numeric', dir: 'ltr' })),
          el('div')),
        el('div', { class: 'field' },
          el('div', { class: 'field-label' }, t('appt.payment')),
          segmented([[false, t('appt.unpaid')], [true, t('appt.paid')]], d.paid, (v) => { d.paid = v; draw(); }),
          el('p', { class: 'field-help' }, paidHelp())),
      ];
    }

    // ---------- class with sign-up ----------
    function participantRow(p, i) {
      const s = studentOf(p);
      const outside = !p.studentId;
      return el('li', { class: 'participant' },
        el('span', { class: 'participant-name' }, s ? s.name : p.name || t('appt.unknownStudent'),
          outside && el('span', { class: 'muted small' }, ' · ' + t('appt.outside'))),
        outside && d.type === 'hypopressive' && el('button', {
          class: 'btn-link', type: 'button',
          onclick: () => { p.paid = !p.paid; p.paidOn = p.paid ? today : null; draw(); },
        }, p.paid ? t('appt.paidShort') + ' ✓' : t('appt.markPaidLong')),
        el('button', { class: 'btn-link-danger', type: 'button', onclick: () => { d.participants.splice(i, 1); draw(); } }, t('appt.removeParticipant')));
    }

    function addParticipant() {
      const n = el('input', {
        class: 'input', type: 'search', id: 'a-who', value: query, autocomplete: 'off', placeholder: t('pay.studentSearch'),
      });
      const results = el('div', { class: 'suggestions' });
      const taken = new Set(d.participants.map((p) => p.studentId).filter(Boolean));
      const add = (p) => { d.participants.push({ id: model.newId('m'), ...p }); query = ''; draw(); setTimeout(() => { const x = document.getElementById('a-who'); if (x) x.focus(); }, 0); };
      const fill = () => {
        results.replaceChildren();
        const q = query.trim().toLowerCase();
        if (!q) return;
        const matches = data.students
          .filter((x) => !taken.has(x.id) && !roster.hasLeft(x, today) && fmt.matchesSearch(x, q))
          .sort((a, b) => a.name.localeCompare(b.name, 'he'))
          .slice(0, 5);
        for (const x of matches) {
          results.append(el('button', { class: 'suggestion', type: 'button', onclick: () => add({ studentId: x.id }) }, el('span', {}, x.name)));
        }
        // Hypopressive is open to women from outside too: added by name only.
        if (d.type === 'hypopressive' && q.length >= 2) {
          results.append(el('button', { class: 'suggestion', type: 'button', onclick: () => add({ name: query.trim(), paid: false, paidOn: null }) },
            el('span', {}, t('appt.addOutside', { name: query.trim() }))));
        }
        if (!results.childNodes.length) results.append(el('p', { class: 'field-help' }, t('pay.noMatch')));
      };
      n.addEventListener('input', () => { query = n.value; fill(); });
      n.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const first = results.querySelector('.suggestion');
        if (first) first.click();
      });
      fill();
      return el('div', { class: 'field' },
        el('label', { class: 'field-label', for: 'a-who' }, t('appt.addParticipant')),
        n, results);
    }

    function eventFields() {
      const hypo = d.type === 'hypopressive';
      const cap = Number(d.capacity) || 0;
      const price = billing.hypoPriceAt(data.settings, d.date || today);
      return [
        hypo && el('div', { class: 'field-label' }, t('appt.meeting1')),
        el('div', { class: 'field-row' },
          field('date', t('appt.date'), input('date', { type: 'date' })),
          field('time', t('appt.time'), input('time', { type: 'time', dir: 'ltr' }))),
        hypo && el('div', { class: 'field-label' }, t('appt.meeting2'), el('span', { class: 'optional' }, ' ' + t('appt.meeting2Help'))),
        hypo && el('div', { class: 'field-row' },
          field('date2', t('appt.date'), input('date2', { type: 'date' })),
          field('time2', t('appt.time'), input('time2', { type: 'time', dir: 'ltr' }))),
        el('div', { class: 'field-row' },
          field('capacity', t('appt.capacity'), input('capacity', { inputmode: 'numeric', dir: 'ltr' })),
          el('div')),
        hypo && el('p', { class: 'field-help' }, t('appt.hypoPrice', { price: fmt.money(price) })),
        el('div', { class: 'field' },
          el('div', { class: 'field-label' }, t('appt.registration')),
          segmented([[true, t('appt.regOpen')], [false, t('appt.regClosed')]], d.open, (v) => { d.open = v; draw(); }),
          el('p', { class: 'field-help' }, d.open ? t('appt.regOpenHelp') : t('appt.regClosedHelp'))),
        el('div', { class: 'field' },
          el('div', { class: 'field-label' }, t('appt.participants', { n: d.participants.length, cap: cap || '?' })),
          d.participants.length
            ? el('ul', { class: 'participants' }, ...d.participants.map(participantRow))
            : el('p', { class: 'field-help' }, t('appt.noParticipants')),
          cap > 0 && d.participants.length > cap && el('p', { class: 'text-warning' }, t('appt.overCapacity'))),
        addParticipant(),
      ];
    }

    // ---------- save ----------
    const save = async () => {
      errors = {};
      const event = isEvent(d.type);
      const s = d.type === 'private' ? linked() : null;
      if (d.type === 'private' && !s && !d.name.trim()) errors.name = t('appt.err.name');
      const checkDate = (key) => {
        if (!d[key]) errors[key] = t('appt.err.date');
        else if (!schedule.isDate(d[key])) errors[key] = t('common.err.badDate');
        // The diary shows Sunday to Friday only: an appointment on Shabbat would never be seen.
        else if (schedule.weekday(d[key]) === 6) errors[key] = t('appt.err.shabbat');
      };
      checkDate('date');
      if (!fmt.isTime(d.time)) errors.time = t('appt.err.time');
      if (d.type === 'hypopressive' && (d.date2 || d.time2)) {
        checkDate('date2');
        if (!fmt.isTime(d.time2)) errors.time2 = t('appt.err.time');
        if (!errors.date && !errors.date2 && d.date2 <= d.date) errors.date2 = t('appt.err.secondAfter');
      }
      const price = Number(String(d.price).trim());
      if (d.type === 'private' && (String(d.price).trim() === '' || !Number.isFinite(price) || price < 0)) errors.price = t('appt.err.price');
      const capacity = Number(String(d.capacity).trim());
      if (event && !(Number.isInteger(capacity) && capacity >= 1)) errors.capacity = t('appt.err.capacity');
      if (Object.keys(errors).length) return draw();
      // Overlap with a class or another appointment: warn once, the second click saves anyway.
      if (!clash) {
        const found = schedule.overlaps(data, d.date, d.time, d.id, d.type, d.type === 'hypopressive' ? 1 : undefined);
        if (d.type === 'hypopressive' && d.date2) found.push(...schedule.overlaps(data, d.date2, d.time2, d.id, d.type, 2));
        if (found.length) { clash = found; return draw(); }
      }
      close();
      const record = { id: d.id || model.newId('a'), type: d.type, date: d.date, time: d.time, notes: (d.notes || '').trim() };
      if (d.type === 'private') {
        record.name = s ? s.name : d.name.trim();
        record.price = price;
        record.paid = d.paid;
        record.studentId = s ? s.id : null;
        // Paid on the spot: on the day of the lesson (or today, for a lesson paid in advance).
        record.paidOn = d.paid ? (appt && appt.paid && appt.paidOn ? appt.paidOn : (d.date <= today ? d.date : today)) : null;
      } else {
        record.capacity = capacity;
        record.open = d.open;
        // When sign-up was last opened or closed here: the line compares it with a close or open
        // done by phone, and the later one counts.
        const was = appt ? appt.open !== false : null;
        record.openChangedAt = appt && was === d.open ? appt.openChangedAt || '' : new Date().toISOString();
        record.participants = d.participants;
        if (d.type === 'hypopressive') { record.date2 = d.date2 || ''; record.time2 = d.date2 ? d.time2 : ''; }
      }
      ctx.update((all) => {
        all.diary = all.diary || [];
        const i = all.diary.findIndex((x) => x.id === record.id);
        if (i >= 0) all.diary[i] = { createdAt: all.diary[i].createdAt, ...record };
        else all.diary.push({ ...record, createdAt: new Date().toISOString() });
      });
      ui.toast(t('appt.saved'));
      // A new class with sign-up: how the students hear of it.
      if (event && !appt) await ui.choose({ message: t('appt.eventLineNote'), options: [{ value: true, label: t('appt.understood'), kind: 'primary' }] });
    };

    const remove = async () => {
      close();
      const event = isEvent(appt.type);
      const ok = await ui.confirm({
        message: event
          ? t('appt.deleteEventConfirm', { type: t('appt.type.' + appt.type), date: fmt.date(appt.date), time: appt.time, n: (appt.participants || []).length })
          : t('appt.deleteConfirm', { type: t('appt.type.' + appt.type), name: apptName(data, appt), date: fmt.date(appt.date), time: appt.time }),
        confirmLabel: t('appt.delete'),
        danger: true,
      });
      if (!ok) return;
      ctx.update((all) => { all.diary = all.diary.filter((x) => x.id !== appt.id); });
      ui.toast(t('appt.deleted'));
    };

    const draw = () => {
      const focused = document.activeElement && document.activeElement.id;
      const notes = el('textarea', { class: 'input textarea', id: 'a-notes', rows: '2' }, d.notes || '');
      notes.addEventListener('input', () => { d.notes = notes.value; });
      const event = isEvent(d.type);
      const form = el('form', { class: 'modal modal-scroll', role: 'dialog', 'aria-modal': 'true', novalidate: true },
        el('h2', {}, appt ? t(event ? 'appt.editEventTitle' : 'appt.editTitle') : t('appt.newTitle')),
        // The kind is chosen when adding; an existing one keeps its kind.
        appt
          ? el('p', { class: 'field-help' }, t('appt.type.' + d.type))
          : el('div', { class: 'field' },
            el('div', { class: 'field-label' }, t('appt.type')),
            segmented(TYPES.map((ty) => [ty, t('appt.type.' + ty)]), d.type, (ty) => {
              d.type = ty;
              if (isEvent(ty)) d.capacity = String(PLACES[ty]);
              d.participants = [];
              clash = null;
              draw();
            })),
        ...(event ? eventFields() : privateFields()),
        el('div', { class: 'field' },
          el('label', { class: 'field-label', for: 'a-notes' }, t('appt.notes'), el('span', { class: 'optional' }, ' ' + t('student.optional'))),
          notes),
        clash && el('p', { class: 'text-warning' }, t('appt.clash', { what: clashText(clash) })),
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn btn-primary', type: 'submit' }, clash ? t('appt.saveAnyway') : t('appt.save')),
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: close }, t('common.cancel')),
          appt && el('button', { class: 'btn-link-danger push-end', type: 'button', onclick: remove }, t('appt.delete'))),
      );
      // Enter in the search adds a participant; anywhere else it saves.
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      modalRoot.replaceChildren(el('div', { class: 'modal-backdrop' }, form));
      const again = focused && form.querySelector('#' + focused);
      const first = form.querySelector('[aria-invalid="true"]') || again || form.querySelector('#a-name') || form.querySelector('#a-date');
      if (first) first.focus();
    };

    document.addEventListener('keydown', onKey);
    draw();
  }

  // The name to show: a class with sign-up by its kind; a private lesson by a linked student's
  // current name, else the name typed in.
  function apptName(data, a) {
    if (isEvent(a.type)) return t('appt.type.' + a.type);
    const s = a.studentId && data.students.find((x) => x.id === a.studentId);
    return s ? s.name : a.name;
  }

  // "150 ₪ · not paid" for a private lesson with a price; "3 of 7 · registration open" for a class
  // with sign-up; else null.
  function priceLine(a) {
    if (isEvent(a.type)) {
      return el('span', {}, t('appt.taken', { n: (a.participants || []).length, cap: a.capacity || '?' }), ' · ',
        a.open !== false ? t('appt.regOpen') : t('appt.regClosed'));
    }
    if (a.type !== 'private' || typeof a.price !== 'number') return null;
    return el('span', {}, bdi(fmt.money(a.price)), ' · ', a.paid ? t('appt.paidShort') : t('appt.unpaidShort'));
  }

  // The names in a class with sign-up, for the Today screen.
  function participantNames(data, a) {
    return (a.participants || []).map((p) => {
      const s = p.studentId && data.students.find((x) => x.id === p.studentId);
      return { id: s ? s.id : null, name: s ? s.name : p.name || t('appt.unknownStudent') };
    });
  }

  // Mark as paid today something from billing.unpaidLessons (by its key: the appointment's id,
  // or "<id>:<participant id>" for someone from outside in a hypopressive class).
  function markPaid(ctx, key) {
    const today = fmt.todayISO();
    const [id, pid] = String(key).split(':');
    ctx.update((all) => {
      const a = (all.diary || []).find((x) => x.id === id);
      if (!a) return;
      const target = pid ? (a.participants || []).find((p) => p.id === pid) : a;
      if (target) { target.paid = true; target.paidOn = today; }
    });
    ui.toast(t('appt.markedPaid'));
  }

  return { open, apptName, priceLine, participantNames, markPaid };
})();
