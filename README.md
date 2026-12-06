<p align="center">
  <img src="public/images/logo-mapakti.png" width="120" alt="Logo MAPAKTI">
</p>

<h1 align="center">MAPAKTI — Universitas Pancasakti Tegal</h1>

<p align="center">
  Website resmi <strong>Mahasiswa Pencinta Alam Universitas Pancasakti Tegal (MAPAKTI)</strong>.<br>
  <a href="https://mapakti.site">mapakti.site</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19">
  <img src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white" alt="Vite 6">
  <img src="https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS 3">
  <img src="https://img.shields.io/badge/Laravel-13-FF2D20?logo=laravel&logoColor=white" alt="Laravel 13">
  <img src="https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase&logoColor=white" alt="Supabase">
  <img src="https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white" alt="Vercel">
</p>

## Tentang Proyek

Aplikasi web dan portal informasi resmi **MAPAKTI Universitas Pancasakti Tegal** untuk menampilkan profil organisasi, warta kegiatan, divisi, informasi Diklatsar, keanggotaan, pendaftaran calon anggota, serta panel admin untuk pengelolaan konten.

## Fitur Utama

- **Halaman Publik**: Beranda, Profil Organisasi, Kepengurusan & Keanggotaan, Divisi, Program Kerja, Kegiatan, Berita, Prestasi, Diklatsar, Galeri, Kontak, Pencarian Global, dan Formulir Pendaftaran Anggota.
- **Panel Admin**: Manajemen seluruh konten publik (beranda, profil, periode, anggota, pendaftar, divisi, program kerja, kegiatan, berita, prestasi, diklatsar, galeri, kontak, menu navigasi), pengaturan situs, reset password, dan audit log.

## Arsitektur & Stack

| Lapisan | Teknologi |
| --- | --- |
| Frontend | React 19, Vite 6, Tailwind CSS 3, Lucide Icons, SheetJS (`xlsx`) |
| API (Produksi / Vercel) | Vercel Serverless Functions (`api/auth.js`, `api/data.js`, `api/db.js`, `api/upload.js`) |
| Backend Lokal (Opsional) | Laravel 13 (PHP `^8.3`) |
| Database & Storage | Supabase PostgreSQL (`pg`) & Supabase Storage (`mapakti-media`) |

## Menjalankan Secara Lokal

### 1. Konfigurasi Environment & Database

1. Salin `.env.example` menjadi `.env`:
   ```bash
   cp .env.example .env
   ```
2. Isi variabel Supabase dan autentikasi pada `.env` (`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `AUTH_SECRET`, serta kredensial admin awal).
3. Jalankan skema database di `supabase/schema.sql` melalui SQL Editor Supabase.

### 2. Mode Frontend / SPA (Vite)

```bash
npm install
npm run dev
```

Untuk build produksi SPA (`dist/`):

```bash
npm run build:vercel
```

### 3. Mode Laravel Lengkap (Opsional)

Membutuhkan PHP `^8.3` dan Composer:

```bash
composer setup
composer dev
```

## Deployment (Vercel)

Konfigurasi deploy didefinisikan di `vercel.json`:
- **Build Command**: `npm run build:vercel`
- **Output Directory**: `dist`
- **API Functions**: `/api/*` diteruskan ke Serverless Functions di folder `api/`
- **Domain Redirect**: seluruh akses `*.vercel.app` diarahkan permanen (`308`) ke `https://mapakti.site`

Pastikan seluruh environment variable dari `.env.example` sudah ditambahkan di **Vercel Project Settings → Environment Variables**.

## Struktur Direktori Ringkas

```text
├── api/                 # Serverless API endpoints untuk Vercel
├── app/ & routes/       # Backend Laravel (opsional untuk server PHP/lokal)
├── public/images/       # Aset publik termasuk logo MAPAKTI
├── resources/js/        # Kode sumber React (public, admin, context, utils)
├── supabase/schema.sql  # Skema PostgreSQL Supabase
├── vercel.json          # Konfigurasi build, headers, rewrites, dan redirect Vercel
└── vite.config.js       # Konfigurasi Vite (mode SPA & Laravel)
```
