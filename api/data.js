import { getPool } from './db.js';
import {
  ensureSchema,
  getCollection,
  getCollections,
  getMetaTimestamps,
  registerForActivityTx,
  upsertCollection,
  upsertMultipleCollections
} from './_lib/repository.js';
import {
  ALLOWED_COLLECTION_KEYS,
  applySecurityHeaders,
  isSameOriginMutation,
  stripPrototypeKeys,
  verifyAdminSession,
  verifyBotRequest
} from './_lib/security.js';

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (!process.env.DATABASE_URL) {
    return res.status(200).json({
      ok: false,
      offline: true,
      message: 'DATABASE_URL is not configured on server'
    });
  }

  let pool;
  try {
    pool = getPool();
    await ensureSchema(pool);
  } catch (dbInitErr) {
    console.error('Database connection failed:', dbInitErr.message);
    return res.status(200).json({ ok: false, message: 'Database connection failed' });
  }

  try {
    if (req.method === 'GET') {
      const session = await verifyAdminSession(req, pool, res);
      const isAdmin = Boolean(session);
      const { key, keys, meta } = req.query || {};

      if (meta === '1' || meta === 'true') {
        const timestamps = await getMetaTimestamps(pool);
        return res.status(200).json({
          ok: true,
          metaOnly: true,
          isAdmin,
          timestamps,
          serverTime: Date.now()
        });
      }

      if (key) {
        if (!ALLOWED_COLLECTION_KEYS.has(String(key))) {
          return res.status(400).json({ ok: false, message: 'Invalid collection key' });
        }
        const data = await getCollection(pool, String(key), { isAdmin });
        if (data === null || data === undefined) {
          return res.status(404).json({ ok: false, message: `Key ${key} not found` });
        }
        return res.status(200).json({
          ok: true,
          key,
          data,
          updatedAt: Date.now()
        });
      }

      if (keys) {
        const requestedKeys = String(keys)
          .split(',')
          .map((k) => k.trim())
          .filter((k) => ALLOWED_COLLECTION_KEYS.has(k));

        if (requestedKeys.length === 0) {
          return res.status(400).json({ ok: false, message: 'No valid collection keys specified' });
        }

        const { data: partialData, timestamps } = await getCollections(pool, {
          isAdmin,
          keys: requestedKeys
        });

        return res.status(200).json({
          ok: true,
          isAdmin,
          partial: true,
          data: partialData,
          timestamps,
          serverTime: Date.now(),
          count: Object.keys(partialData).length
        });
      }

      const { data: allData, timestamps } = await getCollections(pool, { isAdmin });
      return res.status(200).json({
        ok: true,
        isAdmin,
        data: allData,
        timestamps,
        serverTime: Date.now(),
        count: Object.keys(allData).length
      });
    }

    if (req.method === 'POST') {
      if (!isSameOriginMutation(req)) {
        return res.status(403).json({ ok: false, message: 'Forbidden cross-origin request' });
      }

      const botCheck = await verifyBotRequest(req);
      if (!botCheck.allowed) {
        return res.status(botCheck.status).json({ ok: false, message: botCheck.message });
      }

      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch (e) {
          body = {};
        }
      }

      body = stripPrototypeKeys(body || {});

      if (body.action === 'public_activity_register') {
        const result = await registerForActivityTx(pool, {
          activityId: String(body.activityId || '').trim(),
          participant: body.participant || {}
        });
        if (result.error) {
          return res.status(result.status).json({ ok: false, message: result.error });
        }
        return res.status(200).json({
          ok: true,
          registration: result.registration,
          registeredCount: result.registeredCount
        });
      }

      const session = await verifyAdminSession(req, pool, res);
      if (!session) {
        return res.status(401).json({
          ok: false,
          message: 'Akses ditolak: Silakan login sebagai administrator terlebih dahulu.'
        });
      }

      const { key, data, updates } = body;

      if (key && data !== undefined) {
        if (!ALLOWED_COLLECTION_KEYS.has(key)) {
          return res.status(400).json({ ok: false, message: 'Invalid collection key' });
        }
        await upsertCollection(pool, key, data);
        return res.status(200).json({
          ok: true,
          key,
          updatedAt: Date.now(),
          message: `Collection ${key} saved to Supabase PostgreSQL`
        });
      }

      if (updates && typeof updates === 'object') {
        for (const k of Object.keys(updates)) {
          if (!ALLOWED_COLLECTION_KEYS.has(k)) {
            return res.status(400).json({ ok: false, message: `Invalid collection key: ${k}` });
          }
        }
        await upsertMultipleCollections(pool, updates);
        return res.status(200).json({
          ok: true,
          updatedAt: Date.now(),
          message: 'All updates saved to Supabase PostgreSQL'
        });
      }

      return res.status(400).json({ ok: false, message: 'Invalid payload: key & data or updates required' });
    }

    return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ ok: false, message: 'Terjadi kesalahan pada server.' });
  }
}
