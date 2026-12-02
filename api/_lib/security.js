import crypto from 'crypto';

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

const INTERNAL_CREDENTIALS_KEY = '_admin_credentials';
const INTERNAL_SECRET_KEY = '_server_auth_secret';
const DEFAULT_BOOTSTRAP_EMAIL = 'admin@mapakti.tegal';
const DEFAULT_BOOTSTRAP_PASS = 'MAPAKTI17JULI';

// In-memory sliding-window rate limiter per IP for auth endpoints
const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

let cachedDbSecret = null;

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

  // Strict same-origin / allow-listed CORS (never wildcard '*' with credentials)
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
    'Content-Type, Accept, Cache-Control, Pragma, X-Requested-With'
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

export function hashPassword(password, saltHex = null) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256').toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, expectedHashHex) {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const derived = crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256');
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch (e) {
    return false;
  }
}

export async function getAuthSecret(pool) {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    return process.env.AUTH_SECRET;
  }
  if (cachedDbSecret) return cachedDbSecret;

  if (pool) {
    try {
      const [rows] = await pool.execute(
        'SELECT data_json FROM mapakti_collections WHERE collection_key = ?',
        [INTERNAL_SECRET_KEY]
      );
      if (rows.length > 0) {
        const parsed = JSON.parse(rows[0].data_json);
        if (parsed?.secret) {
          cachedDbSecret = parsed.secret;
          return cachedDbSecret;
        }
      }

      const generated = crypto.randomBytes(32).toString('hex');
      await pool.execute(
        `INSERT INTO mapakti_collections (collection_key, data_json)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE data_json = data_json`,
        [INTERNAL_SECRET_KEY, JSON.stringify({ secret: generated })]
      );
      const [recheck] = await pool.execute(
        'SELECT data_json FROM mapakti_collections WHERE collection_key = ?',
        [INTERNAL_SECRET_KEY]
      );
      if (recheck.length > 0) {
        const parsed = JSON.parse(recheck[0].data_json);
        if (parsed?.secret) {
          cachedDbSecret = parsed.secret;
          return cachedDbSecret;
        }
      }
    } catch (e) {}
  }

  return crypto
    .createHash('sha256')
    .update(process.env.DATABASE_URL || 'mapakti-ephemeral-fallback-key')
    .digest('hex');
}

export function createSessionToken(payload, secret) {
  const nowSec = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(
    JSON.stringify({
      email: payload.email,
      v: payload.v || 1,
      iat: nowSec,
      exp: nowSec + SESSION_TTL_SECONDS
    })
  );
  const sig = base64UrlEncode(crypto.createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifySessionToken(token, secret) {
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
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < nowSec) {
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

export async function getOrInitAdminCredentials(pool) {
  if (!pool) {
    const envEmail = (process.env.ADMIN_EMAIL || DEFAULT_BOOTSTRAP_EMAIL).trim().toLowerCase();
    const envPass = (process.env.ADMIN_PASSWORD || DEFAULT_BOOTSTRAP_PASS).trim();
    const { salt, hash } = hashPassword(envPass);
    return {
      email: envEmail,
      salt,
      passwordHash: hash,
      tokenVersion: 1,
      isCustom: Boolean(process.env.ADMIN_PASSWORD),
      updatedAt: 'Konfigurasi Server'
    };
  }

  const [credRows] = await pool.execute(
    'SELECT data_json FROM mapakti_collections WHERE collection_key = ?',
    [INTERNAL_CREDENTIALS_KEY]
  );

  if (credRows.length > 0) {
    try {
      const cred = JSON.parse(credRows[0].data_json);
      if (cred?.email && cred?.passwordHash && cred?.salt) {
        return cred;
      }
    } catch (e) {}
  }

  // Migrate legacy plaintext adminAccount from settings row if present
  let email = (process.env.ADMIN_EMAIL || DEFAULT_BOOTSTRAP_EMAIL).trim().toLowerCase();
  let plainPass = (process.env.ADMIN_PASSWORD || DEFAULT_BOOTSTRAP_PASS).trim();
  let isCustom = Boolean(process.env.ADMIN_PASSWORD);
  let updatedAt = 'Bawaan Sistem';

  const [settingsRows] = await pool.execute(
    'SELECT data_json FROM mapakti_collections WHERE collection_key = ?',
    ['settings']
  );

  if (settingsRows.length > 0) {
    try {
      const parsedSettings = JSON.parse(settingsRows[0].data_json);
      const legacyAcc = parsedSettings?.adminAccount;
      if (legacyAcc?.email && legacyAcc?.password) {
        email = String(legacyAcc.email).trim().toLowerCase();
        plainPass = String(legacyAcc.password).trim();
        isCustom = Boolean(legacyAcc.isCustom);
        updatedAt = legacyAcc.updatedAt || updatedAt;

        // Strip legacy plaintext password from settings row in DB
        const cleanAccount = { email, isCustom, updatedAt };
        const cleanedSettings = { ...parsedSettings, adminAccount: cleanAccount };
        await pool.execute(
          'UPDATE mapakti_collections SET data_json = ?, updated_at = CURRENT_TIMESTAMP WHERE collection_key = ?',
          [JSON.stringify(cleanedSettings), 'settings']
        );
      }
    } catch (e) {}
  }

  const { salt, hash } = hashPassword(plainPass);
  const initialCreds = {
    email,
    salt,
    passwordHash: hash,
    tokenVersion: 1,
    isCustom,
    updatedAt
  };

  await pool.execute(
    `INSERT INTO mapakti_collections (collection_key, data_json)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = CURRENT_TIMESTAMP`,
    [INTERNAL_CREDENTIALS_KEY, JSON.stringify(initialCreds)]
  );

  return initialCreds;
}

export async function saveAdminCredentials(pool, creds) {
  await pool.execute(
    `INSERT INTO mapakti_collections (collection_key, data_json)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = CURRENT_TIMESTAMP`,
    [INTERNAL_CREDENTIALS_KEY, JSON.stringify(creds)]
  );
}

export async function verifyAdminSession(req, pool) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const secret = await getAuthSecret(pool);
  const payload = verifySessionToken(token, secret);
  if (!payload) return null;

  if (pool) {
    const creds = await getOrInitAdminCredentials(pool);
    if ((creds.tokenVersion || 1) !== (payload.v || 1)) {
      return null;
    }
    if (creds.email !== payload.email) {
      return null;
    }
  }

  return payload;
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

  // Never expose password hashes or plaintext passwords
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

  // Unauthenticated public responses must not leak private/unpublished PII or internal logs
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
