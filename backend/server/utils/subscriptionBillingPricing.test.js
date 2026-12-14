import test from 'node:test';
import assert from 'node:assert/strict';
import { getInitialChargeAmount, parseBillingPrices } from './subscriptionBillingPricing.js';

test('preserves one-time setup and recurring amounts for plan prices', () => {
  assert.deepEqual(parseBillingPrices({
    yearly: { amountPaise: 1_400_000, setupAmountPaise: 2_200_000 },
  }), {
    yearly: { amountPaise: 1_400_000, setupAmountPaise: 2_200_000 },
  });
});

test('rejects invalid setup amounts', () => {
  assert.equal(parseBillingPrices({
    yearly: { amountPaise: 1_400_000, setupAmountPaise: -1 },
  }), null);
});

test('uses setup amount for the initial charge and recurring amount for legacy plans', () => {
  assert.equal(getInitialChargeAmount({
    amountPaise: 1_400_000,
    setupAmountPaise: 2_200_000,
  }), 2_200_000);
  assert.equal(getInitialChargeAmount({ amountPaise: 1_400_000 }), 1_400_000);
});
