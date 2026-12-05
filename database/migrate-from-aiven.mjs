// Script transfer data langsung dari Aiven MySQL ke Supabase PostgreSQL + Storage
// Penggunaan:
//   AIVEN_DATABASE_URL="mysql://user:pass@host:port/db" node database/migrate-from-aiven.mjs
// Opsi:
//   --dry-run            Baca & validasi data Aiven tanpa menulis ke Supabase
//   --skip-media-upload  Pertahankan data:image/... tanpa upload ke Supabase Storage

import crypto from 'crypto';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import mysql from 'mysql2/promise';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { ALLOWED_COLLECTION_KEYS } from '../api/_lib/security.js';
import { ensureSchema, upsertMultipleCollections } from '../api/_lib/repository.js';

const { Pool } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

function loadEnvFileIfPresent() {
  try {
    const raw = readFileSync(join(rootDir, '.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch (e) {}
}

function getArgValue(prefix) {
  const match = process.argv.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : '';
}

export function mapAivenRowsToPayload(rows) {
  const payload = {};
  let legacyAdminEmail = null;

  for (const row of rows || []) {
    const rawKey = String(row.collection_key || '').trim();
    if (!rawKey) continue;

    let parsed;
    try {
      parsed = typeof row.data_json === 'string' ? JSON.parse(row.data_json) : row.data_json;
    } catch (e) {
      console.warn(`⚠️  Lewati ${rawKey}: JSON tidak valid (${e.message})`);
      continue;
    }

    if (rawKey === '_admin_credentials' && parsed?.email) {
      legacyAdminEmail = String(parsed.email).trim().toLowerCase();
      continue;
    }
    if (rawKey.startsWith('_')) {
      continue;
    }

    const targetKey = rawKey === 'proker' ? 'programs' : rawKey;
    if (!ALLOWED_COLLECTION_KEYS.has(targetKey)) continue;

    if (targetKey === 'settings' && parsed && typeof parsed === 'object') {
      const { adminAccount, ...safeSettings } = parsed;
      if (!legacyAdminEmail && adminAccount?.email) {
        legacyAdminEmail = String(adminAccount.email).trim().toLowerCase();
      }
      payload.settings = safeSettings;
      continue;
    }

    // Hindari menimpa 'programs' jika sudah terisi dan datang dari alias lama 'proker'
    if (rawKey === 'proker' && Array.isArray(payload.programs) && payload.programs.length > 0) {
      continue;
    }

    payload[targetKey] = parsed;
  }

  return { payload, legacyAdminEmail };
}

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg'
};

function decodeImageDataUrl(str) {
  if (typeof str !== 'string' || !str.startsWith('data:image/')) return null;
  const b64 = str.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif|avif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/i);
  if (b64) {
    const mime = b64[1].toLowerCase();
    return { mime, buffer: Buffer.from(b64[2], 'base64') };
  }
  const svg = str.match(/^data:image\/svg\+xml(?:;charset=utf-8)?,(.*)$/i);
  if (svg) {
    return { mime: 'image/svg+xml', buffer: Buffer.from(decodeURIComponent(svg[1]), 'utf8') };
  }
  return null;
}

async function migrateEmbeddedImages(value, folder, supabaseAdmin, bucket, stats) {
  if (Array.isArray(value)) {
    const next = [];
    for (const item of value) {
      next.push(await migrateEmbeddedImages(item, folder, supabaseAdmin, bucket, stats));
    }
    return next;
  }

  if (value && typeof value === 'object') {
    const next = {};
    for (const [k, v] of Object.entries(value)) {
      next[k] = await migrateEmbeddedImages(v, folder, supabaseAdmin, bucket, stats);
    }
    return next;
  }

  if (typeof value === 'string' && value.startsWith('data:image/')) {
    const parsed = decodeImageDataUrl(value);
    if (!parsed || !MIME_TO_EXT[parsed.mime]) return value;
    stats.found += 1;
    if (!supabaseAdmin) return value;

    const hash = crypto.createHash('sha1').update(parsed.buffer).digest('hex').slice(0, 12);
    const objectPath = `migrated/${folder}/${hash}.${MIME_TO_EXT[parsed.mime]}`;
    const { error } = await supabaseAdmin.storage.from(bucket).upload(objectPath, parsed.buffer, {
      contentType: parsed.mime,
      cacheControl: '31536000',
      upsert: true
    });

    if (error) {
      stats.failed += 1;
      console.warn(`⚠️  Gagal upload gambar (${objectPath}): ${error.message}`);
      return value;
    }

    stats.uploaded += 1;
    const { data: pub } = supabaseAdmin.storage.from(bucket).getPublicUrl(objectPath);
    return pub.publicUrl;
  }

  return value;
}

async function main() {
  loadEnvFileIfPresent();

  const aivenUrl = getArgValue('--aiven=') || process.env.AIVEN_DATABASE_URL;
  const supabaseDbUrl = getArgValue('--supabase=') || process.env.DATABASE_URL || process.env.DB_URL;
  const dryRun = process.argv.includes('--dry-run');
  const skipMediaUpload = process.argv.includes('--skip-media-upload');

  if (!aivenUrl) {
    console.error('❌ AIVEN_DATABASE_URL belum diatur!');
    console.error('   Contoh: $env:AIVEN_DATABASE_URL="mysql://avnadmin:PASS@host:port/defaultdb"; node database/migrate-from-aiven.mjs');
    process.exit(1);
  }

  if (!dryRun && (!supabaseDbUrl || supabaseDbUrl.includes('YOUR_DB_PASSWORD'))) {
    console.error('❌ DATABASE_URL Supabase belum lengkap (masih berisi placeholder YOUR_DB_PASSWORD atau kosong).');
    process.exit(1);
  }

  const parsedAiven = new URL(aivenUrl);
  const conn = await mysql.createConnection({
    host: parsedAiven.hostname,
    port: Number(parsedAiven.port) || 3306,
    user: decodeURIComponent(parsedAiven.username),
    password: decodeURIComponent(parsedAiven.password),
    database: parsedAiven.pathname.replace(/^\//, '') || 'defaultdb',
    ssl: { rejectUnauthorized: false },
    connectTimeout: 30000
  });

  console.log('✅ Terhubung ke Aiven MySQL:', parsedAiven.hostname);
  const [rows] = await conn.query('SELECT collection_key, data_json FROM mapakti_collections');
  const { payload, legacyAdminEmail } = mapAivenRowsToPayload(rows);

  // Fallback jika tabel members ada tetapi mapakti_collections tidak menyimpan members
  if (!Array.isArray(payload.members) || payload.members.length === 0) {
    try {
      const [mRows] = await conn.query('SELECT * FROM members');
      if (mRows.length > 0) {
        payload.members = mRows.map((m) => ({
          id: m.id,
          name: m.name,
          nia: m.nia || '',
          generation: m.generation || '',
          joinYear: m.join_year,
          faculty: m.faculty || '',
          membershipStatus: m.membership_status || 'Anggota Tetap',
          specializationDivision: m.specialization_division || 'Hutan Gunung',
          phone: m.phone || '',
          email: m.email || '',
          achievements: m.achievements || '',
          photoUrl: m.photo_url || '',
          isPublished: Boolean(m.is_published)
        }));
      }
    } catch (e) {}
  }

  await conn.end();

  console.log('📦 Koleksi terbaca dari Aiven:');
  for (const [k, v] of Object.entries(payload)) {
    console.log(`   • ${k}: ${Array.isArray(v) ? `${v.length} item` : 'object'}`);
  }

  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const canUploadMedia =
    !dryRun && !skipMediaUpload && supabaseUrl && serviceKey && !serviceKey.includes('YOUR_SUPABASE_SECRET_KEY');
  const supabaseAdmin = canUploadMedia
    ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'mapakti-media').trim();

  const imgStats = { found: 0, uploaded: 0, failed: 0 };
  for (const k of Object.keys(payload)) {
    payload[k] = await migrateEmbeddedImages(payload[k], k, supabaseAdmin, bucket, imgStats);
  }

  if (imgStats.found > 0) {
    console.log(
      supabaseAdmin
        ? `🖼️  Gambar Base64: ${imgStats.found} ditemukan, ${imgStats.uploaded} diunggah ke bucket "${bucket}", ${imgStats.failed} gagal.`
        : `🖼️  Gambar Base64: ${imgStats.found} ditemukan (disimpan apa adanya; isi SUPABASE_SERVICE_ROLE_KEY untuk auto-upload ke Storage).`
    );
  }

  if (dryRun) {
    console.log('\n🔍 Mode --dry-run selesai. Tidak ada data yang ditulis ke Supabase.');
    return;
  }

  const pool = new Pool({
    connectionString: supabaseDbUrl,
    ssl: process.env.DB_SSL_CA
      ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n'), rejectUnauthorized: true }
      : { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' }
  });

  try {
    await ensureSchema(pool);
    await upsertMultipleCollections(pool, payload);
    console.log('\n🎉 Seluruh data Aiven MySQL berhasil ditransfer ke tabel relasional Supabase!');
    if (legacyAdminEmail) {
      console.log(
        `ℹ️  Email admin sebelumnya di Aiven: ${legacyAdminEmail}. Pastikan ADMIN_EMAIL/ADMIN_PASSWORD di .env sudah sesuai untuk login ke Supabase Auth.`
      );
    }
  } finally {
    await pool.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('❌ Transfer gagal:', err.message);
    process.exit(1);
  });
}
