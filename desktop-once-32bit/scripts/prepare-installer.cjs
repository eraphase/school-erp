const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const execFileAsync = promisify(execFile);
const projectDir = path.resolve(__dirname, '..');
const installerDirectory = path.join(projectDir, 'installers');
const nodeArchive = path.join(installerDirectory, 'node-v22.23.5-win-x86.zip');
const postgresArchive = path.join(installerDirectory, 'postgresql-10.23-windows-x86.zip');
const vcRuntimeInstaller = path.join(installerDirectory, 'vcredist-12.0.40664-x86.exe');
const NODE_URL = 'https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x86.zip';
const POSTGRES_URL = 'https://sbp.enterprisedb.com/getfile.jsp?fileid=1258256';
const ASSETS = [
  {
    name: '32-bit Node.js runtime',
    path: nodeArchive,
    url: NODE_URL,
    sha256: '9c01245683c87e3f81eedfbad82c1665611749627cd1b0b5a42921db9361b4a6',
    maxBytes: 100 * 1024 * 1024,
  },
  {
    name: 'PostgreSQL 10.23 Windows x86 binaries',
    path: postgresArchive,
    url: POSTGRES_URL,
    sha256: 'cddcd3ca5fa95c144a38acce0452d9ffc4505c2aba3be4011fd7f7ce31fe164f',
    maxBytes: 300 * 1024 * 1024,
  },
  {
    name: 'Microsoft Visual C++ 2013 x86 runtime',
    path: vcRuntimeInstaller,
    url: 'https://aka.ms/highdpimfc2013x86enu',
    sha256: '53b605d1100ab0a88b867447bbf9274b5938125024ba01f5105a9e178a3dcdbd',
    maxBytes: 20 * 1024 * 1024,
    publisher: 'Microsoft Corporation',
  },
];

const sha256File = async (filePath) => {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest('hex');
};

