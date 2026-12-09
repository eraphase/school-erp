const identityQuestionPatterns = [
  /\bwho\s+(?:are|am)\s+you\b/i,
  /\bwhich\s+school\b/i,
  /\bwhat\s+school\b/i,
  /\b(?:your|the)\s+school\s+name\b/i,
  /\bwho\s+do\s+you\s+(?:represent|serve)\b/i,
  /\bare\s+you\s+(?:google|gemini)(?:\s+ai)?\b/i,
  /\b(?:aap|ap|tum|tu)\s+(?:kaun|kon|koun)\s+(?:ho|hain|hai)\b/i,
  /\b(?:aap|ap|tum|tu)\s+(?:kis|kaunse|konse|kaunsa|konsa)\s+school\b/i,
  /\b(?:aapka|apka|tumhara)\s+school\b/i,
  /\bschool\s+(?:ka\s+)?(?:naam|name)\s+(?:kya|kyaa)\b/i,
  /(?:आप|तुम)\s*(?:कौन|कौनसे|कौन-से)\s*(?:हो|हैं|है)/,
  /(?:किस|कौनसे|कौन-से)\s*स्कूल/,
  /स्कूल\s*(?:का|की)?\s*(?:नाम|नाव)/,
];

export const isSchoolIdentityQuestion = (message = '') =>
  identityQuestionPatterns.some((pattern) => pattern.test(String(message)));

export const buildSchoolIdentityReply = (school) =>
  `I am IRIS, the AI assistant for ${school.name} (school code ${school.code}).`;
