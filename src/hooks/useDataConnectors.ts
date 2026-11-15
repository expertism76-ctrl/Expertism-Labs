import { useState, useEffect, useCallback, useMemo } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { RawIngestionQueueItem, ToastItem } from '../types/database';

export type ConnectorId =
  | 'companies_house'
  | 'github_graphql'
  | 'adzuna_uk'
  | 'serper_ats_xray';

export interface ConnectorHealthItem {
  id: ConnectorId;
  name: string;
  source_engine: RawIngestionQueueItem['source_engine'];
  configured: boolean;
  status: 'Connected' | 'Rate-Limit OK' | 'Missing Key' | 'Token Active' | 'Active' | 'Optional' | 'Error';
  rate_limit_remaining: number | null;
  rate_limit_limit: number | null;
  rate_limit_reset_at: string | null;
  required_env_vars: string[];
  detail: string;
}

export interface ConnectorHealthResponse {
  checked_at_utc: string;
  edge_functions_base_url: string | null;
  connectors: ConnectorHealthItem[];
}

export type SyncJobKey =
  | 'market-intel'
  | 'talent-map'
  | 'bd-leads'
  | 'ats-xray';

export interface EdgeSyncSettings {
  edgeFunctionsBaseUrl: string;
  preferSupabaseEdgeInvoke: boolean;
  targetClusters: string;
  sicCodes: string;
  staleThresholdDays: number;
}

const DEFAULT_EDGE_URL =
  (import.meta.env.VITE_SUPABASE_EDGE_FUNCTIONS_URL as string | undefined)?.trim() || '';