const downloadAsset = async ({ name, path: filePath, url, sha256, maxBytes }) => {
  const temporaryPath = `${filePath}.download`;
  try {
    try {
      await fsp.access(filePath);
      const actualHash = await sha256File(filePath);
      if (actualHash === sha256) {
        console.log(`Using the verified ${name}.`);
        return;
      }
      await fsp.rm(filePath, { force: true });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    console.log(`Downloading ${name} from its official source…`);
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(30 * 60 * 1000),
    });
    if (!response.ok || !response.body) {
      throw new Error(`${name} download failed (HTTP ${response.status}).`);
    }
    const contentLength = Number(response.headers.get('content-length')) || 0;
    if (contentLength > maxBytes) {
      throw new Error(`${name} download is larger than expected.`);
    }

    let downloaded = 0;
    const hash = createHash('sha256');
    const meter = new (require('node:stream').Transform)({
      transform(chunk, encoding, callback) {
        downloaded += chunk.length;
        if (downloaded > maxBytes) {
          callback(new Error(`${name} download is larger than expected.`));
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await fsp.rm(temporaryPath, { force: true });
    await pipeline(
      Readable.fromWeb(response.body),
      meter,
      fs.createWriteStream(temporaryPath, { flags: 'wx' })
    );
    if (hash.digest('hex') !== sha256) {
      throw new Error(`${name} checksum did not match the pinned SHA-256 digest.`);
    }
    await fsp.rename(temporaryPath, filePath);
  } finally {
    await fsp.rm(temporaryPath, { force: true });
  }
};

const verifyMicrosoftSignature = async (filePath) => {
  const command = `
    $signature = Get-AuthenticodeSignature -LiteralPath $env:ERA_SIGNED_FILE
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
      Write-Error 'The Visual C++ runtime signature is not valid or is not from Microsoft.'
      exit 1
    }
    'verified'
  `;
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', command],
    {
      windowsHide: true,
      timeout: 120000,
      env: { ...process.env, ERA_SIGNED_FILE: filePath },
    }
  );
  if (stdout.trim() !== 'verified') {
    throw new Error('Could not verify the Microsoft Visual C++ runtime signature.');
  }
};

const extractArchiveEntries = async (archivePath, destination, prefixes, stripPrefix) => {
  await fsp.rm(destination, { recursive: true, force: true });
  await fsp.mkdir(destination, { recursive: true });
  const command = `
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($env:ERA_ARCHIVE_PATH)
    try {
      $prefixes = $env:ERA_EXTRACT_PREFIXES -split ';'
      foreach ($entry in $archive.Entries) {
        $matched = $false
        foreach ($prefix in $prefixes) {
          if ($entry.FullName.StartsWith($prefix, [StringComparison]::Ordinal)) {
            $matched = $true
            break
          }
        }
        if (-not $matched) { continue }
        $relativePath = $entry.FullName.Substring($env:ERA_STRIP_PREFIX.Length).Replace('/', [IO.Path]::DirectorySeparatorChar)
        $outputPath = Join-Path $env:ERA_EXTRACT_PATH $relativePath
        if ($entry.FullName.EndsWith('/')) {
          [IO.Directory]::CreateDirectory($outputPath) | Out-Null
          continue
        }
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($outputPath)) | Out-Null
        $inputStream = $entry.Open()
        $outputStream = [IO.File]::Open($outputPath, [IO.FileMode]::Create, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try { $inputStream.CopyTo($outputStream) }
        finally { $outputStream.Dispose(); $inputStream.Dispose() }
      }
    } finally { $archive.Dispose() }
  `;
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', command],
    {
      windowsHide: true,
      timeout: 10 * 60 * 1000,
      env: {
        ...process.env,
        ERA_ARCHIVE_PATH: archivePath,
        ERA_EXTRACT_PATH: destination,
        ERA_EXTRACT_PREFIXES: prefixes.join(';'),
        ERA_STRIP_PREFIX: stripPrefix,
      },
    }
  );
};

const prepareRuntimeAssets = async () => {
  const nodeRuntime = path.join(installerDirectory, 'runtime-node');
  const postgresRuntime = path.join(installerDirectory, 'runtime-postgresql');

  await extractArchiveEntries(
    nodeArchive,
    nodeRuntime,
    ['node-v22.23.5-win-x86/node.exe', 'node-v22.23.5-win-x86/LICENSE'],
    'node-v22.23.5-win-x86/'
  );
  await extractArchiveEntries(
    postgresArchive,
    postgresRuntime,
    ['pgsql/bin/', 'pgsql/lib/', 'pgsql/share/', 'pgsql/doc/'],
    'pgsql/'
  );
  await fsp.access(path.join(nodeRuntime, 'node.exe'));
  const nodeVersion = await execFileAsync(path.join(nodeRuntime, 'node.exe'), ['--version']);
  for (const executable of ['initdb.exe', 'pg_ctl.exe', 'postgres.exe']) {
    await fsp.access(path.join(postgresRuntime, 'bin', executable));
  }
  await fsp.access(path.join(nodeRuntime, 'LICENSE'));
  await fsp.access(path.join(postgresRuntime, 'doc', 'postgresql', 'html', 'legalnotice.html'));
  await fsp.access(vcRuntimeInstaller);
  console.log(`Prepared x86 runtimes: Node ${nodeVersion.stdout.trim()}, PostgreSQL 10.23.`);
};

const main = async () => {
  if (process.platform !== 'win32') {
    throw new Error('The 32-bit Windows desktop build and runtime preparation require Windows.');
  }
  await fsp.mkdir(installerDirectory, { recursive: true });
  for (const asset of ASSETS) {
    await downloadAsset(asset);
    if (asset.publisher) await verifyMicrosoftSignature(asset.path);
  }
  await prepareRuntimeAssets();
};

main().catch((error) => {
  console.error(`Could not prepare the 32-bit desktop runtimes: ${error.message}`);
  process.exitCode = 1;
});
