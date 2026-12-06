import crypto from 'crypto';
import { getPool } from './db.js';
import { ensureSchema } from './_lib/repository.js';
import {
  getStorageBucket,
  getSupabaseAdmin,
  isSupabaseAdminConfigured
} from './_lib/supabase.js';
import {
  applySecurityHeaders,
  isSameOriginMutation,
  verifyAdminSession,
  verifyBotRequest
} from './_lib/security.js';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg'
};

function sanitizeSvgBuffer(svgStr) {
  let clean = svgStr;
  clean = clean.replace(/<\s*(script|foreignObject|iframe|object|embed|applet)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '');
  clean = clean.replace(/<\s*(script|foreignObject|iframe|object|embed|applet)[^>]*\/?\s*>/gi, '');
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(/(xlink:href|href)\s*=\s*(['"])\s*(?:javascript:|vbscript:|data:text\/html)[\s\S]*?\2/gi, '$1=$2#$2');
  return Buffer.from(clean, 'utf8');
}

function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;

  const base64Match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif|avif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/i);
  if (base64Match) {
    const mime = base64Match[1].toLowerCase();
    const buffer = Buffer.from(base64Match[2], 'base64');
    return {
      mime,
      buffer: mime === 'image/svg+xml' ? sanitizeSvgBuffer(buffer.toString('utf8')) : buffer
    };
  }

  const svgUtf8Match = dataUrl.match(/^data:image\/svg\+xml(?:;charset=utf-8)?,(.*)$/i);
  if (svgUtf8Match) {
    const decoded = decodeURIComponent(svgUtf8Match[1]);
    return { mime: 'image/svg+xml', buffer: sanitizeSvgBuffer(decoded) };
  }

  return null;
}

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
  }

  if (!isSameOriginMutation(req)) {
    return res.status(403).json({ ok: false, message: 'Forbidden cross-origin request' });
  }

  const botCheck = await verifyBotRequest(req);
  if (!botCheck.allowed) {
    return res.status(botCheck.status).json({ ok: false, message: botCheck.message });
  }

  if (!isSupabaseAdminConfigured() || !process.env.DATABASE_URL) {
    return res.status(503).json({
      ok: false,
      offline: true,
      message: 'Supabase Storage belum dikonfigurasi pada server.'
    });
  }

  let pool;
  try {
    pool = getPool();
    await ensureSchema(pool);
  } catch (err) {
    return res.status(503).json({ ok: false, message: 'Database Supabase sedang tidak tersedia.' });
  }

  const session = await verifyAdminSession(req, pool, res);
  if (!session) {
    return res.status(401).json({ ok: false, message: 'Akses ditolak: Silakan login sebagai administrator.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (e) {
      body = {};
    }
  }

  const parsed = parseImageDataUrl(body?.dataUrl);
  if (!parsed || !MIME_TO_EXT[parsed.mime]) {
    return res.status(400).json({ ok: false, message: 'Format gambar tidak valid.' });
  }

  if (parsed.buffer.length === 0 || parsed.buffer.length > MAX_UPLOAD_BYTES) {
    return res.status(413).json({ ok: false, message: 'Ukuran gambar melebihi batas maksimal 5 MB.' });
  }

  const rawFolder = String(body?.folder || 'general')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  const folder = rawFolder || 'general';
  const ext = MIME_TO_EXT[parsed.mime];
  const baseName = String(body?.filename || 'image')
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'image';

  const objectPath = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${baseName}.${ext}`;
  const bucket = getStorageBucket();

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(bucket)
      .upload(objectPath, parsed.buffer, {
        contentType: parsed.mime,
        cacheControl: '31536000',
        upsert: false
      });

    if (uploadErr) {
      console.error('[Supabase Upload Error]', uploadErr.message);
      return res.status(500).json({ ok: false, message: `Gagal mengunggah ke Supabase Storage: ${uploadErr.message}` });
    }

    const { data: pub } = supabaseAdmin.storage.from(bucket).getPublicUrl(objectPath);
    return res.status(200).json({
      ok: true,
      url: pub.publicUrl,
      path: objectPath,
      bucket
    });
  } catch (err) {
    console.error('[Upload Error]', err);
    return res.status(500).json({ ok: false, message: 'Terjadi kesalahan saat mengunggah berkas.' });
  }
}
