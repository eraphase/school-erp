import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

dotenv.config({ path: resolve(backendRoot, '.env') });
if (process.env.ERA_DESKTOP_MODE !== 'true' && process.env.ERP_HOSTED_DATABASE !== 'true') {
  dotenv.config({ path: resolve(backendRoot, '..', '.env.local'), override: true });
  if (
    process.env.ERP_PHASE_CAPTURE_SOURCE_DATABASE_URL === 'true' &&
    !process.env.SOURCE_DATABASE_URL &&
    process.env.DATABASE_URL
  ) {
    process.env.SOURCE_DATABASE_URL = process.env.DATABASE_URL;
  }
  if (process.env.LOCALAPPDATA) {
    dotenv.config({
      path: resolve(process.env.LOCALAPPDATA, 'MGPS-ERP', 'backend.env'),
      override: true,
    });
    dotenv.config({
      path: resolve(process.env.LOCALAPPDATA, 'ERP-PHASE-SCHOOL', 'backend.env'),
      override: true,
    });
  }
  // Project-specific settings take precedence over machine-wide defaults.
  dotenv.config({ path: resolve(backendRoot, '.env.local'), override: true });
  if (process.env.ERP_PHASE_ENV_FILE) {
    dotenv.config({
      path: resolve(process.env.ERP_PHASE_ENV_FILE),
      override: true,
    });
  }
}
