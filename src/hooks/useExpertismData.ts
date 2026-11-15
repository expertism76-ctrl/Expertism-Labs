import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import {
  UkMarketBenchmark,
  UkBdLead,
  Job,
  JobWithRelations,
  UkTalentGoldenRecord,
  JobSubmissionWithDetails,
  DailyActivityLog,
  ExpertismTelemetryLog,
  BenchmarkFilter,
  TalentFilter,
  SubmissionStage,
  ToastItem,
  JobStatus,
  EngagementType,
  PriorityTier,
  UkRtwConfidence,
  OutreachTier,
} from '../types/database';

export type ActivityCounterField =
  | 'new_candidates_mapped'
  | 'outreach_sent'
  | 'responses_received'
  | 'screens_completed'
  | 'bd_calls_made'
  | 'terms_agreed';

export interface SaveJobInput {
  id?: string;
  client_id: string | null;
  benchmark_id: string | null;
  role_title: string;
  seniority_level: string;
  tech_stack: string[];
  uk_city_or_region: string;
  work_model: string;
  onsite_days_per_week: number;
  client_budget_gbp: number;
  engagement_type: EngagementType | string;
  fee_percentage: number;
  status: JobStatus;
}

export interface CreateBdLeadInput {
  company_name: string;
  domain: string;
  companies_house_number?: string;
  uk_hq_city?: string;
  company_stage?: string;
  latest_funding_gbp?: number | null;
  headcount_estimate?: number | null;
  financial_health_flag?: string;
  total_open_tech_roles: number;
  roles_open_over_30_days: Array<{ title: string; days_open: number; location?: string }>;
  internal_ta_bottleneck_detected: boolean;
  lead_score_0_to_100: number;
  priority_tier: PriorityTier;
  target_decision_makers: Array<{ name?: string; title: string; linkedin_slug?: string }>;
  recommended_pitch_angle?: string;
  ready_to_send_hook?: string;
}

export interface CreateCandidateInput {
  full_name: string;
  city?: string;
  region_cluster: string;
  commutable_hubs: string[];
  uk_rtw_confidence: UkRtwConfidence;
  current_title: string;
  current_employer: string;
  current_employer_domain: string;
  tenure_months?: number | null;
  estimated_seniority: string;
  primary_languages: string[];
  frameworks_and_cloud: string[];
  github_last_active_days_ago?: number | null;
  notable_engineering_evidence?: string;
  flight_risk_score: number;
  triggered_signals: string[];
  outreach_tier: OutreachTier;
  personalized_hook?: string;
  linkedin_slug_or_email: string;
  gdpr_source_urls: string[];
}

