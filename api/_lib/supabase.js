import { createClient } from '@supabase/supabase-js';

let anonClient = null;
let adminClient = null;

function buildOptions() {
  return {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  };
}

export function getSupabaseUrl() {
  return (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

export function getStorageBucket() {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'mapakti-media').trim();
}

export function isSupabaseAuthConfigured() {
  return Boolean(getSupabaseUrl() && process.env.SUPABASE_ANON_KEY);
}

export function isSupabaseAdminConfigured() {
  return Boolean(getSupabaseUrl() && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseAnon() {
  if (!isSupabaseAuthConfigured()) {
    throw new Error('SUPABASE_URL dan SUPABASE_ANON_KEY belum dikonfigurasi.');
  }
  if (!anonClient) {
    anonClient = createClient(getSupabaseUrl(), process.env.SUPABASE_ANON_KEY, buildOptions());
  }
  return anonClient;
}

export function getSupabaseAdmin() {
  if (!isSupabaseAdminConfigured()) {
    throw new Error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi.');
  }
  if (!adminClient) {
    adminClient = createClient(getSupabaseUrl(), process.env.SUPABASE_SERVICE_ROLE_KEY, buildOptions());
  }
  return adminClient;
}
