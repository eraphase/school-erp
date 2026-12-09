import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSchoolIdentityReply,
  isSchoolIdentityQuestion,
} from './schoolAiIdentity.js';

test('recognizes school identity questions in English, Hinglish, and Hindi', () => {
  for (const question of [
    'Who are you?',
    'Which school are you for?',
    'aap kis school ke AI ho?',
    'तुम कौन हो?',
    'स्कूल का नाम क्या है?',
  ]) {
    assert.equal(isSchoolIdentityQuestion(question), true, question);
  }

  assert.equal(isSchoolIdentityQuestion('How many students are in class 8?'), false);
});

test('builds the identity answer from the authenticated portal school', () => {
  assert.equal(
    buildSchoolIdentityReply({ name: 'Takshila Public School', code: 'TPS-001' }),
    'I am IRIS, the AI assistant for Takshila Public School (school code TPS-001).'
  );
});
