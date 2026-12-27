// Counting classes that took place. Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../../src/renderer/schedule.js');

const base = { createdAt: '2026-01-01T00:00:00Z', classChanges: [], closedDays: [] };
const monday2030 = { id: 'c1', day: 1, time: '20:30', capacity: 7, active: true };

test('holidays are found from the Hebrew calendar', () => {
  assert.equal(s.holidayOn('2026-09-12'), 'roshHashana'); // 1 Tishri 5787
  assert.equal(s.holidayOn('2026-09-21'), 'yomKippur');
  assert.equal(s.holidayOn('2027-04-22'), 'pesach');
  assert.equal(s.holidayOn('2027-06-11'), 'shavuot');
  assert.equal(s.holidayOn('2026-11-17'), null);
});

test('the day before a holiday is closed all day (erev chag)', () => {
  assert.equal(s.holidayOn('2026-09-11'), 'roshHashanaEve'); // 29 Elul
  assert.equal(s.holidayOn('2026-09-20'), 'yomKippurEve'); // Sunday 20/9; Yom Kippur starts that evening
  assert.equal(s.holidayOn('2027-04-21'), 'pesachEve'); // 14 Nisan
  assert.equal(s.holidayOn('2027-06-10'), 'shavuotEve'); // 5 Sivan
});

test('chol hamoed is closed; the day after the holiday is open', () => {
  assert.equal(s.holidayOn('2026-09-28'), 'cholHamoedSukkot'); // 17 Tishri
  assert.equal(s.holidayOn('2026-10-03'), 'simchatTorah'); // 22 Tishri
  assert.equal(s.holidayOn('2026-10-04'), null); // 23 Tishri, back to normal
  assert.equal(s.holidayOn('2027-04-25'), 'cholHamoedPesach'); // 18 Nisan
  assert.equal(s.holidayOn('2027-04-28'), 'pesach7'); // 21 Nisan
  assert.equal(s.holidayOn('2027-04-29'), null);
});

test('fixed holidays cannot be switched off', () => {
  const data = { settings: { holidaysOff: ['yomKippur'], extraHolidays: [] } }; // old field is ignored
  assert.equal(s.holidayOn('2026-09-21', data), 'yomKippur');
});

test('extra holidays are found on the right dates', () => {
  assert.equal(s.extraHolidayOn('2026-03-03'), 'purim'); // 14 Adar 5786
  assert.equal(s.extraHolidayOn('2027-03-23'), 'purim'); // 14 Adar II 5787 (leap year)
  assert.equal(s.extraHolidayOn('2027-03-24'), 'shushanPurim');
  assert.equal(s.extraHolidayOn('2026-12-05'), 'chanukah'); // 25 Kislev, first day
  assert.equal(s.extraHolidayOn('2026-12-12'), 'chanukah'); // 8th day
  assert.equal(s.extraHolidayOn('2026-12-13'), null);
  assert.equal(s.extraHolidayOn('2027-05-25'), 'lagBaomer');
  assert.equal(s.extraHolidayOn('2026-04-21'), null); // Yom HaZikaron is not in the list
});

test("Tisha B'Av is always closed, postponed to Sunday when 9 Av is Shabbat", () => {
  assert.equal(s.holidayOn('2026-07-23'), 'tishaBeav'); // 9 Av, Thursday
  assert.equal(s.holidayOn('2025-08-03'), 'tishaBeav'); // 10 Av, Sunday (9 Av was Shabbat)
  assert.equal(s.holidayOn('2025-08-02'), null);
  assert.equal(s.holidayOn('2026-07-24'), null);
});

test("erev Tisha B'Av: evening classes cancelled, morning classes take place", () => {
  const wed2030 = { id: 'w1', day: 3, time: '20:30', capacity: 7, active: true };
  const wed0850 = { id: 'w2', day: 3, time: '08:50', capacity: 7, active: true };
  // Tisha B'Av 2026 is Thursday 23/7, so erev is Wednesday 22/7
  assert.equal(s.holidayOn('2026-07-22', null, '20:30'), 'tishaBeavEve');
  assert.equal(s.holidayOn('2026-07-22', null, '08:50'), null);
  assert.equal(s.holidayOn('2026-07-22'), null); // not a whole-day closing
  assert.equal(s.skipReason(wed2030, '2026-07-22', base), 'holiday');
  assert.equal(s.skipReason(wed0850, '2026-07-22', base), null);
});

