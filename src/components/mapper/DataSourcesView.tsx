import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, CheckCircle2, AlertCircle, Database } from 'lucide-react';
import { isSupabaseConfigured } from '../../lib/supabase';

interface ConnectorHealthItem {
  id: string;
  name: string;
  source_engine: string;
  configured: boolean;
  status: string;
  rate_limit_remaining: number | null;
  rate_limit_limit: number | null;
  rate_limit_reset_at: string | null;
  required_env_vars: string[];
  detail: string;
}

interface HealthResponse {
  checked_at_utc: string;
  connectors: ConnectorHealthItem[];
}

export const DataSourcesView: React.FC = () => {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/connectors/health');
      if (!res.ok) {
        throw new Error(`Health check returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as HealthResponse;
      setHealth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check connector status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchHealth();
  }, [fetchHealth]);

  return (
    <section className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Data Sources & Market Intelligence Engine
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Live verification of server-side UK & South Africa recruitment feeds combined inside each multi-segment sweep.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchHealth}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Diagnostics</span>
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Multi-Segment AI Market Sweep Engine
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>3-Pass Active</span>
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Runs 3 parallel market sweeps (Active Hiring, Enterprise & Scale-up Incumbents, and
            High-Growth Startups & Consultancies) with deduplication by company name and iterative
            exclusion-based deepening (+25 companies per round).
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-slate-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Persistence & Do-Not-Poach Registry
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSupabaseConfigured ? 'localStorage + Supabase' : 'localStorage Active'}</span>
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Saved maps, expanded Boolean variants, and Client (Do Not Poach) flags persist
            immediately in browser storage without a login gate
            {isSupabaseConfigured ? ', with optional cloud sync to uk_bd_leads.' : '.'}
          </p>
        </div>

        {(health?.connectors || []).map((c) => {
          const isHealthy =
            c.configured &&
            (c.status === 'Connected' ||
              c.status === 'Rate-Limit OK' ||
              c.status === 'Token Active' ||
              c.status === 'Active');

          return (
            <div key={c.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">{c.name}</h2>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold ${
                    isHealthy ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {isHealthy ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{c.status}</span>
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{c.detail}</p>
              <div className="text-[11px] font-mono text-slate-500 pt-1">
                Scope: {c.source_engine} · Env: {c.required_env_vars.join(', ')}
                {c.rate_limit_remaining !== null
                  ? ` · Quota remaining: ${c.rate_limit_remaining}`
                  : ''}
              </div>
            </div>
          );
        })}
      </div>

      {health?.checked_at_utc && (
        <p className="text-[11px] text-slate-500 tabular-nums">
          Last verified: {new Date(health.checked_at_utc).toLocaleString('en-GB')}
        </p>
      )}
    </section>
  );
};
