import { z } from 'https://deno.land/x/zod@v3.22.4/mod.ts';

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

export type UkRegionalCluster = (typeof UK_REGIONAL_CLUSTERS)[number];

const CLUSTER_NORMALIZATION_MAP: Record<string, UkRegionalCluster> = {
  'greater london': 'Greater London',
  'london': 'Greater London',
  'manchester / north west': 'Manchester / North West',
  'manchester/north west': 'Manchester / North West',
  'manchester': 'Manchester / North West',
  'cambridge / east of england': 'Cambridge / East of England',
  'cambridge/east of england': 'Cambridge / East of England',
  'cambridge': 'Cambridge / East of England',
  'bristol / south west': 'Bristol / South West',
  'bristol/south west': 'Bristol / South West',
  'bristol': 'Bristol / South West',
  'edinburgh / glasgow': 'Edinburgh / Glasgow',
  'edinburgh/glasgow': 'Edinburgh / Glasgow',
  'edinburgh': 'Edinburgh / Glasgow',
  'glasgow': 'Edinburgh / Glasgow',
  'leeds / yorkshire': 'Leeds / Yorkshire',
  'leeds/yorkshire': 'Leeds / Yorkshire',
  'leeds': 'Leeds / Yorkshire',
  'birmingham / midlands': 'Birmingham / Midlands',
  'birmingham/midlands': 'Birmingham / Midlands',
  'birmingham': 'Birmingham / Midlands',
  'uk-wide remote': 'UK-Wide Remote',
  'uk remote': 'UK-Wide Remote',
  'remote': 'UK-Wide Remote',
};

