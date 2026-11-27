const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const DATABASE_PORT = 5433;

const getVisualCppRuntimeDirectory = (systemRoot, processArchitecture) =>
  path.join(systemRoot, processArchitecture === 'ia32' ? 'System32' : 'SysWOW64');

const ensureVisualCppRuntime = async (installerPath) => {
  const systemDirectory = getVisualCppRuntimeDirectory(
    process.env.SystemRoot || 'C:\\Windows',
    process.arch
  );
  const runtimeFiles = ['msvcr120.dll', 'msvcp120.dll'];
  let runtimeIsInstalled = true;
  for (const file of runtimeFiles) {
    try {
      await fs.access(path.join(systemDirectory, file));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      runtimeIsInstalled = false;
      break;
    }
  }
  if (runtimeIsInstalled) return;
  if (!installerPath) throw new Error('The Microsoft Visual C++ 2013 runtime is missing from this computer.');

  const script = `
    $process = Start-Process -FilePath $env:ERA_VC_RUNTIME_PATH -ArgumentList @('/install', '/quiet', '/norestart') -Verb RunAs -Wait -PassThru
    if ($process.ExitCode -notin @(0, 3010, 1638)) { exit $process.ExitCode }
  `;
  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
      {
        windowsHide: true,
        timeout: 5 * 60 * 1000,
        env: { ...process.env, ERA_VC_RUNTIME_PATH: installerPath },
      }
    );
  } catch (error) {
    const details = error.stderr?.trim() || error.message;
    throw new Error(`Could not install the Microsoft Visual C++ 2013 runtime. Approve the Windows Administrator prompt and retry. ${details}`);
  }

  for (const file of runtimeFiles) {
    try {
      await fs.access(path.join(systemDirectory, file));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new Error('The Microsoft Visual C++ 2013 runtime was not installed successfully.');
    }
  }
};

const postgresEnvironment = (binariesDirectory) => ({
  ...process.env,
  PATH: `${binariesDirectory};${path.join(binariesDirectory, '..', 'lib')};${process.env.PATH || ''}`,
});

const runPostgresCommand = async (executable, args, options = {}) => {
  try {
    const result = await execFileAsync(executable, args, {
      cwd: path.dirname(executable),
      env: postgresEnvironment(path.dirname(executable)),
      windowsHide: true,
      timeout: options.timeout || 120000,
    });
    return result.stdout.trim();
  } catch (error) {
    const details = error.stderr?.trim() || error.stdout?.trim() || error.message;
    throw new Error(details || 'The bundled PostgreSQL operation failed.');
  }
};

const startBundledPostgres = async ({
  dataDirectory,
  binariesDirectory,
  password,
  visualCppRuntimeInstaller,
}) => {
  if (!password) throw new Error('The bundled PostgreSQL password is not available.');

  const initdbPath = path.join(binariesDirectory, 'initdb.exe');
  const pgCtlPath = path.join(binariesDirectory, 'pg_ctl.exe');
  const dataPath = path.join(dataDirectory, 'postgresql', 'data');
  const passwordFile = path.join(dataDirectory, 'postgresql', 'setup-password.tmp');
  const logPath = path.join(dataDirectory, 'postgresql', 'server.log');
  await fs.mkdir(path.dirname(dataPath), { recursive: true });
  await ensureVisualCppRuntime(visualCppRuntimeInstaller);

  let initialized = false;
  try {
    await fs.access(path.join(dataPath, 'PG_VERSION'));
    initialized = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  if (!initialized) {
    await fs.rm(passwordFile, { force: true });
    await fs.writeFile(passwordFile, `${password}\n`, { flag: 'wx', mode: 0o600 });
    try {
      await runPostgresCommand(initdbPath, [
        '-D', dataPath,
        '-U', 'postgres',
        '--pwfile', passwordFile,
        '--encoding=UTF8',
        '--auth-local=trust',
        '--auth-host=md5',
      ], { timeout: 5 * 60 * 1000 });
    } finally {
      await fs.rm(passwordFile, { force: true });
    }
  }

  try {
    await runPostgresCommand(pgCtlPath, ['-D', dataPath, 'status'], { timeout: 15000 });
    return true;
  } catch (error) {
    if (/server is running/i.test(error.message)) return true;
    if (!/no server running|could not open PID file/i.test(error.message)) throw error;
  }

  const options = [
    '-h 127.0.0.1',
    `-p ${DATABASE_PORT}`,
    '-c shared_buffers=64MB',
    '-c max_connections=30',
    '-c work_mem=4MB',
    '-c maintenance_work_mem=32MB',
  ].join(' ');
  await runPostgresCommand(
    pgCtlPath,
    ['-D', dataPath, '-l', logPath, '-o', options, '-w', 'start'],
    { timeout: 120000 }
  );
  return true;
};

const stopBundledPostgres = async ({ dataDirectory, binariesDirectory }) => {
  const pgCtlPath = path.join(binariesDirectory, 'pg_ctl.exe');
  const dataPath = path.join(dataDirectory, 'postgresql', 'data');
  try {
    await fs.access(path.join(dataPath, 'PG_VERSION'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  await runPostgresCommand(
    pgCtlPath,
    ['-D', dataPath, '-m', 'fast', '-w', 'stop'],
    { timeout: 45000 }
  );
};

module.exports = {
  getVisualCppRuntimeDirectory,
  startBundledPostgres,
  stopBundledPostgres,
};
