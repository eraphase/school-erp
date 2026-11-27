const fs = require('node:fs');
const path = require('node:path');
const { createPublicKey } = require('node:crypto');

const desktopDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(desktopDir, '..');
const frontendDir = path.join(repoDir, 'frontend');
const backendDir = path.join(repoDir, 'backend');
const runtimeDir = path.join(desktopDir, 'runtime');
const isProductionBuild = process.argv.includes('--production');
const licenseServer = String(process.env.ERA_DESKTOP_LICENSE_SERVER || '').trim();
const publicKeyBase64 = String(process.env.ERA_DESKTOP_LICENSE_PUBLIC_KEY || '').trim();

if (!licenseServer || !publicKeyBase64) {
  throw new Error('Set ERA_DESKTOP_LICENSE_SERVER and ERA_DESKTOP_LICENSE_PUBLIC_KEY before building the desktop runtime.');
}

let serverUrl;
try {
  serverUrl = new URL(licenseServer);
} catch {
  throw new Error('ERA_DESKTOP_LICENSE_SERVER must be a valid HTTPS URL.');
}
const isLocalDevelopmentServer = !isProductionBuild &&
  serverUrl.protocol === 'http:' &&
  ['localhost', '127.0.0.1'].includes(serverUrl.hostname);
if (serverUrl.protocol !== 'https:' && !isLocalDevelopmentServer) {
  throw new Error('Desktop releases require an HTTPS licensing server. HTTP localhost is allowed only for development builds.');
}
if (serverUrl.username || serverUrl.password || serverUrl.search || serverUrl.hash) {
  throw new Error('ERA_DESKTOP_LICENSE_SERVER must not contain credentials, query parameters, or a fragment.');
}

let publicKey;
try {
  publicKey = createPublicKey(Buffer.from(publicKeyBase64, 'base64'));
} catch {
  throw new Error('ERA_DESKTOP_LICENSE_PUBLIC_KEY must contain a base64-encoded public PEM key.');
}
if (publicKey.asymmetricKeyType !== 'ed25519') {
  throw new Error('ERA_DESKTOP_LICENSE_PUBLIC_KEY must be an Ed25519 public key.');
}
const licenseConfig = {
  server: serverUrl.toString().replace(/\/$/, ''),
  publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString('base64'),
};

fs.rmSync(runtimeDir, { recursive: true, force: true });
fs.mkdirSync(path.join(runtimeDir, 'backend', 'scripts'), { recursive: true });
fs.mkdirSync(path.join(runtimeDir, 'frontend'), { recursive: true });
fs.writeFileSync(
  path.join(runtimeDir, 'desktop-license-config.json'),
  `${JSON.stringify(licenseConfig, null, 2)}\n`,
  { mode: 0o600 }
);
fs.cpSync(path.join(backendDir, 'server'), path.join(runtimeDir, 'backend', 'server'), {
  recursive: true,
});
fs.copyFileSync(
  path.join(backendDir, 'package.json'),
  path.join(runtimeDir, 'backend', 'package.json')
);
fs.copyFileSync(
  path.join(backendDir, 'scripts', 'initializeEmptyPostgresSchema.js'),
  path.join(runtimeDir, 'backend', 'scripts', 'initializeEmptyPostgresSchema.js')
);
fs.cpSync(
  path.join(frontendDir, 'dist'),
  path.join(runtimeDir, 'frontend', 'dist'),
  { recursive: true }
);
