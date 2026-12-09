export const validateSchoolAiProfile = ({ schoolName, schoolWebsite = '' } = {}) => {
  const normalizedName = String(schoolName || '').trim();
  let normalizedWebsite = String(schoolWebsite || '').trim();

  if (!normalizedName || normalizedName.length > 160) {
    throw Object.assign(new Error('Enter a school name up to 160 characters.'), { statusCode: 400 });
  }
  if (normalizedWebsite.length > 2048) {
    throw Object.assign(new Error('The school website must be 2048 characters or fewer.'), {
      statusCode: 400,
    });
  }

  if (normalizedWebsite && !/^https?:\/\//i.test(normalizedWebsite)) {
    normalizedWebsite = `https://${normalizedWebsite}`;
  }
  if (normalizedWebsite) {
    try {
      const websiteUrl = new URL(normalizedWebsite);
      if (!['http:', 'https:'].includes(websiteUrl.protocol) || !websiteUrl.hostname.includes('.')) {
        throw new Error('invalid website');
      }
    } catch {
      throw Object.assign(new Error('Enter a valid website URL, or leave it blank.'), {
        statusCode: 400,
      });
    }
  }

  return { schoolName: normalizedName, schoolWebsite: normalizedWebsite };
};
