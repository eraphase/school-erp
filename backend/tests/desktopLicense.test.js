import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createDesktopLicenseManager, isLicensedDesktop } from '../server/utils/desktopLicense.js';
import { signDesktopLicense, verifyDesktopLicense } from '../server/utils/desktopLicenseToken.js';

let directory;
let privateKey;
let publicKey;
let untrustedPrivateKey;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'era-desktop-license-'));
  ({ privateKey, publicKey } = generateKeyPairSync('ed25519'));
  publicKey = publicKey.export({ type: 'spki', format: 'pem' });
  ({ privateKey: untrustedPrivateKey } = generateKeyPairSync('ed25519'));
});

after(async () => {
  await rm(directory, { recursive: true, force: true });
});

const createManager = ({ fetcher, clock, file = join(directory, 'state.bin') }) =>
  createDesktopLicenseManager({
    file,
    secret: 'test-session-secret',
    publicKey,
    serverUrl: 'https://licensing.example.test',
    fetcher,
    clock,
  });

const signedResponse = async (_url, request, overrides = {}) => {
  const { installationId, nonce } = JSON.parse(request.body);
  const now = Date.now();
  return {
    ok: true,
    json: async () => ({
      token: signDesktopLicense({
        installationId,
        schoolName: 'Test School',
        nonce,
        enabled: true,
        expiresAt: now + 60_000,
        issuedAt: now,
        revision: 1,
        ...overrides,
      }, privateKey),
    }),
  };
};

test('the lifetime desktop edition bypasses subscription licensing only in its own mode', () => {
  const previousDesktopMode = process.env.ERA_DESKTOP_MODE;
  const previousOnceMode = process.env.ERA_DESKTOP_ONCE;
  try {
    process.env.ERA_DESKTOP_MODE = 'true';
    process.env.ERA_DESKTOP_ONCE = 'true';
    assert.equal(isLicensedDesktop(), false);

    process.env.ERA_DESKTOP_ONCE = 'false';
    assert.equal(isLicensedDesktop(), true);
  } finally {
    if (previousDesktopMode === undefined) delete process.env.ERA_DESKTOP_MODE;
    else process.env.ERA_DESKTOP_MODE = previousDesktopMode;
    if (previousOnceMode === undefined) delete process.env.ERA_DESKTOP_ONCE;
    else process.env.ERA_DESKTOP_ONCE = previousOnceMode;
  }
});

test('a fresh signed licence remains valid after restarting from encrypted state', async () => {
  const manager = createManager({ fetcher: signedResponse, clock: Date.now });
  assert.equal(manager.status().reason, 'unregistered');

  const registered = await manager.register({
    schoolName: 'Test School',
    adminName: 'Admin User',
    email: 'admin@example.test',
    phone: '12345678',
    city: 'Test City',
    state: 'Test State',
  });
  assert.equal(registered.registered, true);
  assert.equal(registered.allowed, true);

  const restarted = createManager({ fetcher: signedResponse, clock: Date.now });
  assert.equal(restarted.status().allowed, true);
});

test('a fresh server response that disables access locks the cached licence', async () => {
  const file = join(directory, 'disabled.bin');
  const enabledManager = createManager({ file, fetcher: signedResponse, clock: Date.now });
  await enabledManager.register({});

  const disabledManager = createManager({
    file,
    clock: Date.now,
    fetcher: async (...args) => signedResponse(...args, { enabled: false, revision: 2 }),
  });
  const status = await disabledManager.refresh();
  assert.equal(status.allowed, false);
  assert.equal(status.reason, 'disabled');
});

test('a saved licence expires offline without contacting the licensing server', async () => {
  let now = Date.now();
  const manager = createManager({ fetcher: signedResponse, clock: () => now });
  await manager.register({});
  now += 61_000;

  assert.equal(manager.status().allowed, false);
  assert.equal(manager.status().reason, 'expired');
});

test('a response for another nonce is rejected without replacing the cached licence', async () => {
  const file = join(directory, 'nonce.bin');
  const initialManager = createManager({ file, fetcher: signedResponse, clock: Date.now });
  await initialManager.register({});
  const manager = createManager({
    file,
    clock: Date.now,
    fetcher: async (...args) => signedResponse(...args, { nonce: 'wrong', revision: 2 }),
  });
  const statusBefore = manager.status();

  await assert.rejects(
    manager.refresh(),
    /licensing response could not be verified/
  );
  assert.equal(manager.status().allowed, true);
  assert.equal(statusBefore.installationId, manager.status().installationId);
});

test('a response signed by an untrusted key is rejected without replacing the cached licence', async () => {
  const file = join(directory, 'untrusted-key.bin');
  const initialManager = createManager({ file, fetcher: signedResponse, clock: Date.now });
  await initialManager.register({});
  const manager = createManager({
    file,
    clock: Date.now,
    fetcher: async (_url, request) => {
      const { installationId, nonce } = JSON.parse(request.body);
      return {
        ok: true,
        json: async () => ({
          token: signDesktopLicense({
            installationId,
            nonce,
            enabled: false,
            expiresAt: null,
            issuedAt: Date.now(),
            revision: 2,
          }, untrustedPrivateKey),
        }),
      };
    },
  });

  await assert.rejects(manager.refresh(), /licensing response could not be verified/);
  assert.equal(manager.status().allowed, true);
});

test('licence verification rejects altered tokens and mismatched installation IDs', () => {
  const token = signDesktopLicense({
    installationId: '6a50c3df-5959-4c0d-a4ca-9933f83687d5',
    enabled: true,
    expiresAt: Date.now() + 60_000,
    issuedAt: Date.now(),
    revision: 1,
  }, privateKey);
  const [payload, signature] = token.split('.');
  const tamperedToken = `${payload[0] === 'A' ? 'B' : 'A'}${payload.slice(1)}.${signature}`;

  assert.throws(() => verifyDesktopLicense(tamperedToken, publicKey,
    '6a50c3df-5959-4c0d-a4ca-9933f83687d5'));
  assert.throws(() => verifyDesktopLicense(token, publicKey,
    '7b50c3df-5959-4c0d-a4ca-9933f83687d5'));
});
