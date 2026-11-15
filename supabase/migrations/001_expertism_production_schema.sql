-- ============================================================================
-- Migration: 001_expertism_production_schema.sql
-- Platform:  Expertism (UK Technology Recruitment Intelligence)
-- Engine:    PostgreSQL 15+ / Supabase
-- Purpose:   Idempotent production schema replacing frontend demo/mock JSON
--            with relational tables, strict constraints, B-tree & GIN indexes,
--            automated triggers, and Row-Level Security (RLS) policies.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. EXTENSIONS
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. uk_market_benchmarks (Prompt 1 Outputs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.uk_market_benchmarks (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  benchmark_id              TEXT UNIQUE NOT NULL,
  role_family               TEXT NOT NULL,
  seniority                 TEXT NOT NULL,
  uk_cluster                TEXT NOT NULL,
  engagement_type           TEXT NOT NULL CHECK (engagement_type IN ('PERM', 'CONTRACT_INSIDE_IR35', 'CONTRACT_OUTSIDE_IR35')),
  active_uk_vacancies_count INTEGER,
  mom_demand_velocity_pct   NUMERIC(6,2),
  comp_p25_gbp              INTEGER,
  comp_p50_gbp              INTEGER,
  comp_p75_gbp              INTEGER,
  comp_p90_gbp              INTEGER,
  work_model_split_pct      JSONB NOT NULL DEFAULT '{}'::jsonb,
  top_co_occurring_skills   TEXT[] NOT NULL DEFAULT '{}',
  raw_payload               JSONB NOT NULL,
  generated_at_utc          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. uk_bd_leads (Prompt 3 Outputs — UK Companies & Buying Signals)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.uk_bd_leads (
  id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id                      TEXT UNIQUE NOT NULL,
  companies_house_number          TEXT UNIQUE,
  company_name                    TEXT NOT NULL,
  domain                          TEXT UNIQUE NOT NULL,
  uk_hq_city                      TEXT,
  company_stage                   TEXT,
  latest_funding_gbp              BIGINT,
  headcount_estimate              INTEGER,
  financial_health_flag           TEXT,
  total_open_tech_roles           INTEGER DEFAULT 0,
  roles_open_over_30_days         JSONB NOT NULL DEFAULT '[]'::jsonb,
  internal_ta_bottleneck_detected BOOLEAN DEFAULT false,
  lead_score_0_to_100             INTEGER NOT NULL CHECK (lead_score_0_to_100 BETWEEN 0 AND 100),
  priority_tier                   TEXT NOT NULL CHECK (priority_tier IN ('P1_IMMEDIATE', 'P2_THIS_WEEK', 'P3_MONITOR')),
  target_decision_makers          JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommended_pitch_angle         TEXT,
  ready_to_send_hook              TEXT,
  is_active_client                BOOLEAN NOT NULL DEFAULT false,
  non_poach_active                BOOLEAN NOT NULL DEFAULT false,
  updated_at_utc                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. jobs (Active Client Briefs linked to uk_bd_leads and uk_market_benchmarks)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.jobs (
  id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                    UUID REFERENCES public.uk_bd_leads(id) ON DELETE CASCADE,
  benchmark_id                 UUID REFERENCES public.uk_market_benchmarks(id) ON DELETE SET NULL,
  role_title                   TEXT NOT NULL,
  seniority_level              TEXT NOT NULL,
  tech_stack                   TEXT[] NOT NULL DEFAULT '{}',
  uk_city_or_region            TEXT NOT NULL,
  work_model                   TEXT NOT NULL,
  onsite_days_per_week         INTEGER DEFAULT 0,
  client_budget_gbp            INTEGER NOT NULL,
  engagement_type              TEXT NOT NULL,
  fee_percentage               NUMERIC(5,2) DEFAULT 20.00,
  feasibility_score_0_to_100   INTEGER,
  friction_alerts              TEXT[] DEFAULT '{}',
  status                       TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED')),
  opened_at_utc                TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_3_cvs_submitted_at_utc TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 4. uk_talent_golden_records (Prompt 2 Outputs — Deduplicated UK Developer Graph)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.uk_talent_golden_records (
  candidate_golden_id          TEXT PRIMARY KEY, -- Deterministic SHA-256 hash
  full_name                    TEXT NOT NULL,
  city                         TEXT,
  region_cluster               TEXT,
  commutable_hubs              TEXT[] DEFAULT '{}',
  uk_rtw_confidence            TEXT CHECK (uk_rtw_confidence IN ('HIGH', 'MEDIUM', 'UNKNOWN')),
  current_title                TEXT,
  current_employer             TEXT,
  current_employer_domain      TEXT,
  tenure_months                INTEGER,
  estimated_seniority          TEXT,
  primary_languages            TEXT[] DEFAULT '{}',
  frameworks_and_cloud         TEXT[] DEFAULT '{}',
  github_last_active_days_ago  INTEGER,
  notable_engineering_evidence TEXT,
  flight_risk_score            INTEGER CHECK (flight_risk_score BETWEEN 0 AND 100),
  triggered_signals            TEXT[] DEFAULT '{}',
  outreach_tier                TEXT CHECK (outreach_tier IN ('TIER_A_MANUAL_BESPOKE', 'TIER_B_SEMI_AUTO', 'TIER_C_NURTURE')),
  personalized_hook            TEXT,
  do_not_contact               BOOLEAN NOT NULL DEFAULT false,
  block_reason                 TEXT,
  gdpr_lawful_basis            TEXT NOT NULL DEFAULT 'UK GDPR Art 6(1)(f) Legitimate Interest',
  gdpr_source_urls             TEXT[] NOT NULL DEFAULT '{}',
  gdpr_captured_at_utc         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. job_submissions (Many-to-Many Pipeline Tracker & 48h SLA Tracking)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.job_submissions (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id                   UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  candidate_golden_id      TEXT NOT NULL REFERENCES public.uk_talent_golden_records(candidate_golden_id) ON DELETE CASCADE,
  stage                    TEXT NOT NULL DEFAULT 'MAPPED' CHECK (stage IN ('MAPPED', 'OUTREACH_SENT', 'SCREENED', 'CV_SUBMITTED', 'INTERVIEW_1', 'INTERVIEW_FINAL', 'OFFER_EXTENDED', 'PLACED', 'REJECTED', 'WITHDRAWN')),
  t0_mapped_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  t1_cv_submitted_at       TIMESTAMPTZ,
  t2_client_feedback_at    TIMESTAMPTZ,
  t3_offer_extended_at     TIMESTAMPTZ,
  t4_offer_signed_at       TIMESTAMPTZ,
  decline_or_reject_reason TEXT,
  UNIQUE (job_id, candidate_golden_id)
);

-- ----------------------------------------------------------------------------
-- 6. daily_activity_logs (Raw Inputs Feeding Prompt 4 KPI Calculations)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_activity_logs (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date              DATE NOT NULL DEFAULT CURRENT_DATE,
  new_candidates_mapped INTEGER DEFAULT 0,
  outreach_sent         INTEGER DEFAULT 0,
  responses_received    INTEGER DEFAULT 0,
  screens_completed     INTEGER DEFAULT 0,
  bd_calls_made         INTEGER DEFAULT 0,
  terms_agreed          INTEGER DEFAULT 0,
  UNIQUE (user_id, log_date)
);

-- ----------------------------------------------------------------------------
-- 7. expertism_telemetry_logs (Prompt 4 Daily Snapshots & Bottleneck Alerts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expertism_telemetry_logs (
  telemetry_date_utc         DATE PRIMARY KEY,
  daily_activity_score_pct   NUMERIC(5,2),
  weekly_pace_status         TEXT,
  projected_30d_placements   NUMERIC(5,2),
  projected_30d_billings_gbp INTEGER,
  primary_funnel_bottleneck  JSONB NOT NULL DEFAULT '{}'::jsonb,
  sla_and_overlap_alerts     JSONB NOT NULL DEFAULT '[]'::jsonb,
  longitudinal_market_trends JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ----------------------------------------------------------------------------
-- 8. gdpr_suppression_list (Permanent Opt-Out Hash Registry — Never Purged)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gdpr_suppression_list (
  email_or_profile_sha256 TEXT PRIMARY KEY,
  suppression_reason      TEXT NOT NULL,
  suppressed_at_utc       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 9. raw_ingestion_queue (Scraper/API JSON Staging Before LLM Processing)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.raw_ingestion_queue (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_engine  TEXT NOT NULL CHECK (source_engine IN ('MARKET_INTEL', 'TALENT_MAP', 'BD_LEADS')),
  raw_payload    JSONB NOT NULL,
  status         TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  error_message  TEXT,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 10. GIN INDEXES (All TEXT[] and JSONB Columns)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_uk_market_benchmarks_work_model_split_gin
  ON public.uk_market_benchmarks USING GIN (work_model_split_pct);
CREATE INDEX IF NOT EXISTS idx_uk_market_benchmarks_skills_gin
  ON public.uk_market_benchmarks USING GIN (top_co_occurring_skills);
CREATE INDEX IF NOT EXISTS idx_uk_market_benchmarks_raw_payload_gin
  ON public.uk_market_benchmarks USING GIN (raw_payload);

CREATE INDEX IF NOT EXISTS idx_uk_bd_leads_roles_open_over_30_days_gin
  ON public.uk_bd_leads USING GIN (roles_open_over_30_days);
CREATE INDEX IF NOT EXISTS idx_uk_bd_leads_target_decision_makers_gin
  ON public.uk_bd_leads USING GIN (target_decision_makers);

CREATE INDEX IF NOT EXISTS idx_jobs_tech_stack_gin
  ON public.jobs USING GIN (tech_stack);
CREATE INDEX IF NOT EXISTS idx_jobs_friction_alerts_gin
  ON public.jobs USING GIN (friction_alerts);

CREATE INDEX IF NOT EXISTS idx_uk_talent_golden_records_commutable_hubs_gin
  ON public.uk_talent_golden_records USING GIN (commutable_hubs);
CREATE INDEX IF NOT EXISTS idx_uk_talent_golden_records_primary_languages_gin
  ON public.uk_talent_golden_records USING GIN (primary_languages);
CREATE INDEX IF NOT EXISTS idx_uk_talent_golden_records_frameworks_cloud_gin
  ON public.uk_talent_golden_records USING GIN (frameworks_and_cloud);
CREATE INDEX IF NOT EXISTS idx_uk_talent_golden_records_triggered_signals_gin
  ON public.uk_talent_golden_records USING GIN (triggered_signals);
CREATE INDEX IF NOT EXISTS idx_uk_talent_golden_records_gdpr_source_urls_gin
  ON public.uk_talent_golden_records USING GIN (gdpr_source_urls);

CREATE INDEX IF NOT EXISTS idx_expertism_telemetry_bottleneck_gin
  ON public.expertism_telemetry_logs USING GIN (primary_funnel_bottleneck);
CREATE INDEX IF NOT EXISTS idx_expertism_telemetry_sla_alerts_gin
  ON public.expertism_telemetry_logs USING GIN (sla_and_overlap_alerts);
CREATE INDEX IF NOT EXISTS idx_expertism_telemetry_market_trends_gin
  ON public.expertism_telemetry_logs USING GIN (longitudinal_market_trends);

CREATE INDEX IF NOT EXISTS idx_raw_ingestion_queue_raw_payload_gin
  ON public.raw_ingestion_queue USING GIN (raw_payload);

-- ----------------------------------------------------------------------------
-- 11. B-TREE INDEXES (Ranking, Cluster Filtering, Pipeline SLAs & Joins)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_uk_bd_leads_lead_score_desc
  ON public.uk_bd_leads (lead_score_0_to_100 DESC);
CREATE INDEX IF NOT EXISTS idx_uk_bd_leads_priority_tier
  ON public.uk_bd_leads (priority_tier);

CREATE INDEX IF NOT EXISTS idx_uk_talent_flight_risk_desc
  ON public.uk_talent_golden_records (flight_risk_score DESC);
CREATE INDEX IF NOT EXISTS idx_uk_talent_region_cluster
  ON public.uk_talent_golden_records (region_cluster);
CREATE INDEX IF NOT EXISTS idx_uk_talent_employer_domain_lower
  ON public.uk_talent_golden_records (LOWER(current_employer_domain));

CREATE INDEX IF NOT EXISTS idx_job_submissions_stage_cv_submitted
  ON public.job_submissions (stage, t1_cv_submitted_at);
CREATE INDEX IF NOT EXISTS idx_job_submissions_candidate_golden_id
  ON public.job_submissions (candidate_golden_id);

CREATE INDEX IF NOT EXISTS idx_jobs_client_id
  ON public.jobs (client_id);
CREATE INDEX IF NOT EXISTS idx_jobs_benchmark_id
  ON public.jobs (benchmark_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status
  ON public.jobs (status);

CREATE INDEX IF NOT EXISTS idx_uk_market_benchmarks_lookup
  ON public.uk_market_benchmarks (uk_cluster, role_family, seniority, engagement_type);

CREATE INDEX IF NOT EXISTS idx_raw_ingestion_queue_status_created
  ON public.raw_ingestion_queue (status, created_at_utc);

-- ----------------------------------------------------------------------------
-- 12. AUTOMATION TRIGGERS (Timestamps & Client Non-Poach Sync)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at_utc()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at_utc := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_uk_bd_leads_updated_at ON public.uk_bd_leads;
CREATE TRIGGER trg_uk_bd_leads_updated_at
  BEFORE UPDATE ON public.uk_bd_leads
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_utc();

CREATE OR REPLACE FUNCTION public.sync_client_non_poach()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.non_poach_active IS TRUE AND (
    TG_OP = 'INSERT'
    OR OLD.non_poach_active IS DISTINCT FROM TRUE
    OR NEW.domain IS DISTINCT FROM OLD.domain
  ) THEN
    UPDATE public.uk_talent_golden_records
       SET do_not_contact = true,
           block_reason   = 'ACTIVE_CLIENT_NON_POACH'
     WHERE LOWER(current_employer_domain) = LOWER(NEW.domain);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_client_non_poach ON public.uk_bd_leads;
CREATE TRIGGER trg_sync_client_non_poach
  AFTER INSERT OR UPDATE OF non_poach_active, domain ON public.uk_bd_leads
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_client_non_poach();

-- ----------------------------------------------------------------------------
-- 13. ROW-LEVEL SECURITY (RLS) POLICIES (All 9 Tables)
-- ----------------------------------------------------------------------------
ALTER TABLE public.uk_market_benchmarks     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uk_bd_leads              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uk_talent_golden_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_submissions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_activity_logs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expertism_telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gdpr_suppression_list    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.raw_ingestion_queue      ENABLE ROW LEVEL SECURITY;

-- Explicitly revoke anonymous public privileges
REVOKE ALL ON public.uk_market_benchmarks     FROM anon;
REVOKE ALL ON public.uk_bd_leads              FROM anon;
REVOKE ALL ON public.jobs                     FROM anon;
REVOKE ALL ON public.uk_talent_golden_records FROM anon;
REVOKE ALL ON public.job_submissions          FROM anon;
REVOKE ALL ON public.daily_activity_logs      FROM anon;
REVOKE ALL ON public.expertism_telemetry_logs FROM anon;
REVOKE ALL ON public.gdpr_suppression_list    FROM anon;
REVOKE ALL ON public.raw_ingestion_queue      FROM anon;

-- Policies: full CRUD ONLY for authenticated users and service_role workers
DROP POLICY IF EXISTS expertism_auth_service_all_benchmarks ON public.uk_market_benchmarks;
CREATE POLICY expertism_auth_service_all_benchmarks
  ON public.uk_market_benchmarks
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_bd_leads ON public.uk_bd_leads;
CREATE POLICY expertism_auth_service_all_bd_leads
  ON public.uk_bd_leads
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_jobs ON public.jobs;
CREATE POLICY expertism_auth_service_all_jobs
  ON public.jobs
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_talent_golden ON public.uk_talent_golden_records;
CREATE POLICY expertism_auth_service_all_talent_golden
  ON public.uk_talent_golden_records
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_job_submissions ON public.job_submissions;
CREATE POLICY expertism_auth_service_all_job_submissions
  ON public.job_submissions
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_daily_logs ON public.daily_activity_logs;
CREATE POLICY expertism_auth_service_all_daily_logs
  ON public.daily_activity_logs
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_telemetry ON public.expertism_telemetry_logs;
CREATE POLICY expertism_auth_service_all_telemetry
  ON public.expertism_telemetry_logs
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_suppression ON public.gdpr_suppression_list;
CREATE POLICY expertism_auth_service_all_suppression
  ON public.gdpr_suppression_list
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

DROP POLICY IF EXISTS expertism_auth_service_all_ingestion_queue ON public.raw_ingestion_queue;
CREATE POLICY expertism_auth_service_all_ingestion_queue
  ON public.raw_ingestion_queue
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

COMMIT;
