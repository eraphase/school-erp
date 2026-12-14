const toPaise = (amount) => Math.max(0, Math.round(Number(amount || 0) * 100));

const validateAmount = (amountPaise) => {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw Object.assign(new Error('Payment amount must be a positive whole number of paise.'), { status: 400 });
  }
};

const getPendingPaise = (entry = {}) =>
  Math.max(0, toPaise(entry.assigned) - toPaise(entry.paid));

export const allocateSingleChildPayment = (account, className, amountPaise) => {
  validateAmount(amountPaise);
  const entry = account?.ledger?.find(
    (row) => String(row.className || '').toLowerCase() === String(className || '').trim().toLowerCase()
  );
  if (!entry) {
    throw Object.assign(new Error('Fee ledger entry was not found for the selected class.'), { status: 404 });
  }
  if (amountPaise > getPendingPaise(entry)) {
    throw Object.assign(new Error('Payment amount cannot exceed the selected class balance.'), { status: 400 });
  }
  return [{
    admissionNumber: account.admissionNumber,
    studentName: account.studentName,
    className: entry.className,
    amountPaise,
  }];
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