test('extra holidays close the studio only when added in Settings', () => {
  assert.equal(s.holidayOn('2026-03-03', { settings: { extraHolidays: [] } }), null);
  assert.equal(s.holidayOn('2026-03-03', { settings: { extraHolidays: ['purim'] } }), 'purim');
  assert.equal(s.nextExtraDate('purim', '2026-11-17'), '2027-03-23');
});

test('a Monday class in November 2026: 5 Mondays, counted up to today', () => {
  // Mondays: 2, 9, 16, 23, 30
  assert.deepEqual(s.monthCount(monday2030, '2026-11', base, '2026-11-17'), { held: 3, planned: 2 });
  assert.deepEqual(s.monthCount(monday2030, '2026-11', base, '2026-12-31'), { held: 5, planned: 0 });
});

test('holidays on the class day are not counted (September 2026 Mondays)', () => {
  const occ = s.monthOccurrences(monday2030, '2026-09', base, '2026-12-31');
  assert.equal(occ.find((o) => o.date === '2026-09-21').status, 'holiday'); // Yom Kippur
  assert.equal(occ.find((o) => o.date === '2026-09-28').status, 'holiday'); // chol hamoed Sukkot
  assert.equal(s.monthCount(monday2030, '2026-09', base, '2026-12-31').held, 2); // only 7 and 14
});

test('cancelled class and closed day are not counted', () => {
  const data = {
    ...base,
    classChanges: [{ classId: 'c1', date: '2026-11-09', type: 'cancel' }],
    closedDays: [{ id: 'd1', from: '2026-11-16', to: '2026-11-16' }],
  };
  assert.deepEqual(s.monthCount(monday2030, '2026-11', data, '2026-12-31'), { held: 3, planned: 0 });
});

test('a closed range covers every day from its first to its last day', () => {
  const data = { ...base, closedDays: [{ id: 'd1', from: '2026-11-15', to: '2026-11-24', note: 'vacation' }] };
  // Mondays 2, 9, 16, 23, 30: 16 and 23 are inside the range.
  assert.deepEqual(s.monthCount(monday2030, '2026-11', data, '2026-12-31'), { held: 3, planned: 0 });
  assert.equal(s.closedOn('2026-11-24', data).note, 'vacation');
  assert.equal(s.closedOn('2026-11-25', data), null);
});

test('isDate: only a real date with a 4-digit year', () => {
  assert.equal(s.isDate('2026-02-28'), true);
  assert.equal(s.isDate('2026-02-30'), false);
  assert.equal(s.isDate('20266-01-01'), false);
  assert.equal(s.isDate(''), false);
  assert.equal(s.isDate(undefined), false);
  assert.equal(s.isDate('0001-01-01'), false, 'outside the years a date field allows');
  assert.equal(s.isDate('2100-01-01'), false);
});

test('moveWarnings: Shabbat, holiday, closed day and another class at that time', () => {
  const other = { id: 'c2', day: 3, time: '20:30', capacity: 7 };
  const data = { ...base, classes: [monday2030, other], closedDays: [{ id: 'd1', from: '2026-11-26', to: '2026-11-26', note: 'x' }] };
  const kinds = (iso, time) => s.moveWarnings(data, iso, time, { classId: 'c1', date: '2026-11-23' }).map((w) => w.kind);
  assert.deepEqual(kinds('2026-11-28', '20:30'), ['shabbat']);
  assert.deepEqual(kinds('2026-09-21', '10:00'), ['holiday']); // Yom Kippur
  assert.deepEqual(kinds('2026-11-26', '10:00'), ['closed']);
  assert.deepEqual(kinds('2026-11-25', '20:30'), ['clash']); // Wednesday, class c2
  assert.deepEqual(kinds('2026-11-25', '18:00'), []);
});

