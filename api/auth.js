import { getPool } from './db.js';
import {
  applySecurityHeaders,
  checkLoginRateLimit,
  clearFailedLogins,
  clearSessionCookie,
  createSessionToken,
  getAuthSecret,
  getClientIp,
  getOrInitAdminCredentials,
  hashPassword,
  isSameOriginMutation,
  recordFailedLogin,
  saveAdminCredentials,
  setSessionCookie,
  verifyAdminSession,
  verifyPassword
} from './_lib/security.js';

let authTablesReady = false;
async function ensureAuthTable(pool) {
  if (!pool || authTablesReady) return;
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS mapakti_collections (
        collection_key VARCHAR(100) PRIMARY KEY,
        data_json LONGTEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    authTablesReady = true;
  } catch (e) {}
}

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  let pool = null;
  if (process.env.DATABASE_URL) {
    try {
      pool = getPool();
      await ensureAuthTable(pool);
    } catch (dbErr) {
      console.error('[Auth DB Error]', dbErr.message);
      return res.status(503).json({ ok: false, message: 'Layanan autentikasi database sedang tidak tersedia.' });
    }
  }

  try {
    if (req.method === 'GET') {
      const session = await verifyAdminSession(req, pool);
      if (!session) {
        return res.status(200).json({ ok: true, authenticated: false });
      }
      const creds = await getOrInitAdminCredentials(pool);
      return res.status(200).json({
        ok: true,
        authenticated: true,
        adminAccount: {
          email: creds.email,
          isCustom: Boolean(creds.isCustom),
          updatedAt: creds.updatedAt || 'Bawaan Sistem'
        }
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

      const { action } = body || {};

      if (action === 'logout') {
        clearSessionCookie(req, res);
        return res.status(200).json({ ok: true, authenticated: false });
      }

      if (action === 'login') {
        const ip = getClientIp(req);
        const rate = checkLoginRateLimit(ip);
        if (!rate.allowed) {
          return res.status(429).json({
            ok: false,
            message: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(rate.retryAfterSec / 60)} menit.`
          });
        }

        const cleanEmail = String(body.email || '').trim().toLowerCase();
        const cleanPass = String(body.password || '').trim();
        if (!cleanEmail || !cleanPass) {
          return res.status(400).json({ ok: false, message: 'Email dan kata sandi wajib diisi.' });
        }

        const creds = await getOrInitAdminCredentials(pool);
        const emailMatch = cleanEmail === creds.email;
        const passMatch = verifyPassword(cleanPass, creds.salt, creds.passwordHash);

        if (!emailMatch || !passMatch) {
          recordFailedLogin(ip);
          return res.status(401).json({
            ok: false,
            message: 'Email atau kata sandi tidak sesuai.'
          });
        }

        clearFailedLogins(ip);
        const secret = await getAuthSecret(pool);
        const token = createSessionToken({ email: creds.email, v: creds.tokenVersion || 1 }, secret);
        setSessionCookie(req, res, token);

        return res.status(200).json({
          ok: true,
          authenticated: true,
          adminAccount: {
            email: creds.email,
            isCustom: Boolean(creds.isCustom),
            updatedAt: creds.updatedAt || 'Bawaan Sistem'
          }
        });
      }

      if (action === 'change_credentials') {
        if (!pool) {
          return res.status(503).json({
            ok: false,
            message: 'Database server belum terkonfigurasi untuk menyimpan perubahan kredensial.'
          });
        }

        const session = await verifyAdminSession(req, pool);
        if (!session) {
          return res.status(401).json({ ok: false, message: 'Sesi administrator tidak valid atau telah berakhir.' });
        }

        const currentPassword = String(body.currentPassword || '').trim();
        const newEmail = String(body.newEmail || '').trim().toLowerCase();
        const newPassword = String(body.newPassword || '').trim();

        const creds = await getOrInitAdminCredentials(pool);
        if (!verifyPassword(currentPassword, creds.salt, creds.passwordHash)) {
          return res.status(400).json({ ok: false, message: 'Kata sandi saat ini yang Anda masukkan salah.' });
        }

        if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
          return res.status(400).json({ ok: false, message: 'Format alamat email tidak valid.' });
        }

        if (!newPassword || newPassword.length < 8) {
          return res.status(400).json({ ok: false, message: 'Kata sandi baru minimal harus 8 karakter.' });
        }

        if (newPassword === currentPassword) {
          return res.status(400).json({ ok: false, message: 'Kata sandi baru tidak boleh sama dengan kata sandi lama.' });
        }

        const nowFormatted = new Date().toLocaleString('id-ID', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });

        const { salt, hash } = hashPassword(newPassword);
        const nextCreds = {
          email: newEmail,
          salt,
          passwordHash: hash,
          tokenVersion: (creds.tokenVersion || 1) + 1,
          isCustom: true,
          updatedAt: nowFormatted
        };

        await saveAdminCredentials(pool, nextCreds);

        // Keep non-secret metadata synced in settings row without storing password
        const [settingsRows] = await pool.execute(
          'SELECT data_json FROM mapakti_collections WHERE collection_key = ?',
          ['settings']
        );
        if (settingsRows.length > 0) {
          try {
            const currentSettings = JSON.parse(settingsRows[0].data_json);
            const cleaned = {
              ...currentSettings,
              adminAccount: {
                email: newEmail,
                isCustom: true,
                updatedAt: nowFormatted
              }
            };
            await pool.execute(
              'UPDATE mapakti_collections SET data_json = ?, updated_at = CURRENT_TIMESTAMP WHERE collection_key = ?',
              [JSON.stringify(cleaned), 'settings']
            );
          } catch (e) {}
        }

        const secret = await getAuthSecret(pool);
        const freshToken = createSessionToken({ email: nextCreds.email, v: nextCreds.tokenVersion }, secret);
        setSessionCookie(req, res, freshToken);

        return res.status(200).json({
          ok: true,
          authenticated: true,
          adminAccount: {
            email: nextCreds.email,
            isCustom: true,
            updatedAt: nowFormatted
          }
        });
      }

      return res.status(400).json({ ok: false, message: 'Action tidak dikenal.' });
    }

    return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
  } catch (err) {
    console.error('[Auth Error]', err);
    return res.status(500).json({ ok: false, message: 'Terjadi kesalahan pada layanan autentikasi.' });
  }
}
