const { randomBytes } = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { Pool } = require('pg');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');

const execFileAsync = promisify(execFile);
const POSTGRES_INSTALLER_URL =
  'https://sbp.enterprisedb.com/getfile.jsp?fileid=1260607';
const POSTGRES_INSTALLER_VERSION = '18.6';
const DATABASE_PORT = 5432;

const encodePowerShell = (script) =>
  Buffer.from(script, 'utf16le').toString('base64');

const runPowerShell = async (script, options = {}) => {
  try {
    const result = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encodePowerShell(script)],
      { windowsHide: true, timeout: options.timeout || 120000, env: options.env || process.env }
    );
    return result.stdout.trim();
  } catch (error) {
    const details = error.stderr?.trim() || error.message;
    throw new Error(details || 'A Windows PostgreSQL setup operation failed.');
  }
};

const getPostgresServices = async () => {
  const output = await runPowerShell(`
    $services = @(Get-CimInstance Win32_Service -Filter "Name LIKE 'postgresql%'" | Select-Object Name, State, PathName)
    ConvertTo-Json -Compress -InputObject $services
  `);
  if (!output) return [];
  const services = JSON.parse(output);
  return Array.isArray(services) ? services : [services];
};

const getDatabaseStatus = async () => {
  const services = await getPostgresServices();
  const probePool = new Pool({
    host: '127.0.0.1',
    port: DATABASE_PORT,
    user: 'postgres',
    database: 'postgres',
    connectionTimeoutMillis: 1000,
  });
  let serverResponding = false;
  try {
    const client = await probePool.connect();
    client.release();
    serverResponding = true;
  } catch (error) {
    serverResponding = error.code === '28P01' || error.code === '28000';
  } finally {
    await probePool.end();
  }
  return {
    installed: services.length > 0 || serverResponding,
    running: serverResponding || services.some((service) => service.State === 'Running'),
    serviceName: services.find((service) => service.State === 'Running')?.Name || services[0]?.Name || '',
  };
};

const startPostgresService = async (serviceName) => {
  if (!/^postgresql[\w-]*$/i.test(serviceName)) {
    throw new Error('The PostgreSQL service name is invalid.');
  }
  const script = `
    $serviceName = $args[0]
    $elevated = "Start-Service -Name '$serviceName'; (Get-Service -Name '$serviceName').WaitForStatus('Running', [TimeSpan]::FromSeconds(60))"
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($elevated))
    $process = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-NonInteractive', '-EncodedCommand', $encoded) -Verb RunAs -Wait -PassThru
    exit $process.ExitCode
  `;
  await runPowerShell(script.replace('$args[0]', `'${serviceName}'`), { timeout: 90000 });
};

const downloadInstaller = async (destination, onProgress) => {
  const response = await fetch(POSTGRES_INSTALLER_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(20 * 60 * 1000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`PostgreSQL installer download failed (HTTP ${response.status}).`);
  }
  const contentLength = Number(response.headers.get('content-length')) || 0;
  const maxBytes = 800 * 1024 * 1024;
  if (contentLength > maxBytes) {
    throw new Error('The PostgreSQL installer download is larger than expected.');
  }

  let downloaded = 0;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > maxBytes) {
        callback(new Error('The PostgreSQL installer download is larger than expected.'));
        return;
      }
      if (contentLength) {
        onProgress(
          Math.min(35, Math.floor((downloaded / contentLength) * 35)),
          'Downloading the official PostgreSQL installer…'
        );
      }
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(destination, { flags: 'wx' }));
};

const verifyInstallerSignature = async (installerPath) => {
  const output = await runPowerShell(`
    $signature = Get-AuthenticodeSignature -LiteralPath $args[0]
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'EnterpriseDB') {
      Write-Error 'The downloaded PostgreSQL installer signature is not valid or is not from EnterpriseDB.'
      exit 1
    }
    'verified'
  `.replace('$args[0]', `'${installerPath.replaceAll("'", "''")}'`));
  if (output !== 'verified') throw new Error('Could not verify the PostgreSQL installer signature.');
};

