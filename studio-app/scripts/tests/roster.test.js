// Plan history and dated group places (roster.js). A change must never rewrite the past,
// and every screen must count the same students in a group.
const test = require('node:test');
const assert = require('node:assert/strict');
const r = require('../../src/renderer/roster.js');

const student = (id, name, periods, enrollments = []) => ({ id, name, periods, enrollments });
const p = (planId, from, to = '') => ({ planId, from, to });
const e = (classId, from, to = '') => ({ classId, from, to });

test('who is in a group on a date: only while on a plan and enrolled', () => {
  const data = {
    students: [
      student('a', 'אילנה', [p('monthly', '2026-01-01')], [e('c1', '2026-01-01')]),
      student('b', 'בתיה', [p('monthly', '2026-12-01')], [e('c1', '2026-12-01')]),            // starts later
      student('c', 'גילה', [p('monthly', '2026-01-01', '2026-06-01')], [e('c1', '2026-01-01', '2026-06-01')]), // left
      student('d', 'דינה', [p('monthly', '2026-01-01')], [e('c1', '2026-01-01', '2026-11-01'), e('c2', '2026-11-01')]), // moved group
    ],
  };
  const names = (list) => list.map((s) => s.name).join(',');
  assert.equal(names(r.regularsOn(data, 'c1', '2026-05-01')), 'אילנה,גילה,דינה');
  assert.equal(names(r.regularsOn(data, 'c1', '2026-11-18')), 'אילנה');
  assert.equal(names(r.regularsOn(data, 'c2', '2026-11-18')), 'דינה');
  // Places taken from today on: now in it, or joining later.
  assert.equal(names(r.seatHolders(data, 'c1', '2026-11-18')), 'אילנה,בתיה');
  assert.equal(r.seatsTaken(data, 'c1', '2026-11-18', 'a'), 1);
  assert.equal(r.joinsOn(data.students[1], 'c1', '2026-11-18'), '2026-12-01');
});

test('changing groups from a date keeps the past', () => {
  const s = student('a', 'א', [p('monthly', '2026-01-01')], [e('c1', '2026-01-01')]);
  r.setClasses(s, ['c2'], '2026-11-18');
  assert.deepEqual(s.enrollments, [e('c1', '2026-01-01', '2026-11-18'), e('c2', '2026-11-18')]);
  assert.deepEqual(r.classIdsOn(s, '2026-11-17'), ['c1']);
  assert.deepEqual(r.classIdsOn(s, '2026-11-18'), ['c2']);
  // Picked by mistake and removed the same day: forgotten, not kept as a zero-length place.
  r.setClasses(s, [], '2026-11-18');
  assert.deepEqual(s.enrollments, [e('c1', '2026-01-01', '2026-11-18')]);
});

test('leaving, undoing it, coming back', () => {
  const s = student('a', 'א', [p('monthly', '2026-01-15')], [e('c1', '2026-01-15')]);
  r.leave(s, '2026-06-15');
  assert.equal(r.leaveDate(s), '2026-06-15');
  assert.equal(r.hasLeft(s, '2026-06-15'), true);
  assert.equal(r.hasLeft(s, '2026-06-14'), false);
  assert.deepEqual(r.classIdsOn(s, '2026-07-01'), []);
  r.undoLeave(s);
  assert.equal(r.leaveDate(s), '');
  assert.deepEqual(r.classIdsOn(s, '2026-07-01'), ['c1']);
  r.leave(s, '2026-06-15');
  assert.deepEqual(r.classIdsAtLeave(s), ['c1']);
  r.comeBack(s, 'quarterly', '2026-10-01', ['c1']);
  assert.equal(r.planIdNow(s, '2026-11-01'), 'quarterly');
  assert.equal(r.periodOn(s, '2026-08-01'), null); // the break
  assert.deepEqual(r.classIdsOn(s, '2026-08-01'), []);
  assert.deepEqual(r.classIdsOn(s, '2026-10-01'), ['c1']);
});

