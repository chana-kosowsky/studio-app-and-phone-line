// The reminder to renew the phone line's key (line-key.js). Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../../src/renderer/line-key.js');

const data = (lineKeyExpires) => ({ settings: lineKeyExpires === undefined ? {} : { lineKeyExpires } });

test('the first key: 23/11/2027, reminder from 23/10/2027', () => {
  assert.equal(K.expires(data()), '2027-11-23');
  assert.equal(K.remindFrom(data()), '2027-10-23');
  assert.equal(K.reminder(data(), '2026-11-23'), null);
  assert.equal(K.reminder(data(), '2027-10-22'), null);
  assert.equal(K.reminder(data(), '2027-10-23'), 'soon');
  assert.equal(K.reminder(data(), '2027-11-22'), 'soon');
  assert.equal(K.reminder(data(), '2027-11-23'), 'expired');
});

test('after renewal the reminder moves to a month before the new date', () => {
  const d = data('2028-11-20');
  assert.equal(K.reminder(d, '2027-11-01'), null);
  assert.equal(K.remindFrom(d), '2028-10-20');
  assert.equal(K.reminder(d, '2028-10-20'), 'soon');
  // A broken value falls back to the first key's date
  assert.equal(K.expires(data('2028-02-30')), '2027-11-23');
});

test('a month before the 31st is the last day of the month before', () => {
  assert.equal(K.addMonths('2028-03-31', -1), '2028-02-29');
  assert.equal(K.addMonths('2028-01-15', -1), '2027-12-15');
  assert.equal(K.addMonths('2027-11-23', 13), '2028-12-23');
});

test('the new date: in the future, and a year ahead at most (a typo in the year)', () => {
  const today = '2027-11-01';
  assert.equal(K.checkNewDate('', today), 'lineKey.err.missing');
  assert.equal(K.checkNewDate('2027-13-01', today), 'common.err.badDate');
  assert.equal(K.checkNewDate('2027-11-01', today), 'lineKey.err.past');
  assert.equal(K.checkNewDate('2027-10-01', today), 'lineKey.err.past');
  assert.equal(K.checkNewDate('2028-10-31', today), null);
  assert.equal(K.checkNewDate('2028-12-01', today), null);
  assert.equal(K.checkNewDate('2028-12-02', today), 'lineKey.err.far');
  assert.equal(K.checkNewDate('2082-10-31', today), 'lineKey.err.far');
});
