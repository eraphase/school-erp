const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');

const execFileAsync = promisify(execFile);
const installerName = 'postgresql-18.6-windows-x64.exe';
const installerUrl = 'https://sbp.enterprisedb.com/getfile.jsp?fileid=1260607';
const installerDirectory = path.resolve(__dirname, '..', 'installers');
const installerPath = path.join(installerDirectory, installerName);
const temporaryPath = `${installerPath}.download`;
const maximumInstallerBytes = 800 * 1024 * 1024;
const encodePowerShell = (script) => Buffer.from(script, 'utf16le').toString('base64');

const verifyInstallerSignature = async (filePath) => {
  const script = `
    $signature = Get-AuthenticodeSignature -LiteralPath $env:ERA_POSTGRES_INSTALLER_PATH
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'EnterpriseDB') {
      Write-Error 'The PostgreSQL installer signature is invalid or is not from EnterpriseDB.'
      exit 1
    }
    'verified'
  `;
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encodePowerShell(script)],
    {
      windowsHide: true,
      timeout: 120000,
      env: { ...process.env, ERA_POSTGRES_INSTALLER_PATH: filePath },
    }
  );
  if (stdout.trim() !== 'verified') throw new Error('Could not verify the PostgreSQL installer signature.');
};

const downloadInstaller = async () => {
  const response = await fetch(installerUrl, {
    redirect: 'follow',
    signal: AbortSignal.timeout(20 * 60 * 1000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`PostgreSQL installer download failed (HTTP ${response.status}).`);
  }
  const contentLength = Number(response.headers.get('content-length')) || 0;
  if (contentLength > maximumInstallerBytes) {
    throw new Error('The PostgreSQL installer download is larger than expected.');
  }

  let downloaded = 0;
  const sizeGuard = new Transform({
    transform(chunk, encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > maximumInstallerBytes) {
        callback(new Error('The PostgreSQL installer download is larger than expected.'));
        return;
      }
      callback(null, chunk);
    },
  });
  await pipeline(
    Readable.fromWeb(response.body),
    sizeGuard,
    fs.createWriteStream(temporaryPath, { flags: 'wx' })
  );
};

const main = async () => {
  await fsp.mkdir(installerDirectory, { recursive: true });
  try {
    await fsp.access(installerPath);
    await verifyInstallerSignature(installerPath);
    console.log(`Using the verified bundled installer: ${installerPath}`);
    return;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw new Error(`The cached PostgreSQL installer could not be verified: ${error.message}`);
    }
  }

  console.log('Downloading the signed PostgreSQL installer for inclusion in the offline app…');
  try {
    await fsp.rm(temporaryPath, { force: true });
    await downloadInstaller();
    await verifyInstallerSignature(temporaryPath);
    await fsp.rename(temporaryPath, installerPath);
    console.log(`Verified installer is ready: ${installerPath}`);
  } finally {
    await fsp.rm(temporaryPath, { force: true });
  }
};

main().catch((error) => {
  console.error(`Could not prepare the offline PostgreSQL installer: ${error.message}`);
  process.exitCode = 1;
});