export const UkRegionalClusterSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const normalized = CLUSTER_NORMALIZATION_MAP[val.toLowerCase()];
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid UK regional cluster "${val}". Must be one of: ${UK_REGIONAL_CLUSTERS.join(', ')}`,
      });
      return z.NEVER;
    }
    return normalized;
  });

export const EngagementTypeSchema = z.enum([
  'PERM',
  'CONTRACT_INSIDE_IR35',
  'CONTRACT_OUTSIDE_IR35',
]);

// ============================================================================
// 1. MarketBenchmarkSchema -> public.uk_market_benchmarks
// ============================================================================
export const MarketBenchmarkSchema = z.object({
  benchmark_id: z.string().trim().min(1),
  role_family: z.string().trim().min(1),
  seniority: z.string().trim().min(1),
  uk_cluster: UkRegionalClusterSchema,
  engagement_type: EngagementTypeSchema,
  active_uk_vacancies_count: z.number().int().nonnegative().nullable(),
  mom_demand_velocity_pct: z.number().min(-100).max(500).nullable(),
  comp_p25_gbp: z.number().int().nonnegative().nullable(),
  comp_p50_gbp: z.number().int().nonnegative().nullable(),
  comp_p75_gbp: z.number().int().nonnegative().nullable(),
  comp_p90_gbp: z.number().int().nonnegative().nullable(),
  work_model_split_pct: z
    .object({
      remote: z.number().min(0).max(100).nullable().optional(),
      hybrid: z.number().min(0).max(100).nullable().optional(),
      onsite: z.number().min(0).max(100).nullable().optional(),
    })
    .catchall(z.number().min(0).max(100).nullable())
    .default({}),
  top_co_occurring_skills: z.array(z.string().trim().min(1)).default([]),
  generated_at_utc: z.string().datetime().optional(),
});

export type MarketBenchmarkOutput = z.infer<typeof MarketBenchmarkSchema>;

// ============================================================================
// 2. TalentGoldenRecordSchema -> public.uk_talent_golden_records
// ============================================================================
export const UkRtwConfidenceSchema = z.enum(['HIGH', 'MEDIUM', 'UNKNOWN']);

export const OutreachTierSchema = z.enum([
  'TIER_A_MANUAL_BESPOKE',
  'TIER_B_SEMI_AUTO',
  'TIER_C_NURTURE',
]);

export const TalentGoldenRecordSchema = z.object({
  candidate_golden_id: z.string().trim().min(1),
  full_name: z.string().trim().min(1),
  city: z.string().trim().nullable().optional().default(null),
  region_cluster: UkRegionalClusterSchema.nullable().optional().default(null),
  commutable_hubs: z.array(z.string().trim().min(1)).default([]),
  uk_rtw_confidence: UkRtwConfidenceSchema.default('UNKNOWN'),
  current_title: z.string().trim().nullable().optional().default(null),
  current_employer: z.string().trim().nullable().optional().default(null),
  current_employer_domain: z.string().trim().toLowerCase().nullable().optional().default(null),
  tenure_months: z.number().int().nonnegative().nullable().optional().default(null),
  estimated_seniority: z.string().trim().nullable().optional().default(null),
  primary_languages: z.array(z.string().trim().min(1)).default([]),
  frameworks_and_cloud: z.array(z.string().trim().min(1)).default([]),
  github_last_active_days_ago: z.number().int().nonnegative().nullable().optional().default(null),
  notable_engineering_evidence: z.string().trim().nullable().optional().default(null),
  flight_risk_score: z.number().int().min(0).max(100),
  triggered_signals: z.array(z.string().trim().min(1)).default([]),
  outreach_tier: OutreachTierSchema,
  personalized_hook: z.string().trim().nullable().optional().default(null),
  do_not_contact: z.boolean().default(false),
  block_reason: z.string().trim().nullable().optional().default(null),
  gdpr_lawful_basis: z
    .string()
    .trim()
    .min(1)
    .default('UK GDPR Art 6(1)(f) Legitimate Interest'),
  gdpr_source_urls: z.array(z.string().trim().min(1)).default([]),
  gdpr_captured_at_utc: z.string().datetime().optional(),
});

export type TalentGoldenRecordOutput = z.infer<typeof TalentGoldenRecordSchema>;

export const TalentMapBatchResponseSchema = z.union([
  TalentGoldenRecordSchema,
  z.object({
    records: z.array(TalentGoldenRecordSchema).min(1),
  }),
]);

// ============================================================================
// 3. BdLeadSchema -> public.uk_bd_leads
// ============================================================================
export const PriorityTierSchema = z.enum([
  'P1_IMMEDIATE',
  'P2_THIS_WEEK',
  'P3_MONITOR',
]);

export const StaleOpenRoleSchema = z.object({
  title: z.string().trim().optional(),
  days_open: z.number().int().nonnegative().optional(),
  location: z.string().trim().optional(),
  url: z.string().trim().optional(),
});

export const DecisionMakerSchema = z.object({
  name: z.string().trim().optional(),
  title: z.string().trim().optional(),
  linkedin_slug: z.string().trim().optional(),
  email_verified: z.boolean().optional(),
});

export const BdLeadSchema = z.object({
  company_id: z.string().trim().min(1),
  companies_house_number: z.string().trim().nullable().optional().default(null),
  company_name: z.string().trim().min(1),
  domain: z.string().trim().toLowerCase().min(1),
  uk_hq_city: z.string().trim().nullable().optional().default(null),
  company_stage: z.string().trim().nullable().optional().default(null),
  latest_funding_gbp: z.number().int().nonnegative().nullable().optional().default(null),
  headcount_estimate: z.number().int().nonnegative().nullable().optional().default(null),
  financial_health_flag: z.string().trim().nullable().optional().default(null),
  total_open_tech_roles: z.number().int().nonnegative().default(0),
  roles_open_over_30_days: z.array(StaleOpenRoleSchema).default([]),
  internal_ta_bottleneck_detected: z.boolean().default(false),
  lead_score_0_to_100: z.number().int().min(0).max(100),
  priority_tier: PriorityTierSchema,
  target_decision_makers: z.array(DecisionMakerSchema).default([]),
  recommended_pitch_angle: z.string().trim().nullable().optional().default(null),
  ready_to_send_hook: z.string().trim().nullable().optional().default(null),
  is_active_client: z.boolean().default(false),
  non_poach_active: z.boolean().default(false),
});

export type BdLeadOutput = z.infer<typeof BdLeadSchema>;

export const BdLeadsBatchResponseSchema = z.union([
  BdLeadSchema,
  z.object({
    leads: z.array(BdLeadSchema).min(1),
  }),
  z.object({
    records: z.array(BdLeadSchema).min(1),
  }),
]);

// ============================================================================
// 4. TelemetryLogSchema -> public.expertism_telemetry_logs
// ============================================================================
export const FunnelBottleneckSchema = z
  .object({
    stage: z.string().trim().min(1),
    diagnosis: z.string().trim().min(1),
    response_rate_pct: z.number().min(0).max(100).optional(),
    screen_conversion_pct: z.number().min(0).max(100).optional(),
    cv_to_interview_pct: z.number().min(0).max(100).optional(),
    offer_accept_pct: z.number().min(0).max(100).optional(),
  })
  .catchall(z.unknown());

export const SlaOverlapAlertSchema = z.object({
  type: z.string().trim().min(1),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional().default('HIGH'),
  message: z.string().trim().min(1),
  candidate_golden_id: z.string().trim().optional(),
  job_id: z.string().trim().optional(),
});

export const TelemetryLogSchema = z.object({
  telemetry_date_utc: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD UTC date'),
  daily_activity_score_pct: z.number().min(0).max(100),
  weekly_pace_status: z.string().trim().min(1),
  projected_30d_placements: z.number().nonnegative(),
  projected_30d_billings_gbp: z.number().int().nonnegative(),
  primary_funnel_bottleneck: FunnelBottleneckSchema,
  sla_and_overlap_alerts: z.array(SlaOverlapAlertSchema).default([]),
  longitudinal_market_trends: z.record(z.string(), z.unknown()).default({}),
});

export type TelemetryLogOutput = z.infer<typeof TelemetryLogSchema>;
