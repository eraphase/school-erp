import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getGracePeriodDates } from './subscriptionBillingDates.js';
import { getSubscriptionAccess } from './subscriptionAccessRules.js';

const today = '2027-01-15';
const settings = {
  grace_period_enabled: true,
  grace_service_mode: 'active',
};

const subscription = {
  subscription_status: 'active',
  service_status: 'active',
  current_period_end: '2027-01-31',
  grace_period_ends_on: null,
};

test('active subscription within its term permits writes', () => {
  assert.deepEqual(getSubscriptionAccess({ subscription, settings, today }), {
    allowed: true,
    readOnly: false,
  });
});

test('expired subscription is blocked without an active grace period', () => {
  assert.deepEqual(getSubscriptionAccess({
    subscription: { ...subscription, current_period_end: '2027-01-14' },
    settings,
    today,
  }), { allowed: false, readOnly: false });
});

test('grace mode can allow access but enforce read-only behavior', () => {
  assert.deepEqual(getSubscriptionAccess({
    subscription: {
      ...subscription,
      subscription_status: 'grace_period',
      current_period_end: '2027-01-14',
      grace_period_ends_on: '2027-01-20',
    },
    settings: { ...settings, grace_service_mode: 'read_only' },
    today,
  }), { allowed: true, readOnly: true });
});

test('January 31 renewal stays available through February 10 and blocks on February 11', () => {
  const graceDates = getGracePeriodDates('2027-01-31', 10);
  const inGrace = {
    ...subscription,
    subscription_status: 'grace_period',
    current_period_end: '2027-01-30',
    grace_period_ends_on: graceDates.endsOn,
  };
  assert.deepEqual(getSubscriptionAccess({
    subscription: inGrace,
    settings: { ...settings, automatic_service_block: true },
    today: '2027-02-10',
  }), { allowed: true, readOnly: false });
  assert.deepEqual(getSubscriptionAccess({
    subscription: inGrace,
    settings: { ...settings, automatic_service_block: true },
    today: '2027-02-11',
  }), { allowed: false, readOnly: false });
});

test('suspended service stays blocked even during an otherwise valid term', () => {
  assert.deepEqual(getSubscriptionAccess({
    subscription: { ...subscription, service_status: 'suspended' },
    settings,
    today,
  }), { allowed: false, readOnly: false });
});

test('scheduled restricted service remains read-only until its suspension date', () => {
  assert.deepEqual(getSubscriptionAccess({
    subscription: {
      ...subscription,
      service_status: 'scheduled_suspension',
      suspension_is_due: false,
      scheduled_service_status: 'restricted',
    },
    settings,
    today,
  }), { allowed: true, readOnly: true });
});

test('scheduled suspension blocks access once due or when its target is suspended', () => {
  for (const scheduled of [
    { suspension_is_due: true, scheduled_service_status: 'active' },
    { suspension_is_due: false, scheduled_service_status: 'suspended' },
  ]) {
    assert.deepEqual(getSubscriptionAccess({
      subscription: {
        ...subscription,
        service_status: 'scheduled_suspension',
        ...scheduled,
      },
      settings,
      today,
    }), { allowed: false, readOnly: false });
  }
});

test('automatic service blocking can be disabled for overdue subscriptions', () => {
  assert.deepEqual(getSubscriptionAccess({
    subscription: {
      ...subscription,
      subscription_status: 'past_due',
      current_period_end: '2027-01-14',
    },
    settings: { ...settings, automatic_service_block: false },
    today,
  }), { allowed: true, readOnly: false });
  assert.deepEqual(getSubscriptionAccess({
    subscription: {
      ...subscription,
      subscription_status: 'past_due',
      current_period_end: '2027-01-14',
    },
    settings: { ...settings, automatic_service_block: true },
    today,
  }), { allowed: false, readOnly: false });
});
