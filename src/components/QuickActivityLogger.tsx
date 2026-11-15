import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Plus,
  Loader2,
  PoundSterling,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-react';
import { DailyActivityLog, ExpertismTelemetryLog } from '../types/database';
import { ActivityCounterField } from '../hooks/useExpertismData';
import { formatGbp } from '../lib/supabase';

interface QuickActivityLoggerProps {
  todayLog: DailyActivityLog | null;
  latestTelemetry: ExpertismTelemetryLog | null;
  alertCount: number;
  onIncrementCounter: (field: ActivityCounterField) => Promise<boolean>;
}

const QUICK_LOG_ACTIONS: Array<{
  field: ActivityCounterField;
  label: string;
}> = [
  { field: 'outreach_sent', label: 'Outbound Outreach Sent' },
  { field: 'responses_received', label: 'Candidate Response Received' },
  { field: 'screens_completed', label: 'Screening Call Completed' },
  { field: 'bd_calls_made', label: 'BD Call Logged' },
  { field: 'terms_agreed', label: 'Terms Agreed' },
];

export const QuickActivityLogger: React.FC<QuickActivityLoggerProps> = ({
  todayLog,
  latestTelemetry,
  alertCount,
  onIncrementCounter,
}) => {
  const [busyField, setBusyField] = useState<ActivityCounterField | null>(null);

  const handleClick = async (field: ActivityCounterField) => {
    setBusyField(field);
    await onIncrementCounter(field);
    setBusyField(null);
  };

  return (
    <section
      aria-label="Quick Activity Logger"
      className="bg-slate-900/90 border-b border-slate-800"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Left: +1 Quick Activity Logger Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1.5 pr-2 mr-1 border-r border-slate-800 text-[11px] font-mono font-bold text-emerald-400">
            <Activity className="w-3.5 h-3.5" />
            <span>QUICK LOGGER</span>
          </div>

          {QUICK_LOG_ACTIONS.map((action) => {
            const count = todayLog ? todayLog[action.field] : 0;
            const busy = busyField === action.field;
            return (
              <button
                key={action.field}
                type="button"
                disabled={busy}
                onClick={() => handleClick(action.field)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-emerald-500/15 border border-slate-800 hover:border-emerald-500/40 text-xs text-slate-200 transition-colors disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-3 h-3 text-emerald-400 animate-spin" />
                ) : (
                  <Plus className="w-3 h-3 text-emerald-400 stroke-[2.5]" />
                )}
                <span className="font-semibold text-[11px]">{action.label}</span>
                <span className="ml-0.5 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] font-bold text-emerald-400">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right: Live Daily Activity Score & 30d Projected GBP Billings */}
        <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800">
            <span className="text-slate-400">Score:</span>
            <span className="font-bold text-cyan-300">
              {latestTelemetry?.daily_activity_score_pct ?? 0}%
            </span>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800">
            <PoundSterling className="w-3 h-3 text-emerald-400" />
            <span className="text-slate-400">30d Est:</span>
            <span className="font-bold text-emerald-400">
              {formatGbp(latestTelemetry?.projected_30d_billings_gbp ?? 0)}
            </span>
          </div>

          {alertCount > 0 && (
            <Link
              to="/pipeline"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 font-bold hover:bg-rose-500/25"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{alertCount} SLA/Overlap</span>
            </Link>
          )}

          <Link
            to="/telemetry"
            className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-semibold"
          >
            <span>Telemetry</span>
            <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
      </div>
    </section>
  );
};
