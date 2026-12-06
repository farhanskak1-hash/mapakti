import { getPool } from './db.js';
import { ensureSchema } from './_lib/repository.js';
import {
  getSupabaseAdmin,
  getSupabaseAnon,
  isSupabaseAdminConfigured,
  isSupabaseAuthConfigured
} from './_lib/supabase.js';
import {
  applySecurityHeaders,
  checkLoginRateLimit,
  clearFailedLogins,
  clearSessionCookie,
  createSessionToken,
  getActiveAdminMeta,
  getClientIp,
  isAuthorizedAdminUser,
  isSameOriginMutation,
  recordFailedLogin,
  setSessionCookie,
  verifyAdminSession,
  verifyBotRequest
} from './_lib/security.js';

const DEFAULT_BOOTSTRAP_EMAIL = 'admin@mapakti.tegal';
const DEFAULT_BOOTSTRAP_PASS = 'MAPAKTI17JULI';

async function tryBootstrapFirstAdmin(pool, cleanEmail, cleanPass) {
  if (!isSupabaseAdminConfigured()) return false;

  const { rows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM public.admin_users');
  if ((rows[0]?.cnt || 0) > 0) return false;

  const expectedEmail = (process.env.ADMIN_EMAIL || DEFAULT_BOOTSTRAP_EMAIL).trim().toLowerCase();
  const expectedPass = (process.env.ADMIN_PASSWORD || DEFAULT_BOOTSTRAP_PASS).trim();
  if (cleanEmail !== expectedEmail || cleanPass !== expectedPass) return false;

  const supabaseAdmin = getSupabaseAdmin();
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: expectedEmail,
    password: expectedPass,
    email_confirm: true,
    app_metadata: { role: 'admin' }
  });

  if (error || !data?.user) {
    return false;
  }

  await pool.query(
    `INSERT INTO public.admin_users (id, email, is_custom, updated_at_label)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO NOTHING`,
    [data.user.id, expectedEmail, Boolean(process.env.ADMIN_PASSWORD), 'Bawaan Sistem']
  );

  return true;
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
      await ensureSchema(pool);
    } catch (dbErr) {
      console.error('[Auth DB Error]', dbErr.message);
      return res.status(503).json({ ok: false, message: 'Layanan database Supabase sedang tidak tersedia.' });
    }
  }

  try {
    if (req.method === 'GET') {
      const session = await verifyAdminSession(req, pool, res);
      if (!session) {
        return res.status(200).json({ ok: true, authenticated: false });
      }
      const meta = session.adminMeta || (await getActiveAdminMeta(pool));
      return res.status(200).json({
        ok: true,
        authenticated: true,
        adminAccount: {
          email: meta.email,
          isCustom: Boolean(meta.isCustom),
          updatedAt: meta.updatedAt || 'Bawaan Sistem'
        }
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

      const { action } = body || {};

      if (action === 'logout') {
        clearSessionCookie(req, res);
        return res.status(200).json({ ok: true, authenticated: false });
      }

      if (!isSupabaseAuthConfigured() || !pool) {
        return res.status(503).json({
          ok: false,
          message: 'Supabase Auth dan DATABASE_URL belum dikonfigurasi pada server.'
        });
      }

      const supabaseAnon = getSupabaseAnon();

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

        let authRes = await supabaseAnon.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPass
        });

        if (authRes.error || !authRes.data?.session?.user) {
          const bootstrapped = await tryBootstrapFirstAdmin(pool, cleanEmail, cleanPass);
          if (bootstrapped) {
            authRes = await supabaseAnon.auth.signInWithPassword({
              email: cleanEmail,
              password: cleanPass
            });
          }
        }

        if (authRes.error || !authRes.data?.session?.user) {
          recordFailedLogin(ip);
          return res.status(401).json({
            ok: false,
            message: 'Email atau kata sandi tidak sesuai.'
          });
        }

        const adminMeta = await isAuthorizedAdminUser(pool, authRes.data.session.user);
        if (!adminMeta) {
          recordFailedLogin(ip);
          return res.status(403).json({
            ok: false,
            message: 'Akun ini tidak terdaftar sebagai administrator MAPAKTI.'
          });
        }

        clearFailedLogins(ip);
        const token = createSessionToken({
          accessToken: authRes.data.session.access_token,
          refreshToken: authRes.data.session.refresh_token,
          email: adminMeta.email
        });
        setSessionCookie(req, res, token);

        return res.status(200).json({
          ok: true,
          authenticated: true,
          adminAccount: {
            email: adminMeta.email,
            isCustom: Boolean(adminMeta.isCustom),
            updatedAt: adminMeta.updatedAt || 'Bawaan Sistem'
          }
        });
      }

      if (action === 'change_credentials') {
        const session = await verifyAdminSession(req, pool, res);
        if (!session) {
          return res.status(401).json({ ok: false, message: 'Sesi administrator tidak valid atau telah berakhir.' });
        }

        if (!isSupabaseAdminConfigured()) {
          return res.status(503).json({
            ok: false,
            message: 'SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi untuk memperbarui akun Supabase Auth.'
          });
        }

        const currentPassword = String(body.currentPassword || '').trim();
        const newEmail = String(body.newEmail || '').trim().toLowerCase();
        const newPassword = String(body.newPassword || '').trim();

        const verifyCurrent = await supabaseAnon.auth.signInWithPassword({
          email: session.email,
          password: currentPassword
        });
        if (verifyCurrent.error) {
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

        const supabaseAdmin = getSupabaseAdmin();
        const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(session.userId, {
          email: newEmail,
          password: newPassword,
          email_confirm: true,
          app_metadata: { role: 'admin' }
        });

        if (updateErr) {
          return res.status(400).json({
            ok: false,
            message: updateErr.message || 'Gagal memperbarui kredensial pada Supabase Auth.'
          });
        }

        const nowFormatted = new Date().toLocaleString('id-ID', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });

        await pool.query(
          `INSERT INTO public.admin_users (id, email, is_custom, updated_at_label, updated_at)
           VALUES ($1, $2, TRUE, $3, NOW())
           ON CONFLICT (id) DO UPDATE SET
             email = EXCLUDED.email,
             is_custom = TRUE,
             updated_at_label = EXCLUDED.updated_at_label,
             updated_at = NOW()`,
          [session.userId, newEmail, nowFormatted]
        );

        const freshSignIn = await supabaseAnon.auth.signInWithPassword({
          email: newEmail,
          password: newPassword
        });
        if (!freshSignIn.error && freshSignIn.data?.session) {
          const freshToken = createSessionToken({
            accessToken: freshSignIn.data.session.access_token,
            refreshToken: freshSignIn.data.session.refresh_token,
            email: newEmail
          });
          setSessionCookie(req, res, freshToken);
        }

        return res.status(200).json({
          ok: true,
          authenticated: true,
          adminAccount: {
            email: newEmail,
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