test('plan change is scheduled, can be replaced or cancelled', () => {
  const s = student('a', 'א', [p('monthly', '2026-03-15')]);
  r.changePlan(s, 'quarterly', '2026-12-15');
  assert.equal(r.planIdNow(s, '2026-11-18'), 'monthly');
  assert.equal(r.upcomingPeriod(s, '2026-11-18').planId, 'quarterly');
  r.changePlan(s, 'monthly', '2026-12-15'); // changed her mind: replaces the scheduled one
  assert.equal(r.periods(s).length, 2);
  r.cancelChange(s, '2026-11-18');
  assert.deepEqual(s.periods, [p('monthly', '2026-03-15')]);
});

test('fixing a period changes it from its start, with the groups that started with it', () => {
  const s = student('a', 'א', [p('trial', '2026-01-05', '2026-03-15'), p('monthly', '2026-03-15')], [e('c1', '2026-03-15')]);
  assert.equal(r.fixPeriod(s, '2026-03-15', 'quarterly', '2026-03-10'), null);
  assert.deepEqual(s.periods, [p('trial', '2026-01-05', '2026-03-10'), p('quarterly', '2026-03-10')]);
  assert.deepEqual(s.enrollments, [e('c1', '2026-03-10')]);
  assert.equal(r.fixPeriod(s, '2026-03-10', 'monthly', '2026-01-01'), 'beforePrevious');
});

test('a group that moves to another day: places follow it, also ones added later', () => {
  const classes = [{ id: 'old', day: 0, time: '20:30', endDate: '2026-11-25', nextId: 'new' }, { id: 'new', day: 5, time: '10:00', startDate: '2026-11-25' }];
  const s = student('a', 'א', [p('monthly', '2026-01-01')], [e('old', '2026-11-18')]);
  r.followClassEnds(s, classes);
  assert.deepEqual(s.enrollments, [e('old', '2026-11-18', '2026-11-25'), e('new', '2026-11-25')]);
  const late = student('b', 'ב', [p('monthly', '2026-12-01')], [e('old', '2026-12-01')]); // starts after the move
  r.followClassEnds(late, classes);
  assert.deepEqual(late.enrollments, [e('new', '2026-12-01')]);
  const closed = student('c', 'ג', [p('monthly', '2026-01-01')], [e('gone', '2026-01-01')]);
  r.followClassEnds(closed, [{ id: 'gone', day: 1, time: '09:00', endDate: '2026-11-18' }]);
  assert.deepEqual(closed.enrollments, [e('gone', '2026-01-01', '2026-11-18')]);
});

test('a trial that was not followed by a plan leaves by itself after 30 days', () => {
  const data = {
    students: [
      student('a', 'אילנה', [p('trial', '2026-10-01')]),                                   // ran out on 31/10
      student('b', 'בתיה', [p('trial', '2026-11-10')]),                                    // still within 30 days
      student('c', 'גילה', [p('trial', '2026-09-01', '2026-09-10'), p('monthly', '2026-09-10')]), // signed up
    ],
  };
  assert.equal(r.trialEnd(data.students[1]), '2026-12-10');
  assert.equal(r.expireTrials(data, '2026-11-19'), 1);
  const [a, b, c] = data.students;
  assert.equal(r.leaveDate(a), '2026-10-31');
  assert.equal(r.hasLeft(a, '2026-11-19'), true);
  assert.equal(r.isLapsedTrial(a, '2026-11-19'), true);
  assert.equal(r.hasLeft(b, '2026-11-19'), false);
  assert.equal(r.leaveDate(c), '');
  assert.equal(r.expireTrials(data, '2026-11-19'), 0, 'nothing changes the second time');
  // Signing up later: two months after the trial, too late for the trial price to be deducted
  // (only until the end of the week after the trial week).
  r.comeBack(a, 'monthly', '2026-12-01', []);
  assert.equal(r.isLapsedTrial(a, '2026-12-01'), false);
  const billing = require('../../src/renderer/billing.js');
  const settings = { trialPrice: 60, plans: [{ id: 'monthly', price: 200, lessons: 4 }, { id: 'quarterly', price: 480, lessons: 12 }] };
  assert.equal(billing.totalCharges(a, settings, '2026-12-01'), 260);
});

