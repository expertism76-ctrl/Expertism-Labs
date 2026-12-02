import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  SavedMarketMap,
} from '../../types/marketMap';

interface MarketTrendsProps {
  companies: MarketMapCompany[];
  activeMap: SavedMarketMap;
  country: MarketCountry;
}

type TrendScaleMode = 'index' | 'volume';

interface MonthlyTrendPoint {
  monthKey: string;
  monthLabel: string;
  fullMonthLabel: string;
  hiringDemandIndex: number;
  candidateAvailabilityIndex: number;
  estimatedOpenRoles: number;
  estimatedAvailableCandidates: number;
  marketGapIndex: number;
}

interface CustomTooltipPayloadItem {
  dataKey?: string;
  value?: number;
  payload?: MonthlyTrendPoint;
}

interface CustomTrendsTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  scaleMode: TrendScaleMode;
}

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

// Realistic seasonal recruitment multipliers by calendar month (0 = Jan .. 11 = Dec)
const UK_DEMAND_SEASONALITY = [
  1.12, 1.16, 1.1, 1.03, 1.05, 0.98, 0.87, 0.82, 1.09, 1.14, 1.04, 0.74,
];
const UK_AVAILABILITY_SEASONALITY = [
  1.18, 1.14, 1.06, 1.02, 0.97, 0.93, 0.88, 0.85, 1.08, 1.05, 0.96, 0.79,
];

const ZA_DEMAND_SEASONALITY = [
  1.06, 1.15, 1.12, 1.02, 1.04, 0.94, 0.92, 1.03, 1.11, 1.14, 1.05, 0.68,
];
const ZA_AVAILABILITY_SEASONALITY = [
  1.16, 1.15, 1.08, 1.0, 0.96, 0.9, 0.91, 1.01, 1.07, 1.05, 0.95, 0.72,
];

