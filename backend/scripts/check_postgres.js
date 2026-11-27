import '../server/utils/loadEnv.js';
import { closePostgres, connectPostgres, getDbStatus } from '../server/db.js';

(async () => {
  try {
    await connectPostgres();
    console.log('PostgreSQL status after connect:', getDbStatus());
  } finally {
    await closePostgres();
  }
})();
