const createProviderError = ({ statusCode, code, providerStatus, message }) =>
  Object.assign(new Error(message), {
    statusCode,
    code,
    providerStatus,
    exposeToClient: true,
  });

export const createElevenLabsHttpError = (providerStatus, { phoneNumberImport = false } = {}) => {
  if (providerStatus === 401 || providerStatus === 403) {
    return createProviderError({
      statusCode: 400,
      code: 'ELEVENLABS_AUTH_REJECTED',
      providerStatus,
      message: `ElevenLabs rejected the API key or its permissions (HTTP ${providerStatus}). Check that the key is active and can access ElevenLabs Agents.`,
    });
  }
  if (providerStatus === 429) {
    return createProviderError({
      statusCode: 429,
      code: 'ELEVENLABS_RATE_OR_USAGE_LIMIT',
      providerStatus,
      message: 'ElevenLabs rate or usage limit reached. Check the school account plan and try again later.',
    });
  }
  if (providerStatus >= 500) {
    return createProviderError({
      statusCode: 502,
      code: 'ELEVENLABS_UPSTREAM_ERROR',
      providerStatus,
      message: `ElevenLabs returned a service error (HTTP ${providerStatus}). Try again later.`,
    });
  }
  if (phoneNumberImport && [400, 422].includes(providerStatus)) {
    return createProviderError({
      statusCode: 422,
      code: 'ELEVENLABS_PHONE_NUMBER_IMPORT_REJECTED',
      providerStatus,
      message: `ElevenLabs rejected the phone-number import (HTTP ${providerStatus}). Confirm this is an active, voice-enabled number in the selected provider account and that the SID and token belong to the same account. A personal SIM number cannot be imported as caller ID.`,
    });
  }
  return createProviderError({
    statusCode: 422,
    code: 'ELEVENLABS_REQUEST_REJECTED',
    providerStatus,
    message: `ElevenLabs rejected this request (HTTP ${providerStatus}). Check the account configuration and API access.`,
  });
};

export const createElevenLabsNetworkError = (error, isBatchSubmission) => {
  const rawCode = String(error?.cause?.code || error?.code || '');
  const code = /^[A-Z0-9_]{2,40}$/.test(rawCode) ? rawCode : 'ELEVENLABS_NETWORK_ERROR';
  const timedOut = error?.name === 'TimeoutError' || error?.cause?.name === 'TimeoutError';
  const message = isBatchSubmission
    ? 'The ERP could not confirm the response from ElevenLabs. Check the ElevenLabs account dashboard before retrying this campaign.'
    : `The ERP could not ${timedOut ? 'reach ElevenLabs before the request timed out' : 'connect to ElevenLabs'}. Check server internet access to api.elevenlabs.io and try again.`;
  return Object.assign(new Error(message), {
    statusCode: 502,
    code,
    providerStatus: null,
    exposeToClient: true,
    outcomeUnknown: isBatchSubmission,
  });
};
