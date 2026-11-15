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
import { DailyActivityLog, ExpertismTelemetryLog } from '../types/database';
import { ActivityCounterField } from '../hooks/useExpertismData';
import { formatGbp } from '../lib/supabase';

interface TelemetryKpiModuleProps {
  todayLog: DailyActivityLog | null;
  activityLogs: DailyActivityLog[];
  latestTelemetry: ExpertismTelemetryLog | null;
  telemetryLogs: ExpertismTelemetryLog[];
  loadingActivity: boolean;
  loadingTelemetry: boolean;
  onIncrementCounter: (field: ActivityCounterField) => Promise<boolean>;
  onRefreshTelemetry: () => Promise<boolean>;
}

const KPI_BUTTONS: Array<{
  field: ActivityCounterField;
  label: string;
  shortLabel: string;
}> = [
  { field: 'outreach_sent', label: 'Outreach Sent', shortLabel: 'Outreach' },
  { field: 'responses_received', label: 'Response', shortLabel: 'Responses' },
  { field: 'screens_completed', label: 'Screen Completed', shortLabel: 'Screens' },
  { field: 'bd_calls_made', label: 'BD Call', shortLabel: 'BD Calls' },
  { field: 'terms_agreed', label: 'Terms Agreed', shortLabel: 'Terms' },
  { field: 'new_candidates_mapped', label: 'Candidate Mapped', shortLabel: 'Mapped' },
];

export const TelemetryKpiModule: React.FC<TelemetryKpiModuleProps> = ({
  todayLog,
  activityLogs,
  latestTelemetry,
  loadingActivity,
  loadingTelemetry,
  onIncrementCounter,
  onRefreshTelemetry,
}) => {
  const [incrementingField, setIncrementingField] = useState<ActivityCounterField | null>(null);
  const [syncingTelemetry, setSyncingTelemetry] = useState(false);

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
    </div>
  );
};
