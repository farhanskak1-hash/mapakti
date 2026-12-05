// Core PostgreSQL DDL shared between runtime cold-start check and migration runner
export const CORE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS public.site_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  organization_name TEXT NOT NULL DEFAULT '',
  short_name TEXT NOT NULL DEFAULT '',
  brand_title TEXT NOT NULL DEFAULT 'MAPAKTI',
  brand_badge TEXT NOT NULL DEFAULT 'UPS TEGAL',
  brand_subtitle TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  footer_description TEXT NOT NULL DEFAULT '',
  footer_copyright TEXT NOT NULL DEFAULT '',
  established_year TEXT NOT NULL DEFAULT '1984',
  base_campus TEXT NOT NULL DEFAULT 'Universitas Pancasakti Tegal',
  logo_url TEXT NOT NULL DEFAULT '/images/logo-mapakti.png',
  nav_menus JSONB NOT NULL DEFAULT '[]'::jsonb,
  chairman_name TEXT NOT NULL DEFAULT '',
  chairman_title TEXT NOT NULL DEFAULT '',
  chairman_nia TEXT NOT NULL DEFAULT '',
  chairman_greeting TEXT NOT NULL DEFAULT '',
  chairman_photo_url TEXT NOT NULL DEFAULT '',
  hero_headline TEXT NOT NULL DEFAULT '',
  hero_subheadline TEXT NOT NULL DEFAULT '',
  hero_slides JSONB NOT NULL DEFAULT '[]'::jsonb,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  announcement_ticker TEXT NOT NULL DEFAULT '',
  secretariat_address TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  whatsapp_number TEXT NOT NULL DEFAULT '',
  operational_hours TEXT NOT NULL DEFAULT '',
  social_media JSONB NOT NULL DEFAULT '{}'::jsonb,
  colors JSONB NOT NULL DEFAULT '{}'::jsonb,
  registration_is_open BOOLEAN NOT NULL DEFAULT TRUE,
  registration_title TEXT NOT NULL DEFAULT '',
  registration_subtitle TEXT NOT NULL DEFAULT '',
  registration_gform_url TEXT NOT NULL DEFAULT '',
  registration_guide_text TEXT NOT NULL DEFAULT '',
  registration_requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
  registration_contact_persons JSONB NOT NULL DEFAULT '[]'::jsonb,
  meta_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  meta_keywords TEXT NOT NULL DEFAULT '',
  extra_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.organization_profiles (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  header_badge TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  subtitle TEXT NOT NULL DEFAULT '',
  history_badge TEXT NOT NULL DEFAULT '',
  history_headline TEXT NOT NULL DEFAULT '',
  history_short_desc TEXT NOT NULL DEFAULT '',
  established_year TEXT NOT NULL DEFAULT '1996',
  campus_base TEXT NOT NULL DEFAULT 'UPS Tegal',
  logo_url TEXT NOT NULL DEFAULT '/images/logo-mapakti.png',
  history TEXT NOT NULL DEFAULT '',
  vision TEXT NOT NULL DEFAULT '',
  missions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ethics_title TEXT NOT NULL DEFAULT '',
  ethics_preamble TEXT NOT NULL DEFAULT '',
  code_of_ethics JSONB NOT NULL DEFAULT '[]'::jsonb,
  ethics_ratification TEXT NOT NULL DEFAULT '',
  symbol_meaning JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.divisions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  short_desc TEXT NOT NULL DEFAULT '',
  main_tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipment JSONB NOT NULL DEFAULT '[]'::jsonb,
  cover_image TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nia TEXT NOT NULL DEFAULT '',
  generation TEXT NOT NULL DEFAULT '',
  join_year INTEGER,
  faculty TEXT NOT NULL DEFAULT '',
  membership_status TEXT NOT NULL DEFAULT 'Anggota Tetap',
  specialization_division TEXT NOT NULL DEFAULT 'Hutan Gunung',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  achievements TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_members_published ON public.members (is_published, sort_order);

CREATE TABLE IF NOT EXISTS public.periods (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  start_year INTEGER,
  end_year INTEGER,
  theme TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Demisioner',
  group_photo_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.period_officers (
  id TEXT PRIMARY KEY,
  period_id TEXT NOT NULL REFERENCES public.periods(id) ON DELETE CASCADE,
  member_id TEXT REFERENCES public.members(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  nia TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  division TEXT NOT NULL DEFAULT '',
  faculty TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_period_officers_period ON public.period_officers (period_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_period_officers_member ON public.period_officers (member_id);

CREATE TABLE IF NOT EXISTS public.work_programs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  division_or_field TEXT NOT NULL DEFAULT '',
  target_audience TEXT NOT NULL DEFAULT '',
  timeline TEXT NOT NULL DEFAULT '',
  output TEXT NOT NULL DEFAULT '',
  budget_estimated TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Rencana',
  image_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.activities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Ekspedisi',
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  pic TEXT NOT NULL DEFAULT '',
  committee_summary TEXT NOT NULL DEFAULT '',
  budget TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Akan Datang',
  is_registration_open BOOLEAN NOT NULL DEFAULT FALSE,
  max_participants INTEGER NOT NULL DEFAULT 30,
  registered_count INTEGER NOT NULL DEFAULT 0,
  poster_url TEXT NOT NULL DEFAULT '',
  documentation_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  report_summary TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.activity_registrations (
  id TEXT PRIMARY KEY,
  activity_id TEXT REFERENCES public.activities(id) ON DELETE SET NULL,
  activity_name TEXT NOT NULL DEFAULT '',
  participant_name TEXT NOT NULL,
  identity_number TEXT NOT NULL DEFAULT '',
  institution TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  registered_at TEXT NOT NULL DEFAULT '',
  attendance_status TEXT NOT NULL DEFAULT 'Belum Hadir',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_activity_regs_activity ON public.activity_registrations (activity_id, sort_order);

CREATE TABLE IF NOT EXISTS public.member_registrations (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  nim TEXT NOT NULL DEFAULT '',
  faculty TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_at_label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Menunggu Tinjauan',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.news (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  published_date TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT NOT NULL DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_draft BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_news_draft ON public.news (is_draft, sort_order);

CREATE TABLE IF NOT EXISTS public.gallery (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  date_label TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.diklatsar_events (
  id TEXT PRIMARY KEY,
  batch_number TEXT NOT NULL,
  batch_name TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  graduated_count INTEGER NOT NULL DEFAULT 0,
  history_notes TEXT NOT NULL DEFAULT '',
  cover_image TEXT NOT NULL DEFAULT '',
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.achievements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL DEFAULT '',
  year INTEGER,
  recipient TEXT NOT NULL DEFAULT '',
  certificate_image_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.alumni (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nia TEXT NOT NULL DEFAULT '',
  batch_number TEXT NOT NULL DEFAULT '',
  graduation_year INTEGER,
  current_career TEXT NOT NULL DEFAULT '',
  company_or_institution TEXT NOT NULL DEFAULT '',
  testimony TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alumni_published ON public.alumni (is_published, sort_order);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  timestamp_label TEXT NOT NULL DEFAULT '',
  user_email TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  module TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'info',
  created_at_label TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at_label TEXT NOT NULL DEFAULT 'Bawaan Sistem',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.collection_sync_meta (
  collection_key TEXT PRIMARY KEY,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;