test('a moved class counts once, on its new date (even in another month)', () => {
  const data = { ...base, classChanges: [{ classId: 'c1', date: '2026-11-30', type: 'move', newDate: '2026-12-02', newTime: '21:15' }] };
  assert.equal(s.monthCount(monday2030, '2026-11', data, '2026-12-31').held, 4);
  const dec = s.monthOccurrences(monday2030, '2026-12', data, '2026-12-31');
  assert.ok(dec.some((o) => o.date === '2026-12-02' && o.movedFrom === '2026-11-30'));
});

test('upcoming two weeks: planned, cancelled and moved dates', () => {
  const data = {
    ...base,
    classes: [monday2030, { id: 'c2', day: 3, time: '21:15', capacity: 7, active: true }],
    classChanges: [
      { classId: 'c1', date: '2026-11-23', type: 'cancel' },
      { classId: 'c1', date: '2026-11-30', type: 'move', newDate: '2026-11-25', newTime: '21:15' },
    ],
  };
  const up = s.upcoming(monday2030, data, '2026-11-17', 14);
  assert.deepEqual(up.map((o) => [o.date, o.status]), [
    ['2026-11-23', 'cancelled'],
    ['2026-11-25', 'movedHere'],
    ['2026-11-30', 'movedAway'],
  ]);
  // Moving to Wednesday 25/11 21:15 clashes with the Wednesday 21:15 class
  assert.equal(s.clashes(data, '2026-11-25', '21:15', { classId: 'c1', date: '2026-11-25' }).length, 1);
  assert.equal(s.clashes(data, '2026-11-25', '20:00', { classId: 'c1', date: '2026-11-25' }).length, 0);
});

test('one day: group classes and diary appointments together, by time', () => {
  const data = {
    ...base,
    classes: [monday2030, { id: 'c0', day: 1, time: '08:50', capacity: 7, active: true }],
    classChanges: [{ classId: 'c0', date: '2026-11-23', type: 'cancel' }],
    diary: [{ id: 'a1', date: '2026-11-23', time: '12:00', name: 'רחל', type: 'private' }],
  };
  const items = s.dayItems(data, '2026-11-23');
  assert.deepEqual(items.map((i) => [i.time, i.kind, i.status]), [
    ['08:50', 'class', 'cancelled'],
    ['12:00', 'appt', 'planned'],
    ['20:30', 'class', 'planned'],
  ]);
  assert.equal(s.weekStart('2026-11-17'), '2026-11-15');
});

test('Yom HaAtzmaut: 5 Iyar, moved away from Shabbat and from a Monday', () => {
  assert.equal(s.extraHolidayOn('2026-04-22'), 'yomHaatzmaut'); // Wednesday, 5 Iyar
  assert.equal(s.extraHolidayOn('2022-05-05'), 'yomHaatzmaut'); // 5 Iyar on Friday -> Thursday
  assert.equal(s.extraHolidayOn('2022-05-06'), null);
  assert.equal(s.extraHolidayOn('2025-05-01'), 'yomHaatzmaut'); // 5 Iyar on Shabbat -> Thursday
  assert.equal(s.extraHolidayOn('2025-05-03'), null);
  assert.equal(s.extraHolidayOn('2028-05-02'), 'yomHaatzmaut'); // 5 Iyar on Monday -> Tuesday
  assert.equal(s.extraHolidayOn('2028-05-01'), null);
  // Closed only when the teacher adds it.
  assert.equal(s.holidayOn('2026-04-22', { settings: { extraHolidays: [] } }), null);
  assert.equal(s.holidayOn('2026-04-22', { settings: { extraHolidays: ['yomHaatzmaut'] } }), 'yomHaatzmaut');
});

test('migration keeps Yom HaAtzmaut once added', () => {
  const model = require('../../src/renderer/model.js');
  const d = model.createInitialData();
  d.settings.extraHolidays = ['yomHaatzmaut', 'yomHazikaron'];
  assert.deepEqual(model.migrate(d).settings.extraHolidays, ['yomHaatzmaut']);
});

