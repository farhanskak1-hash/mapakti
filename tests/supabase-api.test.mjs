import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createSessionToken,
  verifySessionToken,
  sanitizeCollectionForResponse,
  verifyBotRequest
} from '../api/_lib/security.js';
import {
  upsertMultipleCollections,
  registerForActivityTx
} from '../api/_lib/repository.js';
import authHandler from '../api/auth.js';
import dataHandler from '../api/data.js';
import uploadHandler from '../api/upload.js';
import { mapAivenRowsToPayload } from '../database/migrate-from-aiven.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

test('API handlers export default functions', () => {
  assert.equal(typeof authHandler, 'function');
  assert.equal(typeof dataHandler, 'function');
  assert.equal(typeof uploadHandler, 'function');
});

test('Session token signing and tamper detection', () => {
  const secret = 'test-secret-key-at-least-32-chars-long';
  const token = createSessionToken(
    { accessToken: 'sb-at-123', refreshToken: 'sb-rt-456', email: 'admin@mapakti.tegal' },
    secret
  );

  const verified = verifySessionToken(token, secret);
  assert.equal(verified.at, 'sb-at-123');
  assert.equal(verified.rt, 'sb-rt-456');
  assert.equal(verified.email, 'admin@mapakti.tegal');

  const [body, sig] = token.split('.');
  const tampered = `${body}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`;
  assert.equal(verifySessionToken(tampered, secret), null);
  assert.equal(verifySessionToken(token, 'wrong-secret-key-at-least-32-chars'), null);
});

test('Public collection sanitization hides PII and private records', () => {
  const members = sanitizeCollectionForResponse(
    'members',
    [
      { id: '1', name: 'Pub', phone: '0812', email: 'a@b.com', isPublished: true },
      { id: '2', name: 'Priv', phone: '0813', email: 'c@d.com', isPublished: false }
    ],
    { isAdmin: false }
  );
  assert.equal(members.length, 1);
  assert.equal(members[0].phone, undefined);
  assert.equal(members[0].email, undefined);

  const news = sanitizeCollectionForResponse(
    'news',
    [
      { id: 'n1', title: 'Live', isDraft: false },
      { id: 'n2', title: 'Draft', isDraft: true }
    ],
    { isAdmin: false }
  );
  assert.deepEqual(news.map((n) => n.id), ['n1']);
  assert.deepEqual(sanitizeCollectionForResponse('audit_logs', [{ id: '1' }], { isAdmin: false }), []);
});

test('upsertMultipleCollections executes valid parameterized PostgreSQL SQL for all 16 seed collections', async () => {
  const seed = JSON.parse(readFileSync(join(rootDir, 'database', 'seedData.json'), 'utf8'));
  const queries = [];

  const mockClient = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (/SELECT id FROM public\./i.test(sql)) {
        return { rows: [{ id: 'act-1' }, { id: 'act-2' }, { id: 'mem-1' }] };
      }
      return { rows: [] };
    },
    release() {}
  };

  const mockPool = {
    connect: async () => mockClient,
    query: mockClient.query
  };

  await upsertMultipleCollections(mockPool, seed);

  assert.equal(queries[0].sql, 'BEGIN');
  assert.equal(queries[queries.length - 1].sql, 'COMMIT');
  assert.equal(queries.some((q) => q.sql === 'ROLLBACK'), false);

  for (const { sql, params } of queries) {
    const placeholders = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
    if (placeholders.length > 0) {
      const maxIdx = Math.max(...placeholders);
      assert.equal(maxIdx, params.length, `Mismatch placeholders vs params for SQL: ${sql.slice(0, 80)}`);
    }
  }

  const touchedKeys = queries
    .filter((q) => q.sql.includes('collection_sync_meta'))
    .map((q) => q.params[0]);
  assert.equal(new Set(touchedKeys).size, 16);
});

test('registerForActivityTx rejects closed activity and increments registered_count for open activity', async () => {
  const buildPool = (isOpen) => {
    const client = {
      async query(sql) {
        if (sql.includes('FROM public.activities')) {
          return {
            rows: [{ id: 'act-1', name: 'Ekspedisi Slamet', is_registration_open: isOpen, registered_count: 5 }]
          };
        }
        if (sql.includes('RETURNING registered_count')) {
          return { rows: [{ registered_count: 6 }] };
        }
        return { rows: [] };
      },
      release() {}
    };
    return { connect: async () => client, query: client.query };
  };

  const closedRes = await registerForActivityTx(buildPool(false), {
    activityId: 'act-1',
    participant: { participantName: 'Budi', phone: '08123456789' }
  });
  assert.equal(closedRes.status, 400);

  const openRes = await registerForActivityTx(buildPool(true), {
    activityId: 'act-1',
    participant: { participantName: 'Budi', phone: '08123456789' }
  });
  assert.equal(openRes.status, 200);
  assert.equal(openRes.registeredCount, 6);
  assert.equal(openRes.registration.participantName, 'Budi');
});

test('mapAivenRowsToPayload strips secrets, maps legacy proker, and extracts admin email', () => {
  const { payload, legacyAdminEmail } = mapAivenRowsToPayload([
    {
      collection_key: '_admin_credentials',
      data_json: JSON.stringify({ email: 'ketua@mapakti.tegal', passwordHash: 'secret' })
    },
    { collection_key: '_server_auth_secret', data_json: JSON.stringify({ secret: 'abc' }) },
    {
      collection_key: 'settings',
      data_json: JSON.stringify({ shortName: 'MAPAKTI', adminAccount: { email: 'x@y.z', password: 'plain' } })
    },
    { collection_key: 'proker', data_json: JSON.stringify([{ id: 'p1', name: 'Diklatsar' }]) },
    { collection_key: 'members', data_json: JSON.stringify([{ id: 'm1', name: 'Bayu' }]) }
  ]);

  assert.equal(legacyAdminEmail, 'ketua@mapakti.tegal');
  assert.equal(payload.settings.shortName, 'MAPAKTI');
  assert.equal(payload.settings.adminAccount, undefined);
  assert.equal(payload.programs.length, 1);
  assert.equal(payload.members.length, 1);
  assert.equal(payload._admin_credentials, undefined);
});

test('verifyBotRequest bypasses in non-production and fails closed on misconfigured Vercel production', async () => {
  const devRes = await verifyBotRequest({ headers: {} });
  assert.equal(devRes.allowed, true);
  assert.equal(devRes.verification?.bypassed, true);

  const prevEnv = process.env.NODE_ENV;
  const prevVercel = process.env.VERCEL;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.VERCEL;
    const nonVercelRes = await verifyBotRequest({ headers: {} });
    assert.equal(nonVercelRes.allowed, true);
    assert.equal(nonVercelRes.bypassed, true);

    process.env.VERCEL = '1';
    const failClosedRes = await verifyBotRequest({ headers: {} });
    assert.equal(failClosedRes.allowed, false);
    assert.equal(failClosedRes.status, 503);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});
