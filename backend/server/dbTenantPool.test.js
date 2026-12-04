import assert from 'node:assert/strict';
import test from 'node:test';
import { createTenantPostgresPool } from './db.js';

const createFakePool = () => {
  const clients = [];
  return {
    clients,
    async connect() {
      const calls = [];
      const client = {
        calls,
        async query(sql, values) {
          calls.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release(error) {
          client.releaseError = error;
        },
      };
      clients.push(client);
      return client;
    },
  };
};

test('tenant pool sets RLS context inside each query transaction', async () => {
  const basePool = createFakePool();
  const scopedPool = createTenantPostgresPool(
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    basePool
  );

  await scopedPool.query('SELECT id FROM public.users WHERE username = $1', ['ADMIN']);

  assert.deepEqual(
    basePool.clients[0].calls.map(({ sql }) => sql),
    [
      'BEGIN',
      `SELECT set_config('app.school_id', $1, true),
                set_config('app.academic_session_id', $2, true)`,
      'SELECT id FROM public.users WHERE username = $1',
      'COMMIT',
    ]
  );
  assert.deepEqual(basePool.clients[0].calls[1].values, [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
  ]);
});

test('concurrent tenant queries keep their school and session scopes isolated', async () => {
  const basePool = createFakePool();
  const schoolA = '11111111-1111-4111-8111-111111111111';
  const sessionA = '22222222-2222-4222-8222-222222222222';
  const schoolB = '33333333-3333-4333-8333-333333333333';
  const sessionB = '44444444-4444-4444-8444-444444444444';
  const poolA = createTenantPostgresPool(schoolA, sessionA, basePool);
  const poolB = createTenantPostgresPool(schoolB, sessionB, basePool);

  await Promise.all([
    poolA.query('SELECT id FROM public.users WHERE username = $1', ['ADMIN-A']),
    poolB.query('SELECT id FROM public.users WHERE username = $1', ['ADMIN-B']),
  ]);

  const scopes = basePool.clients.map((client) => client.calls[1].values);
  assert.deepEqual(scopes, [
    [schoolA, sessionA],
    [schoolB, sessionB],
  ]);
  assert.ok(basePool.clients.every((client) => client.calls[0].sql === 'BEGIN'));
  assert.ok(basePool.clients.every((client) => client.calls.at(-1).sql === 'COMMIT'));
});

test('tenant pool rolls back a failed query before releasing the connection', async () => {
  const basePool = createFakePool();
  const originalConnect = basePool.connect;
  basePool.connect = async () => {
    const client = await originalConnect();
    const query = client.query.bind(client);
    client.query = async (sql, values) => {
      if (sql === 'SELECT fail') throw new Error('query failed');
      return query(sql, values);
    };
    return client;
  };
  const scopedPool = createTenantPostgresPool(
    '11111111-1111-4111-8111-111111111111',
    null,
    basePool
  );

  await assert.rejects(scopedPool.query('SELECT fail'), /query failed/);
  assert.equal(basePool.clients[0].calls.at(-1).sql, 'ROLLBACK');
});
