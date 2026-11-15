import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const ADMIN_PRIVILEGES = [
  'ALL_TABLES_CRUD',
  'GDPR_REGISTRY_ADMIN',
  'NON_POACH_OVERRIDE',
  'CONNECTOR_CONTROL',
  'TELEMETRY_ADMIN',
  'USER_ROLE_ADMIN',
];

async function provisionAdmin() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const adminEmail = (process.env.ADMIN_TEST_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_TEST_PASSWORD || '';

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.');
    process.exit(1);
  }
  if (!adminEmail || !adminPassword) {
    console.error('Missing ADMIN_TEST_EMAIL or ADMIN_TEST_PASSWORD in environment.');
    process.exit(1);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: usersList, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listErr) {
    throw new Error(`Failed to list Supabase users: ${listErr.message}`);
  }

  const existing = usersList.users.find(
    (u) => (u.email || '').toLowerCase() === adminEmail
  );

  let userId: string;

  if (existing) {
    const { data: updated, error: updateErr } =
      await supabaseAdmin.auth.admin.updateUserById(existing.id, {
        password: adminPassword,
        email_confirm: true,
        app_metadata: {
          ...(existing.app_metadata || {}),
          role: 'admin',
          full_privileges: true,
          privileges: ADMIN_PRIVILEGES,
        },
        user_metadata: {
          ...(existing.user_metadata || {}),
          display_name: 'Expertism Admin',
          role: 'ADMIN',
        },
      });
    if (updateErr) throw new Error(`Failed to update admin user: ${updateErr.message}`);
    userId = updated.user.id;
    console.log(`Updated existing admin user ${adminEmail} (${userId}).`);
  } else {
    const { data: created, error: createErr } =
      await supabaseAdmin.auth.admin.createUser({
        email: adminEmail,
        password: adminPassword,
        email_confirm: true,
        app_metadata: {
          role: 'admin',
          full_privileges: true,
          privileges: ADMIN_PRIVILEGES,
        },
        user_metadata: {
          display_name: 'Expertism Admin',
          role: 'ADMIN',
        },
      });
    if (createErr) throw new Error(`Failed to create admin user: ${createErr.message}`);
    userId = created.user.id;
    console.log(`Created confirmed admin user ${adminEmail} (${userId}).`);
  }

  // Upsert public.user_profiles if migration 003 has been applied
  const { error: profileErr } = await supabaseAdmin.from('user_profiles').upsert(
    {
      user_id: userId,
      email: adminEmail,
      role: 'ADMIN',
      full_privileges: true,
      privileges: ADMIN_PRIVILEGES,
    },
    { onConflict: 'user_id' }
  );

  if (profileErr) {
    console.warn(
      `Note: user_profiles upsert skipped (${profileErr.message}). Apply supabase/migrations/003_admin_privileges.sql if not yet migrated.`
    );
  } else {
    console.log(`Granted full ADMIN privileges in public.user_profiles for ${adminEmail}.`);
  }
}

provisionAdmin().catch((err) => {
  console.error('Admin provisioning failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
