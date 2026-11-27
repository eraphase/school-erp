const { app, BrowserWindow, ipcMain, Menu, safeStorage, shell } = require('electron');
const { fork } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createSchoolDatabase, getDatabaseStatus } = require('./postgresSetup.cjs');
const { startBundledPostgres, stopBundledPostgres } = require('./bundledPostgres.cjs');

const API_ORIGIN = 'http://127.0.0.1:5189';
const APP_ICON = path.join(__dirname, 'era-phase.ico');
const connectionFile = () => path.join(app.getPath('userData'), 'database.connection');
const postgresPasswordFile = () => path.join(app.getPath('userData'), 'postgres.admin');
const runtimeDirectory = () => app.isPackaged
  ? path.join(process.resourcesPath, 'runtime')
  : path.join(__dirname, 'runtime');
const runtimePath = (...segments) => path.join(runtimeDirectory(), ...segments);
const nodeRuntimePath = () => runtimePath('node', 'node.exe');
const postgresBinariesPath = () => runtimePath('postgresql', 'bin');
const visualCppRuntimeInstallerPath = () => runtimePath('vcredist_x86.exe');
const databaseIdentity = (databaseUrl) => {
  const parsed = new URL(databaseUrl);
  return `${parsed.hostname.toLowerCase()}:${parsed.port || '5432'}${parsed.pathname}`;
};
let mainWindow;
let splashWindow;
let splashReady = Promise.resolve();
let splashShownAt = 0;
let mainWindowReady = false;
let backendProcess;
let openingSetup = false;
let localDatabaseSetupRunning = false;
let bundledPostgresStarted = false;
let stoppingBundledPostgres = false;
const SPLASH_DURATION_MS = 5000;

const validateLocalConnection = (connectionString) => {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('Enter a valid PostgreSQL connection string.');
  }
  const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !loopbackHosts.has(url.hostname)) {
    throw new Error('Use a PostgreSQL connection on this computer (localhost or 127.0.0.1).');
  }
  if (!url.pathname || url.pathname === '/') {
    throw new Error('Include the local database name in the connection string.');
  }
  return url.toString();
};

const readLocalConnection = async () => {
  try {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure storage is unavailable.');
    }
    const encrypted = await fs.readFile(connectionFile());
    const settings = JSON.parse(safeStorage.decryptString(encrypted));
    if (typeof settings.sessionSecret !== 'string' || settings.sessionSecret.length < 32) {
      throw new Error('The saved local desktop settings are incomplete. Re-enter the database connection.');
    }
    return {
      databaseUrl: validateLocalConnection(settings.databaseUrl),
      sessionSecret: settings.sessionSecret,
      usesBundledPostgres: settings.usesBundledPostgres === true,
    };
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
};

const readBundledPostgresPassword = async () => {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows secure storage is unavailable.');
  }
  try {
    const encrypted = await fs.readFile(postgresPasswordFile());
    const password = safeStorage.decryptString(encrypted);
    if (password.length < 32) throw new Error('The saved local database password is incomplete.');
    return password;
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
};

const readOrCreateBundledPostgresPassword = async () => {
  const savedPassword = await readBundledPostgresPassword();
  if (savedPassword) return savedPassword;
  const password = randomBytes(36).toString('hex');
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(
    postgresPasswordFile(),
    safeStorage.encryptString(password),
    { mode: 0o600 }
  );
  return password;
};

const requestApiHealth = () => new Promise((resolve, reject) => {
  const request = http.get(`${API_ORIGIN}/api/health`, (response) => {
    let body = '';
    response.setEncoding('utf8');
    response.on('data', (chunk) => { body += chunk; });
    response.on('end', () => {
      if (response.statusCode < 200 || response.statusCode >= 300) {
        resolve({ ok: false, status: response.statusCode });
        return;
      }
      try {
        resolve({ ok: true, health: JSON.parse(body) });
      } catch (error) {
        reject(new Error(`The local API returned invalid health data: ${error.message}`));
      }
    });
  });
  request.setTimeout(5000, () => request.destroy(new Error('The local API health check timed out.')));
  request.on('error', reject);
});

const createSplashWindow = () => {
  splashWindow = new BrowserWindow({
    width: 760,
    height: 480,
    minWidth: 760,
    minHeight: 480,
    maxWidth: 760,
    maxHeight: 480,
    center: true,
    frame: false,
    resizable: false,
    show: false,
    skipTaskbar: true,
    backgroundColor: '#f4f8ff',
    icon: APP_ICON,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  splashReady = new Promise((resolve) => {
    splashWindow.once('ready-to-show', () => {
      splashShownAt = Date.now();
      splashWindow.show();
      resolve();
    });
    splashWindow.once('closed', resolve);
    splashWindow.loadFile(path.join(__dirname, 'splash.html')).catch((error) => {
      console.error('[splash] Could not load splash screen:', error);
      resolve();
    });
  });
};

const finishSplash = async () => {
  const splash = splashWindow;
  if (!splash) return;
  await splashReady;
  const remaining = SPLASH_DURATION_MS - (Date.now() - splashShownAt);
  if (splashShownAt && remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
  if (splashWindow === splash) {
    splashWindow = undefined;
    if (!splash.isDestroyed()) splash.close();
  }
  if (mainWindowReady && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
  }
};

const createWindow = async () => {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    backgroundColor: '#f5f7fb',
    title: 'Era Phase ERP Lifetime 32-bit',
    icon: APP_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url === API_ORIGIN ||
      url.startsWith(`${API_ORIGIN}/`) ||
      url.startsWith('blob:') ||
      url === 'about:blank'
    ) {
      return { action: 'allow' };
    }
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url === API_ORIGIN || url.startsWith(`${API_ORIGIN}/`)) return;
    if (url.startsWith('https://')) shell.openExternal(url);
    event.preventDefault();
  });
  mainWindow.once('ready-to-show', () => {
    mainWindowReady = true;
    if (!splashWindow) mainWindow.show();
  });
};

