import type { JobDescriptionSections } from '../utils/jobDescriptionFormatter';

export const UK_REGIONAL_CLUSTERS = [
  'Greater London',
  'Manchester / North West',
  'Cambridge / East of England',
  'Bristol / South West',
  'Edinburgh / Glasgow',
  'Leeds / Yorkshire',
  'Birmingham / Midlands',
  'UK-Wide Remote',
] as const;

export type UkRegionalCluster = (typeof UK_REGIONAL_CLUSTERS)[number] | string;

export type EngagementType =
  | 'PERM'
  | 'CONTRACT_INSIDE_IR35'
  | 'CONTRACT_OUTSIDE_IR35';

export type PriorityTier = 'P1_IMMEDIATE' | 'P2_THIS_WEEK' | 'P3_MONITOR';

export type JobStatus = 'OPEN' | 'ON_HOLD' | 'FILLED' | 'CANCELLED';

export type UkRtwConfidence = 'HIGH' | 'MEDIUM' | 'UNKNOWN';

export type OutreachTier =
  | 'TIER_A_MANUAL_BESPOKE'
  | 'TIER_B_SEMI_AUTO'
  | 'TIER_C_NURTURE';

export type SubmissionStage =
  | 'MAPPED'
  | 'OUTREACH_SENT'
  | 'SCREENED'
  | 'CV_SUBMITTED'
  | 'INTERVIEW_1'
  | 'INTERVIEW_FINAL'
  | 'OFFER_EXTENDED'
  | 'PLACED'
  | 'REJECTED'
  | 'WITHDRAWN';

export const SUBMISSION_STAGES: SubmissionStage[] = [
  'MAPPED',
  'OUTREACH_SENT',
  'SCREENED',
  'CV_SUBMITTED',
  'INTERVIEW_1',
  'INTERVIEW_FINAL',
  'OFFER_EXTENDED',
  'PLACED',
  'REJECTED',
  'WITHDRAWN',
];

export interface UkMarketBenchmark {
  id: string;
  benchmark_id: string;
  role_family: string;
  seniority: string;
  uk_cluster: string;
  engagement_type: EngagementType;
  active_uk_vacancies_count: number | null;
  mom_demand_velocity_pct: number | null;
  comp_p25_gbp: number | null;
  comp_p50_gbp: number | null;
  comp_p75_gbp: number | null;
  comp_p90_gbp: number | null;
  work_model_split_pct: Record<string, number | null>;
  top_co_occurring_skills: string[];
  raw_payload: Record<string, unknown>;
  generated_at_utc: string;
}

export interface OpenRoleOver30Days {
  title?: string;
  days_open?: number;
  location?: string;
  url?: string;
}

export interface DecisionMaker {
  name?: string;
  title?: string;
  linkedin_slug?: string;
  email_verified?: boolean;
}

export interface UkBdLead {
  id: string;
  company_id: string;
  companies_house_number: string | null;
  company_name: string;
  domain: string;
  uk_hq_city: string | null;
  company_stage: string | null;
  latest_funding_gbp: number | null;
  headcount_estimate: number | null;
  financial_health_flag: string | null;
  total_open_tech_roles: number;
  roles_open_over_30_days: OpenRoleOver30Days[];
  internal_ta_bottleneck_detected: boolean;
  lead_score_0_to_100: number;
  priority_tier: PriorityTier;
  target_decision_makers: DecisionMaker[];
  recommended_pitch_angle: string | null;
  ready_to_send_hook: string | null;
  is_active_client: boolean;
  non_poach_active: boolean;
  updated_at_utc: string;
}

export interface DbContactRecord {
  id: string;
  contact_id: string;
  company_uuid: string | null;
  company_id: string;
  company_name: string;
  company_domain: string | null;
  full_name: string;
  job_title: string | null;
  role_type: string | null;
  seniority: string | null;
  department: string | null;
  target_roles: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  location: string | null;
  outreach_status: string | null;
  notes: string | null;
  is_fallback_contact: boolean;
  confidence_score: number | null;
  source_url: string | null;
  updated_at_utc: string;
}

