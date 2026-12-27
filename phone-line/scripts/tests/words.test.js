// The line's sentences (src/ivr/words.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { t } from '../../src/ivr/words.js';
import { classText } from '../../src/ivr/when.js';

test('English: "the class tomorrow at", not "on tomorrow"; a date keeps its "on"', () => {
  const today = '2026-12-08';
  const at = (iso, time) => classText('en', iso, time, today);
  assert.equal(t('en', 'cancelItem', { when: at('2026-12-09', '20:30'), n: 1 }), 'To cancel the class tomorrow at 8 30 in the evening press 1');
  assert.equal(t('en', 'cancelDone', { when: at('2026-12-08', '20:30') }), 'The class today at 8 30 in the evening is cancelled thank you');
  assert.equal(t('en', 'makeupItem', { when: at('2026-12-16', '20:30'), n: 2 }), 'For the class on Wednesday December 16 at 8 30 in the evening press 2');
  assert.equal(t('en', 'noticeMoved', { when: at('2026-12-09', '20:30'), to: at('2026-12-10', '19:00') }),
    'Please note the class tomorrow at 8 30 in the evening has been moved to Thursday December 10 at 7 in the evening');
  // Hebrew is left as it is.
  assert.equal(t('he', 'cancelItem', { when: classText('he', '2026-12-09', '20:30', today), n: 1 }), 'לביטול השיעור של מחר בשעה 8 וחצי בערב הקישי 1');
});
