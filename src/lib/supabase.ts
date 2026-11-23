import { createClient, SupabaseClient } from '@supabase/supabase-js';

const HARDCODED_SUPABASE_URL = 'https://zouyzadbbihhuurjuwss.supabase.co';
const HARDCODED_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpvdXl6YWRiYmloaHV1cmp1d3NzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3MDU5MjksImV4cCI6MjExMDI4MTkyOX0.BUlJb-PyZuXeBK_8I1vBo6S40kZFgnXA7fC5DoRCd1w';

const supabaseUrl = HARDCODED_SUPABASE_URL.trim();
const supabaseAnonKey = HARDCODED_SUPABASE_ANON_KEY.trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl.startsWith('https://') &&
  supabaseAnonKey.length > 30 &&
  !supabaseUrl.includes('PASTE_YOUR_') &&
  !supabaseAnonKey.includes('PASTE_YOUR_')
);

// Diagnostic alert in browser console so we see EXACTLY what key is being sent
console.log('EXPERTISM SUPABASE CHECK:', {
  url: supabaseUrl,
  keyStart: supabaseAnonKey.slice(0, 12),
  keyLength: supabaseAnonKey.length,
  isConfigured: isSupabaseConfigured,
});

export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

export function formatGbp(amount: number | null | undefined, suffix = ''): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return 'Unverified (null)';
  }
  return `£${amount.toLocaleString('en-GB')}${suffix}`;
}