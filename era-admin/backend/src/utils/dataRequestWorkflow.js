const transitions = {
  new: new Set(['verification', 'assigned', 'rejected', 'cancelled']),
  verification: new Set(['assigned', 'pending_approval', 'rejected', 'cancelled', 'on_hold']),
  assigned: new Set(['pending_approval', 'data_collection', 'waiting_for_school', 'on_hold', 'rejected', 'cancelled']),
  pending_approval: new Set(['approved', 'rejected']),
  approved: new Set(['assigned', 'data_collection', 'cancelled']),
  data_collection: new Set(['processing', 'waiting_for_school', 'on_hold', 'cancelled']),
  processing: new Set(['validation', 'on_hold', 'cancelled']),
  validation: new Set(['execution', 'processing', 'on_hold']),
  execution: new Set(['verification_complete', 'on_hold']),
  verification_complete: new Set(['completed', 'processing']),
  waiting_for_school: new Set(['assigned', 'data_collection', 'cancelled']),
  on_hold: new Set(['assigned', 'data_collection', 'processing', 'cancelled']),
  completed: new Set(['closed', 'verification']),
  rejected: new Set(['verification']),
  cancelled: new Set(['verification']),
  closed: new Set(['verification']),
};

const reasonRequiredStatuses = new Set(['rejected', 'cancelled', 'on_hold', 'waiting_for_school']);

export const getDataRequestTransitionError = ({
  currentStatus,
  nextStatus,
  approvalStatus,
  reason = '',
}) => {
  if (!transitions[currentStatus]?.has(nextStatus)) {
    return `Cannot transition a request from ${currentStatus} to ${nextStatus}.`;
  }
  if (['data_collection', 'processing', 'validation', 'execution'].includes(nextStatus)) {
    if (approvalStatus === 'pending') {
      return 'This request must be approved before data processing can begin.';
    }
    if (approvalStatus === 'rejected') {
      return 'This request was rejected during approval and cannot enter data processing.';
    }
  }
  if (nextStatus === 'verification' && approvalStatus === 'rejected') {
    return 'An approval-rejected request cannot be reopened; create a new request.';
  }
  const reopening = nextStatus === 'verification' &&
    ['completed', 'rejected', 'cancelled', 'closed'].includes(currentStatus);
  if ((reasonRequiredStatuses.has(nextStatus) || reopening) && reason.trim().length < 8) {
    return 'Provide a reason of at least 8 characters for this transition.';
  }
  return null;
};

export const dataRequestStatuses = Object.freeze([...Object.keys(transitions)]);
