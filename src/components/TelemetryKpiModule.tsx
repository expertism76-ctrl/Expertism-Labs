import React, { useState } from 'react';
import {
  Activity,
  Plus,
  RefreshCw,
  AlertTriangle,
  TrendingUp,
  PoundSterling,
  Loader2,
  CheckCircle2,
  Database,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  DailyActivityLog,
  ExpertismTelemetryLog,
  RawIngestionQueueItem,
} from '../types/database';
import { ActivityCounterField } from '../hooks/useExpertismData';
import { formatGbp } from '../lib/supabase';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

interface TelemetryKpiModuleProps {
  todayLog: DailyActivityLog | null;
  activityLogs: DailyActivityLog[];
  latestTelemetry: ExpertismTelemetryLog | null;
  telemetryLogs: ExpertismTelemetryLog[];
  ingestionQueue: RawIngestionQueueItem[];
  loadingActivity: boolean;
  loadingTelemetry: boolean;
  loadingIngestionQueue: boolean;
  onIncrementCounter: (field: ActivityCounterField) => Promise<boolean>;
  onRefreshTelemetry: () => Promise<boolean>;
  onEnqueueIngestion: (
    sourceEngine: RawIngestionQueueItem['source_engine'],
    rawPayload: Record<string, unknown>
  ) => Promise<boolean>;
  onUpdateIngestionStatus: (
    id: string,
    status: RawIngestionQueueItem['status'],
    errorMessage?: string | null
  ) => Promise<boolean>;
}

const KPI_BUTTONS: Array<{
  field: ActivityCounterField;
  label: string;
  shortLabel: string;
}> = [
  { field: 'outreach_sent', label: 'Outbound Outreach Sent', shortLabel: 'Outreach Sent' },
  { field: 'responses_received', label: 'Candidate Response Received', shortLabel: 'Responses' },
  { field: 'screens_completed', label: 'Screening Call Completed', shortLabel: 'Screens' },
  { field: 'bd_calls_made', label: 'BD Call Logged', shortLabel: 'BD Calls' },
  { field: 'terms_agreed', label: 'Terms Agreed', shortLabel: 'Terms Agreed' },
  { field: 'new_candidates_mapped', label: 'Candidate Mapped', shortLabel: 'Mapped' },
];