async function computeSha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function useExpertismData(session: Session) {
  const userId = session.user.id;

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const addToast = useCallback(
    (type: ToastItem['type'], title: string, message?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );
  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Filters
  const [benchmarkFilter, setBenchmarkFilter] = useState<BenchmarkFilter>({
    uk_cluster: '',
    role_family: '',
    engagement_type: '',
  });
  const [talentFilter, setTalentFilter] = useState<TalentFilter>({
    languages: [],
    region_cluster: '',
    min_flight_risk: 0,
    only_contactable: true,
    search_query: '',
  });

  const benchmarkFilterRef = useRef(benchmarkFilter);
  benchmarkFilterRef.current = benchmarkFilter;
  const talentFilterRef = useRef(talentFilter);
  talentFilterRef.current = talentFilter;

  // Data state
  const [benchmarks, setBenchmarks] = useState<UkMarketBenchmark[]>([]);
  const [jobs, setJobs] = useState<JobWithRelations[]>([]);
  const [candidates, setCandidates] = useState<UkTalentGoldenRecord[]>([]);
  const [bdLeads, setBdLeads] = useState<UkBdLead[]>([]);
  const [submissions, setSubmissions] = useState<JobSubmissionWithDetails[]>([]);
  const [activityLogs, setActivityLogs] = useState<DailyActivityLog[]>([]);
  const [telemetryLogs, setTelemetryLogs] = useState<ExpertismTelemetryLog[]>([]);

  // Loading states
  const [loadingBenchmarks, setLoadingBenchmarks] = useState(true);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [loadingBdLeads, setLoadingBdLeads] = useState(true);
  const [loadingSubmissions, setLoadingSubmissions] = useState(true);
  const [loadingActivity, setLoadingActivity] = useState(true);
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);

  const [realtimeStatus, setRealtimeStatus] = useState<'CONNECTING' | 'SUBSCRIBED' | 'ERROR'>('CONNECTING');

  // --------------------------------------------------------------------------
  // MODULE 1 QUERIES: uk_market_benchmarks & jobs
  // --------------------------------------------------------------------------
  const fetchBenchmarks = useCallback(
    async (overrideFilter?: BenchmarkFilter) => {
      const f = overrideFilter ?? benchmarkFilterRef.current;
      setLoadingBenchmarks(true);
      try {
        let query = supabase
          .from('uk_market_benchmarks')
          .select('*')
          .order('generated_at_utc', { ascending: false });

        if (f.uk_cluster) query = query.eq('uk_cluster', f.uk_cluster);
        if (f.role_family) query = query.ilike('role_family', `%${f.role_family}%`);
        if (f.engagement_type) query = query.eq('engagement_type', f.engagement_type);

        const { data, error } = await query;
        if (error) throw error;
        setBenchmarks((data as UkMarketBenchmark[]) || []);
      } catch (err) {
        addToast(
          'error',
          'Failed to load UK Market Benchmarks',
          err instanceof Error ? err.message : 'Unknown error'
        );
      } finally {
        setLoadingBenchmarks(false);
      }
    },
    [addToast]
  );

  const fetchJobs = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const { data, error } = await supabase
        .from('jobs')
        .select(
          '*, uk_bd_leads(id, company_name, domain, is_active_client, non_poach_active), uk_market_benchmarks(id, benchmark_id, comp_p50_gbp, comp_p75_gbp, uk_cluster)'
        )
        .order('opened_at_utc', { ascending: false });

      if (error) throw error;
      setJobs((data as JobWithRelations[]) || []);
    } catch (err) {
      addToast(
        'error',
        'Failed to load Active Client Briefs',
        err instanceof Error ? err.message : 'Unknown error'
      );
    } finally {
      setLoadingJobs(false);
    }
  }, [addToast]);

  // --------------------------------------------------------------------------
  // MODULE 2 QUERIES: uk_talent_golden_records
  // --------------------------------------------------------------------------
  const fetchCandidates = useCallback(
    async (overrideFilter?: TalentFilter) => {
      const f = overrideFilter ?? talentFilterRef.current;
      setLoadingCandidates(true);
      try {
        let query = supabase
          .from('uk_talent_golden_records')
          .select('*')
          .order('flight_risk_score', { ascending: false, nullsFirst: false });

        if (f.languages.length > 0) {
          query = query.contains('primary_languages', f.languages);
        }
        if (f.region_cluster) {
          query = query.eq('region_cluster', f.region_cluster);
        }
        if (f.min_flight_risk > 0) {
          query = query.gte('flight_risk_score', f.min_flight_risk);
        }
        if (f.only_contactable) {
          query = query.eq('do_not_contact', false);
        }
        if (f.search_query.trim()) {
          const term = f.search_query.trim();
          query = query.or(
            `full_name.ilike.%${term}%,current_title.ilike.%${term}%,current_employer.ilike.%${term}%`
          );
        }

        const { data, error } = await query;
        if (error) throw error;
        setCandidates((data as UkTalentGoldenRecord[]) || []);
      } catch (err) {
        addToast(
          'error',
          'Failed to query UK Talent Graph',
          err instanceof Error ? err.message : 'Unknown error'
        );
      } finally {
        setLoadingCandidates(false);
      }
    },
    [addToast]
  );

  // --------------------------------------------------------------------------
  // MODULE 3 QUERIES: uk_bd_leads
  // --------------------------------------------------------------------------
  const fetchBdLeads = useCallback(async () => {
    setLoadingBdLeads(true);
    try {
      const { data, error } = await supabase
        .from('uk_bd_leads')
        .select('*')
        .order('lead_score_0_to_100', { ascending: false });

      if (error) throw error;
      setBdLeads((data as UkBdLead[]) || []);
    } catch (err) {
      addToast(
        'error',
        'Failed to load UK BD Leads',
        err instanceof Error ? err.message : 'Unknown error'
      );
    } finally {
      setLoadingBdLeads(false);
    }
  }, [addToast]);

  // --------------------------------------------------------------------------
  // MODULE 4 QUERIES: job_submissions (joined with jobs + uk_talent_golden_records)
  // --------------------------------------------------------------------------
  const fetchSubmissions = useCallback(async () => {
    setLoadingSubmissions(true);
    try {
      const { data, error } = await supabase
        .from('job_submissions')
        .select(
          '*, jobs(*, uk_bd_leads(id, company_name, domain, is_active_client, non_poach_active)), uk_talent_golden_records(*)'
        )
        .order('t0_mapped_at', { ascending: false });

      if (error) throw error;
      setSubmissions((data as JobSubmissionWithDetails[]) || []);
    } catch (err) {
      addToast(
        'error',
        'Failed to load Pipeline Submissions',
        err instanceof Error ? err.message : 'Unknown error'
      );
    } finally {
      setLoadingSubmissions(false);
    }
  }, [addToast]);

  // --------------------------------------------------------------------------
  // MODULE 5 QUERIES: daily_activity_logs & expertism_telemetry_logs
  // --------------------------------------------------------------------------
  const fetchActivityLogs = useCallback(async () => {
    setLoadingActivity(true);
    try {
      const { data, error } = await supabase
        .from('daily_activity_logs')
        .select('*')
        .eq('user_id', userId)
        .order('log_date', { ascending: false })
        .limit(30);

      if (error) throw error;
      setActivityLogs((data as DailyActivityLog[]) || []);
    } catch (err) {
      addToast(
        'error',
        'Failed to load Daily Activity Logs',
        err instanceof Error ? err.message : 'Unknown error'
      );
    } finally {
      setLoadingActivity(false);
    }
  }, [userId, addToast]);

  const fetchTelemetryLogs = useCallback(async () => {
    setLoadingTelemetry(true);
    try {
      const { data, error } = await supabase
        .from('expertism_telemetry_logs')
        .select('*')
        .order('telemetry_date_utc', { ascending: false })
        .limit(14);

      if (error) throw error;
      setTelemetryLogs((data as ExpertismTelemetryLog[]) || []);
    } catch (err) {
      addToast(
        'error',
        'Failed to load Telemetry Snapshots',
        err instanceof Error ? err.message : 'Unknown error'
      );
    } finally {
      setLoadingTelemetry(false);
    }
  }, [addToast]);

  // Initial load + filter reactive reloads
  useEffect(() => {
    fetchBenchmarks(benchmarkFilter);
  }, [benchmarkFilter, fetchBenchmarks]);

  useEffect(() => {
    fetchCandidates(talentFilter);
  }, [talentFilter, fetchCandidates]);

  useEffect(() => {
    fetchJobs();
    fetchBdLeads();
    fetchSubmissions();
    fetchActivityLogs();
    fetchTelemetryLogs();
  }, [fetchJobs, fetchBdLeads, fetchSubmissions, fetchActivityLogs, fetchTelemetryLogs]);

  // --------------------------------------------------------------------------
  // SUPABASE REALTIME SUBSCRIPTIONS
  // --------------------------------------------------------------------------
  useEffect(() => {
    const channel = supabase
      .channel('expertism-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'job_submissions' },
        () => {
          fetchSubmissions();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expertism_telemetry_logs' },
        () => {
          fetchTelemetryLogs();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'uk_bd_leads' },
        () => {
          fetchBdLeads();
          fetchCandidates();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'jobs' },
        () => {
          fetchJobs();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'uk_talent_golden_records' },
        () => {
          fetchCandidates();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'uk_market_benchmarks' },
        () => {
          fetchBenchmarks();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'daily_activity_logs' },
        () => {
          fetchActivityLogs();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setRealtimeStatus('SUBSCRIBED');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setRealtimeStatus('ERROR');
        else setRealtimeStatus('CONNECTING');
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [
    fetchSubmissions,
    fetchTelemetryLogs,
    fetchBdLeads,
    fetchCandidates,
    fetchJobs,
    fetchBenchmarks,
    fetchActivityLogs,
  ]);

  // --------------------------------------------------------------------------
  // MUTATIONS
  // --------------------------------------------------------------------------

  // Module 1: Create/Edit job + Trigger Prompt 1 Calibration endpoint / Edge Function
  const saveJobWithCalibration = useCallback(
    async (input: SaveJobInput): Promise<Job | null> => {
      try {
        const matchedBenchmark =
          benchmarks.find((b) => b.id === input.benchmark_id) ||
          benchmarks.find(
            (b) =>
              b.uk_cluster === input.uk_city_or_region &&
              b.engagement_type === input.engagement_type
          ) ||
          null;

        const endpoint =
          (import.meta.env.VITE_CALIBRATE_EDGE_FUNCTION_URL as string | undefined)?.trim() ||
          '/api/calibrate-job';

        let calibration = {
          feasibility_score_0_to_100: null as number | null,
          friction_alerts: [] as string[],
        };

        const calRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            job: input,
            benchmark: matchedBenchmark,
          }),
        });

        if (calRes.ok) {
          const calJson = await calRes.json();
          calibration = {
            feasibility_score_0_to_100:
              typeof calJson.feasibility_score_0_to_100 === 'number'
                ? calJson.feasibility_score_0_to_100
                : null,
            friction_alerts: Array.isArray(calJson.friction_alerts)
              ? calJson.friction_alerts
              : [],
          };
        } else {
          addToast('warning', 'Calibration endpoint returned non-200', 'Saving brief without calibration score.');
        }

        const payload = {
          client_id: input.client_id || null,
          benchmark_id: input.benchmark_id || matchedBenchmark?.id || null,
          role_title: input.role_title,
          seniority_level: input.seniority_level,
          tech_stack: input.tech_stack,
          uk_city_or_region: input.uk_city_or_region,
          work_model: input.work_model,
          onsite_days_per_week: input.onsite_days_per_week,
          client_budget_gbp: input.client_budget_gbp,
          engagement_type: input.engagement_type,
          fee_percentage: input.fee_percentage,
          status: input.status,
          feasibility_score_0_to_100: calibration.feasibility_score_0_to_100,
          friction_alerts: calibration.friction_alerts,
        };

        const { data, error } = input.id
          ? await supabase.from('jobs').update(payload).eq('id', input.id).select().single()
          : await supabase.from('jobs').insert(payload).select().single();

        if (error) throw error;

        await fetchJobs();
        addToast(
          calibration.friction_alerts.length > 0 ? 'warning' : 'success',
          input.id ? 'Job Brief Updated & Calibrated' : 'Job Brief Created & Calibrated',
          calibration.friction_alerts.length > 0
            ? `Feasibility ${calibration.feasibility_score_0_to_100}% — Alerts: ${calibration.friction_alerts.join(', ')}`
            : `Feasibility score: ${calibration.feasibility_score_0_to_100 ?? 'N/A'}%`
        );
        return data as Job;
      } catch (err) {
        addToast(
          'error',
          'Failed to save Job Brief',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return null;
      }
    },
    [benchmarks, session.access_token, fetchJobs, addToast]
  );

  // Module 1: Run Prompt 1 Market Intel Sync
  const runMarketIntelSync = useCallback(
    async (params: {
      uk_cluster: string;
      role_family: string;
      seniority: string;
      engagement_type: EngagementType;
      market_evidence?: string;
    }) => {
      try {
        const res = await fetch('/api/market-intel/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || 'Market Intel sync failed.');
        }

        const { error } = await supabase
          .from('uk_market_benchmarks')
          .upsert(body, { onConflict: 'benchmark_id' });

        if (error) throw error;
        await fetchBenchmarks();
        addToast('success', 'UK Market Benchmark Synced', `${params.role_family} (${params.uk_cluster})`);
        return true;
      } catch (err) {
        addToast(
          'error',
          'Market Intel Sync Failed',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [fetchBenchmarks, addToast]
  );

  // Module 2: Create candidate in uk_talent_golden_records
  const createCandidateRecord = useCallback(
    async (input: CreateCandidateInput) => {
      try {
        const normalizedKey = `${input.full_name.trim().toLowerCase()}|${input.linkedin_slug_or_email.trim().toLowerCase()}`;
        const candidateGoldenId = await computeSha256Hex(normalizedKey);

        const { error } = await supabase.from('uk_talent_golden_records').insert({
          candidate_golden_id: candidateGoldenId,
          full_name: input.full_name.trim(),
          city: input.city?.trim() || null,
          region_cluster: input.region_cluster,
          commutable_hubs: input.commutable_hubs,
          uk_rtw_confidence: input.uk_rtw_confidence,
          current_title: input.current_title.trim(),
          current_employer: input.current_employer.trim(),
          current_employer_domain: input.current_employer_domain.trim().toLowerCase(),
          tenure_months: input.tenure_months ?? null,
          estimated_seniority: input.estimated_seniority,
          primary_languages: input.primary_languages,
          frameworks_and_cloud: input.frameworks_and_cloud,
          github_last_active_days_ago: input.github_last_active_days_ago ?? null,
          notable_engineering_evidence: input.notable_engineering_evidence?.trim() || null,
          flight_risk_score: input.flight_risk_score,
          triggered_signals: input.triggered_signals,
          outreach_tier: input.outreach_tier,
          personalized_hook: input.personalized_hook?.trim() || null,
          do_not_contact: false,
          gdpr_lawful_basis: 'UK GDPR Art 6(1)(f) Legitimate Interest',
          gdpr_source_urls: input.gdpr_source_urls,
        });

        if (error) throw error;
        await fetchCandidates();
        addToast('success', 'UK Candidate Added to Talent Graph', `SHA-256 ID: ${candidateGoldenId.slice(0, 12)}...`);
        return true;
      } catch (err) {
        addToast(
          'error',
          'Failed to add candidate',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [fetchCandidates, addToast]
  );

  // Module 2: One-click UK GDPR Opt-Out / Suppress
  const suppressCandidateGdpr = useCallback(
    async (candidate: UkTalentGoldenRecord, reason = 'UK_GDPR_ART_21_OPT_OUT') => {
      try {
        const { error: suppErr } = await supabase
          .from('gdpr_suppression_list')
          .upsert(
            {
              email_or_profile_sha256: candidate.candidate_golden_id,
              suppression_reason: reason,
            },
            { onConflict: 'email_or_profile_sha256' }
          );
        if (suppErr) throw suppErr;

        const { error: updateErr } = await supabase
          .from('uk_talent_golden_records')
          .update({
            do_not_contact: true,
            block_reason: reason,
          })
          .eq('candidate_golden_id', candidate.candidate_golden_id);
        if (updateErr) throw updateErr;

        await fetchCandidates();
        addToast(
          'warning',
          'UK GDPR Suppression Recorded',
          `${candidate.full_name} permanently locked in gdpr_suppression_list.`
        );
        return true;
      } catch (err) {
        addToast(
          'error',
          'GDPR Suppression Failed',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [fetchCandidates, addToast]
  );

  // Module 3: Toggle Active Client & Non-Poach (fires Postgres trigger sync_client_non_poach)
  const toggleClientNonPoach = useCallback(
    async (lead: UkBdLead, enable: boolean) => {
      try {
        const { error } = await supabase
          .from('uk_bd_leads')
          .update({
            is_active_client: enable,
            non_poach_active: enable,
          })
          .eq('id', lead.id);

        if (error) throw error;
        await Promise.all([fetchBdLeads(), fetchCandidates()]);
        addToast(
          enable ? 'warning' : 'info',
          enable ? 'Converted to Active Client + Non-Poach Enabled' : 'Non-Poach Protection Disabled',
          enable
            ? `Postgres trigger sync_client_non_poach() locked current employees of ${lead.domain} in the Talent Graph.`
            : `${lead.company_name} non-poach flag cleared.`
        );
        return true;
      } catch (err) {
        addToast(
          'error',
          'Failed to update Non-Poach status',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [fetchBdLeads, fetchCandidates, addToast]
  );

  // Module 3: Create UK BD Lead
  const createBdLead = useCallback(
    async (input: CreateBdLeadInput) => {
      try {
        const cleanDomain = input.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
        const companyId = `uk-${cleanDomain.replace(/[^a-z0-9]+/g, '-')}`;

        const { error } = await supabase.from('uk_bd_leads').insert({
          company_id: companyId,
          companies_house_number: input.companies_house_number?.trim() || null,
          company_name: input.company_name.trim(),
          domain: cleanDomain,
          uk_hq_city: input.uk_hq_city?.trim() || null,
          company_stage: input.company_stage?.trim() || null,
          latest_funding_gbp: input.latest_funding_gbp ?? null,
          headcount_estimate: input.headcount_estimate ?? null,
          financial_health_flag: input.financial_health_flag?.trim() || null,
          total_open_tech_roles: input.total_open_tech_roles,
          roles_open_over_30_days: input.roles_open_over_30_days,
          internal_ta_bottleneck_detected: input.internal_ta_bottleneck_detected,
          lead_score_0_to_100: input.lead_score_0_to_100,
          priority_tier: input.priority_tier,
          target_decision_makers: input.target_decision_makers,
          recommended_pitch_angle: input.recommended_pitch_angle?.trim() || null,
          ready_to_send_hook: input.ready_to_send_hook?.trim() || null,
          is_active_client: false,
          non_poach_active: false,
        });

        if (error) throw error;
        await fetchBdLeads();
        addToast('success', 'UK BD Lead Added', `${input.company_name} (${input.priority_tier})`);
        return true;
      } catch (err) {
        addToast(
          'error',
          'Failed to create BD Lead',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [fetchBdLeads, addToast]
  );

  // Module 4: Create submission (with do_not_contact guard)
  const createSubmission = useCallback(
    async (jobId: string, candidate: UkTalentGoldenRecord) => {
      if (candidate.do_not_contact) {
        addToast(
          'error',
          'Outreach Blocked',
          `${candidate.full_name} is locked (${candidate.block_reason || 'DO_NOT_CONTACT'}).`
        );
        return false;
      }
      try {
        const { error } = await supabase.from('job_submissions').insert({
          job_id: jobId,
          candidate_golden_id: candidate.candidate_golden_id,
          stage: 'MAPPED',
        });

        if (error) throw error;
        await fetchSubmissions();
        addToast('success', 'Candidate Mapped to Job', `${candidate.full_name} added to pipeline.`);
        return true;
      } catch (err) {
        addToast(
          'error',
          'Failed to map candidate to job',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [fetchSubmissions, addToast]
  );

  // Module 4: Move submission stage & stamp SLA timestamps
  const moveSubmissionStage = useCallback(
    async (
      submission: JobSubmissionWithDetails,
      nextStage: SubmissionStage,
      declineOrRejectReason?: string
    ) => {
      try {
        const nowIso = new Date().toISOString();
        const updates: Record<string, unknown> = {
          stage: nextStage,
        };

        if (nextStage === 'CV_SUBMITTED') {
          updates.t1_cv_submitted_at = submission.t1_cv_submitted_at ?? nowIso;
        } else if (nextStage === 'INTERVIEW_1' || nextStage === 'INTERVIEW_FINAL') {
          updates.t2_client_feedback_at = submission.t2_client_feedback_at ?? nowIso;
        } else if (nextStage === 'OFFER_EXTENDED') {
          updates.t2_client_feedback_at = submission.t2_client_feedback_at ?? nowIso;
          updates.t3_offer_extended_at = submission.t3_offer_extended_at ?? nowIso;
        } else if (nextStage === 'PLACED') {
          updates.t2_client_feedback_at = submission.t2_client_feedback_at ?? nowIso;
          updates.t3_offer_extended_at = submission.t3_offer_extended_at ?? nowIso;
          updates.t4_offer_signed_at = submission.t4_offer_signed_at ?? nowIso;
        } else if (nextStage === 'REJECTED' || nextStage === 'WITHDRAWN') {
          updates.t2_client_feedback_at = submission.t2_client_feedback_at ?? nowIso;
          if (declineOrRejectReason) {
            updates.decline_or_reject_reason = declineOrRejectReason;
          }
        }

        const { error } = await supabase
          .from('job_submissions')
          .update(updates)
          .eq('id', submission.id);

        if (error) throw error;

        // If CV_SUBMITTED reached >= 3 CVs on this job and first_3_cvs_submitted_at_utc is null, stamp it
        if (nextStage === 'CV_SUBMITTED') {
          const cvStages = new Set(['CV_SUBMITTED', 'INTERVIEW_1', 'INTERVIEW_FINAL', 'OFFER_EXTENDED', 'PLACED']);
          const submittedForJob = submissions.filter(
            (s) => s.job_id === submission.job_id && (s.id === submission.id || cvStages.has(s.stage))
          );
          const parentJob = jobs.find((j) => j.id === submission.job_id);
          if (submittedForJob.length >= 3 && parentJob && !parentJob.first_3_cvs_submitted_at_utc) {
            await supabase
              .from('jobs')
              .update({ first_3_cvs_submitted_at_utc: nowIso })
              .eq('id', submission.job_id);
          }
        }

        await fetchSubmissions();
        addToast('success', 'Pipeline Stage Updated', `Moved to ${nextStage} with SLA timestamp.`);
        return true;
      } catch (err) {
        addToast(
          'error',
          'Failed to update pipeline stage',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [submissions, jobs, fetchSubmissions, addToast]
  );

  // Module 5: Compute & save Prompt 4 telemetry snapshot
  const computeAndSaveTelemetry = useCallback(
    async (
      overrideLogs?: DailyActivityLog[],
      overrideSubs?: JobSubmissionWithDetails[],
      overrideJobs?: JobWithRelations[]
    ) => {
      try {
        const res = await fetch('/api/telemetry/compute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            activityLogs: overrideLogs ?? activityLogs,
            submissions: overrideSubs ?? submissions,
            jobs: overrideJobs ?? jobs,
          }),
        });

        const snapshot = await res.json();
        if (!res.ok) throw new Error(snapshot.error || 'Telemetry calculation failed.');

        const { error } = await supabase
          .from('expertism_telemetry_logs')
          .upsert(snapshot, { onConflict: 'telemetry_date_utc' });

        if (error) throw error;
        await fetchTelemetryLogs();
        return true;
      } catch (err) {
        addToast(
          'error',
          'Failed to sync Telemetry Snapshot',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [activityLogs, submissions, jobs, fetchTelemetryLogs, addToast]
  );

  // Module 5: Quick-increment +1 activity counter UPSERT
  const incrementActivityCounter = useCallback(
    async (field: ActivityCounterField) => {
      try {
        const todayStr = new Date().toISOString().slice(0, 10);
        const existing = activityLogs.find((l) => l.log_date === todayStr);

        const nextRow = {
          user_id: userId,
          log_date: todayStr,
          new_candidates_mapped: existing?.new_candidates_mapped ?? 0,
          outreach_sent: existing?.outreach_sent ?? 0,
          responses_received: existing?.responses_received ?? 0,
          screens_completed: existing?.screens_completed ?? 0,
          bd_calls_made: existing?.bd_calls_made ?? 0,
          terms_agreed: existing?.terms_agreed ?? 0,
        };
        nextRow[field] = (nextRow[field] || 0) + 1;

        const { data, error } = await supabase
          .from('daily_activity_logs')
          .upsert(nextRow, { onConflict: 'user_id,log_date' })
          .select()
          .single();

        if (error) throw error;

        const updatedLog = data as DailyActivityLog;
        const mergedLogs = [
          updatedLog,
          ...activityLogs.filter((l) => l.log_date !== todayStr),
        ];
        setActivityLogs(mergedLogs);
        await computeAndSaveTelemetry(mergedLogs, submissions, jobs);
        addToast('success', '+1 Logged', `Updated ${field.replace(/_/g, ' ')} for ${todayStr}.`);
        return true;
      } catch (err) {
        addToast(
          'error',
          'Failed to log daily KPI',
          err instanceof Error ? err.message : 'Unknown error'
        );
        return false;
      }
    },
    [userId, activityLogs, submissions, jobs, computeAndSaveTelemetry, addToast]
  );

  // --------------------------------------------------------------------------
  // DERIVED SELECTORS: Multi-Client Overlaps & 48h SLA Breaches
  // --------------------------------------------------------------------------
  const activeOverlapMap = useMemo(() => {
    const byCandidate = new Map<string, JobSubmissionWithDetails[]>();
    for (const sub of submissions) {
      if (['REJECTED', 'WITHDRAWN', 'PLACED'].includes(sub.stage)) continue;
      const list = byCandidate.get(sub.candidate_golden_id) || [];
      list.push(sub);
      byCandidate.set(sub.candidate_golden_id, list);
    }

    const overlaps = new Map<string, JobSubmissionWithDetails[]>();
    for (const [candId, list] of byCandidate.entries()) {
      if (list.length > 1) {
        overlaps.set(candId, list);
      }
    }
    return overlaps;
  }, [submissions]);

  const slaBreachedMap = useMemo(() => {
    const breached = new Map<string, number>();
    const nowMs = Date.now();
    for (const sub of submissions) {
      if (sub.stage === 'CV_SUBMITTED' && sub.t1_cv_submitted_at && !sub.t2_client_feedback_at) {
        const elapsedHours = (nowMs - Date.parse(sub.t1_cv_submitted_at)) / 3600000;
        if (elapsedHours > 48) {
          breached.set(sub.id, Math.round(elapsedHours));
        }
      }
    }
    return breached;
  }, [submissions]);

  const todayActivityLog = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    return activityLogs.find((l) => l.log_date === todayStr) || null;
  }, [activityLogs]);

  const latestTelemetry = telemetryLogs[0] || null;

  return {
    // Notifications
    toasts,
    addToast,
    dismissToast,

    // Realtime
    realtimeStatus,

    // Filters
    benchmarkFilter,
    setBenchmarkFilter,
    talentFilter,
    setTalentFilter,

    // Collections
    benchmarks,
    jobs,
    candidates,
    bdLeads,
    submissions,
    activityLogs,
    todayActivityLog,
    telemetryLogs,
    latestTelemetry,

    // Derived alerts
    activeOverlapMap,
    slaBreachedMap,

    // Loading flags
    loadingBenchmarks,
    loadingJobs,
    loadingCandidates,
    loadingBdLeads,
    loadingSubmissions,
    loadingActivity,
    loadingTelemetry,

    // Refreshers
    fetchBenchmarks,
    fetchJobs,
    fetchCandidates,
    fetchBdLeads,
    fetchSubmissions,
    fetchActivityLogs,
    fetchTelemetryLogs,

    // Mutations
    saveJobWithCalibration,
    runMarketIntelSync,
    createCandidateRecord,
    suppressCandidateGdpr,
    toggleClientNonPoach,
    createBdLead,
    createSubmission,
    moveSubmissionStage,
    incrementActivityCounter,
    computeAndSaveTelemetry,
  };
}
