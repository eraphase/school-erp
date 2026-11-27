// create_test_admin.js
// Run with: node scripts/create_test_admin.js
import '../server/utils/loadEnv.js';
import { closePostgres, connectPostgres } from '../server/db.js';
import User from '../server/models/User.js';
import { createPasswordHash } from '../server/utils/identity.js';

const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';
if (ADMIN_PASSWORD.length < 12) {
  console.error('Set TEST_ADMIN_PASSWORD to a temporary password with at least 12 characters.');
  process.exit(1);
}

async function main() {
  try {
    await connectPostgres();
    console.log('Connected to PostgreSQL');
    const username = 'ADM-001';
    const existing = await User.findOne({ username });
    if (existing) {
      console.log('Admin user already exists');
      return;
    }
    const password = ADMIN_PASSWORD;
    const admin = new User({
      username,
      role: 'admin',
      displayName: 'Test Admin',
      passwordHash: createPasswordHash(password),
      profile: { initialPassword: password },
    });
    await admin.save();
    console.log('Test admin user created');
  } catch (err) {
    console.error('Test admin setup failed:', err?.name || 'Unknown error');
  } finally {
    await closePostgres();
    console.log('Disconnected');
  }
}

main();
