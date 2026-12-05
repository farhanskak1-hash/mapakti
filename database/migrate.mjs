// Script migrasi database & setup Supabase untuk MAPAKTI UPS Tegal
// Jalankan: DATABASE_URL="postgresql://..." SUPABASE_URL="https://..." SUPABASE_SERVICE_ROLE_KEY="..." node database/migrate.mjs

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { upsertCollection } from '../api/_lib/repository.js';

const { Client } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

function loadEnvFileIfPresent() {
  try {
    const envPath = join(rootDir, '.env');
    const raw = readFileSync(envPath, 'utf8');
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
  } catch (e) {
    // .env opsional; environment variables bisa langsung di-pass lewat CLI
  }
}

loadEnvFileIfPresent();

const DATABASE_URL = process.env.DATABASE_URL || process.env.DB_URL;
if (!DATABASE_URL) {
  console.error('❌ Environment variable DATABASE_URL (Supabase PostgreSQL) belum diisi!');
  console.error('   Contoh: DATABASE_URL="postgresql://postgres.[ref]:[PASS]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres" node database/migrate.mjs');
  process.exit(1);
}

const forceSeed = process.argv.includes('--force-seed');

async function ensureSupabaseAdminAndStorage(client) {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    console.log('ℹ️  SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY tidak diset — lewati setup Auth & Storage bucket via SDK.');
    return;
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  // 1. Pastikan Storage bucket mapakti-media tersedia
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'mapakti-media').trim();
  const { data: buckets } = await supabaseAdmin.storage.listBuckets();
  const exists = Array.isArray(buckets) && buckets.some((b) => b.id === bucket || b.name === bucket);
  if (!exists) {
    const { error: bucketErr } = await supabaseAdmin.storage.createBucket(bucket, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml']
    });
    if (bucketErr) {
      console.warn(`⚠️  Gagal membuat bucket ${bucket}:`, bucketErr.message);
    } else {
      console.log(`✅ Storage bucket "${bucket}" berhasil dibuat.`);
    }
  } else {
    console.log(`✔ Storage bucket "${bucket}" sudah tersedia.`);
  }

  // 2. Pastikan akun admin awal tersedia di Supabase Auth + public.admin_users
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@mapakti.tegal').trim().toLowerCase();
  const adminPassword = (process.env.ADMIN_PASSWORD || 'MAPAKTI17JULI').trim();

  const { rows: existingAdmins } = await client.query('SELECT id, email FROM public.admin_users LIMIT 1');
  if (existingAdmins.length > 0) {
    console.log(`✔ Admin terdaftar di database: ${existingAdmins[0].email}`);
    return;
  }

  let authUser = null;
  const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email: adminEmail,
    password: adminPassword,
    email_confirm: true,
    app_metadata: { role: 'admin' }
  });

  if (!createErr && created?.user) {
    authUser = created.user;
    console.log(`✅ Akun admin Supabase Auth dibuat: ${adminEmail}`);
  } else {
    // Jika user sudah ada di auth.users, cari dan tautkan ke public.admin_users
    const { data: listed } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
    authUser = listed?.users?.find((u) => u.email?.toLowerCase() === adminEmail) || null;
    if (authUser) {
      await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
        app_metadata: { ...(authUser.app_metadata || {}), role: 'admin' },
        email_confirm: true
      });
      console.log(`✔ Menautkan user Supabase Auth yang sudah ada: ${adminEmail}`);
    } else if (createErr) {
      console.warn('⚠️  Gagal membuat user admin di Supabase Auth:', createErr.message);
    }
  }

  if (authUser) {
    await client.query(
      `INSERT INTO public.admin_users (id, email, is_custom, updated_at_label)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, updated_at = NOW()`,
      [authUser.id, adminEmail, Boolean(process.env.ADMIN_PASSWORD), 'Bawaan Sistem']
    );
  }
}

async function run() {
  const client = new Client({
    connectionString: DATABASE_URL,
    ssl: process.env.DB_SSL_CA
      ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n'), rejectUnauthorized: true }
      : { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' }
  });

  await client.connect();
  console.log('✅ Terhubung ke Supabase PostgreSQL');

  const schemaSql = readFileSync(join(rootDir, 'supabase', 'schema.sql'), 'utf8');
  console.log('⏳ Menjalankan skema relasional, RLS, dan Storage bucket...');
  await client.query(schemaSql);
  console.log('✅ Seluruh tabel relasional dan policy berhasil diterapkan.');

  // Adapter ringan agar upsertCollection dapat berjalan di atas single Client
  const clientAsPool = {
    query: (...args) => client.query(...args),
    connect: async () => ({
      query: (...args) => client.query(...args),
      release: () => {}
    })
  };

  const seedRaw = JSON.parse(readFileSync(join(__dirname, 'seedData.json'), 'utf8'));
  const { rows: metaRows } = await client.query('SELECT collection_key FROM public.collection_sync_meta');
  const existingKeys = new Set(metaRows.map((r) => r.collection_key));

  const seedOrder = [
    'settings',
    'profile',
    'divisions',
    'members',
    'periods',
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
  ];

  console.log('⏳ Mengisi seed data awal ke tabel relasional...');
  for (const key of seedOrder) {
    if (!forceSeed && existingKeys.has(key)) {
      console.log(`   ↷ ${key} (sudah terisi, dilewati)`);
      continue;
    }
    if (seedRaw[key] !== undefined) {
      await upsertCollection(clientAsPool, key, seedRaw[key]);
      console.log(`   ✔ ${key}`);
    }
  }

  await ensureSupabaseAdminAndStorage(client);
  await client.end();
  console.log('\n🎉 Migrasi Supabase selesai! Silakan pastikan env Vercel/Laravel sudah diisi dan restart server.');
}

run().catch((err) => {
  console.error('❌ Migrasi gagal:', err.message);
  process.exit(1);
});