const showSetup = async (message = '') => {
  if (!mainWindow || mainWindow.isDestroyed()) await createWindow();
  openingSetup = true;
  await mainWindow.loadFile(path.join(__dirname, 'setup.html'), { query: { message } });
  openingSetup = false;
};

const waitForApi = async () => {
  const deadline = Date.now() + 45000;
  let lastError = 'The local API did not become ready.';
  while (Date.now() < deadline) {
    if (!backendProcess || backendProcess.exitCode !== null) {
      throw new Error(lastError);
    }
    let response;
    try {
      response = await requestApiHealth();
    } catch (error) {
      lastError = error.message || lastError;
    }
    if (response && response.ok) {
      const health = response.health;
      if (health.desktop === true && health.database === 'connected') return;
      if (health.desktop === true && health.database === 'error') {
        throw new Error('PostgreSQL could not connect. Confirm the local database exists and the connection details are correct.');
      }
    } else if (response) {
      lastError = `The local API returned status ${response.status}.`;
    }
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  throw new Error(`${lastError} Check that PostgreSQL is running and the database already exists.`);
};

const localServiceEnvironment = (databaseUrl, sessionSecret) => {
  const inheritedKeys = [
    'PATH',
    'SystemRoot',
    'SYSTEMROOT',
    'WINDIR',
    'TEMP',
    'TMP',
    'LOCALAPPDATA',
    'APPDATA',
    'USERPROFILE',
  ];
  const childEnv = Object.fromEntries(
    inheritedKeys
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]])
  );
  Object.assign(childEnv, {
    DATABASE_URL: databaseUrl,
    SESSION_SECRET: sessionSecret,
    JWT_SECRET: sessionSecret,
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: '5189',
    ERA_DESKTOP_MODE: 'true',
    ERA_DESKTOP_ONCE: 'true',
    ERA_DESKTOP_CLIENT_DIR: runtimePath('frontend', 'dist'),
  });
  return childEnv;
};

const initializeLocalSchema = (databaseUrl, sessionSecret) =>
  new Promise((resolve, reject) => {
    let output = '';
    const captureOutput = (level, data) => {
      const text = data.toString();
      output = `${output}${text}`.slice(-12000);
      console[level](`[local-db] ${text.trimEnd()}`);
    };
    const schemaEntry = path.join(
      runtimeDirectory(),
      'backend',
      'scripts',
      'initializeEmptyPostgresSchema.js'
    );
    const initializer = fork(schemaEntry, [], {
      execPath: nodeRuntimePath(),
      execArgv: [],
      cwd: app.getPath('userData'),
      env: localServiceEnvironment(databaseUrl, sessionSecret),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    initializer.stdout.on('data', (data) => captureOutput('log', data));
    initializer.stderr.on('data', (data) => captureOutput('error', data));
    initializer.on('error', (error) => reject(new Error(`Could not start local database setup: ${error.message}`)));
    initializer.on('close', (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      const detail = output.trim()
        || `Schema initializer exited with code ${code === null ? 'unknown' : code}${signal ? ` (${signal})` : ''}.`;
      reject(new Error(`Local database setup failed. ${detail}`));
    });
  });

const startBackend = async (databaseUrl, sessionSecret) => {
  await initializeLocalSchema(databaseUrl, sessionSecret);
  const backendEntry = runtimePath('backend', 'server', 'index.js');
  const child = fork(backendEntry, [], {
    execPath: nodeRuntimePath(),
    execArgv: [],
    cwd: app.getPath('userData'),
    env: localServiceEnvironment(databaseUrl, sessionSecret),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  backendProcess = child;
  child.stdout.on('data', (data) => console.log(`[local-api] ${data.toString().trimEnd()}`));
  child.stderr.on('data', (data) => console.error(`[local-api] ${data.toString().trimEnd()}`));
  child.on('error', (error) => console.error('[local-api:process-error]', error));
  child.on('exit', (code) => {
    if (backendProcess !== child) return;
    backendProcess = undefined;
    if (!app.isQuitting && mainWindow && !mainWindow.isDestroyed() && !openingSetup) {
      void showSetup(`The local API stopped${code === null ? '' : ` (exit ${code})`}.`);
    }
  });
  await waitForApi();
};

const stopBackend = () => {
  const child = backendProcess;
  backendProcess = undefined;
  if (child) child.kill();
};

const openErp = async () => {
  if (!mainWindow || mainWindow.isDestroyed()) await createWindow();
  await mainWindow.loadURL(API_ORIGIN);
};

ipcMain.handle('desktop:configure-database', async (event, submittedConnection) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure database setup is unavailable.');
  }
  const databaseUrl = validateLocalConnection(submittedConnection);
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  const previous = await readLocalConnection();
  const sessionSecret = previous && databaseIdentity(previous.databaseUrl) === databaseIdentity(databaseUrl)
    ? previous.sessionSecret
    : randomBytes(32).toString('hex');
  await fs.writeFile(
    connectionFile(),
    safeStorage.encryptString(JSON.stringify({ databaseUrl, sessionSecret, usesBundledPostgres: false })),
    { mode: 0o600 }
  );

  stopBackend();
  try {
    await startBackend(databaseUrl, sessionSecret);
    await openErp();
  } catch (error) {
    stopBackend();
    throw new Error(`${error.message} Confirm PostgreSQL is installed, running, and the database exists.`);
  }
});

ipcMain.handle('desktop:database-status', async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error('Database setup is unavailable.');
  }
  return getDatabaseStatus();
});

