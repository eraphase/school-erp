import './server/utils/loadEnv.js';
import { closePostgres, connectPostgres } from './server/db.js';
import User from './server/models/User.js';

const clearDeviceRestrictions = async () => {
  await connectPostgres();
  const admin = await User.findOne({ username: 'ADM-001' });
  if (!admin) {
    console.log('Admin account was not found.');
    return;
  }

  const profile = admin.profile || {};
  delete profile.assignedHardwareId;
  delete profile.hardwareDeviceId;
  delete profile.deviceId;
  delete profile.pendingDeviceApproval;
  admin.profile = profile;
  await admin.save();
  console.log('Success! Admin device restrictions and pending approvals have been cleared.');
};

try {
  await clearDeviceRestrictions();
} catch (error) {
  console.error('Device restriction update failed:', error?.name || 'Unknown error');
  process.exitCode = 1;
} finally {
  await closePostgres();
}