export interface Job {
  id: string;
  external_job_id?: string | null;
  client_id: string | null;
  company_id?: string | null;
  benchmark_id: string | null;
  contact_id?: string | null;
  company_name?: string | null;
  contact_name?: string | null;
  role_title: string;
  department?: string | null;
  seniority_level: string;
  tech_stack: string[];
  uk_city_or_region: string;
  work_model: string;
  employment_type?: string | null;
  onsite_days_per_week: number;
  client_budget_gbp: number;
  salary_label?: string | null;
  currency?: string | null;
  engagement_type: string;
  fee_percentage: number;
  feasibility_score_0_to_100: number | null;
  friction_alerts: string[];
  description_plain?: string | null;
  description_summary?: string | null;
  description_sections?: JobDescriptionSections | null;
  apply_url?: string | null;
  status: JobStatus;
  opened_at_utc: string;
  first_3_cvs_submitted_at_utc: string | null;
}

export interface JobWithRelations extends Job {
  uk_bd_leads?: Pick<
    UkBdLead,
    'id' | 'company_name' | 'domain' | 'is_active_client' | 'non_poach_active'
  > | null;
  uk_market_benchmarks?: Pick<
    UkMarketBenchmark,
    'id' | 'benchmark_id' | 'comp_p50_gbp' | 'comp_p75_gbp' | 'uk_cluster'
  > | null;
}

export interface UkTalentGoldenRecord {
  candidate_golden_id: string;
  full_name: string;
  city: string | null;
  region_cluster: string | null;
  commutable_hubs: string[];
  uk_rtw_confidence: UkRtwConfidence | null;
  current_title: string | null;
  current_employer: string | null;
  current_employer_domain: string | null;
  tenure_months: number | null;
  estimated_seniority: string | null;
  primary_languages: string[];
  frameworks_and_cloud: string[];
  github_last_active_days_ago: number | null;
  notable_engineering_evidence: string | null;
  flight_risk_score: number | null;
  triggered_signals: string[];
  outreach_tier: OutreachTier | null;
  personalized_hook: string | null;
  do_not_contact: boolean;
  block_reason: string | null;
  gdpr_lawful_basis: string;
  gdpr_source_urls: string[];
  gdpr_captured_at_utc: string;
}

export interface JobSubmission {
  id: string;
  job_id: string;
  candidate_golden_id: string;
  stage: SubmissionStage;
  t0_mapped_at: string;
  t1_cv_submitted_at: string | null;
  t2_client_feedback_at: string | null;
  t3_offer_extended_at: string | null;
  t4_offer_signed_at: string | null;
  decline_or_reject_reason: string | null;
}

export interface JobSubmissionWithDetails extends JobSubmission {
  jobs?: JobWithRelations | null;
  uk_talent_golden_records?: UkTalentGoldenRecord | null;
}

export interface DailyActivityLog {
  id: string;
  user_id: string;
  log_date: string;
  new_candidates_mapped: number;
  outreach_sent: number;
  responses_received: number;
  screens_completed: number;
  bd_calls_made: number;
  terms_agreed: number;
}

export interface FunnelBottleneckInfo {
  stage?: string;
  diagnosis?: string;
  response_rate_pct?: number;
  screen_conversion_pct?: number;
}

export interface SlaOverlapAlert {
  type: 'SLA_BREACH_48H' | 'MULTI_CLIENT_OVERLAP' | string;
  severity?: 'HIGH' | 'CRITICAL' | string;
  message: string;
  candidate_golden_id?: string;
  job_id?: string;
}

export interface ExpertismTelemetryLog {
  telemetry_date_utc: string;
  daily_activity_score_pct: number | null;
  weekly_pace_status: string | null;
  projected_30d_placements: number | null;
  projected_30d_billings_gbp: number | null;
  primary_funnel_bottleneck: FunnelBottleneckInfo;
  sla_and_overlap_alerts: SlaOverlapAlert[];
  longitudinal_market_trends: Record<string, unknown>;
}

export interface GdprSuppressionEntry {
  email_or_profile_sha256: string;
  suppression_reason: string;
  suppressed_at_utc: string;
}

export interface RawIngestionQueueItem {
  id: string;
  source_engine: 'MARKET_INTEL' | 'TALENT_MAP' | 'BD_LEADS';
  raw_payload: Record<string, unknown>;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  error_message: string | null;
  created_at_utc: string;
}

export interface BenchmarkFilter {
  uk_cluster: string;
  role_family: string;
  engagement_type: string;
}

export interface TalentFilter {
  languages: string[];
  region_cluster: string;
  min_flight_risk: number;
  only_contactable: boolean;
  search_query: string;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}

export interface UserProfile {
  user_id: string;
  email: string;
  role: 'ADMIN' | 'RECRUITER';
  full_privileges: boolean;
  privileges: string[];
  created_at_utc?: string;
  updated_at_utc?: string;
}

