import '../server/utils/loadEnv.js';
import { randomUUID } from 'node:crypto';
import {
  closePostgres,
  connectPostgres,
  getControlPostgresPool,
  getPostgresPool,
} from '../server/db.js';
import { ensureEraAdminSchema } from '../server/routes/eraAdmin.js';
import { withSchoolId } from '../server/utils/tenantContext.js';
import { ensureSharedSchoolSchema } from '../server/utils/sharedSchoolSchema.js';
import User from '../server/models/User.js';

process.env.PG_POOL_MAX = '1';

const testName = `tenant-isolation-${randomUUID()}`;
const testUsername = `ISO-${randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase()}`;
const schools = [
  { id: randomUUID(), schoolCode: `TEST-A-${randomUUID().slice(0, 8).toUpperCase()}` },
  { id: randomUUID(), schoolCode: `TEST-B-${randomUUID().slice(0, 8).toUpperCase()}` },
];
const categoryIds = schools.map(() => randomUUID());

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const createSchool = async ({ id, schoolCode }) =>
  getControlPostgresPool().query(
    `INSERT INTO public.era_schools (
       id, school_name, admin_name, admin_email, admin_phone, city, state,
       module_ids, assigned_module_ids, billing_period, application_status,
       subscription_status, school_code, slug
     ) VALUES (
       $1, $2, 'Isolation Test', $3, '0000000000', 'Local', 'Test',
       ARRAY['default']::text[], ARRAY['default']::text[], 'monthly', 'approved',
       'unpaid', $4, $5
     )`,
    [
      id,
      `Tenant isolation test ${schoolCode}`,
      `${schoolCode.toLowerCase()}@example.invalid`,
      schoolCode,
      schoolCode.toLowerCase(),
    ]
  );

const insertCategory = async (school, id) =>
  withSchoolId(school.id, () => getPostgresPool().query(
    `INSERT INTO public.stock_categories (id, name, created_by)
     VALUES ($1, $2, 'tenant-isolation-test')
     RETURNING school_id`,
    [id, testName]
  ));

const cleanup = async () => {
  const cleanupErrors = [];
  for (let index = 0; index < schools.length; index += 1) {
    try {
      await withSchoolId(schools[index].id, () =>
        Promise.all([
          getPostgresPool().query(
            'DELETE FROM public.stock_categories WHERE id = $1',
            [categoryIds[index]]
          ),
          User.deleteOne({ username: testUsername }),
        ])
      );
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  try {
    await getControlPostgresPool().query(
      'DELETE FROM public.era_schools WHERE id = ANY($1::uuid[])',
      [schools.map(({ id }) => id)]
    );
  } catch (error) {
    cleanupErrors.push(error);
  }
  return cleanupErrors;
};

let testError;
try {
  await ensureEraAdminSchema();
  await connectPostgres();
  await ensureSharedSchoolSchema();

  for (const school of schools) await createSchool(school);
  const inserted = await Promise.all(
    schools.map((school, index) => insertCategory(school, categoryIds[index]))
  );
  assert(
    inserted.every((result, index) => result.rows[0].school_id === schools[index].id),
    'Tenant INSERT did not use the active school_id.'
  );
  const insertedUsers = await Promise.all(schools.map((school) => withSchoolId(school.id, () =>
    User.create({
      username: testUsername,
      role: 'admin',
      passwordHash: 'tenant-isolation-test-only',
      displayName: 'Tenant isolation test',
    })
  )));

  for (let index = 0; index < schools.length; index += 1) {
    const ownRows = await withSchoolId(schools[index].id, () =>
      getPostgresPool().query(
        'SELECT id FROM public.stock_categories WHERE name = $1',
        [testName]
      )
    );
    const otherRows = await withSchoolId(schools[index].id, () =>
      getPostgresPool().query(
        'SELECT id FROM public.stock_categories WHERE id = $1',
        [categoryIds[1 - index]]
      )
    );
    assert(ownRows.rowCount === 1, `School ${index + 1} could not read its own row.`);
    assert(ownRows.rows[0].id === categoryIds[index], `School ${index + 1} read another row.`);
    assert(otherRows.rowCount === 0, `School ${index + 1} could read another school's row.`);
    const ownUser = await withSchoolId(schools[index].id, () =>
      User.findOne({ username: testUsername }).lean()
    );
    const rawUser = await withSchoolId(schools[index].id, () =>
      getPostgresPool().query(
        `SELECT username, school_id, legacy_document->>'username' AS document_username
         FROM public.users WHERE username = $1`,
        [testUsername]
      )
    );
    assert(
      rawUser.rowCount === 1 && rawUser.rows[0].school_id === schools[index].id,
      `School ${index + 1} could not read its raw user row.`
    );
    assert(
      ownUser?.username === testUsername &&
        String(ownUser._id) === String(insertedUsers[index]._id),
      `School ${index + 1} model query did not hydrate its user row; raw rows=${rawUser.rowCount}, document username=${rawUser.rows[0]?.document_username ?? 'missing'}.`
    );
    const otherUser = await withSchoolId(schools[index].id, () =>
      User.findOne({ _id: insertedUsers[1 - index]._id }).lean()
    );
    assert(!otherUser, `School ${index + 1} could read another school's model row.`);
  }

  const unscopedRows = await getControlPostgresPool().query(
    'SELECT id FROM public.stock_categories WHERE name = $1',
    [testName]
  );
  assert(unscopedRows.rowCount === 0, 'An unscoped connection could read tenant rows.');
  assert(
    !(await User.findOne({ username: testUsername }).lean()),
    'An unscoped model query could read tenant users.'
  );

  const resetState = await getControlPostgresPool().query(
    "SELECT current_setting('app.school_id', true) AS school_id"
  );
  assert(
    !resetState.rows[0].school_id,
    'A released tenant connection retained its school_id setting.'
  );

  console.log('Shared-database tenant isolation verified: raw and model reads/writes, per-school uniqueness, and connection reset are school-scoped.');
} catch (error) {
  testError = error;
} finally {
  const cleanupErrors = await cleanup();
  await closePostgres();
  if (cleanupErrors.length) {
    console.error('Tenant isolation test cleanup failed:', cleanupErrors.map((error) => error.message));
    testError ||= cleanupErrors[0];
  }
}

if (testError) {
  console.error('Shared-database tenant isolation verification failed:', testError);
  process.exitCode = 1;
}