function parseEstimatedEngTeamSize(raw: string, tier: MarketMapCompany['companyTier']): number {
  const cleaned = (raw || '').replace(/,/g, '');
  const matches = cleaned.match(/\d+/g);
  if (matches && matches.length >= 2) {
    const low = Number(matches[0]);
    const high = Number(matches[1]);
    if (Number.isFinite(low) && Number.isFinite(high) && high >= low) {
      return Math.round((low + high) / 2);
    }
  }
  if (matches && matches.length === 1) {
    const single = Number(matches[0]);
    if (Number.isFinite(single) && single > 0) {
      return cleaned.includes('+') ? Math.round(single * 1.25) : single;
    }
  }
  if (tier === 'Enterprise') return 420;
  if (tier === 'Scale-up') return 110;
  if (tier === 'Consultancy') return 85;
  return 32;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

const CustomTrendsTooltip: React.FC<CustomTrendsTooltipProps> = ({
  active,
  payload,
  scaleMode,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const isCandidateShort = point.hiringDemandIndex > point.candidateAvailabilityIndex;
  const spread = Math.abs(point.hiringDemandIndex - point.candidateAvailabilityIndex);

  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm text-xs min-w-[215px]">
      <div className="font-semibold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100 flex items-center justify-between gap-3">
        <span>{point.fullMonthLabel}</span>
        <span className="text-[11px] font-medium text-slate-500">
          {spread <= 5
            ? 'Balanced'
            : isCandidateShort
            ? 'Candidate-Short'
            : 'Talent-Rich'}
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-slate-700">
            <span className="w-2.5 h-0.5 bg-teal-700 inline-block" aria-hidden="true" />
            <span>Hiring Demand</span>
          </div>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {scaleMode === 'index'
              ? `${point.hiringDemandIndex} / 100`
              : `${point.estimatedOpenRoles.toLocaleString('en-US')} roles`}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-slate-700">
            <span className="w-2.5 h-0.5 bg-amber-600 inline-block" aria-hidden="true" />
            <span>Candidate Availability</span>
          </div>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {scaleMode === 'index'
              ? `${point.candidateAvailabilityIndex} / 100`
              : `${point.estimatedAvailableCandidates.toLocaleString('en-US')} talent`}
          </span>
        </div>
      </div>

      <div className="mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
        <span>
          {scaleMode === 'index' ? 'Est. open roles' : 'Demand vs. supply index'}
        </span>
        <span className="font-mono tabular-nums text-slate-700">
          {scaleMode === 'index'
            ? `${point.estimatedOpenRoles.toLocaleString('en-US')} · ${point.estimatedAvailableCandidates.toLocaleString('en-US')} avail.`
            : `${point.hiringDemandIndex} vs ${point.candidateAvailabilityIndex}`}
        </span>
      </div>
    </div>
  );
};

export const MarketTrends: React.FC<MarketTrendsProps> = ({
  companies,
  activeMap,
  country,
}) => {
  const [scaleMode, setScaleMode] = useState<TrendScaleMode>('index');
  const marketMeta = MARKET_META[country];

  const { series, summary } = useMemo(() => {
    const totalCompanies = companies.length;
    const activeCompanies = companies.filter((c) => c.hiringStatus === 'ACTIVE');
    const establishedCompanies = companies.filter((c) => c.hiringStatus === 'ESTABLISHED');

    const totalLiveOpenRoles = activeCompanies.reduce(
      (sum, c) => sum + Math.max(1, c.openRoleCount || 1),
      0
    );

    const avgUrgency =
      activeCompanies.length > 0
        ? activeCompanies.reduce((sum, c) => sum + (c.bdUrgencyScore || 65), 0) /
          activeCompanies.length
        : companies.length > 0
        ? companies.reduce((sum, c) => sum + (c.bdUrgencyScore || 50), 0) / companies.length
        : 55;

    const daysOpenList = activeCompanies
      .map((c) => c.daysOpen)
      .filter((d): d is number => typeof d === 'number' && d > 0);
    const avgDaysOpen =
      daysOpenList.length > 0
        ? daysOpenList.reduce((a, b) => a + b, 0) / daysOpenList.length
        : 24;

    const totalEngineeringHeadcount = companies.reduce(
      (sum, c) => sum + parseEstimatedEngTeamSize(c.estimatedEngTeamSize, c.companyTier),
      0
    );

    const activeShare = totalCompanies > 0 ? activeCompanies.length / totalCompanies : 0.45;
    const establishedShare =
      totalCompanies > 0 ? establishedCompanies.length / totalCompanies : 0.55;

    // Anchor current-month demand & availability indices (0-100) to mapped telemetry
    const currentDemandAnchor = clamp(
      Math.round(32 + activeShare * 36 + (avgUrgency - 50) * 0.45),
      22,
      94
    );

    // Candidate availability rises with deeper established footprints and shorter vacancy durations
    const daysFrictionPenalty = clamp((avgDaysOpen - 18) * 0.42, -6, 18);
    const saturationDrag = clamp((activeShare - 0.45) * 28, -10, 16);
    const currentAvailabilityAnchor = clamp(
      Math.round(54 + establishedShare * 18 - daysFrictionPenalty - saturationDrag),
      18,
      90
    );

    const demandSeasonality =
      country === 'ZA' ? ZA_DEMAND_SEASONALITY : UK_DEMAND_SEASONALITY;
    const availabilitySeasonality =
      country === 'ZA' ? ZA_AVAILABILITY_SEASONALITY : UK_AVAILABILITY_SEASONALITY;

    const seed = hashSeed(
      `${activeMap.id}|${country}|${activeMap.params.primaryTitles.join(',')}|${totalCompanies}|${totalLiveOpenRoles}`
    );

    const now = new Date();
    const currentMonthIdx = now.getMonth();
    const currentYear = now.getFullYear();

    // Normalized anchor for the current calendar month so month[11] aligns cleanly with live telemetry
    const endDemandSeason = demandSeasonality[currentMonthIdx] || 1;
    const endAvailabilitySeason = availabilitySeasonality[currentMonthIdx] || 1;

    // Monthly passive + active mobile candidate pool (~3.2% of mapped engineering headcount, floored meaningfully)
    const baseMonthlyTalentPool = Math.max(
      Math.round(totalCompanies * 2.4),
      Math.round(totalEngineeringHeadcount * 0.032)
    );
    const baseOpenRoles = Math.max(activeCompanies.length, totalLiveOpenRoles);

    const points: MonthlyTrendPoint[] = [];

    for (let offset = 11; offset >= 0; offset -= 1) {
      const dt = new Date(currentYear, currentMonthIdx - offset, 1);
      const mIdx = dt.getMonth();
      const yr = dt.getFullYear();
      const shortYear = String(yr).slice(-2);
      const monthLabel = `${MONTH_NAMES_SHORT[mIdx]} '${shortYear}`;
      const fullMonthLabel = `${MONTH_NAMES_SHORT[mIdx]} ${yr}`;

      // Deterministic micro-variance per month (-4% to +4%) damped to 0 at offset === 0
      const stepHash = hashSeed(`${seed}:${yr}:${mIdx}`);
      const microDelta = offset === 0 ? 0 : (((stepHash % 100) / 100) - 0.5) * 0.08;
      const availHash = hashSeed(`${seed}:avail:${yr}:${mIdx}`);
      const availMicroDelta = offset === 0 ? 0 : (((availHash % 100) / 100) - 0.5) * 0.07;

      // Subtle structural drift over the past 12 months reflecting current market urgency
      const urgencySlope = ((avgUrgency - 62) / 100) * 0.14;
      const trendPosition = (11 - offset) / 11; // 0 (11 months ago) -> 1 (current month)
      const structuralDemandFactor = 1 - urgencySlope * (1 - trendPosition);
      const structuralAvailFactor = 1 + urgencySlope * 0.65 * (1 - trendPosition);

      const demandRatio =
        (demandSeasonality[mIdx] / endDemandSeason) * structuralDemandFactor * (1 + microDelta);
      const availabilityRatio =
        (availabilitySeasonality[mIdx] / endAvailabilitySeason) *
        structuralAvailFactor *
        (1 + availMicroDelta);

      const hiringDemandIndex =
        offset === 0
          ? currentDemandAnchor
          : clamp(Math.round(currentDemandAnchor * demandRatio), 14, 98);

      const candidateAvailabilityIndex =
        offset === 0
          ? currentAvailabilityAnchor
          : clamp(Math.round(currentAvailabilityAnchor * availabilityRatio), 14, 96);

      const estimatedOpenRoles =
        offset === 0
          ? baseOpenRoles
          : Math.max(1, Math.round(baseOpenRoles * demandRatio));

      const estimatedAvailableCandidates =
        offset === 0
          ? baseMonthlyTalentPool
          : Math.max(2, Math.round(baseMonthlyTalentPool * availabilityRatio));

      points.push({
        monthKey: `${yr}-${String(mIdx + 1).padStart(2, '0')}`,
        monthLabel,
        fullMonthLabel,
        hiringDemandIndex,
        candidateAvailabilityIndex,
        estimatedOpenRoles,
        estimatedAvailableCandidates,
        marketGapIndex: hiringDemandIndex - candidateAvailabilityIndex,
      });
    }

    const firstPoint = points[0];
    const latestPoint = points[points.length - 1];
    const demandYoYPct =
      firstPoint && firstPoint.hiringDemandIndex > 0
        ? ((latestPoint.hiringDemandIndex - firstPoint.hiringDemandIndex) /
            firstPoint.hiringDemandIndex) *
          100
        : 0;

    const availabilityYoYPct =
      firstPoint && firstPoint.candidateAvailabilityIndex > 0
        ? ((latestPoint.candidateAvailabilityIndex - firstPoint.candidateAvailabilityIndex) /
            firstPoint.candidateAvailabilityIndex) *
          100
        : 0;

    const netSpread =
      latestPoint.hiringDemandIndex - latestPoint.candidateAvailabilityIndex;
    const marketCondition =
      netSpread > 8
        ? 'Candidate-Short'
        : netSpread < -8
        ? 'Talent-Rich'
        : 'Balanced Supply';

    return {
      series: points,
      summary: {
        latestDemandIndex: latestPoint.hiringDemandIndex,
        latestAvailabilityIndex: latestPoint.candidateAvailabilityIndex,
        latestRoles: latestPoint.estimatedOpenRoles,
        latestPool: latestPoint.estimatedAvailableCandidates,
        demandYoYPct,
        availabilityYoYPct,
        marketCondition,
        avgDaysOpen: Math.round(avgDaysOpen),
      },
    };
  }, [companies, activeMap.id, activeMap.params.primaryTitles, country]);

  const demandDeltaFormatted = `${summary.demandYoYPct >= 0 ? '+' : ''}${summary.demandYoYPct.toFixed(1)}%`;
  const availDeltaFormatted = `${summary.availabilityYoYPct >= 0 ? '+' : ''}${summary.availabilityYoYPct.toFixed(1)}%`;

  return (
    <section
      aria-label="12-Month Market Trends"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h3 className="text-sm font-bold text-slate-900">
            Market Trends (12-Month Supply vs. Demand)
          </h3>
          <p className="text-xs text-slate-500 truncate">
            {marketMeta.shortLabel} candidate availability and hiring demand trajectory modeled from{' '}
            <span className="font-mono tabular-nums text-slate-700">{companies.length}</span>{' '}
            mapped employers · avg{' '}
            <span className="font-mono tabular-nums text-slate-700">{summary.avgDaysOpen}d</span>{' '}
            role age
          </p>
        </div>

        {/* Right Controls: Legend + Scale Segmented Control */}
        <div className="flex flex-wrap items-center gap-4 shrink-0">
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-3 h-0.5 bg-teal-700 inline-block" aria-hidden="true" />
              <span>Hiring Demand</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-3 h-0.5 bg-amber-600 inline-block" aria-hidden="true" />
              <span>Candidate Availability</span>
            </span>
          </div>

          <div
            role="group"
            aria-label="Chart scale selector"
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200"
          >
            <button
              type="button"
              onClick={() => setScaleMode('index')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scaleMode === 'index'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Index (0–100)
            </button>
            <button
              type="button"
              onClick={() => setScaleMode('volume')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scaleMode === 'volume'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Est. Roles &amp; Pool
            </button>
          </div>
        </div>
      </div>

      {/* Inline Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 pb-2 border-y border-slate-100">
        <div className="flex items-baseline justify-between sm:justify-start sm:gap-3">
          <span className="text-xs text-slate-500">Current Hiring Demand</span>
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
              {scaleMode === 'index'
                ? `${summary.latestDemandIndex}/100`
                : `${summary.latestRoles.toLocaleString('en-US')} roles`}
            </span>
            <span
              className={`text-xs font-mono tabular-nums ${
                summary.demandYoYPct >= 0 ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              {demandDeltaFormatted} 12m
            </span>
          </div>
        </div>

        <div className="flex items-baseline justify-between sm:justify-start sm:gap-3">
          <span className="text-xs text-slate-500">Candidate Availability</span>
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
              {scaleMode === 'index'
                ? `${summary.latestAvailabilityIndex}/100`
                : `${summary.latestPool.toLocaleString('en-US')} talent`}
            </span>
            <span className="text-xs font-mono tabular-nums text-amber-700">
              {availDeltaFormatted} 12m
            </span>
          </div>
        </div>

        <div className="flex items-baseline justify-between sm:justify-end sm:gap-3">
          <span className="text-xs text-slate-500">Market Tightness</span>
          <span className="text-sm font-semibold text-slate-900">
            {summary.marketCondition}
          </span>
        </div>
      </div>

      {/* Recharts Area Chart */}
      {companies.length === 0 ? (
        <div className="h-[240px] flex items-center justify-center text-xs text-slate-500">
          No visible companies in the current filter selection to model market trends.
        </div>
      ) : (
        <div className="w-full h-[250px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart
              data={series}
              margin={{ top: 10, right: 12, left: -12, bottom: 2 }}
            >
              <defs>
                <linearGradient id="hiringDemandGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0f766e" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#0f766e" stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="candidateAvailGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#d97706" stopOpacity={0.14} />
                  <stop offset="95%" stopColor="#d97706" stopOpacity={0.01} />
                </linearGradient>
              </defs>

              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#e2e8f0"
                vertical={false}
              />

              <XAxis
                dataKey="monthLabel"
                tick={{ fill: '#64748b', fontSize: 11 }}
                axisLine={{ stroke: '#e2e8f0' }}
                tickLine={false}
                tickMargin={8}
              />

              <YAxis
                domain={scaleMode === 'index' ? [0, 100] : ['auto', 'auto']}
                tick={{ fill: '#64748b', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickMargin={8}
                width={46}
              />

              <Tooltip
                content={<CustomTrendsTooltip scaleMode={scaleMode} />}
                cursor={{ stroke: '#cbd5e1', strokeWidth: 1, strokeDasharray: '3 3' }}
              />

              <Area
                type="monotone"
                dataKey={
                  scaleMode === 'index'
                    ? 'candidateAvailabilityIndex'
                    : 'estimatedAvailableCandidates'
                }
                name="Candidate Availability"
                stroke="#d97706"
                strokeWidth={2}
                fill="url(#candidateAvailGradient)"
                activeDot={{ r: 4, fill: '#d97706', stroke: '#ffffff', strokeWidth: 1.5 }}
              />

              <Area
                type="monotone"
                dataKey={
                  scaleMode === 'index' ? 'hiringDemandIndex' : 'estimatedOpenRoles'
                }
                name="Hiring Demand"
                stroke="#0f766e"
                strokeWidth={2.2}
                fill="url(#hiringDemandGradient)"
                activeDot={{ r: 4, fill: '#0f766e', stroke: '#ffffff', strokeWidth: 1.5 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
};
