import crypto from 'crypto';
import { checkBotId } from 'botid/server';
import { getSupabaseAnon, isSupabaseAuthConfigured } from './supabase.js';

export const ALLOWED_COLLECTION_KEYS = new Set([
  'settings',
  'profile',
  'divisions',
  'periods',
  'members',
  'programs',
  'activities',
  'act_regs',
  'mem_regs',
  'news',
  'gallery',
  'diklatsar',
  'achievements',
  'alumni',
  'audit_logs',
  'notifications'
]);

export const SESSION_COOKIE_NAME = 'mapakti_admin_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

const DEFAULT_BOOTSTRAP_EMAIL = 'admin@mapakti.tegal';

// In-memory sliding-window rate limiter per IP for auth endpoints
const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str) {
  let padded = str.replace(/-/g, '+').replace(/_/g, '/');
  while (padded.length % 4) {
    padded += '=';
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function checkLoginRateLimit(ip) {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record) return { allowed: true };

  if (now - record.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }

  if (record.count >= MAX_LOGIN_ATTEMPTS) {
    const retryAfterSec = Math.ceil((LOGIN_WINDOW_MS - (now - record.firstAttemptAt)) / 1000);
    return { allowed: false, retryAfterSec };
  }

  return { allowed: true };
}

export function recordFailedLogin(ip) {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record || now - record.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, firstAttemptAt: now });
  } else {
    record.count += 1;
    loginAttempts.set(ip, record);
  }
}

export function clearFailedLogins(ip) {
  loginAttempts.delete(ip);
}

export function applySecurityHeaders(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      const allowedList = (process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (originUrl.host === host || allowedList.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
      }
    } catch (e) {}
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Cache-Control, Pragma, X-Requested-With, x-is-human, x-path, x-method'
  );
}

export function isSameOriginMutation(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!host) return true;

  const allowedList = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const origin = req.headers.origin;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      return originUrl.host === host || allowedList.includes(origin);
    } catch (e) {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      const refUrl = new URL(referer);
      return refUrl.host === host || allowedList.includes(refUrl.origin);
    } catch (e) {
      return false;
    }
  }

  return true;
}

export function parseCookies(req) {
  const header = req.headers.cookie;
  const cookies = {};
  if (!header || typeof header !== 'string') return cookies;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch (e) {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function setSessionCookie(req, res, token) {
  if (!res) return;
  const isHttps =
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(req.socket?.encrypted) ||
    process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
  if (!res) return;
  const isHttps =
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(req.socket?.encrypted) ||
    process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getCookieSigningSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    return process.env.AUTH_SECRET;
  }
  return crypto
    .createHash('sha256')
    .update(
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.DATABASE_URL ||
        'mapakti-ephemeral-fallback-key'
    )
    .digest('hex');
}

export function createSessionToken(payload, secret = getCookieSigningSecret()) {
  const nowSec = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(
    JSON.stringify({
      at: payload.accessToken,
      rt: payload.refreshToken || '',
      email: payload.email,
      iat: nowSec,
      exp: nowSec + SESSION_TTL_SECONDS
    })
  );
  const sig = base64UrlEncode(crypto.createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifySessionToken(token, secret = getCookieSigningSecret()) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;

  try {
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', secret).update(body).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const parsed = JSON.parse(base64UrlDecode(body));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < nowSec || !parsed.at) {
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

export async function getActiveAdminMeta(pool) {
  const fallbackEmail = (process.env.ADMIN_EMAIL || DEFAULT_BOOTSTRAP_EMAIL).trim().toLowerCase();
  if (!pool) {
    return {
      email: fallbackEmail,
      isCustom: Boolean(process.env.ADMIN_PASSWORD),
      updatedAt: 'Konfigurasi Server'
    };
  }

  try {
    const { rows } = await pool.query(
      'SELECT id, email, is_custom, updated_at_label FROM public.admin_users ORDER BY updated_at DESC LIMIT 1'
    );
    if (rows.length > 0) {
      return {
        id: rows[0].id,
        email: rows[0].email,
        isCustom: Boolean(rows[0].is_custom),
        updatedAt: rows[0].updated_at_label || 'Bawaan Sistem'
      };
    }
  } catch (e) {}

  return {
    email: fallbackEmail,
    isCustom: Boolean(process.env.ADMIN_PASSWORD),
    updatedAt: 'Bawaan Sistem'
  };
}

export async function isAuthorizedAdminUser(pool, user) {
  if (!user || !user.id || !user.email) return null;
  const cleanEmail = user.email.trim().toLowerCase();
  const hasAdminRole = user.app_metadata?.role === 'admin';

  if (!pool) {
    return hasAdminRole ? { id: user.id, email: cleanEmail, isCustom: false, updatedAt: 'Bawaan Sistem' } : null;
  }

  const { rows } = await pool.query(
    'SELECT id, email, is_custom, updated_at_label FROM public.admin_users WHERE id = $1 OR LOWER(email) = $2 LIMIT 1',
    [user.id, cleanEmail]
  );

  if (rows.length > 0) {
    const row = rows[0];
    if (row.id !== user.id || row.email !== cleanEmail) {
      await pool.query(
        'UPDATE public.admin_users SET id = $1, email = $2, updated_at = NOW() WHERE email = $3 OR id = $1',
        [user.id, cleanEmail, row.email]
      );
    }
    return {
      id: user.id,
      email: cleanEmail,
      isCustom: Boolean(row.is_custom),
      updatedAt: row.updated_at_label || 'Bawaan Sistem'
    };
  }

  // Allow bootstrap email if admin_users table has no records yet, or explicit app_metadata role=admin
  const countRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM public.admin_users');
  const bootstrapEmail = (process.env.ADMIN_EMAIL || DEFAULT_BOOTSTRAP_EMAIL).trim().toLowerCase();
  if (hasAdminRole || (countRes.rows[0]?.cnt === 0 && cleanEmail === bootstrapEmail)) {
    await pool.query(
      `INSERT INTO public.admin_users (id, email, is_custom, updated_at_label)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, updated_at = NOW()`,
      [user.id, cleanEmail, Boolean(process.env.ADMIN_PASSWORD), 'Bawaan Sistem']
    );
    return {
      id: user.id,
      email: cleanEmail,
      isCustom: Boolean(process.env.ADMIN_PASSWORD),
      updatedAt: 'Bawaan Sistem'
    };
  }

  return null;
}

export async function verifyAdminSession(req, pool, res = null) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const payload = verifySessionToken(token);
  if (!payload || !isSupabaseAuthConfigured()) return null;

  try {
    const supabase = getSupabaseAnon();
    let { data, error } = await supabase.auth.getUser(payload.at);

    if ((error || !data?.user) && payload.rt) {
      const refreshed = await supabase.auth.refreshSession({ refresh_token: payload.rt });
      if (!refreshed.error && refreshed.data?.session?.user) {
        data = { user: refreshed.data.session.user };
        error = null;
        if (res) {
          const nextToken = createSessionToken({
            accessToken: refreshed.data.session.access_token,
            refreshToken: refreshed.data.session.refresh_token,
            email: refreshed.data.session.user.email.toLowerCase()
          });
          setSessionCookie(req, res, nextToken);
        }
      }
    }

    if (error || !data?.user) return null;

    const adminMeta = await isAuthorizedAdminUser(pool, data.user);
    if (!adminMeta) return null;

    return {
      userId: data.user.id,
      email: adminMeta.email,
      adminMeta
    };
  } catch (e) {
    return null;
  }
}

// Recursively remove prototype pollution keys (__proto__, constructor, prototype)
export function stripPrototypeKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripPrototypeKeys);
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const key of Object.keys(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      clean[key] = stripPrototypeKeys(value[key]);
    }
    return clean;
  }
  return value;
}

