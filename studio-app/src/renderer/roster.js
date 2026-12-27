// Who is on which plan and in which group, on a given date. Pure functions, no DOM.
//
// A student has two dated lists (data version 3):
//   periods:     [{ planId, from, to }]   plan history; to = '' while it continues.
//                'trial' is a period too. A gap between periods = she left and came back.
//   enrollments: [{ classId, from, to }]  her regular groups; to = '' while she stays.
// `to` is exclusive: on the `to` date she is no longer on that plan / in that group.
// Every screen asks these questions here, so they all give the same answer.
(function (root) {
  const byFrom = (a, b) => a.from.localeCompare(b.from);
  const covers = (x, date) => x.from <= date && (!x.to || date < x.to);

  function periods(s) {
    return (s.periods || []).slice().sort(byFrom);
  }

  function firstPeriod(s) {
    return periods(s)[0] || null;
  }

  function lastPeriod(s) {
    const list = periods(s);
    return list[list.length - 1] || null;
  }

  // The period that applies on a date, or null (before she started, during a break, after leaving).
  function periodOn(s, date) {
    return periods(s).find((p) => covers(p, date)) || null;
  }

  // The first date she was ever on a plan.
  function startDate(s) {
    const p = firstPeriod(s);
    return p ? p.from : '';
  }

  // The date she left (or will leave), or '' if her last period continues.
  function leaveDate(s) {
    const p = lastPeriod(s);
    return p && p.to ? p.to : '';
  }

  function hasLeft(s, date) {
    const left = leaveDate(s);
    return Boolean(left) && left <= date;
  }

  // The plan to show for her now: today's, or the next one if she has not started yet,
  // or the last one if she left.
  function planIdNow(s, date) {
    const now = periodOn(s, date);
    if (now) return now.planId;
    const next = periods(s).find((p) => p.from > date);
    if (next) return next.planId;
    const last = lastPeriod(s);
    return last ? last.planId : '';
  }

  // A period that starts after `date` (a plan change already scheduled), or null.
  function upcomingPeriod(s, date) {
    return periods(s).find((p) => p.from > date) || null;
  }

  // ---------- groups ----------
  function enrollments(s) {
    return (s.enrollments || []).slice().sort(byFrom);
  }

  // Groups she attends on a date (only while she is on a plan that day).
  function classIdsOn(s, date) {
    if (!periodOn(s, date)) return [];
    return enrollments(s).filter((e) => covers(e, date)).map((e) => e.classId);
  }

  // Groups she holds a seat in from `date` on: attending now, or starting later.
  function classIdsFrom(s, date) {
    return [...new Set(enrollments(s).filter((e) => !e.to || e.to > date).map((e) => e.classId))];
  }

  // The students in a group on a date, by name.
  function regularsOn(data, classId, date) {
    return data.students
      .filter((s) => classIdsOn(s, date).includes(classId))
      .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  }

  // Students holding a seat in a group from `date` on: in it now, or joining later.
  // This is what "how many places are taken" means everywhere (X/7).
  function seatHolders(data, classId, date, exceptStudentId) {
    return data.students
      .filter((s) => s.id !== exceptStudentId && !hasLeft(s, date) && classIdsFrom(s, date).includes(classId))
      .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  }

  function seatsTaken(data, classId, date, exceptStudentId) {
    return seatHolders(data, classId, date, exceptStudentId).length;
  }

  // When a seat holder joins the group (for "joins on DD/MM" labels), or '' if she is in it on `date`.
  function joinsOn(s, classId, date) {
    if (classIdsOn(s, date).includes(classId)) return '';
    const e = enrollments(s).find((x) => x.classId === classId && x.from > date);
    if (e) return e.from;
    const p = periods(s).find((x) => x.from > date);
    return p ? p.from : '';
  }

  // ---------- changes (each returns nothing; mutates the student) ----------

  // Change her regular groups to `classIds`, starting on `from`.
  // Enrollments that would only start on or after `from` and are dropped are removed entirely.
  // When she is leaving (or has left), nothing changes from the leaving date on: a group added
  // before then ends on that date too, and "undo leaving" reopens it like the others.
  function setClasses(s, classIds, from) {
    const left = leaveDate(s);
    if (left && from >= left) return; // she is not in any group then
    const keep = new Set(classIds);
    const list = [];
    for (const e of s.enrollments || []) {
      const open = !e.to || e.to > from;
      if (!open || keep.has(e.classId)) { list.push(e); continue; }
      if (e.from >= from) continue; // never started: forget it
      list.push({ ...e, to: from });
    }
    const added = [];
    for (const id of keep) {
      if (!list.some((e) => e.classId === id && (!e.to || e.to > from))) {
        list.push({ classId: id, from, to: left || '' });
        added.push(id);
      }
    }
    s.enrollments = list.sort(byFrom);
    const rec = leaveRecord(s);
    if (rec) {
      rec.cut = rec.cut.filter((c) => keep.has(c.classId)).concat(added.map((id) => ({ classId: id, from, to: '' })));
      rec.dropped = rec.dropped.filter((c) => keep.has(c.classId));
    }
  }

  // A place in a group that ends (closed, or moved to another day/time) ends with it; when the
  // group moved (class.nextId), the place continues in the new group from that date.
  function followClassEnds(s, classes) {
    const byId = new Map((classes || []).map((c) => [c.id, c]));
    let list = (s.enrollments || []).map((e) => ({ ...e }));
    for (let guard = 0; guard < 20; guard++) {
      let changed = false;
      const next = [];
      for (const e of list) {
        const c = byId.get(e.classId);
        if (!c || !c.endDate || (e.to && e.to <= c.endDate)) { next.push(e); continue; }
        changed = true;
        if (e.from >= c.endDate) { // starts after the group ended
          if (c.nextId) next.push({ ...e, classId: c.nextId });
          continue;
        }
        next.push({ ...e, to: c.endDate });
        if (c.nextId) next.push({ classId: c.nextId, from: c.endDate, to: e.to || '' });
      }
      list = next;
      if (!changed) break;
    }
    s.enrollments = list.sort(byFrom);
  }

  // Leaving on `date`: the plan and the groups stop on that date.
  // What leaving changed is kept in s.leftGroups, so "undo leaving" can put back exactly that:
  //   cut:     places that went on past `date` and now end on it, with the end they had ({ classId, from, to })
  //   dropped: places that would only have started on or after `date`, removed
  function leave(s, date) {
    const p = lastPeriod(s);
    if (p) p.to = date;
    const cut = [];
    const dropped = [];
    s.enrollments = (s.enrollments || []).filter((e) => {
      if (e.from < date) return true;
      dropped.push({ ...e });
      return false;
    }).map((e) => {
      if (e.to && e.to <= date) return e;
      cut.push({ ...e });
      return { ...e, to: date };
    });
    s.leftGroups = { date, cut, dropped };
  }

  // A trial lesson that was not followed by a plan ends by itself after this many days,
  // so she does not stay "active" (and on the phone line) forever.
  const TRIAL_DAYS = 30;

  function addDays(iso, n) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  // The date an open-ended trial ends by itself, or '' (not on a trial, or it already has an end).
  function trialEnd(s) {
    const p = lastPeriod(s);
    if (!p || p.planId !== 'trial' || p.to) return '';
    return addDays(p.from, TRIAL_DAYS);
  }

  // Her last period is a trial that ended without signing up.
  function isLapsedTrial(s, date) {
    const p = lastPeriod(s);
    return Boolean(p && p.planId === 'trial' && hasLeft(s, date));
  }

  // Mark every trial older than TRIAL_DAYS as left (on the day it ran out). Returns how many.
  function expireTrials(data, today) {
    let n = 0;
    for (const s of data.students || []) {
      const end = trialEnd(s);
      if (end && end <= today) { leave(s, end); n++; }
    }
    return n;
  }

  // What leave() changed, if it is about her current leaving date (older data has no record).
  function leaveRecord(s) {
    const r = s.leftGroups;
    return r && r.date && r.date === leaveDate(s) ? r : null;
  }

  // Undo leaving: the last period continues, and her groups are back as they were before.
  // Afterwards the caller runs followClassEnds, in case a group closed in the meantime.
  function undoLeave(s) {
    const p = lastPeriod(s);
    if (!p || !p.to) return;
    const date = p.to;
    const rec = leaveRecord(s);
    p.to = '';
    delete s.leftGroups;
    if (!rec) { // data saved before leftGroups existed: the groups that stopped that day continue
      for (const e of s.enrollments || []) if (e.to === date) e.to = '';
      return;
    }
    const list = (s.enrollments || []).slice();
    for (const c of rec.cut) {
      const e = list.find((x) => x.classId === c.classId && x.from === c.from && x.to === date);
      if (e) e.to = c.to || '';
    }
    for (const d of rec.dropped) list.push({ ...d });
    s.enrollments = list.sort(byFrom);
  }

  // Coming back after a break: a new period from `date`, and the groups she had when she left.
  // Returns the class ids she got back (the caller checks for free places first).
  function comeBack(s, planId, date, classIds) {
    s.periods = [...periods(s), { planId, from: date, to: '' }];
    delete s.leftGroups;
    for (const id of new Set(classIds)) {
      if ((s.enrollments || []).some((e) => e.classId === id && (!e.to || e.to > date))) continue; // already there
      s.enrollments = [...(s.enrollments || []), { classId: id, from: date, to: '' }];
    }
  }

  // The groups she was in (or was about to move to) when she left: the places leaving cut short
  // or removed that had no end of their own.
  function classIdsAtLeave(s) {
    const left = leaveDate(s);
    if (!left) return [];
    const rec = leaveRecord(s);
    if (rec) return [...new Set([...rec.cut, ...rec.dropped].filter((e) => !e.to).map((e) => e.classId))];
    return enrollments(s).filter((e) => e.to === left).map((e) => e.classId);
  }

  // Switch plan from `date` (the next renewal): the current plan stops then.
  // If a change was already scheduled, it is replaced.
  function changePlan(s, planId, date) {
    const list = periods(s);
    const last = list[list.length - 1];
    if (last.from >= date) {
      last.planId = planId; // the period has not started yet (or starts that day): just change it
    } else {
      last.to = date;
      list.push({ planId, from: date, to: '' });
    }
    s.periods = list;
  }

  // Drop a plan change that was scheduled for later: the current plan simply continues.
  function cancelChange(s, date) {
    const list = periods(s);
    const last = list[list.length - 1];
    const prev = list[list.length - 2];
    if (!last || last.from <= date || !prev || prev.to !== last.from) return;
    list.pop();
    prev.to = last.to || '';
    s.periods = list;
  }

  // Correct a mistake in one period (found by its start date): its plan and start date,
  // for all its dates. Returns an error key, or null when done.
  function fixPeriod(s, periodFrom, planId, from) {
    const list = periods(s);
    const i = list.findIndex((p) => p.from === periodFrom);
    if (i < 0) return 'notFound';
    const p = list[i];
    const prev = list[i - 1];
    const next = list[i + 1];
    if (prev && from <= prev.from) return 'beforePrevious';
    if (next && from >= next.from) return 'afterNext';
    if (p.to && from >= p.to) return 'afterEnd';
    p.planId = planId;
    p.from = from;
    if (prev && prev.to === periodFrom) prev.to = from;
    // Groups that started with the period move with it.
    for (const e of s.enrollments || []) if (e.from === periodFrom) e.from = from;
    s.periods = list;
    return null;
  }

  const api = {
    periods, firstPeriod, lastPeriod, periodOn, startDate, leaveDate, hasLeft, planIdNow, upcomingPeriod,
    enrollments, classIdsOn, classIdsFrom, regularsOn, seatHolders, seatsTaken, joinsOn,
    TRIAL_DAYS, trialEnd, isLapsedTrial, expireTrials,
    setClasses, followClassEnds, leave, undoLeave, comeBack, classIdsAtLeave, changePlan, cancelChange, fixPeriod,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.roster = api;
})(typeof window !== 'undefined' ? window : globalThis);