const installPostgres = async (temporaryDirectory, onProgress) => {
  const installerPath = path.join(temporaryDirectory, `postgresql-${POSTGRES_INSTALLER_VERSION}-windows-x64.exe`);
  const superuserPassword = randomBytes(36).toString('base64url');
  onProgress(1, 'Downloading the official PostgreSQL installer…');

  try {
    await downloadInstaller(installerPath, onProgress);
    onProgress(36, 'Verifying the PostgreSQL installer signature…');
    await verifyInstallerSignature(installerPath);
    onProgress(40, 'Installing PostgreSQL. Approve the Windows Administrator prompt if it appears…');

    await runPowerShell(`
      $installerPath = $env:ERA_POSTGRES_INSTALLER_PATH
      $superuserPassword = $env:ERA_POSTGRES_SUPERUSER_PASSWORD
      $installerArguments = @('--mode', 'unattended', '--unattendedmodeui', 'none', '--superpassword', $superuserPassword, '--serverport', '${DATABASE_PORT}')
      $process = Start-Process -FilePath $installerPath -ArgumentList $installerArguments -Verb RunAs -Wait -PassThru
      if ($process.ExitCode -ne 0) { exit $process.ExitCode }
    `, {
      timeout: 20 * 60 * 1000,
      env: {
        ...process.env,
        ERA_POSTGRES_INSTALLER_PATH: installerPath,
        ERA_POSTGRES_SUPERUSER_PASSWORD: superuserPassword,
      },
    });

    onProgress(90, 'PostgreSQL installed. Starting its database service…');
    const services = await getPostgresServices();
    const service = services.find((item) => item.State === 'Running') || services[0];
    if (service && service.State !== 'Running') {
      onProgress(93, 'Starting PostgreSQL. Approve the Windows Administrator prompt if it appears…');
      await startPostgresService(service.Name);
    }
    return { superuserPassword, serviceName: service?.Name || '' };
  } finally {
    await fsp.rm(installerPath, { force: true });
  }
};

const waitForPostgres = async (password) => {
  const deadline = Date.now() + 60000;
  let lastError;
  while (Date.now() < deadline) {
    const pool = new Pool({
      host: '127.0.0.1',
      port: DATABASE_PORT,
      user: 'postgres',
      password,
      database: 'postgres',
      connectionTimeoutMillis: 2500,
    });
    try {
      const client = await pool.connect();
      client.release();
      return;
    } catch (error) {
      if (error.code === '28P01' || error.code === '28000') {
        throw new Error('The PostgreSQL administrator password was not accepted. Check it and try again.');
      }
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    } finally {
      await pool.end();
    }
  }
  throw new Error(
    `PostgreSQL did not accept a local connection on port ${DATABASE_PORT}. ${lastError?.message || ''}`.trim()
  );
};

const quoteIdentifier = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
const quoteLiteral = (value) => `'${value.replaceAll("'", "''")}'`;

const createSchoolDatabase = async ({ databaseName, adminPassword, temporaryDirectory, onProgress }) => {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(databaseName)) {
    throw new Error('Use a database name with 1–63 letters, numbers, or underscores; it must start with a letter or underscore.');
  }

  onProgress(0, 'Checking for PostgreSQL on this computer…');
  const status = await getDatabaseStatus();
  let postgresPassword = adminPassword;

  if (status.installed) {
    if (status.serviceName && !status.running) {
      onProgress(5, 'Starting the existing PostgreSQL service…');
      await startPostgresService(status.serviceName);
    }
    onProgress(12, 'Connecting to the existing PostgreSQL server…');
  } else {
    const installation = await installPostgres(temporaryDirectory, onProgress);
    postgresPassword = installation.superuserPassword;
  }

  await waitForPostgres(postgresPassword);
  onProgress(70, 'Creating a dedicated, password-protected ERP database user…');

  const adminPool = new Pool({
    host: '127.0.0.1',
    port: DATABASE_PORT,
    user: 'postgres',
    password: postgresPassword,
    database: 'postgres',
    connectionTimeoutMillis: 10000,
  });
  const roleName = `era_${randomBytes(8).toString('hex')}`;
  const applicationPassword = randomBytes(36).toString('base64url');
  let roleCreated = false;

  try {
    const existing = await adminPool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [databaseName]
    );
    if (existing.rowCount) {
      throw new Error(`Database "${databaseName}" already exists. Choose another name or connect to its existing URL instead.`);
    }

    await adminPool.query(
      `CREATE ROLE ${quoteIdentifier(roleName)} LOGIN PASSWORD ${quoteLiteral(applicationPassword)}`
    );
    roleCreated = true;
    await adminPool.query(
      `CREATE DATABASE ${quoteIdentifier(databaseName)} OWNER ${quoteIdentifier(roleName)}`
    );
  } catch (error) {
    if (roleCreated) {
      try {
        await adminPool.query(`DROP ROLE IF EXISTS ${quoteIdentifier(roleName)}`);
      } catch (cleanupError) {
        console.error('[local-db] Could not remove the temporary ERP role:', cleanupError.message);
      }
    }
    if (error.code === '28P01' || error.code === '28000') {
      throw new Error('The PostgreSQL administrator password was not accepted. Check it and try again.');
    }
    if (error.code === 'ECONNREFUSED') {
      throw new Error('Could not connect to PostgreSQL on localhost:5432. Check its service and port, or use the existing-URL option.');
    }
    throw error;
  } finally {
    await adminPool.end();
  }

  const databaseUrl = new URL('postgresql://localhost');
  databaseUrl.username = roleName;
  databaseUrl.password = applicationPassword;
  databaseUrl.hostname = '127.0.0.1';
  databaseUrl.port = String(DATABASE_PORT);
  databaseUrl.pathname = `/${databaseName}`;
  return databaseUrl.toString();
};

module.exports = {
  createSchoolDatabase,
  getDatabaseStatus,
};
