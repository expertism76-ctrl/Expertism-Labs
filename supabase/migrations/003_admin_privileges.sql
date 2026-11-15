-- ============================================================================
-- Migration: 003_admin_privileges.sql
-- Platform:  Expertism (UK Technology Recruitment Intelligence)
-- Purpose:   Create RBAC user_profiles table, is_expertism_admin() RLS helper,
--            auto-elevation trigger for expertism76@gmail.com, and explicit
--            full-privilege ADMIN RLS policies across all production tables.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.user_profiles (Role & Full-Privilege Grants)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email           TEXT UNIQUE NOT NULL,
  role            TEXT NOT NULL DEFAULT 'RECRUITER' CHECK (role IN ('ADMIN', 'RECRUITER')),
  full_privileges BOOLEAN NOT NULL DEFAULT false,
  privileges      TEXT[] NOT NULL DEFAULT '{}',
  created_at_utc  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_profiles FROM anon;

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_utc();

-- ----------------------------------------------------------------------------
-- 2. Admin Privilege Helper Function (Safe for RLS evaluation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_expertism_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT
    auth.role() = 'service_role'
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR COALESCE((auth.jwt() -> 'app_metadata' ->> 'full_privileges')::boolean, false) = true
    OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'expertism76@gmail.com'
    OR EXISTS (
      SELECT 1
        FROM public.user_profiles up
       WHERE up.user_id = auth.uid()
         AND up.role = 'ADMIN'
         AND up.full_privileges = true
    );
$$;

-- ----------------------------------------------------------------------------
-- 3. Auto-Assign Admin Role Trigger for expertism76@gmail.com on Signup/Update
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_expertism_user_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_is_admin BOOLEAN;
BEGIN
  v_is_admin := LOWER(COALESCE(NEW.email, '')) = 'expertism76@gmail.com';

  INSERT INTO public.user_profiles (
    user_id,
    email,
    role,
    full_privileges,
    privileges
  )
  VALUES (
    NEW.id,
    LOWER(NEW.email),
    CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'RECRUITER' END,
    v_is_admin,
    CASE
      WHEN v_is_admin THEN ARRAY[
        'ALL_TABLES_CRUD',
        'GDPR_REGISTRY_ADMIN',
        'NON_POACH_OVERRIDE',
        'CONNECTOR_CONTROL',
        'TELEMETRY_ADMIN',
        'USER_ROLE_ADMIN'
      ]
      ELSE ARRAY['WORKSPACE_READ_WRITE']
    END
  )
  ON CONFLICT (user_id) DO UPDATE
    SET email = EXCLUDED.email,
        role = CASE WHEN v_is_admin THEN 'ADMIN' ELSE public.user_profiles.role END,
        full_privileges = CASE WHEN v_is_admin THEN true ELSE public.user_profiles.full_privileges END,
        privileges = CASE WHEN v_is_admin THEN EXCLUDED.privileges ELSE public.user_profiles.privileges END;

  IF v_is_admin THEN
    UPDATE auth.users
       SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) ||
         '{"role":"admin","full_privileges":true}'::jsonb
     WHERE id = NEW.id
       AND COALESCE(raw_app_meta_data ->> 'role', '') IS DISTINCT FROM 'admin';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_expertism_admin_role ON auth.users;
CREATE TRIGGER trg_assign_expertism_admin_role
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_expertism_user_role();

-- Backfill existing auth.users row if expertism76@gmail.com is already registered
DO $$
DECLARE
  v_admin_uid UUID;
BEGIN
  SELECT id
    INTO v_admin_uid
    FROM auth.users
   WHERE LOWER(email) = 'expertism76@gmail.com'
   LIMIT 1;

  IF v_admin_uid IS NOT NULL THEN
    INSERT INTO public.user_profiles (
      user_id,
      email,
      role,
      full_privileges,
      privileges
    )
    VALUES (
      v_admin_uid,
      'expertism76@gmail.com',
      'ADMIN',
      true,
      ARRAY[
        'ALL_TABLES_CRUD',
        'GDPR_REGISTRY_ADMIN',
        'NON_POACH_OVERRIDE',
        'CONNECTOR_CONTROL',
        'TELEMETRY_ADMIN',
        'USER_ROLE_ADMIN'
      ]
    )
    ON CONFLICT (user_id) DO UPDATE
      SET role = 'ADMIN',
          full_privileges = true,
          privileges = EXCLUDED.privileges;

    UPDATE auth.users
       SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) ||
         '{"role":"admin","full_privileges":true}'::jsonb
     WHERE id = v_admin_uid;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. RLS Policies for user_profiles & Full-Privilege Admin Override Across All 9 Tables
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS expertism_user_profiles_self_read ON public.user_profiles;
CREATE POLICY expertism_user_profiles_self_read
  ON public.user_profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_user_profiles_admin_all ON public.user_profiles;
CREATE POLICY expertism_user_profiles_admin_all
  ON public.user_profiles
  FOR ALL
  TO authenticated, service_role
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_benchmarks ON public.uk_market_benchmarks;
CREATE POLICY expertism_admin_all_benchmarks
  ON public.uk_market_benchmarks
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_bd_leads ON public.uk_bd_leads;
CREATE POLICY expertism_admin_all_bd_leads
  ON public.uk_bd_leads
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_jobs ON public.jobs;
CREATE POLICY expertism_admin_all_jobs
  ON public.jobs
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_talent_golden ON public.uk_talent_golden_records;
CREATE POLICY expertism_admin_all_talent_golden
  ON public.uk_talent_golden_records
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_job_submissions ON public.job_submissions;
CREATE POLICY expertism_admin_all_job_submissions
  ON public.job_submissions
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_daily_logs ON public.daily_activity_logs;
CREATE POLICY expertism_admin_all_daily_logs
  ON public.daily_activity_logs
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_telemetry ON public.expertism_telemetry_logs;
CREATE POLICY expertism_admin_all_telemetry
  ON public.expertism_telemetry_logs
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_suppression ON public.gdpr_suppression_list;
CREATE POLICY expertism_admin_all_suppression
  ON public.gdpr_suppression_list
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

DROP POLICY IF EXISTS expertism_admin_all_ingestion_queue ON public.raw_ingestion_queue;
CREATE POLICY expertism_admin_all_ingestion_queue
  ON public.raw_ingestion_queue
  FOR ALL
  TO authenticated
  USING (public.is_expertism_admin())
  WITH CHECK (public.is_expertism_admin());

COMMIT;
