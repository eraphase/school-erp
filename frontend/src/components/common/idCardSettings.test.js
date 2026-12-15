import assert from 'node:assert/strict';
import test from 'node:test';
import { parseIdCardFontSize } from './idCardSettings.js';

test('ID card font size parses persisted BSON integer values', () => {
  assert.equal(parseIdCardFontSize(27), 27);
  assert.equal(parseIdCardFontSize({ $numberInt: '27' }), 27);
  assert.equal(parseIdCardFontSize({ $numberDouble: '27.0' }), 27);
});

test('ID card font size rejects invalid or out-of-range values', () => {
  assert.equal(parseIdCardFontSize({ $numberInt: '15' }), null);
  assert.equal(parseIdCardFontSize({ $numberInt: '57' }), null);
  assert.equal(parseIdCardFontSize({ $numberDouble: '27.5' }), null);
  assert.equal(parseIdCardFontSize({ value: 27 }), null);
});
