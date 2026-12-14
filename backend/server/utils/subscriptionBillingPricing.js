export const BILLING_CYCLES = ['monthly', 'quarterly', 'half_yearly', 'yearly', 'custom'];

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isValidPaiseAmount = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= 10_000_000_000_000;

export const parseBillingPrices = (value) => {
  if (!isPlainObject(value)) return null;

  const cycles = new Set(BILLING_CYCLES);
  const entries = Object.entries(value);
  if (!entries.length || entries.some(([cycle]) => !cycles.has(cycle))) return null;

  const prices = {};
  for (const [cycle, price] of entries) {
    if (!isPlainObject(price) || !isValidPaiseAmount(price.amountPaise)) return null;

    const parsedPrice = { amountPaise: price.amountPaise };
    if (price.setupAmountPaise !== undefined) {
      if (!isValidPaiseAmount(price.setupAmountPaise)) return null;
      parsedPrice.setupAmountPaise = price.setupAmountPaise;
    }

    if (cycle === 'custom') {
      if (!Number.isInteger(price.termDays) || price.termDays < 1 || price.termDays > 3650) return null;
      parsedPrice.termDays = price.termDays;
    }

    prices[cycle] = parsedPrice;
  }
  return prices;
};

export const getInitialChargeAmount = (price) =>
  price?.setupAmountPaise ?? price?.amountPaise;
