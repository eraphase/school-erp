import './server/utils/loadEnv.js';
import { closePostgres, connectPostgres } from './server/db.js';
import User from './server/models/User.js';

try {
  await connectPostgres();
  const users = await User.find({}).select('username role isActive displayName profile').lean();
  const restrictedUsers = users.filter((user) => {
    const profile = user.profile || {};
    return Boolean(
      profile.assignedHardwareId ||
      profile.hardwareDeviceId ||
      profile.deviceId ||
      profile.pendingDeviceApproval
    );
  });
  console.log(`PostgreSQL connected. Total users: ${users.length}`);
  console.log(`Users with device restrictions or pending approvals: ${restrictedUsers.length}`);
} catch (error) {
  console.error('Database inspection failed:', error?.name || 'Unknown error');
  process.exitCode = 1;
} finally {
  await closePostgres();
}
