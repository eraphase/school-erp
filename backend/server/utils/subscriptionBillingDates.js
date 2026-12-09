const cycleMonths = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  yearly: 12,
};

export const isValidIsoDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export const addBillingDays = (date, days) => {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
};

export const getGracePeriodDates = (renewalDate, graceDays) => {
  if (!isValidIsoDate(renewalDate) || !Number.isInteger(graceDays) || graceDays < 1 || graceDays > 365) {
    throw new RangeError('A valid renewal date and grace-period length are required.');
  }
  return {
    startsOn: addBillingDays(renewalDate, 1),
    endsOn: addBillingDays(renewalDate, graceDays),
  };
};

export const getManualExtensionDates = (previousExpiry, durationDays) => {
  if (!isValidIsoDate(previousExpiry) || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) {
    throw new RangeError('A valid previous expiry and extension duration are required.');
  }
  const endsOn = addBillingDays(previousExpiry, durationDays);
  return {
    startsOn: addBillingDays(previousExpiry, 1),
    endsOn,
    nextBillingDate: addBillingDays(endsOn, 1),
  };
};

const addMonthsClamped = (date, months, billingAnchorDay) => {
  const source = new Date(`${date}T00:00:00.000Z`);
  const firstOfTarget = new Date(Date.UTC(
    source.getUTCFullYear(),
    source.getUTCMonth() + months,
    1,
  ));
  const lastDay = new Date(Date.UTC(
    firstOfTarget.getUTCFullYear(),
    firstOfTarget.getUTCMonth() + 1,
    0,
  )).getUTCDate();
  firstOfTarget.setUTCDate(Math.min(billingAnchorDay || source.getUTCDate(), lastDay));
  return firstOfTarget.toISOString().slice(0, 10);
};

export const getBillingPeriod = (startOn, cycle, customDays, billingAnchorDay) => {
  if (!isValidIsoDate(startOn)) throw new RangeError('A valid ISO start date is required.');
  const endExclusive = cycle === 'custom'
    ? Number.isInteger(customDays) && customDays >= 1 && customDays <= 3650
      ? addBillingDays(startOn, customDays)
      : null
    : cycleMonths[cycle]
      ? addMonthsClamped(startOn, cycleMonths[cycle], billingAnchorDay)
      : null;
  if (!endExclusive) throw new RangeError('The selected billing cycle is invalid.');
  return {
    startOn,
    endOn: addBillingDays(endExclusive, -1),
    nextBillingDate: endExclusive,
  };
};
