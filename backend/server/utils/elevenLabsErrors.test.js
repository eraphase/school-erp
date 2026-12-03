import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createElevenLabsHttpError,
  createElevenLabsNetworkError,
} from './elevenLabsErrors.js';

test('ElevenLabs authentication failures are actionable without exposing credentials', () => {
  const error = createElevenLabsHttpError(401);

  assert.equal(error.statusCode, 400);
  assert.equal(error.code, 'ELEVENLABS_AUTH_REJECTED');
  assert.equal(error.providerStatus, 401);
  assert.equal(error.exposeToClient, true);
  assert.match(error.message, /API key or its permissions/);
  assert.doesNotMatch(error.message, /secret|token value/i);
});

test('ElevenLabs rate limits retain their response status', () => {
  const error = createElevenLabsHttpError(429);

  assert.equal(error.statusCode, 429);
  assert.equal(error.code, 'ELEVENLABS_RATE_OR_USAGE_LIMIT');
});

test('phone-number import rejection explains provider prerequisites without exposing credentials', () => {
  const error = createElevenLabsHttpError(422, { phoneNumberImport: true });

  assert.equal(error.statusCode, 422);
  assert.equal(error.code, 'ELEVENLABS_PHONE_NUMBER_IMPORT_REJECTED');
  assert.equal(error.providerStatus, 422);
  assert.match(error.message, /active, voice-enabled number/);
  assert.match(error.message, /same account/);
  assert.doesNotMatch(error.message, /AC[a-f\d]{32}|token value/i);
});

test('network failures distinguish uncertain batch submission from key validation', () => {
  const keyError = createElevenLabsNetworkError({ code: 'ENOTFOUND' }, false);
  const callError = createElevenLabsNetworkError({ name: 'TimeoutError' }, true);

  assert.equal(keyError.code, 'ENOTFOUND');
  assert.equal(keyError.outcomeUnknown, false);
  assert.match(keyError.message, /api\.elevenlabs\.io/);
  assert.equal(callError.outcomeUnknown, true);
  assert.match(callError.message, /dashboard before retrying/);
});