ipcMain.handle('desktop:create-database', async (event, { databaseName, adminPassword }) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure database setup is unavailable.');
  }
  if (localDatabaseSetupRunning) {
    throw new Error('Database setup is already running.');
  }
  localDatabaseSetupRunning = true;

  try {
    const reportProgress = (percent, message) => {
      if (!mainWindow.isDestroyed()) {
        event.sender.send('desktop:database-progress', { percent, message });
      }
    };
    const databaseStatus = await getDatabaseStatus();
    const usesBundledPostgres = !databaseStatus.running;
    const savedBundledPassword = await readBundledPostgresPassword();
    const postgresPassword = usesBundledPostgres
      ? await readOrCreateBundledPostgresPassword()
      : savedBundledPassword || adminPassword;
    if (usesBundledPostgres) {
      reportProgress(8, 'Preparing the offline PostgreSQL database…');
      bundledPostgresStarted = await startBundledPostgres({
        dataDirectory: app.getPath('userData'),
        binariesDirectory: postgresBinariesPath(),
        password: postgresPassword,
        visualCppRuntimeInstaller: visualCppRuntimeInstallerPath(),
      });
    }

    const { databaseUrl } = await createSchoolDatabase({
      databaseName,
      adminPassword: postgresPassword,
      adminPasswordFallback: savedBundledPassword && !usesBundledPostgres
        ? adminPassword
        : '',
      usesBundledPostgres,
      onProgress: reportProgress,
    });
    const sessionSecret = randomBytes(32).toString('hex');
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(
      connectionFile(),
      safeStorage.encryptString(JSON.stringify({
        databaseUrl,
        sessionSecret,
        usesBundledPostgres,
      })),
      { mode: 0o600 }
    );

    stopBackend();
    try {
      reportProgress(96, 'Preparing the ERP tables…');
      await startBackend(databaseUrl, sessionSecret);
      reportProgress(100, 'Database is ready. Opening Era Phase ERP…');
      await openErp();
    } catch (error) {
      stopBackend();
      throw new Error(`${error.message} Your local database credentials are saved securely; restart the app to retry.`);
    }
  } finally {
    localDatabaseSetupRunning = false;
  }
});

app.on('before-quit', (event) => {
  app.isQuitting = true;
  stopBackend();
  if (!bundledPostgresStarted || stoppingBundledPostgres) return;
  event.preventDefault();
  stoppingBundledPostgres = true;
  void stopBundledPostgres({
    dataDirectory: app.getPath('userData'),
    binariesDirectory: postgresBinariesPath(),
  }).catch((error) => {
    console.error('[local-db] Could not stop the bundled PostgreSQL server:', error.message);
  }).finally(() => {
    bundledPostgresStarted = false;
    app.quit();
  });
});

app.whenReady().then(async () => {
  app.setAppUserModelId('com.eraphase.schoolerp.lifetime.x86');
  createSplashWindow();
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Era Phase ERP Lifetime 32-bit',
        submenu: [
          { label: 'Change local database connection', click: () => void showSetup() },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
    ])
  );
  try {
    const settings = await readLocalConnection();
    if (settings) {
      if (settings.usesBundledPostgres) {
        const password = await readOrCreateBundledPostgresPassword();
        bundledPostgresStarted = await startBundledPostgres({
          dataDirectory: app.getPath('userData'),
          binariesDirectory: postgresBinariesPath(),
          password,
          visualCppRuntimeInstaller: visualCppRuntimeInstallerPath(),
        });
      }
      await startBackend(settings.databaseUrl, settings.sessionSecret);
      await openErp();
    } else {
      await showSetup();
    }
  } catch (error) {
    await showSetup(error.message);
  } finally {
    await finishSplash();
  }
});
