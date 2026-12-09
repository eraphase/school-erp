import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addBillingDays,
  getBillingPeriod,
  getGracePeriodDates,
  getManualExtensionDates,
  isValidIsoDate,
} from './subscriptionBillingDates.js';

test('grace begins after the renewal date and counts its final day inclusively', () => {
  assert.deepEqual(getGracePeriodDates('2027-01-31', 10), {
    startsOn: '2027-02-01',
    endsOn: '2027-02-10',
  });
});

test('complimentary extension dates count the first day and preserve the next renewal date', () => {
  assert.deepEqual(getManualExtensionDates('2026-12-31', 30), {
    startsOn: '2027-01-01',
    endsOn: '2027-01-30',
    nextBillingDate: '2027-01-31',
  });
});

test('date offsets cross month and leap-day boundaries as ISO dates', () => {
  assert.equal(addBillingDays('2027-01-31', 1), '2027-02-01');
  assert.equal(addBillingDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addBillingDays('2028-03-01', -1), '2028-02-29');
});

test('calendar billing periods preserve month-end anchors across leap years', () => {
  assert.deepEqual(getBillingPeriod('2028-01-31', 'monthly'), {
    startOn: '2028-01-31',
    endOn: '2028-02-28',
    nextBillingDate: '2028-02-29',
  });
  assert.deepEqual(getBillingPeriod('2028-02-29', 'monthly', undefined, 31), {
    startOn: '2028-02-29',
    endOn: '2028-03-30',
    nextBillingDate: '2028-03-31',
  });
});

test('custom terms use an explicit duration and dates are strictly validated', () => {
  assert.deepEqual(getBillingPeriod('2027-01-01', 'custom', 30), {
    startOn: '2027-01-01',
    endOn: '2027-01-30',
    nextBillingDate: '2027-01-31',
  });
  assert.equal(isValidIsoDate('2027-02-29'), false);
  assert.throws(() => getBillingPeriod('2027-01-01', 'custom', 0), RangeError);
});
