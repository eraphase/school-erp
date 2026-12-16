const toPaise = (amount) => Math.max(0, Math.round(Number(amount || 0) * 100));

const validateAmount = (amountPaise) => {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw Object.assign(new Error('Payment amount must be a positive whole number of paise.'), { status: 400 });
  }
};

const getPendingPaise = (entry = {}) =>
  Math.max(0, toPaise(entry.assigned) - toPaise(entry.paid));

export const sortFeeLedgerByClassOrder = (ledger, classOrder = []) => {
  const ranks = new Map(
    classOrder
      .map((className, index) => [String(className ?? '').trim().toLowerCase(), index])
      .filter(([className]) => className)
  );
  return (Array.isArray(ledger) ? ledger : [])
    .map((entry, index) => ({
      entry,
      index,
      rank: ranks.get(String(entry?.className ?? '').trim().toLowerCase()) ?? Number.MAX_SAFE_INTEGER,
    }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ entry }) => entry);
};

export const allocateSingleChildPayment = (account, amountPaise) => {
  validateAmount(amountPaise);
  const ledger = Array.isArray(account?.ledger) ? account.ledger : [];
  const totalPendingPaise = ledger.reduce((total, entry) => total + getPendingPaise(entry), 0);
  if (amountPaise > totalPendingPaise) {
    throw Object.assign(new Error("Payment amount cannot exceed the selected student's total outstanding balance."), { status: 400 });
  }

  let remainingPaise = amountPaise;
  const allocations = [];
  for (const entry of ledger) {
    if (remainingPaise <= 0) break;
    const appliedPaise = Math.min(remainingPaise, getPendingPaise(entry));
    if (appliedPaise <= 0) continue;
    allocations.push({
      admissionNumber: account.admissionNumber,
      studentName: account.studentName,
      className: entry.className,
      amountPaise: appliedPaise,
    });
    remainingPaise -= appliedPaise;
  }

  if (remainingPaise > 0) {
    throw Object.assign(new Error("The student's fee balances changed. Refresh the fee ledger and try again."), { status: 409 });
  }
  return allocations;
};

export const allocateEqualFamilyPayment = (accounts, amountPaise) => {
  validateAmount(amountPaise);
  if (!Array.isArray(accounts) || accounts.length < 2) {
    throw Object.assign(new Error('Sibling split payment requires at least two linked student profiles.'), { status: 400 });
  }

  const children = accounts.map((account) => ({
    account,
    pendingPaise: (account.ledger || []).reduce((total, entry) => total + getPendingPaise(entry), 0),
    allocatedPaise: 0,
  }));
  const totalPendingPaise = children.reduce((total, child) => total + child.pendingPaise, 0);
  if (amountPaise > totalPendingPaise) {
    throw Object.assign(new Error('Payment amount cannot exceed the total outstanding balance for these siblings.'), { status: 400 });
  }

  let remainingPaise = amountPaise;
  while (remainingPaise > 0) {
    const eligible = children.filter((child) => child.allocatedPaise < child.pendingPaise);
    if (!eligible.length) {
      throw Object.assign(new Error('The sibling fee balances changed. Refresh the fee ledger and try again.'), { status: 409 });
    }

    const evenShare = Math.floor(remainingPaise / eligible.length);
    const remainder = remainingPaise % eligible.length;
    let distributed = 0;
    eligible.forEach((child, index) => {
      const requested = evenShare + (index < remainder ? 1 : 0);
      const available = child.pendingPaise - child.allocatedPaise;
      const applied = Math.min(requested, available);
      child.allocatedPaise += applied;
      distributed += applied;
    });
    if (!distributed) {
      throw Object.assign(new Error('The sibling fee balances changed. Refresh the fee ledger and try again.'), { status: 409 });
    }
    remainingPaise -= distributed;
  }

  return children.flatMap(({ account, allocatedPaise }) => {
    let childRemaining = allocatedPaise;
    return (account.ledger || []).flatMap((entry) => {
      if (childRemaining <= 0) return [];
      const applied = Math.min(childRemaining, getPendingPaise(entry));
      if (!applied) return [];
      childRemaining -= applied;
      return [{
        admissionNumber: account.admissionNumber,
        studentName: account.studentName,
        className: entry.className,
        amountPaise: applied,
      }];
    });
  });
};
