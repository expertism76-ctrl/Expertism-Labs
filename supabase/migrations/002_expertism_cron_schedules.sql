-- ============================================================================
-- Migration: 002_expertism_cron_schedules.sql
-- Platform:  Expertism (UK Technology Recruitment Intelligence)
-- Purpose:   Idempotent PostgreSQL pg_cron + pg_net schedules automating
--            UK data ingestion (ingest-uk-market-data) and Gemini LLM queue +
--            daily SLA telemetry processing (process-expertism-engine).
--
-- PREREQUISITE (run once in Supabase Dashboard -> SQL Editor or Vault UI):
--   SELECT vault.create_secret('https://<PROJECT_REF>.supabase.co', 'supabase_url');
--   SELECT vault.create_secret('<YOUR_SUPABASE_SERVICE_ROLE_KEY>', 'service_role_key');
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- Helper function to look up project URL & service role key from Supabase Vault
-- (or fallback app.settings) and POST JSON payloads to Edge Functions via pg_net.
CREATE OR REPLACE FUNCTION public.invoke_expertism_edge_function(
  function_slug TEXT,
  payload JSONB
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_project_url TEXT;
  v_service_key TEXT;
  v_request_id  BIGINT;
BEGIN
  -- Prefer Supabase Vault secrets
  BEGIN
    SELECT decrypted_secret
      INTO v_project_url
      FROM vault.decrypted_secrets
     WHERE name = 'supabase_url'
     LIMIT 1;

    SELECT decrypted_secret
      INTO v_service_key
      FROM vault.decrypted_secrets
     WHERE name = 'service_role_key'
     LIMIT 1;
  EXCEPTION WHEN undefined_table THEN
    v_project_url := NULL;
    v_service_key := NULL;
  END;

  -- Optional fallback to Postgres custom GUC settings
  IF v_project_url IS NULL OR v_project_url = '' THEN
    v_project_url := NULLIF(current_setting('app.settings.supabase_url', true), '');
  END IF;

  IF v_service_key IS NULL OR v_service_key = '' THEN
    v_service_key := NULLIF(current_setting('app.settings.service_role_key', true), '');
  END IF;

  IF v_project_url IS NULL OR v_service_key IS NULL THEN
    RAISE EXCEPTION 'Missing Vault secrets "supabase_url" or "service_role_key" for pg_net Edge Function invocation.';
  END IF;

  SELECT net.http_post(
    url     := RTRIM(v_project_url, '/') || '/functions/v1/' || function_slug,
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_service_key
    ),
    body    := payload
  )
  INTO v_request_id;

  RETURN v_request_id;
END;
$$;

-- Unschedule existing Expertism cron jobs if present (makes re-runs idempotent)
DO $$
DECLARE
  v_job_name TEXT;
BEGIN
  FOREACH v_job_name IN ARRAY ARRAY[
    'expertism-queue-batch-15m',
    'expertism-market-intel-daily',
    'expertism-bd-leads-daily',
    'expertism-talent-map-6h',
    'expertism-telemetry-daily'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = v_job_name) THEN
      PERFORM cron.unschedule(v_job_name);
    END IF;
  END LOOP;
END;
$$;

-- 1. Every 15 minutes: drain up to 20 PENDING rows in raw_ingestion_queue
SELECT cron.schedule(
  'expertism-queue-batch-15m',
  '*/15 * * * *',
  $$SELECT public.invoke_expertism_edge_function('process-expertism-engine', '{"mode":"QUEUE_BATCH","batch_size":20}'::jsonb);$$
);

-- 2. Daily at 05:30 UTC: ingest UK market compensation & vacancy benchmarks
SELECT cron.schedule(
  'expertism-market-intel-daily',
  '30 5 * * *',
  $$SELECT public.invoke_expertism_edge_function('ingest-uk-market-data', '{"mode":"MARKET_INTEL"}'::jsonb);$$
);

-- 3. Daily at 06:00 UTC: scan Companies House & ATS buying signals for UK BD leads
SELECT cron.schedule(
  'expertism-bd-leads-daily',
  '0 6 * * *',
  $$SELECT public.invoke_expertism_edge_function('ingest-uk-market-data', '{"mode":"BD_LEADS"}'::jsonb);$$
);

-- 4. Every 6 hours: sync GitHub UK developer activity for Talent Map
SELECT cron.schedule(
  'expertism-talent-map-6h',
  '0 */6 * * *',
  $$SELECT public.invoke_expertism_edge_function('ingest-uk-market-data', '{"mode":"TALENT_MAP"}'::jsonb);$$
);

-- 5. Daily at 16:30 UTC: compute recruiter activity telemetry & 48h SLA / overlap radar
SELECT cron.schedule(
  'expertism-telemetry-daily',
  '30 16 * * *',
  $$SELECT public.invoke_expertism_edge_function('process-expertism-engine', '{"mode":"TELEMETRY_RUN"}'::jsonb);$$
);

COMMIT;
