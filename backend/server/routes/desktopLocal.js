import express from 'express';
import { desktopLicenseManager, isLicensedDesktop } from '../utils/desktopLicense.js';

const router = express.Router();
router.use((_req, res, next) => isLicensedDesktop() ? next() : res.sendStatus(404));
router.get('/status', (_req, res) => {
  try { res.json(desktopLicenseManager().status()); }
  catch (e) { res.status(503).json({ message: e.message }); }
});
router.post('/refresh', async (_req, res) => {
  try { res.json(await desktopLicenseManager().refresh()); }
  catch (e) { res.status(e.statusCode || 503).json({ message: e.message }); }
});
export default router;
