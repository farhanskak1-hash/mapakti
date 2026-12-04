import { getPool } from './db.js';
import {
  ALLOWED_COLLECTION_KEYS,
  applySecurityHeaders,
  getOrInitAdminCredentials,
  isSameOriginMutation,
  sanitizeCollectionForResponse,
  stripPrototypeKeys,
  verifyAdminSession
} from './_lib/security.js';

let tablesInitialized = false;

async function ensureTables(pool) {
  if (tablesInitialized) return;
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS mapakti_collections (
        collection_key VARCHAR(100) PRIMARY KEY,
        data_json LONGTEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await pool.execute(`
      CREATE TABLE IF NOT EXISTS members (
        id VARCHAR(100) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        nia VARCHAR(100),
        generation VARCHAR(100),
        join_year INT,
        faculty VARCHAR(255),
        membership_status VARCHAR(100),
        specialization_division VARCHAR(100),
        phone VARCHAR(50),
        email VARCHAR(255),
        achievements TEXT,
        photo_url LONGTEXT,
        is_published TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    tablesInitialized = true;
  } catch (err) {
    console.error('Error ensuring tables:', err.message);
  }
}

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Graceful fallback if DATABASE_URL is not configured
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
    await ensureTables(pool);
  } catch (dbInitErr) {
    console.error('Database connection failed:', dbInitErr.message);
    return res.status(200).json({ ok: false, message: 'Database connection failed' });
  }

  try {
    if (req.method === 'GET') {
      const session = await verifyAdminSession(req, pool);
      const isAdmin = Boolean(session);
      const { key, keys, meta } = req.query || {};

      // Lightweight metadata-only check (~400 bytes) to avoid re-downloading unchanged collections/images
      if (meta === '1' || meta === 'true') {
        const [rows] = await pool.execute('SELECT collection_key, updated_at FROM mapakti_collections');
        const timestamps = {};
        for (const row of rows) {
          if (!ALLOWED_COLLECTION_KEYS.has(row.collection_key)) continue;
          timestamps[row.collection_key] = row.updated_at ? new Date(row.updated_at).getTime() : 0;
        }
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
        const [rows] = await pool.execute(
          'SELECT data_json, updated_at FROM mapakti_collections WHERE collection_key = ?',
          [key]
        );
        if (rows.length === 0) {
          return res.status(404).json({ ok: false, message: `Key ${key} not found` });
        }
        const parsed = JSON.parse(rows[0].data_json);
        return res.status(200).json({
          ok: true,
          key,
          data: sanitizeCollectionForResponse(key, parsed, { isAdmin }),
          updatedAt: rows[0].updated_at
        });
      }

      // Partial fetch for only the collections whose timestamps changed
      if (keys) {
        const requestedKeys = String(keys)
          .split(',')
          .map((k) => k.trim())
          .filter((k) => ALLOWED_COLLECTION_KEYS.has(k));

        if (requestedKeys.length === 0) {
          return res.status(400).json({ ok: false, message: 'No valid collection keys specified' });
        }

        const placeholders = requestedKeys.map(() => '?').join(', ');
        const [rows] = await pool.execute(
          `SELECT collection_key, data_json, updated_at FROM mapakti_collections WHERE collection_key IN (${placeholders})`,
          requestedKeys
        );
        const partialData = {};
        const timestamps = {};
        for (const row of rows) {
          if (!ALLOWED_COLLECTION_KEYS.has(row.collection_key)) continue;
          try {
            const parsed = JSON.parse(row.data_json);
            partialData[row.collection_key] = sanitizeCollectionForResponse(row.collection_key, parsed, { isAdmin });
            timestamps[row.collection_key] = row.updated_at ? new Date(row.updated_at).getTime() : Date.now();
          } catch (e) {
            partialData[row.collection_key] = null;
          }
        }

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

      // Fetch whitelisted collections only (never expose internal _* keys)
      const [rows] = await pool.execute('SELECT collection_key, data_json, updated_at FROM mapakti_collections');
      const allData = {};
      const timestamps = {};
      for (const row of rows) {
        if (!ALLOWED_COLLECTION_KEYS.has(row.collection_key)) continue;
        try {
          const parsed = JSON.parse(row.data_json);
          allData[row.collection_key] = sanitizeCollectionForResponse(row.collection_key, parsed, { isAdmin });
          timestamps[row.collection_key] = row.updated_at ? new Date(row.updated_at).getTime() : Date.now();
        } catch (e) {
          allData[row.collection_key] = null;
        }
      }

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

      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch (e) {
          body = {};
        }
      }

      body = stripPrototypeKeys(body || {});

      // Dedicated strictly-validated public endpoint action for activity registration
      if (body.action === 'public_activity_register') {
        const activityId = String(body.activityId || '').trim();
        const participant = body.participant || {};
        const participantName = String(participant.participantName || '').trim().slice(0, 120);
        const identityNumber = String(participant.identityNumber || '').trim().slice(0, 80);
        const institution = String(participant.institution || '').trim().slice(0, 150);
        const phone = String(participant.phone || '').trim().slice(0, 40);
        const email = String(participant.email || '').trim().slice(0, 150);

        if (!activityId || !participantName || !phone) {
          return res.status(400).json({ ok: false, message: 'Data pendaftaran kegiatan tidak lengkap.' });
        }

        const [actRows] = await pool.execute(
          'SELECT data_json FROM mapakti_collections WHERE collection_key = ?',
          ['activities']
        );
        const activities = actRows.length > 0 ? JSON.parse(actRows[0].data_json) : [];
        const targetIndex = Array.isArray(activities) ? activities.findIndex((a) => a && a.id === activityId) : -1;
        if (targetIndex === -1 || !activities[targetIndex].isRegistrationOpen) {
          return res.status(400).json({ ok: false, message: 'Pendaftaran kegiatan tidak tersedia atau telah ditutup.' });
        }

        const targetActivity = activities[targetIndex];
        const newReg = {
          id: `act-reg-${Date.now()}`,
          activityId,
          activityName: targetActivity.name,
          participantName,
          identityNumber,
          institution,
          phone,
          email,
          registeredAt: new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }),
          attendanceStatus: 'Belum Hadir'
        };

        const [regRows] = await pool.execute(
          'SELECT data_json FROM mapakti_collections WHERE collection_key = ?',
          ['act_regs']
        );
        const existingRegs = regRows.length > 0 ? JSON.parse(regRows[0].data_json) : [];
        const nextRegs = [newReg, ...(Array.isArray(existingRegs) ? existingRegs : [])];

        activities[targetIndex] = {
          ...targetActivity,
          registeredCount: (targetActivity.registeredCount || 0) + 1
        };

        await pool.execute(
          `INSERT INTO mapakti_collections (collection_key, data_json)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = CURRENT_TIMESTAMP`,
          ['act_regs', JSON.stringify(nextRegs)]
        );
        await pool.execute(
          `INSERT INTO mapakti_collections (collection_key, data_json)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = CURRENT_TIMESTAMP`,
          ['activities', JSON.stringify(activities)]
        );

        return res.status(200).json({
          ok: true,
          registration: newReg,
          registeredCount: activities[targetIndex].registeredCount
        });
      }

      // All general collection writes require a verified Admin session
      const session = await verifyAdminSession(req, pool);
      if (!session) {
        return res.status(401).json({
          ok: false,
          message: 'Akses ditolak: Silakan login sebagai administrator terlebih dahulu.'
        });
      }

      const { key, data, updates } = body;

      const upsertCollection = async (collKey, collData) => {
        if (!ALLOWED_COLLECTION_KEYS.has(collKey)) {
          throw new Error(`Collection key tidak valid: ${collKey}`);
        }

        let cleanData = sanitizeCollectionForResponse(collKey, collData, { isAdmin: true });

        // Protect adminAccount credentials from ever being overwritten via /api/data
        if (collKey === 'settings' && cleanData && typeof cleanData === 'object') {
          const creds = await getOrInitAdminCredentials(pool);
          cleanData = {
            ...cleanData,
            adminAccount: {
              email: creds.email,
              isCustom: Boolean(creds.isCustom),
              updatedAt: creds.updatedAt || 'Bawaan Sistem'
            }
          };
        }

        const query = `
          INSERT INTO mapakti_collections (collection_key, data_json)
          VALUES (?, ?)
          ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = CURRENT_TIMESTAMP
        `;
        await pool.execute(query, [collKey, JSON.stringify(cleanData)]);

        // Safe optional background sync for relational members table
        if (collKey === 'members' && Array.isArray(cleanData)) {
          try {
            const memberQuery = `
              INSERT INTO members (id, name, nia, generation, join_year, faculty, membership_status, specialization_division, phone, email, achievements, photo_url, is_published)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                nia = VALUES(nia),
                generation = VALUES(generation),
                join_year = VALUES(join_year),
                faculty = VALUES(faculty),
                membership_status = VALUES(membership_status),
                specialization_division = VALUES(specialization_division),
                phone = VALUES(phone),
                email = VALUES(email),
                achievements = VALUES(achievements),
                photo_url = VALUES(photo_url),
                is_published = VALUES(is_published)
            `;
            for (const m of cleanData) {
              if (!m || !m.name) continue;
              const safeId = String(m.id || `mem-${Math.random().toString(36).substr(2, 9)}`);
              const parsedYear = parseInt(m.joinYear, 10);
              const safeYear = Number.isInteger(parsedYear) ? parsedYear : 2024;
              const safePhoto = typeof m.photoUrl === 'string' ? m.photoUrl : '';

              await pool.execute(memberQuery, [
                safeId,
                String(m.name).slice(0, 255),
                String(m.nia || '').slice(0, 100),
                String(m.generation || '').slice(0, 100),
                safeYear,
                String(m.faculty || '').slice(0, 255),
                String(m.membershipStatus || 'Anggota Tetap').slice(0, 100),
                String(m.specializationDivision || 'Hutan Gunung').slice(0, 100),
                String(m.phone || '').slice(0, 50),
                String(m.email || '').slice(0, 255),
                String(m.achievements || ''),
                safePhoto,
                m.isPublished ? 1 : 0
              ]);
            }
          } catch (relErr) {
            console.warn('[Sync Relational Warning] Non-critical members table sync error:', relErr.message);
          }
        }
      };

      if (key && data !== undefined) {
        if (!ALLOWED_COLLECTION_KEYS.has(key)) {
          return res.status(400).json({ ok: false, message: 'Invalid collection key' });
        }
        await upsertCollection(key, data);
        return res.status(200).json({
          ok: true,
          key,
          updatedAt: Date.now(),
          message: `Collection ${key} saved to Aiven MySQL`
        });
      }

      if (updates && typeof updates === 'object') {
        for (const k of Object.keys(updates)) {
          if (!ALLOWED_COLLECTION_KEYS.has(k)) {
            return res.status(400).json({ ok: false, message: `Invalid collection key: ${k}` });
          }
        }
        for (const [k, v] of Object.entries(updates)) {
          await upsertCollection(k, v);
        }
        return res.status(200).json({
          ok: true,
          updatedAt: Date.now(),
          message: 'All updates saved to Aiven MySQL'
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