export const TelemetryKpiModule: React.FC<TelemetryKpiModuleProps> = ({
  todayLog,
  activityLogs,
  latestTelemetry,
  ingestionQueue,
  loadingActivity,
  loadingTelemetry,
  loadingIngestionQueue,
  onIncrementCounter,
  onRefreshTelemetry,
  onEnqueueIngestion,
  onUpdateIngestionStatus,
}) => {
  const [incrementingField, setIncrementingField] = useState<ActivityCounterField | null>(null);
  const [syncingTelemetry, setSyncingTelemetry] = useState(false);

  // Raw Ingestion Queue modal state
  const [isQueueModalOpen, setIsQueueModalOpen] = useState(false);
  const [sourceEngine, setSourceEngine] =
    useState<RawIngestionQueueItem['source_engine']>('MARKET_INTEL');
  const [rawJsonText, setRawJsonText] = useState(
    '{\n  "uk_cluster": "Greater London",\n  "role_family": "Platform Engineering",\n  "observed_vacancies": 142\n}'
  );
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [stagingPayload, setStagingPayload] = useState(false);

  const handleIncrement = async (field: ActivityCounterField) => {
    setIncrementingField(field);
    await onIncrementCounter(field);
    setIncrementingField(null);
  };

  const handleComputeTelemetry = async () => {
    setSyncingTelemetry(true);
    await onRefreshTelemetry();
    setSyncingTelemetry(false);
  };

  const handleStagePayload = async (e: React.FormEvent) => {
    e.preventDefault();
    setJsonError(null);
    let parsed: Record<string, unknown>;
    try {
      const candidate = JSON.parse(rawJsonText);
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        setJsonError('Payload must be a valid JSON object.');
        return;
      }
      parsed = candidate as Record<string, unknown>;
    } catch {
      setJsonError('Invalid JSON syntax.');
      return;
    }
    setStagingPayload(true);
    const ok = await onEnqueueIngestion(sourceEngine, parsed);
    setStagingPayload(false);
    if (ok) setIsQueueModalOpen(false);
  };

  const chartData = [...activityLogs]
    .slice(0, 10)
    .reverse()
    .map((log) => ({
      date: log.log_date.slice(5),
      Outreach: log.outreach_sent,
      Responses: log.responses_received,
      Screens: log.screens_completed,
      'BD Calls': log.bd_calls_made,
    }));

  const bottleneck = latestTelemetry?.primary_funnel_bottleneck;
  const alerts = Array.isArray(latestTelemetry?.sla_and_overlap_alerts)
    ? latestTelemetry.sla_and_overlap_alerts
    : [];

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <section className="rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-bold">
            <Activity className="w-3.5 h-3.5" />
            <span>MODULE 5 • LIVE KPI COUNTERS & PROMPT 4 TELEMETRY</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Recruiter Activity UPSERT & 30-Day GBP Telemetry
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Quick-increment buttons upsert directly into <code className="text-emerald-400">daily_activity_logs</code> for your authenticated <code className="text-emerald-400">auth.uid()</code> and recalculate <code className="text-emerald-400">expertism_telemetry_logs</code>.
          </p>
        </div>

        <button
          disabled={syncingTelemetry}
          onClick={handleComputeTelemetry}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/20 flex items-center gap-2 shrink-0 disabled:opacity-60"
        >
          {syncingTelemetry ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          <span>Compute Live Telemetry Snapshot</span>
        </button>
      </section>

      {/* Quick-Increment +1 KPI Buttons */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
            Today&apos;s Live Activity Counter ({new Date().toISOString().slice(0, 10)})
          </h2>
          {loadingActivity && <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {KPI_BUTTONS.map((btn) => {
            const count = todayLog ? todayLog[btn.field] : 0;
            const busy = incrementingField === btn.field;
            return (
              <div
                key={btn.field}
                className="rounded-2xl bg-slate-950 border border-slate-800 p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <span className="text-[11px] text-slate-400 block">{btn.shortLabel}</span>
                  <span className="text-2xl font-black font-mono text-white mt-1 block">
                    {count}
                  </span>
                </div>
                <button
                  disabled={busy}
                  onClick={() => handleIncrement(btn.field)}
                  className="w-full py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500 text-emerald-400 hover:text-slate-950 border border-emerald-500/30 font-bold text-xs flex items-center justify-center gap-1 transition-all disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                  <span>1 {btn.label}</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Telemetry KPI Cards */}
      {loadingTelemetry ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-32 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : !latestTelemetry ? (
        <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-white">No telemetry snapshots recorded yet</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Log an activity counter above or click &ldquo;Compute Live Telemetry Snapshot&rdquo; to generate projected 30-day GBP billings and bottleneck diagnostics.
          </p>
          <button
            onClick={handleComputeTelemetry}
            className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
          >
            Generate Telemetry Snapshot
          </button>
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-1">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <PoundSterling className="w-3.5 h-3.5 text-emerald-400" />
                <span>Projected 30d Billings</span>
              </span>
              <div className="text-2xl font-black font-mono text-emerald-400">
                {formatGbp(latestTelemetry.projected_30d_billings_gbp)}
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Snapshot: {latestTelemetry.telemetry_date_utc}
              </span>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-1">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-teal-400" />
                <span>Projected 30d Placements</span>
              </span>
              <div className="text-2xl font-black font-mono text-white">
                {latestTelemetry.projected_30d_placements ?? 0}
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Stage-weighted pipeline velocity
              </span>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-1">
              <span className="text-xs text-slate-400">Daily Activity Score</span>
              <div className="text-2xl font-black font-mono text-cyan-300">
                {latestTelemetry.daily_activity_score_pct ?? 0}%
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                Pace: {latestTelemetry.weekly_pace_status || 'PENDING'}
              </span>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-1">
              <span className="text-xs text-slate-400">Active SLA & Overlap Alerts</span>
              <div
                className={`text-2xl font-black font-mono ${
                  alerts.length > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {alerts.length}
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Real-time pipeline watchdogs
              </span>
            </div>
          </section>

          {/* Funnel Bottleneck Diagnosis & Live Alerts */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <span>Primary Funnel Bottleneck Diagnosis</span>
              </h3>
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-amber-300">
                    {bottleneck?.stage || 'NONE'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    Reply: {bottleneck?.response_rate_pct ?? 0}% • Screen: {bottleneck?.screen_conversion_pct ?? 0}%
                  </span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  {bottleneck?.diagnosis || 'Compute telemetry snapshot to diagnose funnel ratios.'}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <span>Live SLA & Multi-Client Overlap Alerts</span>
              </h3>
              {alerts.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-emerald-400 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Zero SLA breaches or competing client overlaps detected.</span>
                </div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {alerts.map((al, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 text-xs flex items-start justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-rose-300 text-[10px] block">
                          {al.type} ({al.severity || 'HIGH'})
                        </span>
                        <span className="text-slate-200">{al.message}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {/* Activity Trend Chart */}
      {chartData.length > 0 && (
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <h3 className="text-sm font-bold text-white">Daily Activity Trend (Supabase Logs)</h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#020617',
                    borderColor: '#1e293b',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="Outreach" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Responses" fill="#14b8a6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Screens" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                <Bar dataKey="BD Calls" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Raw Ingestion Queue (Table 9: raw_ingestion_queue) */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-400" />
              <span>Raw Ingestion Queue ({ingestionQueue.length})</span>
            </h3>
            <p className="text-[11px] text-slate-400 font-mono">
              Table: raw_ingestion_queue — Scraper / API JSON staging before LLM extraction
            </p>
          </div>

          <button
            onClick={() => setIsQueueModalOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold border border-slate-700 flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>Stage Raw Payload</span>
          </button>
        </div>

        {loadingIngestionQueue ? (
          <div className="h-24 rounded-xl bg-slate-950 border border-slate-800 animate-pulse" />
        ) : ingestionQueue.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-950 border border-dashed border-slate-800 text-center text-xs text-slate-400">
            No items staged in <code className="text-emerald-400">raw_ingestion_queue</code>. Stage a scraper/API JSON payload for MARKET_INTEL, TALENT_MAP, or BD_LEADS.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-80 overflow-y-auto">
            {ingestionQueue.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] font-bold text-cyan-300">
                      {item.source_engine}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                        item.status === 'COMPLETED'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                          : item.status === 'FAILED'
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                          : item.status === 'PROCESSING'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {item.status}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      {new Date(item.created_at_utc).toLocaleString('en-GB')}
                    </span>
                  </div>
                  <code className="block text-[11px] font-mono text-slate-300 truncate max-w-2xl">
                    {JSON.stringify(item.raw_payload)}
                  </code>
                  {item.error_message && (
                    <p className="text-[11px] text-rose-400 font-mono">{item.error_message}</p>
                  )}
                </div>

                <select
                  value={item.status}
                  onChange={(e) =>
                    onUpdateIngestionStatus(
                      item.id,
                      e.target.value as RawIngestionQueueItem['status']
                    )
                  }
                  className="bg-slate-900 text-xs font-mono text-emerald-400 px-2.5 py-1.5 rounded-lg border border-slate-700 shrink-0"
                >
                  <option value="PENDING">PENDING</option>
                  <option value="PROCESSING">PROCESSING</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="FAILED">FAILED</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Stage Raw Payload Dialog */}
      <Dialog open={isQueueModalOpen} onOpenChange={setIsQueueModalOpen}>
        <DialogContent className="text-xs" onClose={() => setIsQueueModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>Stage Raw Scraper / API Payload</DialogTitle>
            <DialogDescription>
              Enqueue raw UK market, talent, or BD JSON into <code className="text-emerald-400">raw_ingestion_queue</code> for <code className="text-emerald-400">process-expertism-engine</code>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleStagePayload} className="space-y-4">
            <div>
              <label className="block font-semibold text-slate-300 mb-1">
                Target Intelligence Engine
              </label>
              <select
                value={sourceEngine}
                onChange={(e) =>
                  setSourceEngine(e.target.value as RawIngestionQueueItem['source_engine'])
                }
                className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800"
              >
                <option value="MARKET_INTEL">MARKET_INTEL</option>
                <option value="TALENT_MAP">TALENT_MAP</option>
                <option value="BD_LEADS">BD_LEADS</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">
                Raw JSON Payload
              </label>
              <textarea
                rows={6}
                required
                value={rawJsonText}
                onChange={(e) => setRawJsonText(e.target.value)}
                className="w-full bg-slate-950 text-emerald-300 font-mono p-3 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
              />
              {jsonError && <p className="text-rose-400 mt-1 font-mono">{jsonError}</p>}
            </div>

            <DialogFooter>
              <button
                type="button"
                onClick={() => setIsQueueModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={stagingPayload}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-2"
              >
                {stagingPayload && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Enqueue Payload</span>
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
