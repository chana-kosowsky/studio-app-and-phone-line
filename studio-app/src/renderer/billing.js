// Debt calculation. Pure functions, no DOM — also loadable from Node for tests.
//
// Rules:
// - A student has plan periods (student.periods, see roster.js). Each period is charged by its
//   own rules; a change never rewrites a period that already happened.
// - A plan is a package of lessons, not a length of time: 4 lessons
//   (200) or 12 lessons (480), however many weeks the month has. The package is charged on its
//   first day: the plan's start date, then the day of her next lesson after the package's last
//   one. Sunday group from 3/1/2027: 3, 10, 17, 24/1 -> the next package on 31/1.
// - Her lessons are the classes of her groups that took place. A holiday, a closed day, or a
//   class the teacher cancelled without making it up (a cancel with makeup: true counts) is not
//   a lesson, so the next charge simply comes a week later. A moved class took place.
// - Two groups a week are two separate subscriptions, each charged and
//   counted on its own. A group that takes the place of another (a new day or time) carries on.
// - A special class she takes part in counts as one of her lessons (of her first subscription).
// - Without the whole data (old callers), or before she has any group: one lesson a week.
// - Leaving mid-cycle: the started cycle is charged in full. No cycle that starts on or after
//   the period's end date is charged.
// - Trial lesson: a 'trial' period owes the trial price once, on its date. If a subscription
//   period follows it soon enough, the trial price is taken off again on the first subscription
//   charge ("trialOffset"), so the 60 she already paid counts toward her first payment. Soon
//   enough: the plan starts by the end (Saturday) of the week after the
//   trial lesson's week, which leaves her a week to choose her day and time.
// - Automatic discount: every run of 3 packages of 4 costs at most the 12-lesson price (480):
//   200, 200, 80, 200, 200, 80. The count starts again with every period (after a break or a plan
//   change). The 12-lesson plan stays as is (480 up front, committed).
// - Private lessons: a diary appointment of type 'private' has a price
//   and "paid on the spot" (appt.paid). Linked to one of her students (appt.studentId), an unpaid
//   one is a charge of hers on its date (kind 'private'). Not linked (someone from outside, or a
//   student since deleted), an unpaid one is listed on its own on the Debts screen until marked
//   paid. A paid one counts as money received (appt.paidOn).
// - Classes with sign-up (diary types 'special' and 'hypopressive',
//   with participants: { id, studentId } or someone from outside { id, name, paid, paidOn }):
//   * hypopressive: its price (settings.hypoPrices, on the first meeting's date) is a charge of
//     each student taking part; someone from outside is listed as not paid, like a private lesson.
//   * special: no price. It counts as one of her lessons (Chanukah: no regular classes, one
//     special class; who came is charged on time, who did not a week later).
// - Balance = opening balance + charges - payments. Positive = she owes.
(function (root) {
  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function daysInMonth(year, month1) {
    return new Date(year, month1, 0).getDate();
  }

  // addMonths('2026-01-31', 1) -> '2026-02-28'. Always anchored on the original day.
  function addMonths(iso, months) {
    const [y, m, d] = iso.split('-').map(Number);
    const total = (m - 1) + months;
    const year = y + Math.floor(total / 12);
    const month1 = (total % 12 + 12) % 12 + 1;
    const day = Math.min(d, daysInMonth(year, month1));
    return `${year}-${pad(month1)}-${pad(day)}`;
  }

  function findPlan(settings, planId) {
    return (settings.plans || []).find((p) => p.id === planId) || null;
  }

  function sortedPeriods(student) {
    return (student.periods || []).slice().sort((a, b) => a.from.localeCompare(b.from));
  }

  // Lessons in a plan's package, for a package that starts on `date`. A length change applies
  // only to packages that start on or after its date. history: plan.lessonsHistory
  function lessonsAt(plan, date) {
    if (!plan) return 0;
    // A plan still counted in months (settings not upgraded yet): a month is 4 lessons.
    const hist = Array.isArray(plan.lessonsHistory) ? plan.lessonsHistory
      : (plan.monthsHistory || []).map((h) => ({ from: h.from, lessons: (Number(h.months) || 0) * 4 }));
    let n = Number(plan.lessons) || (Number(plan.months) || 0) * 4;
    let best = '';
    for (const h of hist) {
      if (h.from <= date && h.from >= best) {
        best = h.from;
        n = Number(h.lessons) || 0;
      }
    }
    return n;
  }

  // schedule.js: required in Node, a global in the app (loaded by then).
  const lib = (name) => (typeof module !== 'undefined' && module.exports
    ? require('./' + name + '.js') : root[name]);

  function addDays(iso, n) {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const isIso = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const MAX_DAYS = 20000; // a start date typed by mistake (year 1) must not run for ever

  // Does this group's class on this date count as one of her lessons? It does when it took
  // place, was moved (it took place on another day), or was cancelled and will be made up.
  // A holiday, a closed day, or a cancel without a make-up: not a lesson.
  function heldOn(data, classId, iso) {
    const schedule = lib('schedule');
    const cls = (data.classes || []).find((c) => c.id === classId);
    if (!cls || schedule.weekday(iso) !== cls.day) return false;
    const { from, to } = schedule.classRange(cls, data);
    if (iso < from || iso >= to) return false;
    const reason = schedule.skipReason(cls, iso, data);
    if (!reason || reason === 'moved') return true;
    if (reason === 'cancelled') {
      const change = (data.classChanges || []).find((c) => c.classId === cls.id && c.date === iso && c.type === 'cancel');
      return Boolean(change && change.makeup);
    }
    return false;
  }

  // Plan periods back to back (a plan change) make one chain: her packages go on across the
  // change. A trial, a break or leaving ends a chain. [{ from, to, periods }]
  function chainsOf(student, settings) {
    const out = [];
    let prev = null;
    for (const p of sortedPeriods(student)) {
      if (p.planId === 'trial' || !findPlan(settings, p.planId) || !isIso(p.from)) { prev = null; continue; }
      const last = out[out.length - 1];
      if (prev && last && prev.to === p.from) {
        last.periods.push(p);
        last.to = p.to || '';
      } else {
        out.push({ from: p.from, to: p.to || '', periods: [p] });
      }
      prev = p;
    }
    return out;
  }

  // Her subscriptions in a chain: one for each group she is in at the same time
  // (two classes a week are two separate subscriptions). A group that takes the place
  // of another on the day it ends (a new day or time, a group moved) carries on its subscription.
  // The first one starts with the chain, also before she has a group. [{ start, ens }]
  function slotsOf(student, chain) {
    const ens = (student.enrollments || [])
      .map((e) => ({
        classId: e.classId,
        from: e.from < chain.from ? chain.from : e.from,
        to: chain.to && (!e.to || e.to > chain.to) ? chain.to : (e.to || ''),
      }))
      .filter((e) => isIso(e.from) && (!e.to || e.to > e.from) && (!chain.to || e.from < chain.to))
      .sort((a, b) => a.from.localeCompare(b.from) || String(a.classId).localeCompare(String(b.classId)));
    const slots = [{ start: chain.from, ens: [], free: chain.from, all: ens }];
    for (const e of ens) {
      let s = slots.find((x) => x.free && x.free <= e.from);
      if (!s) {
        s = { start: e.from, ens: [], free: '' };
        slots.push(s);
      }
      s.ens.push(e);
      s.free = e.to; // '' = taken for good
    }
    return slots;
  }

  // Her lessons in one subscription, from its start up to `limit`, in order (a date twice for
  // two lessons that day). A special class she takes part in counts as a lesson of her first
  // subscription. Without the whole data, or with no group at all, one a week from the start.
  // The first subscription goes on after its groups end, while she is still on a plan and in no
  // group at all: one a week from then. Another subscription ends with its groups. Before her
  // first group starts, or between groups, nothing is counted. allEns: every group of the chain.
  function* lessonDates(student, data, slot, first, limit, chainTo, allEns) {
    const weekly = (from, stop) => function* () {
      for (let d = from, i = 0; d <= limit && (!stop || d < stop) && i < MAX_DAYS; d = addDays(d, 7), i++) yield d;
    };
    if (!data || !slot.ens.length) {
      yield* weekly(slot.start, chainTo)();
      return;
    }
    const specials = first ? (data.diary || []).filter((a) => a.type === 'special' && isIso(a.date)
      && a.date >= slot.start && (!chainTo || a.date < chainTo) && participants(a).some((p) => p.studentId === student.id)).map((a) => a.date) : [];
    const ends = slot.ens.map((e) => e.to);
    const lastEnd = ends.includes('') ? '' : ends.sort().pop();
    const stop = first ? chainTo : [lastEnd, ...specials.map((x) => addDays(x, 1))].sort().pop();
    let after = lastEnd; // first subscription: one a week from the end of her last group
    for (let d = slot.start, i = 0; d <= limit && (!stop || d < stop) && i < MAX_DAYS; d = addDays(d, 1), i++) {
      for (const e of slot.ens) if (e.from <= d && (!e.to || d < e.to) && heldOn(data, e.classId, d)) yield d;
      for (const x of specials) if (x === d) yield d;
      if (first && after && d === after) {
        if (!allEns.some((e) => e.from <= d && (!e.to || d < e.to))) yield d;
        after = addDays(after, 7);
      }
    }
  }

  const slots0 = (student, chain) => slotsOf(student, chain)[0].all;

  // The first day of every package of one subscription, up to `limit`: [{ date, period }].
  // A package is N lessons (N from her plan on its first day). The next one starts on her next
  // lesson after them, so a lesson that did not take place is simply not counted.
  function slotCycles(student, settings, data, chain, slot, first, limit) {
    const out = [];
    const periodOn = (d) => chain.periods.find((p) => p.from <= d && (!p.to || d < p.to));
    let p = periodOn(slot.start);
    if (!p || slot.start > limit) return out;
    out.push({ date: slot.start, period: p });
    let size = lessonsAt(findPlan(settings, p.planId), slot.start);
    let count = 0;
    for (const d of lessonDates(student, data, slot, first, limit, chain.to, slots0(student, chain))) {
      if (!(size > 0)) break;
      if (count >= size) {
        if (chain.to && d >= chain.to) break;
        p = periodOn(d);
        if (!p) break;
        out.push({ date: d, period: p });
        size = lessonsAt(findPlan(settings, p.planId), d);
        count = 0;
      }
      count++;
    }
    return out;
  }

  // The first day of her next package after `date` ("from the next renewal"). '' when no plan
  // covers that date.
  function nextRenewal(student, settings, date, data) {
    const chain = chainsOf(student, settings).find((c) => c.from <= date && (!c.to || date < c.to));
    if (!chain) return '';
    const last = chain.periods.length - 1;
    const open = { ...chain, to: '', periods: chain.periods.map((p, i) => (i === last ? { ...p, to: '' } : p)) };
    // The soonest, when she has two subscriptions (two groups).
    let best = '';
    slotsOf(student, open).forEach((slot, i) => {
      for (const c of slotCycles(student, settings, data, open, slot, i === 0, addDays(date, 800))) {
        if (c.date > date) {
          if (!best || c.date < best) best = c.date;
          break;
        }
      }
    });
    return best;
  }

  // Her next charge after `date`: { date, amount } or null (no plan then, or she leaves first).
  // Shown on her card.
  function nextCharge(student, data, date) {
    const far = addDays(date, 800);
    const c = chargeSchedule(student, data.settings, far, data).filter((x) => x.date > date && x.kind !== 'trial' && x.kind !== 'private' && x.kind !== 'hypopressive');
    if (!c.length) return null;
    const when = c[0].date;
    return { date: when, amount: c.filter((x) => x.date === when).reduce((n, x) => n + x.amount, 0) };
  }

  // Price on a given date. A price change applies only from its date onward, so months that
  // already passed keep their old price. history: [{ from: 'YYYY-MM-DD', price }]
  function priceAt(history, fallback, date) {
    let price = Number(fallback) || 0;
    let best = '';
    for (const h of history || []) {
      if (h.from <= date && h.from >= best) {
        best = h.from;
        price = Number(h.price) || 0;
      }
    }
    return price;
  }
  const planPriceAt = (plan, date) => priceAt(plan.prices, plan.price, date);
  const trialPriceAt = (settings, date) => priceAt(settings.trialPrices, settings.trialPrice, date);

  // The plan whose price caps a run of smaller packages (12 lessons for packages of 4), if any,
  // on a date: the smallest bigger plan made of whole packages of this one.
  function bundleFor(plan, settings, date = '9999-12-31') {
    const n = lessonsAt(plan, date);
    if (!(n > 0)) return null;
    const bundles = (settings.plans || []).filter((p) => p !== plan && lessonsAt(p, date) > n && lessonsAt(p, date) % n === 0)
      .sort((a, b) => lessonsAt(a, date) - lessonsAt(b, date));
    return bundles[0] || null;
  }

  // Charges of one chain of plan periods: [{ date, amount, kind, planId, cap?, lessons? }]
  // Each subscription on its own. Packages of 4 run in groups of 3 (one 12-lesson plan); each
  // group costs at most the 12-lesson price on the day it started. A new plan starts a new run.
  function chainCharges(student, settings, asOf, data, chain) {
    const out = [];
    slotsOf(student, chain).forEach((slot, i) => {
      let pos = 0;
      let size = 0;
      let spent = 0;
      let cap = 0;
      let runPeriod = null;
      for (const { date, period } of slotCycles(student, settings, data, chain, slot, i === 0, asOf)) {
        const plan = findPlan(settings, period.planId);
        const price = planPriceAt(plan, date);
        const bundle = bundleFor(plan, settings, date);
        if (period !== runPeriod) {
          pos = 0;
          runPeriod = period;
        }
        if (!bundle) {
          pos = 0;
          out.push({ date, amount: price, kind: 'period', planId: plan.id });
          continue;
        }
        if (pos === 0) {
          size = lessonsAt(bundle, date) / lessonsAt(plan, date);
          spent = 0;
          cap = planPriceAt(bundle, date); // the 12-lesson price on the day the run started
        }
        const amount = cap > 0 ? Math.max(0, Math.min(price, cap - spent)) : price;
        spent += amount;
        pos = (pos + 1) % size;
        const c = { date, amount, kind: amount < price ? 'topup' : 'period', planId: plan.id };
        if (c.kind === 'topup') {
          c.cap = cap;
          c.lessons = lessonsAt(bundle, date);
        }
        out.push(c);
      }
    });
    return out;
  }

  // ---------- private lessons and classes with sign-up ----------
  const isPrivate = (a) => Boolean(a) && a.type === 'private' && typeof a.price === 'number' && a.price > 0;
  const isEvent = (a) => Boolean(a) && (a.type === 'special' || a.type === 'hypopressive');
  const studentById = (data, id) => (id && (data.students || []).find((s) => s.id === id)) || null;
  const linkedTo = (data, a) => studentById(data, a.studentId);
  const hypoPriceAt = (settings, date) => priceAt(settings.hypoPrices, settings.hypoPrice, date);
  const participants = (a) => (Array.isArray(a.participants) ? a.participants : []);

  // Unpaid private lessons of one student up to asOf, as her charges.
  function privateCharges(student, data, asOf) {
    return (data.diary || [])
      .filter((a) => isPrivate(a) && !a.paid && a.studentId === student.id && a.date <= asOf)
      .map((a) => ({ date: a.date, amount: a.price, kind: 'private', apptId: a.id }));
  }

  // Her hypopressive classes up to asOf (from the first meeting), as charges.
  function hypoCharges(student, data, asOf) {
    return (data.diary || [])
      .filter((a) => a.type === 'hypopressive' && a.date <= asOf && participants(a).some((p) => p.studentId === student.id))
      .map((a) => ({ date: a.date, amount: hypoPriceAt(data.settings, a.date), kind: 'hypopressive', apptId: a.id }))
      .filter((c) => c.amount > 0);
  }

  // What someone from outside owes, up to asOf, oldest first: a private lesson with no student
  // linked (or a student since deleted), or someone from outside in a hypopressive class.
  // [{ key, appt, participant (or null), name, amount, date, time }]
  function unpaidLessons(data, asOf) {
    const out = [];
    for (const a of data.diary || []) {
      if (!(a.date <= asOf)) continue;
      if (isPrivate(a) && !a.paid && !linkedTo(data, a)) {
        out.push({ key: a.id, appt: a, participant: null, name: a.name, amount: a.price, date: a.date, time: a.time });
      }
      if (a.type === 'hypopressive') {
        const price = hypoPriceAt(data.settings, a.date);
        for (const p of participants(a)) {
          if (p.studentId && studentById(data, p.studentId)) continue;
          if (p.paid || !(price > 0)) continue;
          out.push({ key: a.id + ':' + p.id, appt: a, participant: p, name: p.name || '', amount: price, date: a.date, time: a.time });
        }
      }
    }
    return out.sort((x, y) => x.date.localeCompare(y.date) || x.time.localeCompare(y.time));
  }

  // Money from private lessons and hypopressive (someone from outside) marked paid in a month.
  function lessonsPaidIn(data, ym) {
    let sum = 0;
    for (const a of data.diary || []) {
      if (isPrivate(a) && a.paid && (a.paidOn || a.date).startsWith(ym)) sum += a.price;
      if (a.type === 'hypopressive') {
        for (const p of participants(a)) {
          if (!p.studentId && p.paid && (p.paidOn || a.date).startsWith(ym)) sum += hypoPriceAt(data.settings, a.date);
        }
      }
    }
    return sum;
  }

  // What every private lesson and every hypopressive place in a month is worth, paid or not.
  function lessonsIn(data, ym) {
    let sum = 0;
    for (const a of data.diary || []) {
      if (!a.date || !a.date.startsWith(ym)) continue;
      if (isPrivate(a)) sum += a.price;
      if (a.type === 'hypopressive') sum += hypoPriceAt(data.settings, a.date) * participants(a).length;
    }
    return sum;
  }

  // Every charge up to asOf, oldest first: [{ date, amount, kind, planId, cap? }]
  // kind: 'trial' | 'trialOffset' (negative) | 'period' | 'topup' (a month made cheaper by the cap)
  //   | 'private' (an unpaid private lesson linked to her) | 'hypopressive' (she takes part); only with `data`
  // data (optional): the whole data, so missed weeks postpone the charges (see the rules above).
  function chargeSchedule(student, settings, asOf, data) {
    const periods = sortedPeriods(student);
    const out = [];
    periods.forEach((p, i) => {
      if (p.from > asOf) return;
      if (p.planId === 'trial') {
        const amount = trialPriceAt(settings, p.from);
        out.push({ date: p.from, amount, kind: 'trial', planId: 'trial' });
        const next = periods[i + 1];
        if (next && next.planId !== 'trial' && next.from <= asOf && findPlan(settings, next.planId)
          && isIso(p.from) && next.from <= trialOffsetUntil(p.from)) {
          out.push({ date: next.from, amount: -amount, kind: 'trialOffset', planId: 'trial' });
        }
        return;
      }
    });
    for (const chain of chainsOf(student, settings)) if (chain.from <= asOf) out.push(...chainCharges(student, settings, asOf, data, chain));
    if (data) out.push(...privateCharges(student, data, asOf), ...hypoCharges(student, data, asOf));
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'trialOffset') - (b.kind === 'trialOffset'));
  }

  // The last plan start date that still gets the trial lesson deducted: Saturday of the week
  // after the trial lesson's week. Trial on Sunday 1/3 or Thursday 5/3 -> Saturday 14/3.
  function trialOffsetUntil(trialDate) {
    const sunday = addDays(trialDate, -new Date(trialDate + 'T00:00:00Z').getUTCDay());
    return addDays(sunday, 13);
  }

  function totalCharges(student, settings, asOf, data) {
    return chargeSchedule(student, settings, asOf, data).reduce((sum, c) => sum + c.amount, 0);
  }

  function totalPaid(studentId, payments) {
    let sum = 0;
    for (const p of payments || []) if (p.studentId === studentId) sum += Number(p.amount) || 0;
    return sum;
  }

  // Total paid per student id, in one pass over all payments: Map(studentId -> sum).
  // For screens that show many students at once (the list, debts).
  function paidByStudent(payments) {
    const map = new Map();
    for (const p of payments || []) map.set(p.studentId, (map.get(p.studentId) || 0) + (Number(p.amount) || 0));
    return map;
  }

  // { opening, charges, paid, balance }  balance > 0 means she owes.
  // paidMap (optional): from paidByStudent(), so a list does not go over every payment per student.
  function studentBalance(student, data, asOf, paidMap) {
    const opening = Number(student.openingBalance) || 0;
    const charges = totalCharges(student, data.settings, asOf, data);
    const paid = paidMap ? (paidMap.get(student.id) || 0) : totalPaid(student.id, data.payments);
    return { opening, charges, paid, balance: opening + charges - paid };
  }

  const api = { addMonths, lessonsAt, nextRenewal, nextCharge, trialOffsetUntil, chainsOf, slotsOf, chargeSchedule, totalCharges, totalPaid, paidByStudent, studentBalance, unpaidLessons, lessonsPaidIn, lessonsIn, hypoPriceAt, isEvent, findPlan, bundleFor, priceAt, planPriceAt, trialPriceAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.billing = api;
})(typeof window !== 'undefined' ? window : globalThis);