test('hypopressive: the second meeting is half an hour', () => {
  const data = { ...base, classes: [monday2030], diary: [] };
  // 20:00 for an hour runs into the 20:30 class; for half an hour it ends just as it starts.
  assert.equal(s.overlaps(data, '2026-11-23', '20:00', null, 'hypopressive').length, 1);
  assert.equal(s.overlaps(data, '2026-11-23', '20:00', null, 'hypopressive', 2).length, 0);
  // A special class: 45 minutes, like a group class
  assert.equal(s.overlaps(data, '2026-11-23', '19:45', null, 'special').length, 0);
  assert.equal(s.overlaps(data, '2026-11-23', '19:50', null, 'special').length, 1);
});

test('a hypopressive class shows on both its dates, with its meeting number', () => {
  const h = { id: 'h1', type: 'hypopressive', date: '2026-11-23', time: '18:00', date2: '2026-11-30', time2: '18:00', participants: [] };
  const data = { ...base, classes: [], diary: [h] };
  assert.deepEqual(s.dayItems(data, '2026-11-23').map((it) => it.meeting), [1]);
  assert.deepEqual(s.dayItems(data, '2026-11-30').map((it) => [it.meeting, it.time]), [[2, '18:00']]);
  // Its second meeting (half an hour) does not clash with something at 18:30
  assert.equal(s.overlaps(data, '2026-11-30', '18:30', null, 'private').length, 0);
  assert.equal(s.overlaps(data, '2026-11-23', '18:30', null, 'private').length, 1);
});

test('appointment overlap: 45-minute sessions, cancelled classes ignored', () => {
  const data = {
    ...base,
    classes: [monday2030, { id: 'c0', day: 1, time: '08:50', capacity: 7, active: true }],
    classChanges: [{ classId: 'c0', date: '2026-11-23', type: 'cancel' }],
    diary: [{ id: 'a1', date: '2026-11-23', time: '12:00', name: 'רחל', type: 'private' }],
  };
  assert.equal(s.overlaps(data, '2026-11-23', '20:30').length, 1); // same time as the class
  assert.equal(s.overlaps(data, '2026-11-23', '21:00').length, 1); // starts inside it
  assert.equal(s.overlaps(data, '2026-11-23', '21:15').length, 0); // right after it
  assert.equal(s.overlaps(data, '2026-11-23', '19:50').length, 1); // ends inside it
  assert.equal(s.overlaps(data, '2026-11-23', '08:50').length, 0); // that class is cancelled
  assert.equal(s.overlaps(data, '2026-11-23', '12:30').length, 1); // other appointment
  assert.equal(s.overlaps(data, '2026-11-23', '12:30', 'a1').length, 0); // editing that same appointment
});

test('a private lesson lasts an hour, a group class 45 minutes', () => {
  const data = {
    ...base,
    classes: [monday2030],
    diary: [{ id: 'a1', date: '2026-11-23', time: '12:00', name: 'רחל', type: 'private' }],
  };
  const at = (time, type) => s.overlaps(data, '2026-11-23', time, null, type).length;
  // A private lesson at 19:45 runs until 20:45, into the 20:30 class.
  assert.equal(at('19:45', 'private'), 1);
  assert.equal(at('19:30', 'private'), 0); // ends exactly at 20:30
  // Right after the class (21:15) is free.
  assert.equal(at('21:15', 'private'), 0);
  // The private lesson at 12:00 lasts until 13:00.
  assert.equal(at('12:50', 'private'), 1);
  assert.equal(at('13:00', 'private'), 0);
  assert.equal(at('11:00', 'private'), 0); // 11:00-12:00 ends as it starts
  assert.equal(at('11:10', 'hypopressive'), 1); // hypopressive: an hour too
});

test('a new group counts only from its start date; a closed group stops', () => {
  const late = { ...monday2030, startDate: '2026-11-16' };
  assert.equal(s.monthCount(late, '2026-11', base, '2026-12-31').held, 3); // 16, 23, 30
  const closed = { ...monday2030, endDate: '2026-11-16' };
  assert.equal(s.monthCount(closed, '2026-11', base, '2026-12-31').held, 2); // 2, 9
});

