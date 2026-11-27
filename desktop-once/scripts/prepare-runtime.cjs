const fs = require('node:fs');
const path = require('node:path');

const desktopDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(desktopDir, '..');
const frontendDir = path.join(repoDir, 'frontend');
const backendDir = path.join(repoDir, 'backend');
const runtimeDir = path.join(desktopDir, 'runtime');
fs.rmSync(runtimeDir, { recursive: true, force: true });
fs.mkdirSync(path.join(runtimeDir, 'backend', 'scripts'), { recursive: true });
fs.mkdirSync(path.join(runtimeDir, 'frontend'), { recursive: true });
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
