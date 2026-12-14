import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { getMigrationDatabaseConfig } from '../src/config/env.js';

const email = String(process.argv[2] || '').trim().toLowerCase();
const firstName = String(process.argv[3] || '').trim();
const lastName = String(process.argv[4] || '').trim();
const mobileNumber = String(process.argv[5] || '').trim() || null;
const address = String(process.argv[6] || '').trim() || null;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const mobileNumberPattern = /^[+0-9().\-\s]{6,30}$/;
const { Pool } = pg;
let migrationPool;

if (
  email.length > 254 ||
  !emailPattern.test(email) ||
  firstName.length < 1 ||
  firstName.length > 100 ||
  lastName.length < 1 ||
  lastName.length > 100 ||
  (mobileNumber && !mobileNumberPattern.test(mobileNumber)) ||
  (address && address.length > 500)
) {
  console.error('Usage: npm run admin:bootstrap-owner -- admin@example.com FirstName LastName [mobileNumber] [address]');
  process.exitCode = 1;
} else {
  try {
    const { migrationDatabaseUrl } = getMigrationDatabaseConfig();
    migrationPool = new Pool({
      connectionString: migrationDatabaseUrl,
      max: 1,
      connectionTimeoutMillis: 8_000,
    });
    const client = await migrationPool.connect();
    try {
      await client.query('BEGIN');
      const owner = await client.query(
        `SELECT e.email
         FROM public.era_admin_employee_roles er
         JOIN public.era_admin_roles r ON r.id = er.role_id
         JOIN public.era_admin_employees e ON e.id = er.employee_id
         WHERE r.role_key = 'platform-owner'
           AND e.account_status = 'active'
           AND e.employment_status = 'active'
         FOR UPDATE OF e`,
      );
      if (owner.rows.some((row) => row.email !== email)) {
        throw new Error('An active Platform Owner is already assigned to another employee.');
      }

      await client.query(
        `INSERT INTO public.era_admin_allowed_emails (email, is_active)
         VALUES ($1, TRUE)
         ON CONFLICT (email) DO UPDATE
         SET is_active = TRUE, updated_at = now()`,
        [email],
      );
      const sequence = await client.query(
        `SELECT nextval('public.era_admin_employee_number_seq') AS value`,
      );
      const employeeNumber = `ERA-${String(sequence.rows[0].value).padStart(6, '0')}`;
      const employee = await client.query(
        `INSERT INTO public.era_admin_employees
           (id, employee_number, email, first_name, last_name, mobile_number, address,
            account_status, employment_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', 'active')
         ON CONFLICT (email) DO UPDATE
         SET first_name = EXCLUDED.first_name,
             last_name = EXCLUDED.last_name,
             mobile_number = COALESCE(EXCLUDED.mobile_number, era_admin_employees.mobile_number),
             address = COALESCE(EXCLUDED.address, era_admin_employees.address),
             account_status = 'active',
             employment_status = 'active',
             deactivated_at = NULL,
             updated_at = now()
         RETURNING id, employee_number`,
        [randomUUID(), employeeNumber, email, firstName, lastName, mobileNumber, address],
      );
      const platformOwner = await client.query(
        `SELECT id FROM public.era_admin_roles WHERE role_key = 'platform-owner' AND is_active = TRUE`,
      );
      if (!platformOwner.rowCount) throw new Error('Platform Owner role is not initialized.');
      await client.query(
        `INSERT INTO public.era_admin_employee_roles (employee_id, role_id)
         VALUES ($1, $2)
         ON CONFLICT (employee_id, role_id) DO NOTHING`,
        [employee.rows[0].id, platformOwner.rows[0].id],
      );
      await client.query(
        `INSERT INTO public.era_admin_activity_logs
           (id, actor_employee_id, actor_email, action, target_resource, target_id,
            new_values, reason, result)
         VALUES ($1, $2, $3, 'bootstrap.platform_owner', 'employee', $4,
                 $5::jsonb, 'Initial Team & Access account setup', 'success')`,
        [
          randomUUID(),
          employee.rows[0].id,
          email,
          employee.rows[0].id,
          JSON.stringify({ employeeNumber: employee.rows[0].employee_number, role: 'platform-owner' }),
        ],
      );
      await client.query('COMMIT');
      console.log('Initial employee is ready as Platform Owner. Sign-in remains email + OTP.');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Could not bootstrap the Platform Owner.', {
      name: error.name,
      code: error.code,
      message: error.message,
    });
    process.exitCode = 1;
  }
}

if (migrationPool) await migrationPool.end();