async function computeSha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function useDataConnectors(
  session: Session,
  addToast: (type: ToastItem['type'], title: string, message?: string) => void
) {
  const [queueItems, setQueueItems] = useState<RawIngestionQueueItem[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [suppressedCount, setSuppressedCount] = useState<number>(0);

  const [health, setHealth] = useState<ConnectorHealthResponse | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [activeSyncs, setActiveSyncs] = useState<Record<SyncJobKey, boolean>>({
    'market-intel': false,
    'talent-map': false,
    'bd-leads': false,
    'ats-xray': false,
  });
  const [retryingIds, setRetryingIds] = useState<Record<string, boolean>>({});

  const [edgeSettings, setEdgeSettings] = useState<EdgeSyncSettings>({
    edgeFunctionsBaseUrl: DEFAULT_EDGE_URL,
    preferSupabaseEdgeInvoke: isSupabaseConfigured,
    targetClusters: 'London, Manchester',
    sicCodes: '62012, 62020',
    staleThresholdDays: 30,
  });

  // --------------------------------------------------------------------------
  // FETCH: raw_ingestion_queue & gdpr_suppression_list count
  // --------------------------------------------------------------------------
  const fetchQueue = useCallback(async () => {
    setLoadingQueue(true);
    setQueueError(null);
    try {
      const { data, error } = await supabase
        .from('raw_ingestion_queue')
        .select('*')
        .order('created_at_utc', { ascending: false })
        .limit(500);

      if (error) throw error;
      setQueueItems((data as RawIngestionQueueItem[]) || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to query raw_ingestion_queue.';
      setQueueError(msg);
      addToast('error', 'Queue Monitor Error', msg);
    } finally {
      setLoadingQueue(false);
    }
  }, [addToast]);

  const fetchSuppressionCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('gdpr_suppression_list')
        .select('email_or_profile_sha256', { count: 'exact', head: true });
      if (!error && typeof count === 'number') {
        setSuppressedCount(count);
      }
    } catch {
      // Non-blocking compliance metric lookup
    }
  }, []);

  // --------------------------------------------------------------------------
  // FETCH: Connector Health (Edge Function 'check-connector-health' -> /api/connectors/health fallback)
  // --------------------------------------------------------------------------
  const checkConnectorHealth = useCallback(
    async (notify = false) => {
      setLoadingHealth(true);
      setHealthError(null);
      try {
        if (edgeSettings.preferSupabaseEdgeInvoke) {
          const { data: efData, error: efErr } = await supabase.functions.invoke(
            'check-connector-health'
          );
          if (!efErr && efData?.health) {
            const h = efData.health;
            const mapped: ConnectorHealthResponse = {
              checked_at_utc: new Date().toISOString(),
              edge_functions_base_url: edgeSettings.edgeFunctionsBaseUrl || null,
              connectors: [
                {
                  id: 'companies_house',
                  name: 'UK Companies House API',
                  source_engine: 'BD_LEADS',
                  configured: Boolean(h.companiesHouse?.configured),
                  status:
                    h.companiesHouse?.status === 'CONNECTED'
                      ? 'Connected'
                      : h.companiesHouse?.status === 'RATE_LIMITED'
                      ? 'Error'
                      : 'Missing Key',
                  rate_limit_remaining: null,
                  rate_limit_limit: null,
                  rate_limit_reset_at: null,
                  required_env_vars: ['COMPANIES_HOUSE_API_KEY'],
                  detail: h.companiesHouse?.configured
                    ? 'Verified via Supabase Edge Function check-connector-health.'
                    : 'Set COMPANIES_HOUSE_API_KEY in Supabase Secrets or server environment.',
                },
                {
                  id: 'github_graphql',
                  name: 'GitHub GraphQL API',
                  source_engine: 'TALENT_MAP',
                  configured: Boolean(h.github?.configured),
                  status: h.github?.configured ? 'Token Active' : 'Missing Key',
                  rate_limit_remaining: h.github?.rateLimitRemaining ?? null,
                  rate_limit_limit: null,
                  rate_limit_reset_at: null,
                  required_env_vars: ['GITHUB_PAT'],
                  detail: h.github?.configured
                    ? 'Verified via Supabase Edge Function check-connector-health.'
                    : 'Set GITHUB_PAT in Supabase Secrets or server environment.',
                },
                {
                  id: 'adzuna_uk',
                  name: 'Adzuna UK API',
                  source_engine: 'MARKET_INTEL',
                  configured: Boolean(h.adzuna?.configured),
                  status: h.adzuna?.configured ? 'Active' : 'Optional',
                  rate_limit_remaining: null,
                  rate_limit_limit: null,
                  rate_limit_reset_at: null,
                  required_env_vars: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'],
                  detail: h.adzuna?.configured
                    ? 'Verified via Supabase Edge Function check-connector-health.'
                    : 'Optional UK vacancy & salary feed.',
                },
                {
                  id: 'serper_ats_xray',
                  name: 'Serper.dev / ATS X-Ray Scraper',
                  source_engine: 'BD_LEADS',
                  configured: Boolean(h.serper?.configured),
                  status: h.serper?.configured ? 'Active' : 'Optional',
                  rate_limit_remaining: null,
                  rate_limit_limit: null,
                  rate_limit_reset_at: null,
                  required_env_vars: ['SERPER_API_KEY'],
                  detail: h.serper?.configured
                    ? 'Verified via Supabase Edge Function check-connector-health.'
                    : 'Optional stale ATS (>30d) scraper.',
                },
              ],
            };
            setHealth(mapped);
            if (notify) {
              addToast('success', 'Connector Health Verified', 'Checked via Supabase Edge Function.');
            }
            return;
          }
        }

        const res = await fetch('/api/connectors/health', {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || 'Connector health check failed.');
        }
        setHealth(body as ConnectorHealthResponse);
        if (notify) {
          addToast(
            'success',
            'Connector Health Verified',
            `Checked ${body.connectors?.length ?? 4} UK data sources.`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach connector health endpoint.';
        setHealthError(msg);
        if (notify) {
          addToast('error', 'Health Check Failed', msg);
        }
      } finally {
        setLoadingHealth(false);
      }
    },
    [
      edgeSettings.preferSupabaseEdgeInvoke,
      edgeSettings.edgeFunctionsBaseUrl,
      session.access_token,
      addToast,
    ]
  );

  useEffect(() => {
    fetchQueue();
    fetchSuppressionCount();
    checkConnectorHealth(false);
  }, [fetchQueue, fetchSuppressionCount, checkConnectorHealth]);

  // --------------------------------------------------------------------------
  // REALTIME: supabase.channel('queue-monitor')
  // --------------------------------------------------------------------------
  useEffect(() => {
    const channel = supabase
      .channel('queue-monitor')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'raw_ingestion_queue' },
        () => {
          fetchQueue();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'gdpr_suppression_list' },
        () => {
          fetchSuppressionCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchQueue, fetchSuppressionCount]);

  // --------------------------------------------------------------------------
  // DERIVED QUEUE METRICS & GROUPINGS
  // --------------------------------------------------------------------------
  const metrics = useMemo(() => {
    const nowMs = Date.now();
    const dayAgoMs = nowMs - 24 * 60 * 60 * 1000;

    let totalQueued = 0;
    let processedLast24h = 0;
    let failedCount = 0;

    const byEngine: Record<
      RawIngestionQueueItem['source_engine'],
      Record<RawIngestionQueueItem['status'], number>
    > = {
      MARKET_INTEL: { PENDING: 0, PROCESSING: 0, COMPLETED: 0, FAILED: 0 },
      TALENT_MAP: { PENDING: 0, PROCESSING: 0, COMPLETED: 0, FAILED: 0 },
      BD_LEADS: { PENDING: 0, PROCESSING: 0, COMPLETED: 0, FAILED: 0 },
    };

    for (const item of queueItems) {
      if (byEngine[item.source_engine]) {
        byEngine[item.source_engine][item.status] += 1;
      }
      if (item.status === 'PENDING' || item.status === 'PROCESSING') {
        totalQueued += 1;
      } else if (item.status === 'COMPLETED') {
        const ts = Date.parse(item.created_at_utc);
        if (!Number.isNaN(ts) && ts >= dayAgoMs) {
          processedLast24h += 1;
        }
      } else if (item.status === 'FAILED') {
        failedCount += 1;
      }
    }

    return { totalQueued, processedLast24h, failedCount, byEngine };
  }, [queueItems]);

  // Helper to stage and resolve a queue item around an Edge Function / API trigger
  const runWorkerSync = useCallback(
    async (
      key: SyncJobKey,
      sourceEngine: RawIngestionQueueItem['source_engine'],
      edgeSlug: string,
      apiPath: string,
      requestBody: Record<string, unknown>,
      onSuccessPersist?: (result: Record<string, unknown>) => Promise<string | void>
    ) => {
      setActiveSyncs((prev) => ({ ...prev, [key]: true }));
      let queueRowId: string | null = null;

      try {
        const { data: staged, error: insertErr } = await supabase
          .from('raw_ingestion_queue')
          .insert({
            source_engine: sourceEngine,
            raw_payload: {
              trigger: 'MANUAL_CONTROL_CENTER',
              requested_at_utc: new Date().toISOString(),
              params: requestBody,
            },
            status: 'PROCESSING',
          })
          .select('id')
          .single();

        if (!insertErr && staged?.id) {
          queueRowId = staged.id;
        }

        if (edgeSettings.preferSupabaseEdgeInvoke) {
          const { data: efData, error: efErr } = await supabase.functions.invoke(
            'ingest-uk-market-data',
            {
              body: {
                mode: sourceEngine,
                uk_cluster: edgeSettings.targetClusters.split(',')[0]?.trim() || 'Greater London',
                source_hint: edgeSlug,
                ...requestBody,
              },
            }
          );
          if (!efErr && efData) {
            if (queueRowId) {
              await supabase
                .from('raw_ingestion_queue')
                .update({
                  status: 'COMPLETED',
                  raw_payload: efData as Record<string, unknown>,
                  error_message: null,
                })
                .eq('id', queueRowId);
            }
            await fetchQueue();
            await checkConnectorHealth(false);
            addToast(
              'success',
              'Edge Function Sync Completed',
              `${sourceEngine} completed (${(efData as { queued_count?: number }).queued_count ?? 'new'} records queued).`
            );
            return true;
          }
        }

        const baseEdge = edgeSettings.edgeFunctionsBaseUrl.trim().replace(/\/$/, '');
        const endpoint = baseEdge ? `${baseEdge}/${edgeSlug}` : apiPath;

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify(requestBody),
        });

        const payload = (await res.json()) as Record<string, unknown>;
        if (!res.ok) {
          throw new Error(
            typeof payload.error === 'string'
              ? payload.error
              : `Worker returned HTTP ${res.status}.`
          );
        }

        const extraSummary = onSuccessPersist ? await onSuccessPersist(payload) : undefined;

        if (queueRowId) {
          await supabase
            .from('raw_ingestion_queue')
            .update({
              status: 'COMPLETED',
              raw_payload: (payload.raw_payload as Record<string, unknown>) || payload,
              error_message: null,
            })
            .eq('id', queueRowId);
        }

        await fetchQueue();
        await checkConnectorHealth(false);
        addToast(
          'success',
          'Ingestion Sync Completed',
          extraSummary || `${sourceEngine} synchronization completed and recorded.`
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Synchronization failed.';
        if (queueRowId) {
          await supabase
            .from('raw_ingestion_queue')
            .update({
              status: 'FAILED',
              error_message: msg,
            })
            .eq('id', queueRowId);
        }
        await fetchQueue();
        addToast('error', 'Ingestion Sync Failed', msg);
        return false;
      } finally {
        setActiveSyncs((prev) => ({ ...prev, [key]: false }));
      }
    },
    [
      edgeSettings.preferSupabaseEdgeInvoke,
      edgeSettings.targetClusters,
      edgeSettings.edgeFunctionsBaseUrl,
      session.access_token,
      fetchQueue,
      checkConnectorHealth,
      addToast,
    ]
  );

  // --------------------------------------------------------------------------
  // 4 MANUAL SYNC TRIGGERS
  // --------------------------------------------------------------------------
  const triggerMarketIntelSync = useCallback(() => {
    const primaryCluster =
      edgeSettings.targetClusters.split(',')[0]?.trim() || 'Greater London';
    return runWorkerSync(
      'market-intel',
      'MARKET_INTEL',
      'sync-uk-market-intel',
      '/api/connectors/sync/market-intel',
      {
        uk_cluster: primaryCluster === 'London' ? 'Greater London' : primaryCluster,
        role_family: 'Platform & Cloud Engineering',
        seniority: 'Senior',
        engagement_type: 'PERM',
      },
      async (res) => {
        const benchmark = res.benchmark_record as Record<string, unknown> | undefined;
        if (benchmark) {
          const { error } = await supabase
            .from('uk_market_benchmarks')
            .upsert(benchmark, { onConflict: 'benchmark_id' });
          if (error) throw error;
          return `Synced live Adzuna UK market benchmark (${benchmark.active_uk_vacancies_count ?? 0} vacancies).`;
        }
        return 'Adzuna UK & ONS Market Intel synced.';
      }
    );
  }, [edgeSettings.targetClusters, runWorkerSync]);

  const triggerGithubTalentMap = useCallback((ukCluster?: string) => {
    const clusters = ukCluster
      ? [ukCluster]
      : edgeSettings.targetClusters
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    return runWorkerSync(
      'talent-map',
      'TALENT_MAP',
      'run-github-talent-map',
      '/api/connectors/sync/talent-map',
      {
        clusters: clusters.length > 0 ? clusters : ['London', 'Manchester'],
        language: 'TypeScript',
      },
      async (res) => {
        const users = Array.isArray(res.users)
          ? (res.users as Array<{
              login: string;
              name?: string | null;
              location?: string | null;
              company?: string | null;
              bio?: string | null;
              url?: string;
            }>)
          : [];

        if (users.length === 0) {
          return 'GitHub GraphQL query succeeded with 0 matching users.';
        }

        // Load permanent GDPR suppression hashes first so opt-outs are never re-ingested
        const { data: suppressedRows } = await supabase
          .from('gdpr_suppression_list')
          .select('email_or_profile_sha256');
        const suppressedSet = new Set(
          (suppressedRows || []).map((r: { email_or_profile_sha256: string }) => r.email_or_profile_sha256)
        );

        let inserted = 0;
        let filteredOut = 0;

        for (const u of users) {
          const displayName = (u.name || u.login).trim();
          const hashKey = `${displayName.toLowerCase()}|github:${u.login.toLowerCase()}`;
          const goldenId = await computeSha256Hex(hashKey);

          if (suppressedSet.has(goldenId)) {
            filteredOut += 1;
            continue;
          }

          const cluster =
            (u.location || '').toLowerCase().includes('manchester')
              ? 'Manchester / North West'
              : 'Greater London';

          const { error } = await supabase.from('uk_talent_golden_records').upsert(
            {
              candidate_golden_id: goldenId,
              full_name: displayName,
              city: u.location || 'London',
              region_cluster: cluster,
              commutable_hubs: [u.location || 'London'],
              uk_rtw_confidence: 'MEDIUM',
              current_title: 'Software Engineer',
              current_employer: (u.company || 'Independent / GitHub').replace(/^@/, ''),
              current_employer_domain: null,
              primary_languages: ['TypeScript'],
              frameworks_and_cloud: [],
              notable_engineering_evidence: u.bio || null,
              flight_risk_score: 50,
              triggered_signals: ['GITHUB_GRAPHQL_SYNC'],
              outreach_tier: 'TIER_B_SEMI_AUTO',
              do_not_contact: false,
              gdpr_lawful_basis: 'UK GDPR Art 6(1)(f) Legitimate Interest',
              gdpr_source_urls: u.url ? [u.url] : ['https://github.com'],
            },
            { onConflict: 'candidate_golden_id', ignoreDuplicates: true }
          );

          if (!error) inserted += 1;
        }

        return `Mapped ${inserted} UK profiles (${filteredOut} blocked by gdpr_suppression_list).`;
      }
    );
  }, [edgeSettings.targetClusters, runWorkerSync]);

  const triggerCompaniesHouseScan = useCallback(() => {
    const sics = edgeSettings.sicCodes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return runWorkerSync(
      'bd-leads',
      'BD_LEADS',
      'scan-companies-house-bd',
      '/api/connectors/sync/bd-leads',
      {
        sic_codes: sics.length > 0 ? sics : ['62012', '62020'],
        size: 10,
      },
      async (res) => {
        const companies = Array.isArray(res.companies)
          ? (res.companies as Array<{
              company_number: string;
              company_name: string;
              registered_office_address?: { locality?: string };
              sic_codes?: string[];
            }>)
          : [];

        let upserted = 0;
        for (const c of companies) {
          const slug = c.company_number || c.company_name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const { error } = await supabase.from('uk_bd_leads').upsert(
            {
              company_id: `ch-${slug}`,
              companies_house_number: c.company_number || null,
              company_name: c.company_name,
              domain: `${slug.toLowerCase()}.companieshouse.uk`,
              uk_hq_city: c.registered_office_address?.locality || 'London',
              company_stage: 'Newly Incorporated',
              financial_health_flag: `SIC ${(c.sic_codes || sics).join(', ')}`,
              total_open_tech_roles: 0,
              roles_open_over_30_days: [],
              internal_ta_bottleneck_detected: false,
              lead_score_0_to_100: 65,
              priority_tier: 'P2_THIS_WEEK',
              target_decision_makers: [],
              recommended_pitch_angle: 'New UK SIC 62012/62020 incorporation founding engineering buildout.',
            },
            { onConflict: 'company_id', ignoreDuplicates: true }
          );
          if (!error) upserted += 1;
        }

        return `Scanned ${companies.length} Companies House records (${upserted} staged in uk_bd_leads).`;
      }
    );
  }, [edgeSettings.sicCodes, runWorkerSync]);

  const triggerAtsXrayScraper = useCallback(() => {
    const clusterQuery = edgeSettings.targetClusters
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' OR ');
    return runWorkerSync(
      'ats-xray',
      'BD_LEADS',
      'run-stale-ats-xray',
      '/api/connectors/sync/ats-xray',
      {
        cluster: clusterQuery || 'London OR Manchester',
        stale_days: edgeSettings.staleThresholdDays,
      },
      async (res) => {
        const findings = Array.isArray(res.findings) ? res.findings : [];
        return `ATS X-Ray detected ${findings.length} UK engineering postings (> ${edgeSettings.staleThresholdDays}d threshold).`;
      }
    );
  }, [edgeSettings.targetClusters, edgeSettings.staleThresholdDays, runWorkerSync]);

  // --------------------------------------------------------------------------
  // RETRY FAILED QUEUE ITEM
  // --------------------------------------------------------------------------
  const retryQueueItem = useCallback(
    async (item: RawIngestionQueueItem) => {
      setRetryingIds((prev) => ({ ...prev, [item.id]: true }));
      try {
        await supabase
          .from('raw_ingestion_queue')
          .update({ status: 'PENDING', error_message: null })
          .eq('id', item.id);

        if (edgeSettings.preferSupabaseEdgeInvoke) {
          const { error: efErr } = await supabase.functions.invoke(
            'process-expertism-engine',
            { body: { queue_id: item.id } }
          );
          if (!efErr) {
            await fetchQueue();
            addToast('success', 'Ingestion Re-queued', 'Dispatched to process-expertism-engine Edge Function.');
            return;
          }
        }

        const res = await fetch('/api/connectors/retry', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            source_engine: item.source_engine,
            raw_payload: item.raw_payload,
          }),
        });

        const result = (await res.json()) as {
          status?: 'COMPLETED' | 'FAILED';
          error_message?: string | null;
          normalized_summary?: string;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(result.error || `Retry failed with HTTP ${res.status}.`);
        }

        const nextStatus = result.status === 'FAILED' ? 'FAILED' : 'COMPLETED';
        const { error: updateErr } = await supabase
          .from('raw_ingestion_queue')
          .update({
            status: nextStatus,
            error_message: result.error_message ?? null,
          })
          .eq('id', item.id);

        if (updateErr) throw updateErr;

        await fetchQueue();
        addToast(
          nextStatus === 'COMPLETED' ? 'success' : 'warning',
          nextStatus === 'COMPLETED' ? 'Ingestion Retry Succeeded' : 'Ingestion Retry Failed',
          result.normalized_summary || result.error_message || undefined
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Retry request failed.';
        await supabase
          .from('raw_ingestion_queue')
          .update({ status: 'FAILED', error_message: msg })
          .eq('id', item.id);
        await fetchQueue();
        addToast('error', 'Retry Ingestion Error', msg);
      } finally {
        setRetryingIds((prev) => ({ ...prev, [item.id]: false }));
      }
    },
    [edgeSettings.preferSupabaseEdgeInvoke, session.access_token, fetchQueue, addToast]
  );

  const saveEdgeSettings = useCallback(
    (next: EdgeSyncSettings) => {
      setEdgeSettings(next);
      addToast(
        'success',
        'Connector Routing Saved',
        'Edge Function endpoint & UK sync parameters updated for this session.'
      );
    },
    [addToast]
  );

  return {
    queueItems,
    loadingQueue,
    queueError,
    suppressedCount,
    metrics,
    health,
    loadingHealth,
    healthError,
    activeSyncs,
    retryingIds,
    edgeSettings,
    saveEdgeSettings,
    fetchQueue,
    checkConnectorHealth,
    triggerMarketIntelSync,
    triggerGithubTalentMap,
    triggerCompaniesHouseScan,
    triggerAtsXrayScraper,
    retryQueueItem,
  };
}
