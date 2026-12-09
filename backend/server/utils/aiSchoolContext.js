import { getControlPostgresPool } from '../db.js';

export const getAiSchoolContext = async (auth = {}) => {
  const schoolId = String(auth.schoolId || auth.tenantId || '').trim();
  const schoolCode = String(auth.schoolCode || '').trim();
  if (!schoolId || !schoolCode) {
    throw Object.assign(new Error('Authenticated school context is required for AI.'), {
      statusCode: 401,
    });
  }

  const result = await getControlPostgresPool().query(`
    SELECT s.school_name, s.school_code, s.address,
           COALESCE(NULLIF(BTRIM(p.ai_display_name), ''), s.school_name) AS ai_display_name,
           COALESCE(p.website, '') AS website
    FROM public.era_schools s
    LEFT JOIN public.era_school_management_profiles p ON p.school_id = s.id
    WHERE s.id = $1
      AND lower(s.school_code) = lower($2)
      AND s.application_status = 'approved'
    LIMIT 1
  `, [schoolId, schoolCode]);
  const school = result.rows[0];
  if (!school) {
    throw Object.assign(new Error('The authenticated school identity could not be verified.'), {
      statusCode: 403,
    });
  }

  return {
    id: schoolId,
    code: school.school_code,
    registeredName: school.school_name,
    name: school.ai_display_name,
    website: school.website,
    websiteUrl: school.website,
    address: school.address || '',
  };
};
