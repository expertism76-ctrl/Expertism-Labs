import React, { useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Database,
  Globe,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import { useDataConnectors, EdgeSyncSettings } from '../hooks/useDataConnectors';
import { RawIngestionQueueItem, ToastItem } from '../types/database';

interface DataConnectorsProps {
  session: Session;
  addToast: (type: ToastItem['type'], title: string, message?: string) => void;
}

const PAGE_SIZE = 8;

const ENGINES: Array<RawIngestionQueueItem['source_engine']> = [
  'MARKET_INTEL',
  'TALENT_MAP',
  'BD_LEADS',
];

const STATUSES: Array<RawIngestionQueueItem['status']> = [
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
];

export const DataConnectors: React.FC<DataConnectorsProps> = ({ session, addToast }) => {
  const {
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
  } = useDataConnectors(session, addToast);

  // Edge & sync parameter form state (non-secret routing & filters)
  const [formState, setFormState] = useState<EdgeSyncSettings>(edgeSettings);
  const [selectedUkCluster, setSelectedUkCluster] = useState('London');

  // Queue table filters & pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [engineFilter, setEngineFilter] = useState<'ALL' | RawIngestionQueueItem['source_engine']>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RawIngestionQueueItem['status']>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [inspectedItem, setInspectedItem] = useState<RawIngestionQueueItem | null>(null);

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return queueItems.filter((item) => {
      if (engineFilter !== 'ALL' && item.source_engine !== engineFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      const payloadStr = JSON.stringify(item.raw_payload).toLowerCase();
      const errStr = (item.error_message || '').toLowerCase();
      return (
        item.id.toLowerCase().includes(q) ||
        item.source_engine.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q) ||
        payloadStr.includes(q) ||
        errStr.includes(q)
      );
    });
  }, [queueItems, engineFilter, statusFilter, searchQuery]);

  const summarizePayload = (item: RawIngestionQueueItem) => {
    const p = item.raw_payload || {};
    if (typeof p.company_name === 'string') {
      return `${p.company_name} (${String(p.companies_house_number || 'UK')})`;
    }
    if (typeof p.login === 'string') {
      return `GitHub: @${p.login} (${String(p.location || 'UK')})`;
    }
    if (typeof p.title === 'string') {
      return `${p.title} — ${String(p.company || p.location || 'UK')}`;
    }
    const raw = JSON.stringify(p);
    return raw.length > 85 ? `${raw.slice(0, 85)}…` : raw;
  };

  const totalPages = Math.max(1, Math.ceil(filteredQueue.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedQueue = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredQueue.slice(start, start + PAGE_SIZE);
  }, [filteredQueue, safePage]);

  const handleSettingsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveEdgeSettings(formState);
  };

  const renderStatusIndicator = (
    status:
      | 'Connected'
      | 'Rate-Limit OK'
      | 'Missing Key'
      | 'Token Active'
      | 'Active'
      | 'Optional'
      | 'Error'
  ) => {
    const isGood =
      status === 'Connected' ||
      status === 'Rate-Limit OK' ||
      status === 'Token Active' ||
      status === 'Active';
    const isError = status === 'Error';

    if (isGood) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </span>
      );
    }
    if (isError) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{status}</span>
      </span>
    );
  };

  const renderQueueStatusCell = (status: RawIngestionQueueItem['status']) => {
    if (status === 'COMPLETED') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>COMPLETED</span>
        </span>
      );
    }
    if (status === 'FAILED') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>FAILED</span>
        </span>
      );
    }
    if (status === 'PROCESSING') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>PROCESSING</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>PENDING</span>
      </span>
    );
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Page Header */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-emerald-400">
            Admin &amp; Settings · UK Ingestion Control Center
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight text-balance">
            Data Connectors &amp; API Control Center
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Verify server-side UK API connector health, trigger background ingestion workers across our 4 UK intelligence pipelines, and monitor live <code className="text-emerald-400 font-mono text-xs">raw_ingestion_queue</code> throughput.
          </p>
        </div>

        <button
          type="button"
          onClick={() => checkConnectorHealth(true)}
          disabled={loadingHealth}
          className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60"
        >
          {loadingHealth ? (
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          ) : (
            <RefreshCw className="w-4 h-4 text-emerald-400" />
          )}
          <span>Verify Connector Health</span>
        </button>
      </section>

      {/* UK Compliance & GDPR Safety Banner */}
      <section
        aria-label="UK GDPR Compliance Notice"
        className="rounded-2xl bg-slate-900 border border-emerald-500/30 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-white">
              UK GDPR &amp; PECR Ingestion Safeguard Active
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
              All ingested developer profiles are deterministically hashed (SHA-256), automatically filtered against{' '}
              <code className="font-mono text-emerald-400">gdpr_suppression_list</code> before entering the Talent Graph, and tagged with{' '}
              <strong className="text-white">UK GDPR Art 6(1)(f) Legitimate Interest</strong> source URL audit trails.
            </p>
          </div>
        </div>
        <div className="text-left sm:text-right shrink-0">
          <span className="text-xs text-slate-400 block">Suppressed Hashes</span>
          <span className="text-xl font-bold font-mono tabular-nums text-emerald-400">
            {suppressedCount.toLocaleString('en-GB')}
          </span>
        </div>
      </section>

      {/* 1. API Connector Health & Status Cards + Server Routing Config */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white">External UK Data Source Health</h2>
            <p className="text-xs text-slate-400">
              Verified via server-side <code className="font-mono text-slate-300">/api/connectors/health</code> without exposing secrets to the browser.
            </p>
          </div>
          {health?.checked_at_utc && (
            <span className="text-xs font-mono tabular-nums text-slate-500">
              Last probe: {new Date(health.checked_at_utc).toLocaleTimeString('en-GB')}
            </span>
          )}
        </div>

        {healthError && (
          <div className="rounded-xl bg-rose-950/30 border border-rose-500/40 p-4 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{healthError}</span>
            <button
              type="button"
              onClick={() => checkConnectorHealth(true)}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 font-semibold whitespace-nowrap shrink-0"
            >
              Retry Probe
            </button>
          </div>
        )}

        {loadingHealth && !health ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-44 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {(health?.connectors || []).map((conn) => (
              <div
                key={conn.id}
                className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-mono">{conn.source_engine}</span>
                    {renderStatusIndicator(conn.status)}
                  </div>

                  <h3 className="text-sm font-bold text-white">{conn.name}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{conn.detail}</p>
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-2 text-xs">
                  {conn.rate_limit_remaining !== null && (
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="text-slate-400">Rate Limit Remaining</span>
                      <span className="text-emerald-400 font-semibold">
                        {conn.rate_limit_remaining.toLocaleString('en-GB')}
                        {conn.rate_limit_limit
                          ? ` / ${conn.rate_limit_limit.toLocaleString('en-GB')}`
                          : ''}
                      </span>
                    </div>
                  )}

                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    Env: {conn.required_env_vars.join(', ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Server-Side Secret & Edge Function Routing Configuration */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">
                Edge Function Routing &amp; Connector Parameters
              </h3>
            </div>
            <span className="text-xs text-slate-400">
              API secrets are managed strictly via server Secrets / Supabase Vault (never stored in browser state)
            </span>
          </div>

          <form onSubmit={handleSettingsSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
            <div className="md:col-span-2">
              <label
                htmlFor="edge-base-url"
                className="block font-medium text-slate-300 mb-1.5"
              >
                Supabase Edge Functions Base URL (Optional Override)
              </label>
              <input
                id="edge-base-url"
                type="url"
                value={formState.edgeFunctionsBaseUrl}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, edgeFunctionsBaseUrl: e.target.value }))
                }
                placeholder="https://<project-ref>.supabase.co/functions/v1 (leave blank for local /api/connectors/*)"
                className="w-full bg-slate-950 text-white placeholder-slate-600 px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="target-clusters"
                className="block font-medium text-slate-300 mb-1.5"
              >
                Target UK Tech Clusters
              </label>
              <input
                id="target-clusters"
                type="text"
                value={formState.targetClusters}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, targetClusters: e.target.value }))
                }
                className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="sic-codes"
                className="block font-medium text-slate-300 mb-1.5"
              >
                Companies House SIC Codes
              </label>
              <input
                id="sic-codes"
                type="text"
                value={formState.sicCodes}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, sicCodes: e.target.value }))
                }
                className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>

            <div className="md:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[11px] text-slate-400">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  Configure{' '}
                  <code className="font-mono text-slate-300">COMPANIES_HOUSE_API_KEY</code>,{' '}
                  <code className="font-mono text-slate-300">GITHUB_PAT</code>,{' '}
                  <code className="font-mono text-slate-300">ADZUNA_APP_ID</code> /{' '}
                  <code className="font-mono text-slate-300">ADZUNA_APP_KEY</code>, and{' '}
                  <code className="font-mono text-slate-300">SERPER_API_KEY</code> in server or Supabase Secrets, then click Verify Connector Health.
                </span>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={formState.preferSupabaseEdgeInvoke}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, preferSupabaseEdgeInvoke: e.target.checked }))
                  }
                  className="accent-emerald-500 w-4 h-4"
                />
                <span>Prefer Supabase Edge Functions</span>
              </label>
            </div>

            <div className="flex justify-end items-center">
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                Save Routing Config
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* 2. Manual Sync Trigger Control Panel */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-white">Manual Sync Trigger Control Panel</h2>
          <p className="text-xs text-slate-400">
            Invoke background ingestion workers on demand. Every run logs staging &amp; completion telemetry directly into <code className="font-mono text-slate-300">raw_ingestion_queue</code>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Worker 1 */}
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono">MARKET_INTEL</span>
                <TrendingUp className="w-4 h-4 text-emerald-400" />
              </div>
              <h3 className="text-sm font-bold text-white">UK Market Intel Sync</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Pulls live Adzuna UK &amp; ONS vacancy bands and upserts GBP percentiles into <code className="font-mono text-slate-300">uk_market_benchmarks</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={triggerMarketIntelSync}
              disabled={activeSyncs['market-intel']}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {activeSyncs['market-intel'] ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Syncing Market Intel...</span>
                </>
              ) : (
                <span>Sync UK Market Intel</span>
              )}
            </button>
          </div>

          {/* Worker 2 */}
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="font-mono">TALENT_MAP</span>
                <select
                  aria-label="Select UK hub for GitHub talent map"
                  value={selectedUkCluster}
                  onChange={(e) => setSelectedUkCluster(e.target.value)}
                  className="bg-slate-950 text-slate-200 px-2 py-1 rounded-lg border border-slate-800 text-[11px] focus:outline-none focus:border-emerald-500"
                >
                  <option value="London">London</option>
                  <option value="Manchester">Manchester</option>
                  <option value="Cambridge">Cambridge</option>
                  <option value="Bristol">Bristol</option>
                  <option value="Edinburgh">Edinburgh</option>
                  <option value="Leeds">Leeds</option>
                </select>
              </div>
              <h3 className="text-sm font-bold text-white">GitHub UK Talent Map</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Runs GitHub GraphQL queries for {selectedUkCluster} engineers, filtered against <code className="font-mono text-slate-300">gdpr_suppression_list</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => triggerGithubTalentMap(selectedUkCluster)}
              disabled={activeSyncs['talent-map']}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white border border-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {activeSyncs['talent-map'] ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Querying GitHub...</span>
                </>
              ) : (
                <span>Run GitHub {selectedUkCluster} Talent Map</span>
              )}
            </button>
          </div>

          {/* Worker 3 */}
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono">BD_LEADS</span>
                <Building2 className="w-4 h-4 text-emerald-400" />
              </div>
              <h3 className="text-sm font-bold text-white">Companies House SIC Scan</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Scans newly incorporated UK software firms with SIC 62012 / 62020 and stages targets in <code className="font-mono text-slate-300">uk_bd_leads</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={triggerCompaniesHouseScan}
              disabled={activeSyncs['bd-leads']}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white border border-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {activeSyncs['bd-leads'] ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Scanning Companies House...</span>
                </>
              ) : (
                <span>Scan Companies House BD Leads</span>
              )}
            </button>
          </div>

          {/* Worker 4 */}
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono">BD_LEADS · X-RAY</span>
                <Globe className="w-4 h-4 text-emerald-400" />
              </div>
              <h3 className="text-sm font-bold text-white">Stale ATS X-Ray Scraper</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Detects UK engineering vacancies open &gt;30 days across Greenhouse, Lever, and Ashby ATS boards.
              </p>
            </div>
            <button
              type="button"
              onClick={triggerAtsXrayScraper}
              disabled={activeSyncs['ats-xray']}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white border border-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {activeSyncs['ats-xray'] ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Running ATS X-Ray...</span>
                </>
              ) : (
                <span>Run Stale ATS X-Ray Scraper</span>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* 3. Live Ingestion Queue Monitor */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Database className="w-5 h-5 text-emerald-400" />
              <span>Live Ingestion Queue Monitor</span>
            </h2>
            <p className="text-xs text-slate-400">
              Real-time stream subscribed to <code className="font-mono text-slate-300">raw_ingestion_queue</code> via Supabase Realtime.
            </p>
          </div>

          <button
            type="button"
            onClick={fetchQueue}
            disabled={loadingQueue}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-800 flex items-center gap-2 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin text-emerald-400' : ''}`} />
            <span>Refresh Queue</span>
          </button>
        </div>

        {/* Live Metrics Counters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-1">
            <span className="text-xs text-slate-400 block">Total Queued (Pending / Processing)</span>
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {metrics.totalQueued.toLocaleString('en-GB')}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-1">
            <span className="text-xs text-slate-400 block">Successfully Processed (Last 24h)</span>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
              {metrics.processedLast24h.toLocaleString('en-GB')}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-1">
            <span className="text-xs text-slate-400 block">Failed Ingestions</span>
            <div
              className={`text-2xl font-bold font-mono tabular-nums ${
                metrics.failedCount > 0 ? 'text-rose-400' : 'text-slate-200'
              }`}
            >
              {metrics.failedCount.toLocaleString('en-GB')}
            </div>
          </div>
        </div>

        {/* Grouped Breakdown by source_engine & status */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-3 px-4 font-semibold">Source Engine</th>
                {STATUSES.map((st) => (
                  <th key={st} className="py-3 px-4 font-semibold text-right font-mono">
                    {st}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
              {ENGINES.map((engine) => (
                <tr key={engine} className="hover:bg-slate-800/30 transition-colors">
                  <td className="py-2.5 px-4 font-semibold text-white">{engine}</td>
                  <td className="py-2.5 px-4 text-right text-slate-300">
                    {metrics.byEngine[engine].PENDING}
                  </td>
                  <td className="py-2.5 px-4 text-right text-amber-300">
                    {metrics.byEngine[engine].PROCESSING}
                  </td>
                  <td className="py-2.5 px-4 text-right text-emerald-400">
                    {metrics.byEngine[engine].COMPLETED}
                  </td>
                  <td className="py-2.5 px-4 text-right text-rose-400">
                    {metrics.byEngine[engine].FAILED}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Search & Filter Controls */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="md:col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search raw payloads, engines, or error messages..."
              className="w-full bg-slate-950 text-white placeholder-slate-600 pl-9 pr-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <select
            aria-label="Filter by source engine"
            value={engineFilter}
            onChange={(e) => {
              setEngineFilter(e.target.value as 'ALL' | RawIngestionQueueItem['source_engine']);
              setCurrentPage(1);
            }}
            className="bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">All Engines</option>
            {ENGINES.map((eng) => (
              <option key={eng} value={eng}>
                {eng}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'ALL' | RawIngestionQueueItem['status']);
              setCurrentPage(1);
            }}
            className="bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">All Statuses</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {/* Paginated Queue Data Table */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
          {queueError ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-rose-300">Unable to load queue rows</p>
              <p className="text-xs text-slate-400">{queueError}</p>
              <button
                type="button"
                onClick={fetchQueue}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
              >
                Retry Query
              </button>
            </div>
          ) : loadingQueue ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-10 rounded-xl bg-slate-950 border border-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : paginatedQueue.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Activity className="w-6 h-6 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-white">
                No matching rows in raw_ingestion_queue
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Trigger one of the 4 UK synchronization workers above or adjust your search and status filters.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-3 px-4 font-semibold">Engine</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Raw Payload</th>
                    <th className="py-3 px-4 font-semibold">Error Message</th>
                    <th className="py-3 px-4 font-semibold">Captured (UTC)</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {paginatedQueue.map((item) => {
                    const isRetrying = Boolean(retryingIds[item.id]);
                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-800/30 transition-colors align-middle"
                      >
                        <td className="py-3 px-4 font-mono font-semibold text-white whitespace-nowrap">
                          {item.source_engine}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {renderQueueStatusCell(item.status)}
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <button
                            type="button"
                            onClick={() => setInspectedItem(item)}
                            className="text-left font-mono text-[11px] text-slate-300 hover:text-emerald-400 truncate block max-w-[260px]"
                            title="Inspect full JSON payload"
                          >
                            {summarizePayload(item)}
                          </button>
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          {item.error_message ? (
                            <span className="text-rose-300 text-[11px] font-mono line-clamp-2">
                              {item.error_message}
                            </span>
                          ) : (
                            <span className="text-slate-600 font-mono">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {new Date(item.created_at_utc).toLocaleString('en-GB')}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectedItem(item)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-[11px] font-medium"
                            >
                              Inspect
                            </button>
                            {item.status === 'FAILED' && (
                              <button
                                type="button"
                                disabled={isRetrying}
                                onClick={() => retryQueueItem(item)}
                                className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 text-rose-200 border border-rose-500/40 text-[11px] font-semibold inline-flex items-center gap-1.5"
                              >
                                {isRetrying ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <RotateCcw className="w-3 h-3" />
                                )}
                                <span>Retry Ingestion</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          <div className="border-t border-slate-800 px-4 py-3 flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Showing {paginatedQueue.length} of {filteredQueue.length} records (Page {safePage} / {totalPages})
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-40 text-slate-200 border border-slate-800 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-40 text-slate-200 border border-slate-800 inline-flex items-center gap-1"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Raw Payload Inspector Modal */}
      {inspectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">
                  Queue Payload · {inspectedItem.source_engine} ({inspectedItem.status})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-400">
              <span>ID: {inspectedItem.id}</span>
              <span aria-hidden="true">·</span>
              <span>{new Date(inspectedItem.created_at_utc).toLocaleString('en-GB')}</span>
            </div>

            {inspectedItem.error_message && (
              <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/40 text-rose-200 font-mono">
                {inspectedItem.error_message}
              </div>
            )}

            <pre className="bg-slate-950 border border-slate-800 rounded-xl p-4 font-mono text-[11px] text-emerald-300 overflow-x-auto max-h-80">
              {JSON.stringify(inspectedItem.raw_payload, null, 2)}
            </pre>

            <div className="flex justify-end gap-2">
              {inspectedItem.status === 'FAILED' && (
                <button
                  type="button"
                  disabled={Boolean(retryingIds[inspectedItem.id])}
                  onClick={async () => {
                    await retryQueueItem(inspectedItem);
                    setInspectedItem(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 font-semibold inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry Ingestion</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