test("the month's holiday row shows erev Tisha B'Av when a class that day is in the evening", () => {
  const wed2030 = { id: 'w1', day: 3, time: '20:30', capacity: 7, active: true };
  const wed0850 = { id: 'w2', day: 3, time: '08:50', capacity: 7, active: true };
  assert.deepEqual(s.holidaysInMonth('2026-07', [wed2030], base), [{ date: '2026-07-22', key: 'tishaBeavEve' }]);
  assert.deepEqual(s.holidaysInMonth('2026-07', [wed0850], base), []); // morning classes take place
  // Thursday 23/7 is Tisha B'Av itself
  assert.deepEqual(s.holidaysInMonth('2026-07', [{ ...wed0850, day: 4 }], base), [{ date: '2026-07-23', key: 'tishaBeav' }]);
});

test('moving a date onto another date of the same group warns of a clash', () => {
  const data = { ...base, classes: [monday2030] };
  // Monday 23/11 20:30 moved to Monday 30/11 20:30: the group already meets then
  assert.deepEqual(s.moveWarnings(data, '2026-11-30', '20:30', { classId: 'c1', date: '2026-11-23' }).map((w) => w.kind), ['clash']);
  assert.deepEqual(s.moveWarnings(data, '2026-11-30', '18:00', { classId: 'c1', date: '2026-11-23' }), []);
  // A date moved to 25/11, moved again to 25/11 at another time: not a clash with itself
  const moved = { ...data, classChanges: [{ id: 'x1', classId: 'c1', date: '2026-11-23', type: 'move', newDate: '2026-11-25', newTime: '20:30' }] };
  assert.deepEqual(s.moveWarnings(moved, '2026-11-25', '19:00', { classId: 'c1', date: '2026-11-25' }), []);
  // ...but moving 30/11 to 25/11 20:30, where the moved date already is, is
  assert.deepEqual(s.moveWarnings(moved, '2026-11-25', '20:30', { classId: 'c1', date: '2026-11-30' }).map((w) => w.kind), ['clash']);
});

test('a group that ends hands its later cancels and moves to the new group, or drops them', () => {
  const changes = () => [
    { id: 'x1', classId: 'c1', date: '2026-11-23', type: 'cancel' },                                  // before
    { id: 'x2', classId: 'c1', date: '2026-11-30', type: 'cancel' },                                  // after
    { id: 'x3', classId: 'c1', date: '2026-12-07', type: 'move', newDate: '2026-12-08', newTime: '20:30' }, // after
    { id: 'x4', classId: 'c1', date: '2026-11-16', type: 'move', newDate: '2026-12-02', newTime: '20:30' }, // before -> after
    { id: 'x5', classId: 'c2', date: '2026-11-30', type: 'cancel' },                                  // another group
  ];
  // Same weekday, new time (Monday 21:15 from 30/11)
  const same = { ...base, classChanges: changes() };
  s.carryChanges(same, 'c1', '2026-11-30', 'c9');
  assert.deepEqual(same.classChanges.map((c) => [c.id, c.classId]), [['x1', 'c1'], ['x2', 'c9'], ['x3', 'c9'], ['x4', 'c1'], ['x5', 'c2']]);
  const old = { ...monday2030, endDate: '2026-11-30', nextId: 'c9' };
  const next = { id: 'c9', day: 1, time: '21:15', capacity: 7, startDate: '2026-11-30' };
  const data = { ...same, classes: [old, next] };
  assert.deepEqual(s.upcoming(next, data, '2026-11-29', 14).map((o) => [o.date, o.status]),
    [['2026-11-30', 'cancelled'], ['2026-12-07', 'movedAway'], ['2026-12-08', 'movedHere']]);
  // Another weekday, or closed: those dates no longer exist
  const other = { ...base, classChanges: changes() };
  s.carryChanges(other, 'c1', '2026-11-30', null);
  assert.deepEqual(other.classChanges.map((c) => c.id), ['x1', 'x4', 'x5']);
});
