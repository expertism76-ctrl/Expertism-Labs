import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  MASTER_SYSTEM_PROMPT,
  buildMarketIntelPrompt,
  buildTalentMapPrompt,
  buildBdLeadsPrompt,
  buildTelemetryPrompt,
} from '../_shared/expertismPrompts.ts';
import {
  MarketBenchmarkSchema,
  TalentMapBatchResponseSchema,
  TalentGoldenRecordOutput,
  BdLeadsBatchResponseSchema,
  BdLeadOutput,
  TelemetryLogSchema,
} from '../_shared/expertismSchemas.ts';
import { z } from 'https://deno.land/x/zod@v3.22.4/mod.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type ExecutionMode = 'QUEUE_BATCH' | 'TELEMETRY_RUN' | 'ALL';
type SourceEngine = 'MARKET_INTEL' | 'TALENT_MAP' | 'BD_LEADS';

interface QueueRow {
  id: string;
  source_engine: SourceEngine;
  raw_payload: Record<string, unknown>;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  error_message: string | null;
  created_at_utc: string;
}

interface RequestBody {
  mode?: ExecutionMode;
  queue_id?: string;
  batch_size?: number;
}

async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isSha256Hex(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value.trim());
}

function stripMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

async function callGeminiJson(
  geminiApiKey: string,
  userPrompt: string
): Promise<unknown> {
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      geminiApiKey
    )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: MASTER_SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }

  const payload = await res.json();
  const candidateText: string | undefined =
    payload?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!candidateText || typeof candidateText !== 'string') {
    throw new Error('Gemini returned empty response text.');
  }

  const cleanJson = stripMarkdownFences(candidateText);
  return JSON.parse(cleanJson);
}