export function sanitizeExternalUrl(url, fallback = '') {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
    return fallback;
  } catch (e) {
    return fallback;
  }
}

export function sanitizeSettingsObject(settings, { isAdmin = false } = {}) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy = { ...settings };

  if (!isAdmin) {
    delete copy.adminAccount;
  } else if (copy.adminAccount && typeof copy.adminAccount === 'object') {
    copy.adminAccount = {
      email: copy.adminAccount.email || DEFAULT_BOOTSTRAP_EMAIL,
      isCustom: Boolean(copy.adminAccount.isCustom),
      updatedAt: copy.adminAccount.updatedAt || 'Bawaan Sistem'
    };
  }

  if (copy.socialMedia && typeof copy.socialMedia === 'object') {
    copy.socialMedia = {
      instagram: sanitizeExternalUrl(copy.socialMedia.instagram, ''),
      youtube: sanitizeExternalUrl(copy.socialMedia.youtube, ''),
      facebook: sanitizeExternalUrl(copy.socialMedia.facebook, ''),
      tiktok: sanitizeExternalUrl(copy.socialMedia.tiktok, '')
    };
  }

  if (typeof copy.registrationGformUrl === 'string') {
    copy.registrationGformUrl = sanitizeExternalUrl(copy.registrationGformUrl, 'https://forms.gle/');
  }

  return copy;
}

export function sanitizeCollectionForResponse(key, data, { isAdmin = false } = {}) {
  if (data === null || data === undefined) return data;

  if (key === 'settings') {
    return sanitizeSettingsObject(data, { isAdmin });
  }

  if (isAdmin) {
    return data;
  }

  if (key === 'members' && Array.isArray(data)) {
    return data
      .filter((m) => m && m.isPublished === true)
      .map(({ phone, email, ...publicFields }) => publicFields);
  }

  if (key === 'alumni' && Array.isArray(data)) {
    return data.filter((a) => a && a.isPublished === true);
  }

  if (key === 'news' && Array.isArray(data)) {
    return data.filter((n) => n && !n.isDraft);
  }

  if (key === 'act_regs' || key === 'mem_regs' || key === 'audit_logs' || key === 'notifications') {
    return [];
  }

  return data;
}

/**
 * Verify request via Vercel BotID on protected mutation endpoints.
 * Skips only in non-Vercel production environments lacking Vercel request context.
 */
export async function verifyBotRequest(req) {
  const hasVercelContext = Boolean(globalThis[Symbol.for('@vercel/request-context')]?.get?.());
  if (process.env.NODE_ENV === 'production' && !hasVercelContext && !process.env.VERCEL) {
    return { allowed: true, bypassed: true };
  }

  try {
    const verification = await checkBotId({
      advancedOptions: { headers: req.headers }
    });
    if (verification.isBot) {
      return {
        allowed: false,
        status: 403,
        message: 'Akses ditolak: Aktivitas bot terdeteksi.'
      };
    }
    return { allowed: true, verification };
  } catch (err) {
    console.error('[BotID Error]', err?.message || err);
    return {
      allowed: false,
      status: 503,
      message: 'Verifikasi keamanan BotID gagal dijalankan.'
    };
  }
}