test('undo leaving puts back exactly the groups leaving changed', () => {
  // Switched from c1 to c2 on the day she leaves: c2 was removed by leaving and comes back, c1 stays ended.
  const a = student('a', 'א', [p('monthly', '2026-01-15')], [e('c1', '2026-01-15')]);
  r.setClasses(a, ['c2'], '2026-06-01');
  r.leave(a, '2026-06-01');
  assert.deepEqual(r.classIdsAtLeave(a), ['c2']);
  r.undoLeave(a);
  assert.deepEqual(a.enrollments, [e('c1', '2026-01-15', '2026-06-01'), e('c2', '2026-06-01')]);
  assert.equal(a.leftGroups, undefined);
  // A switch scheduled after the leaving date: c1 ends on 10/6 again, c2 is back from 10/6.
  const b = student('b', 'ב', [p('monthly', '2026-01-15')], [e('c1', '2026-01-15', '2026-06-10'), e('c2', '2026-06-10')]);
  r.leave(b, '2026-06-01');
  assert.deepEqual(r.classIdsAtLeave(b), ['c2']);
  r.undoLeave(b);
  assert.deepEqual(b.enrollments, [e('c1', '2026-01-15', '2026-06-10'), e('c2', '2026-06-10')]);
  // A place that ended before leaving is not reopened.
  const c = student('c', 'ג', [p('monthly', '2026-01-15')], [e('c1', '2026-01-15', '2026-03-01'), e('c3', '2026-03-01')]);
  r.leave(c, '2026-06-01');
  r.undoLeave(c);
  assert.deepEqual(c.enrollments, [e('c1', '2026-01-15', '2026-03-01'), e('c3', '2026-03-01')]);
});

test('undo leaving on data saved before the leaving record existed still works', () => {
  const s = student('a', 'א', [p('monthly', '2026-01-15', '2026-06-15')], [e('c1', '2026-01-15', '2026-06-15')]);
  r.undoLeave(s);
  assert.equal(r.leaveDate(s), '');
  assert.deepEqual(s.enrollments, [e('c1', '2026-01-15')]);
});

test('a group closed while she was away ends her place again after undo leaving', () => {
  const s = student('a', 'א', [p('monthly', '2026-01-15')], [e('c1', '2026-01-15')]);
  r.leave(s, '2026-06-01');
  r.undoLeave(s);
  r.followClassEnds(s, [{ id: 'c1', endDate: '2026-07-01', nextId: 'c9' }]);
  assert.deepEqual(s.enrollments, [e('c1', '2026-01-15', '2026-07-01'), e('c9', '2026-07-01')]);
});

test('changing groups after leaving does nothing; coming back gives each group once', () => {
  const s = student('a', 'א', [p('monthly', '2026-01-15')], [e('c1', '2026-01-15')]);
  r.leave(s, '2026-06-01');
  r.setClasses(s, ['c1'], '2026-06-01'); // a form opened before leaving, saved after
  assert.deepEqual(s.enrollments, [e('c1', '2026-01-15', '2026-06-01')]);
  r.comeBack(s, 'monthly', '2026-08-01', [...r.classIdsAtLeave(s), 'c1']);
  assert.deepEqual(r.classIdsOn(s, '2026-09-01'), ['c1']);
  assert.equal(s.enrollments.length, 2);
});

test('changing groups before a leaving date: the new group ends with her, undo leaving reopens it', () => {
  const s = student('a', 'א', [p('monthly', '2026-01-15')], [e('c1', '2026-01-15')]);
  r.leave(s, '2026-07-01');
  r.setClasses(s, ['c2'], '2026-06-01');
  assert.deepEqual(s.enrollments, [e('c1', '2026-01-15', '2026-06-01'), e('c2', '2026-06-01', '2026-07-01')]);
  assert.deepEqual(r.classIdsAtLeave(s), ['c2']);
  r.undoLeave(s);
  assert.deepEqual(s.enrollments, [e('c1', '2026-01-15', '2026-06-01'), e('c2', '2026-06-01')]);
});
