const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const desktopDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(desktopDir, '..');
const frontendDir = path.join(repoDir, 'frontend');
const backendDir = path.join(repoDir, 'backend');
const runtimeDir = path.join(desktopDir, 'runtime');
const installerDir = path.join(desktopDir, 'installers');
const runtimeBackendDir = path.join(runtimeDir, 'backend');
fs.rmSync(runtimeDir, { recursive: true, force: true });
fs.mkdirSync(path.join(runtimeBackendDir, 'scripts'), { recursive: true });
fs.mkdirSync(path.join(runtimeDir, 'frontend'), { recursive: true });
fs.cpSync(path.join(backendDir, 'server'), path.join(runtimeDir, 'backend', 'server'), {
  recursive: true,
});
fs.copyFileSync(
  path.join(backendDir, 'package.json'),
  path.join(runtimeBackendDir, 'package.json')
);
fs.copyFileSync(
  path.join(backendDir, 'package-lock.json'),
  path.join(runtimeBackendDir, 'package-lock.json')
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
fs.cpSync(path.join(installerDir, 'runtime-node'), path.join(runtimeDir, 'node'), {
  recursive: true,
});
fs.cpSync(path.join(installerDir, 'runtime-postgresql'), path.join(runtimeDir, 'postgresql'), {
  recursive: true,
});
fs.copyFileSync(
  path.join(installerDir, 'vcredist-12.0.40664-x86.exe'),
  path.join(runtimeDir, 'vcredist_x86.exe')
);

execFileSync(
  process.env.ComSpec || 'cmd.exe',
  ['/d', '/s', '/c', 'npm ci --omit=dev --ignore-scripts'],
  { cwd: runtimeBackendDir, stdio: 'inherit' }
);