async function callGeminiWithZodRetry<T>(
  geminiApiKey: string,
  basePrompt: string,
  schema: z.ZodType<T>
): Promise<T> {
  let lastErrorMessage = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const promptForAttempt =
      attempt === 0
        ? basePrompt
        : `${basePrompt}\n\nPREVIOUS_ATTEMPT_FAILED_VALIDATION:\nYour previous JSON output failed parsing or Zod schema validation with the following error:\n${lastErrorMessage}\n\nFix the structure and types completely and return ONLY valid JSON.`;

    try {
      const parsedJson = await callGeminiJson(geminiApiKey, promptForAttempt);
      const validated = schema.safeParse(parsedJson);
      if (validated.success) {
        return validated.data;
      }
      lastErrorMessage = validated.error.issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ');
    } catch (err) {
      lastErrorMessage = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(`Gemini/Zod validation failed after retry: ${lastErrorMessage}`);
}

async function processQueueRow(
  supabaseAdmin: SupabaseClient,
  geminiApiKey: string,
  row: QueueRow,
  context: {
    activeClientDomains: string[];
    activeClientDomainSet: Set<string>;
    suppressedHashes: Set<string>;
    activePipelineHashes: string[];
    activePipelineHashSet: Set<string>;
    matchingTalentSummary: Record<string, unknown>;
  }
): Promise<void> {
  if (row.source_engine === 'MARKET_INTEL') {
    const prompt = buildMarketIntelPrompt(row.raw_payload);
    const benchmark = await callGeminiWithZodRetry(
      geminiApiKey,
      prompt,
      MarketBenchmarkSchema
    );

    const { error: upsertErr } = await supabaseAdmin
      .from('uk_market_benchmarks')
      .upsert(
        {
          benchmark_id: benchmark.benchmark_id,
          role_family: benchmark.role_family,
          seniority: benchmark.seniority,
          uk_cluster: benchmark.uk_cluster,
          engagement_type: benchmark.engagement_type,
          active_uk_vacancies_count: benchmark.active_uk_vacancies_count,
          mom_demand_velocity_pct: benchmark.mom_demand_velocity_pct,
          comp_p25_gbp: benchmark.comp_p25_gbp,
          comp_p50_gbp: benchmark.comp_p50_gbp,
          comp_p75_gbp: benchmark.comp_p75_gbp,
          comp_p90_gbp: benchmark.comp_p90_gbp,
          work_model_split_pct: benchmark.work_model_split_pct,
          top_co_occurring_skills: benchmark.top_co_occurring_skills,
          raw_payload: row.raw_payload,
          generated_at_utc: benchmark.generated_at_utc ?? new Date().toISOString(),
        },
        { onConflict: 'benchmark_id' }
      );

    if (upsertErr) {
      throw new Error(`uk_market_benchmarks upsert failed: ${upsertErr.message}`);
    }
    return;
  }

  if (row.source_engine === 'TALENT_MAP') {
    const prompt = buildTalentMapPrompt(
      row.raw_payload,
      context.activeClientDomains,
      context.activePipelineHashes
    );
    const parsed = await callGeminiWithZodRetry(
      geminiApiKey,
      prompt,
      TalentMapBatchResponseSchema
    );

    const records: TalentGoldenRecordOutput[] =
      'records' in parsed ? parsed.records : [parsed];

    for (const rec of records) {
      const normalizedId = isSha256Hex(rec.candidate_golden_id)
        ? rec.candidate_golden_id.toLowerCase()
        : await computeSha256Hex(
            `${rec.full_name.toLowerCase()}|${(rec.current_employer_domain || rec.city || 'uk').toLowerCase()}`
          );

      // Permanent UK GDPR suppression check — never upsert opted-out hashes
      if (context.suppressedHashes.has(normalizedId)) {
        continue;
      }

      const employerDomain = rec.current_employer_domain?.toLowerCase().trim() || null;
      const isNonPoachDomain =
        employerDomain !== null && context.activeClientDomainSet.has(employerDomain);

      const signals = new Set(rec.triggered_signals);
      if (context.activePipelineHashSet.has(normalizedId)) {
        signals.add('ACTIVE_PIPELINE_OVERLAP');
      }

      const { error: upsertErr } = await supabaseAdmin
        .from('uk_talent_golden_records')
        .upsert(
          {
            candidate_golden_id: normalizedId,
            full_name: rec.full_name,
            city: rec.city,
            region_cluster: rec.region_cluster,
            commutable_hubs: rec.commutable_hubs,
            uk_rtw_confidence: rec.uk_rtw_confidence,
            current_title: rec.current_title,
            current_employer: rec.current_employer,
            current_employer_domain: employerDomain,
            tenure_months: rec.tenure_months,
            estimated_seniority: rec.estimated_seniority,
            primary_languages: rec.primary_languages,
            frameworks_and_cloud: rec.frameworks_and_cloud,
            github_last_active_days_ago: rec.github_last_active_days_ago,
            notable_engineering_evidence: rec.notable_engineering_evidence,
            flight_risk_score: rec.flight_risk_score,
            triggered_signals: Array.from(signals),
            outreach_tier: rec.outreach_tier,
            personalized_hook: rec.personalized_hook,
            do_not_contact: isNonPoachDomain ? true : rec.do_not_contact,
            block_reason: isNonPoachDomain
              ? 'ACTIVE_CLIENT_NON_POACH'
              : rec.block_reason,
            gdpr_lawful_basis: rec.gdpr_lawful_basis,
            gdpr_source_urls: rec.gdpr_source_urls,
            gdpr_captured_at_utc:
              rec.gdpr_captured_at_utc ?? new Date().toISOString(),
          },
          { onConflict: 'candidate_golden_id' }
        );

      if (upsertErr) {
        throw new Error(`uk_talent_golden_records upsert failed: ${upsertErr.message}`);
      }
    }
    return;
  }

  if (row.source_engine === 'BD_LEADS') {
    const prompt = buildBdLeadsPrompt(row.raw_payload, context.matchingTalentSummary);
    const parsed = await callGeminiWithZodRetry(
      geminiApiKey,
      prompt,
      BdLeadsBatchResponseSchema
    );

    const leads: BdLeadOutput[] =
      'leads' in parsed
        ? parsed.leads
        : 'records' in parsed
        ? parsed.records
        : [parsed];

    for (const lead of leads) {
      const normalizedDomain = lead.domain.toLowerCase().trim();
      const preserveActiveClient = context.activeClientDomainSet.has(normalizedDomain);

      const { error: upsertErr } = await supabaseAdmin
        .from('uk_bd_leads')
        .upsert(
          {
            company_id: lead.company_id,
            companies_house_number: lead.companies_house_number,
            company_name: lead.company_name,
            domain: normalizedDomain,
            uk_hq_city: lead.uk_hq_city,
            company_stage: lead.company_stage,
            latest_funding_gbp: lead.latest_funding_gbp,
            headcount_estimate: lead.headcount_estimate,
            financial_health_flag: lead.financial_health_flag,
            total_open_tech_roles: lead.total_open_tech_roles,
            roles_open_over_30_days: lead.roles_open_over_30_days,
            internal_ta_bottleneck_detected: lead.internal_ta_bottleneck_detected,
            lead_score_0_to_100: lead.lead_score_0_to_100,
            priority_tier: lead.priority_tier,
            target_decision_makers: lead.target_decision_makers,
            recommended_pitch_angle: lead.recommended_pitch_angle,
            ready_to_send_hook: lead.ready_to_send_hook,
            is_active_client: preserveActiveClient ? true : lead.is_active_client,
            non_poach_active: preserveActiveClient ? true : lead.non_poach_active,
          },
          { onConflict: 'company_id' }
        );

      if (upsertErr) {
        throw new Error(`uk_bd_leads upsert failed: ${upsertErr.message}`);
      }
    }
    return;
  }

  throw new Error(`Unsupported source_engine: ${String(row.source_engine)}`);
}

async function runDailyTelemetry(
  supabaseAdmin: SupabaseClient,
  geminiApiKey: string
): Promise<boolean> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const todayUtc = new Date().toISOString().slice(0, 10);

  const [activityRes, submissionsRes, historyRes] = await Promise.all([
    supabaseAdmin
      .from('daily_activity_logs')
      .select('*')
      .gte('log_date', thirtyDaysAgo)
      .order('log_date', { ascending: false }),
    supabaseAdmin
      .from('job_submissions')
      .select(
        `
        id,
        job_id,
        candidate_golden_id,
        stage,
        t0_mapped_at,
        t1_cv_submitted_at,
        t2_client_feedback_at,
        t3_offer_extended_at,
        t4_offer_signed_at,
        decline_or_reject_reason,
        jobs (
          id,
          role_title,
          client_budget_gbp,
          fee_percentage,
          engagement_type,
          uk_city_or_region
        ),
        uk_talent_golden_records (
          candidate_golden_id,
          full_name,
          region_cluster,
          estimated_seniority
        )
      `
      )
      .not('stage', 'in', '("REJECTED","WITHDRAWN")'),
    supabaseAdmin
      .from('expertism_telemetry_logs')
      .select('*')
      .order('telemetry_date_utc', { ascending: false })
      .limit(7),
  ]);

  if (activityRes.error) {
    throw new Error(`daily_activity_logs query failed: ${activityRes.error.message}`);
  }
  if (submissionsRes.error) {
    throw new Error(`job_submissions query failed: ${submissionsRes.error.message}`);
  }
  if (historyRes.error) {
    throw new Error(`expertism_telemetry_logs query failed: ${historyRes.error.message}`);
  }

  const activityLogs = activityRes.data || [];
  const activeSubmissions = submissionsRes.data || [];
  const historicalLogs = historyRes.data || [];

  // Pre-compute deterministic 48h SLA breaches and multi-client overlaps
  const nowMs = Date.now();
  const sla48hMs = 48 * 60 * 60 * 1000;
  const slaBreaches: Array<{
    submission_id: string;
    job_id: string;
    candidate_golden_id: string;
    hours_waiting: number;
  }> = [];

  const candidateActiveJobs = new Map<string, Set<string>>();

  for (const sub of activeSubmissions as Array<Record<string, unknown>>) {
    const stage = String(sub.stage || '');
    const t1 = typeof sub.t1_cv_submitted_at === 'string' ? Date.parse(sub.t1_cv_submitted_at) : NaN;
    const t2 = sub.t2_client_feedback_at;

    if (stage === 'CV_SUBMITTED' && !t2 && !Number.isNaN(t1) && nowMs - t1 > sla48hMs) {
      slaBreaches.push({
        submission_id: String(sub.id),
        job_id: String(sub.job_id),
        candidate_golden_id: String(sub.candidate_golden_id),
        hours_waiting: Math.round((nowMs - t1) / (60 * 60 * 1000)),
      });
    }

    if (stage !== 'PLACED') {
      const cid = String(sub.candidate_golden_id);
      const jid = String(sub.job_id);
      if (!candidateActiveJobs.has(cid)) {
        candidateActiveJobs.set(cid, new Set());
      }
      candidateActiveJobs.get(cid)!.add(jid);
    }
  }

  const multiClientOverlaps = Array.from(candidateActiveJobs.entries())
    .filter(([, jobIds]) => jobIds.size >= 2)
    .map(([candidate_golden_id, jobIds]) => ({
      candidate_golden_id,
      active_job_ids: Array.from(jobIds),
    }));

  const prompt = buildTelemetryPrompt(
    activityLogs,
    activeSubmissions,
    historicalLogs,
    todayUtc,
    {
      sla_breaches_over_48h: slaBreaches,
      multi_client_overlaps: multiClientOverlaps,
    }
  );

  const telemetry = await callGeminiWithZodRetry(
    geminiApiKey,
    prompt,
    TelemetryLogSchema
  );

  const { error: upsertErr } = await supabaseAdmin
    .from('expertism_telemetry_logs')
    .upsert(
      {
        telemetry_date_utc: telemetry.telemetry_date_utc,
        daily_activity_score_pct: telemetry.daily_activity_score_pct,
        weekly_pace_status: telemetry.weekly_pace_status,
        projected_30d_placements: telemetry.projected_30d_placements,
        projected_30d_billings_gbp: telemetry.projected_30d_billings_gbp,
        primary_funnel_bottleneck: telemetry.primary_funnel_bottleneck,
        sla_and_overlap_alerts: telemetry.sla_and_overlap_alerts,
        longitudinal_market_trends: telemetry.longitudinal_market_trends,
      },
      { onConflict: 'telemetry_date_utc' }
    );

  if (upsertErr) {
    throw new Error(`expertism_telemetry_logs upsert failed: ${upsertErr.message}`);
  }

  return true;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed. Use POST.' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: 'Missing GEMINI_API_KEY in Supabase Edge Function secrets.' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const authHeader = req.headers.get('Authorization') || '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!bearerToken) {
      return new Response(JSON.stringify({ error: 'Unauthorized: Missing Bearer token.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    // Authorize either service_role (pg_cron / server-to-server) or authenticated workspace user
    if (bearerToken !== serviceRoleKey) {
      const {
        data: { user },
        error: authError,
      } = await supabaseAdmin.auth.getUser(bearerToken);
      if (authError || !user) {
        return new Response(JSON.stringify({ error: 'Unauthorized: Invalid session token.' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    let body: RequestBody = {};
    try {
      const rawText = await req.text();
      if (rawText.trim()) {
        body = JSON.parse(rawText) as RequestBody;
      }
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const mode: ExecutionMode = body.mode ?? 'QUEUE_BATCH';
    const queueId = body.queue_id?.trim() || undefined;
    const batchSize = Math.max(1, Math.min(50, Number(body.batch_size) || 15));

    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    let telemetryUpdated = false;

    // ------------------------------------------------------------------------
    // 1. Queue Processing (QUEUE_BATCH or ALL)
    // ------------------------------------------------------------------------
    if (mode === 'QUEUE_BATCH' || mode === 'ALL') {
      let queueQuery = supabaseAdmin.from('raw_ingestion_queue').select('*');
      if (queueId) {
        queueQuery = queueQuery.eq('id', queueId);
      } else {
        queueQuery = queueQuery
          .eq('status', 'PENDING')
          .order('created_at_utc', { ascending: true })
          .limit(batchSize);
      }

      const { data: selectedRows, error: selectErr } = await queueQuery;
      if (selectErr) {
        throw new Error(`raw_ingestion_queue query failed: ${selectErr.message}`);
      }

      const rows = (selectedRows || []) as QueueRow[];

      if (rows.length > 0) {
        const selectedIds = rows.map((r) => r.id);

        // Immediately mark selected rows as PROCESSING to prevent concurrent worker collisions
        const { error: lockErr } = await supabaseAdmin
          .from('raw_ingestion_queue')
          .update({ status: 'PROCESSING', error_message: null })
          .in('id', selectedIds);

        if (lockErr) {
          throw new Error(`Failed to lock queue rows as PROCESSING: ${lockErr.message}`);
        }

        // Pre-fetch suppression, non-poach, pipeline, and talent supply context once per batch
        const [nonPoachRes, suppressionRes, pipelineRes, talentSupplyRes] =
          await Promise.all([
            supabaseAdmin
              .from('uk_bd_leads')
              .select('domain')
              .eq('non_poach_active', true),
            supabaseAdmin
              .from('gdpr_suppression_list')
              .select('email_or_profile_sha256'),
            supabaseAdmin
              .from('job_submissions')
              .select('candidate_golden_id')
              .not('stage', 'in', '("REJECTED","WITHDRAWN","PLACED")'),
            supabaseAdmin
              .from('uk_talent_golden_records')
              .select('region_cluster, primary_languages, estimated_seniority')
              .eq('do_not_contact', false)
              .limit(200),
          ]);

        const activeClientDomains = Array.from(
          new Set(
            (nonPoachRes.data || [])
              .map((r: { domain: string | null }) => r.domain?.toLowerCase().trim())
              .filter((d): d is string => Boolean(d))
          )
        );
        const activeClientDomainSet = new Set(activeClientDomains);

        const suppressedHashes = new Set(
          (suppressionRes.data || []).map(
            (r: { email_or_profile_sha256: string }) =>
              r.email_or_profile_sha256.toLowerCase().trim()
          )
        );

        const activePipelineHashes = Array.from(
          new Set(
            (pipelineRes.data || []).map(
              (r: { candidate_golden_id: string }) =>
                r.candidate_golden_id.toLowerCase().trim()
            )
          )
        );
        const activePipelineHashSet = new Set(activePipelineHashes);

        // Summarize pre-vetted contactable UK talent by cluster & stack for Prompt 3 BD Leads
        const clusterCounts: Record<string, number> = {};
        const skillCounts: Record<string, number> = {};
        for (const t of (talentSupplyRes.data || []) as Array<{
          region_cluster: string | null;
          primary_languages: string[] | null;
        }>) {
          const cluster = t.region_cluster || 'Unknown';
          clusterCounts[cluster] = (clusterCounts[cluster] || 0) + 1;
          for (const lang of t.primary_languages || []) {
            skillCounts[lang] = (skillCounts[lang] || 0) + 1;
          }
        }
        const matchingTalentSummary = {
          total_contactable_candidates_sampled: (talentSupplyRes.data || []).length,
          candidates_by_uk_cluster: clusterCounts,
          top_available_skills: Object.entries(skillCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12)
            .map(([skill, count]) => ({ skill, count })),
        };

        for (const row of rows) {
          processed += 1;
          try {
            await processQueueRow(supabaseAdmin, geminiApiKey, row, {
              activeClientDomains,
              activeClientDomainSet,
              suppressedHashes,
              activePipelineHashes,
              activePipelineHashSet,
              matchingTalentSummary,
            });

            await supabaseAdmin
              .from('raw_ingestion_queue')
              .update({ status: 'COMPLETED', error_message: null })
              .eq('id', row.id);

            succeeded += 1;
          } catch (rowErr) {
            const errMsg =
              rowErr instanceof Error ? rowErr.message : 'Unknown queue processing error';
            await supabaseAdmin
              .from('raw_ingestion_queue')
              .update({ status: 'FAILED', error_message: errMsg.slice(0, 1000) })
              .eq('id', row.id);

            failed += 1;
          }
        }
      }
    }

    // ------------------------------------------------------------------------
    // 2. Daily Telemetry & SLA Radar (TELEMETRY_RUN or ALL)
    // ------------------------------------------------------------------------
    if (mode === 'TELEMETRY_RUN' || mode === 'ALL') {
      telemetryUpdated = await runDailyTelemetry(supabaseAdmin, geminiApiKey);
    }

    return new Response(
      JSON.stringify({
        processed,
        succeeded,
        failed,
        telemetry_updated: telemetryUpdated,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
