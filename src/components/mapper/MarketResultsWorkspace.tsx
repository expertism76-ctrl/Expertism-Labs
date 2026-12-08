import React, { useMemo, useState, useEffect } from 'react';
import {
  ArrowDownUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  EyeOff,
  LayoutGrid,
  Loader2,
  PlusCircle,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Table as TableIcon,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  CompanyTier,
  CrmSyncRecord,
  HiringStatus,
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  SavedMarketMap,
  ZohoCrmModule,
} from '../../types/marketMap';
import { BulkCrmProgress } from '../../hooks/useMarketMapper';
import { formatSalaryRange } from '../../utils/marketMapUtils';
import { MarketTrends } from './MarketTrends';

interface MarketResultsWorkspaceProps {
  country: MarketCountry;
  activeMap: SavedMarketMap | null;
  companies: MarketMapCompany[];
  isMapping: boolean;
  isDeepening: boolean;
  mapError: string | null;
  onMapFullMarket: () => void;
  onDeepenMarketSweep: () => void;
  onExportCsv: () => void;
  onSelectCompany: (company: MarketMapCompany) => void;
  isCrmConfigured: boolean;
  crmTargetModule: ZohoCrmModule;
  crmSentByCompany: Record<string, CrmSyncRecord>;
  sendingCrmKeys: Record<string, boolean>;
  bulkCrmProgress: BulkCrmProgress;
  onSendCompanyToCrm: (company: MarketMapCompany) => Promise<{ ok: boolean; error?: string }>;
  onBulkSendToCrm: (companies: MarketMapCompany[]) => Promise<void>;
  onCancelBulkCrm: () => void;
  onOpenApiSettings: () => void;
  isAtsConfigured: boolean;
  isExportingToAts: boolean;
  onExportToAts: (companies: MarketMapCompany[], scopedLabel?: string) => void;
  onOpenAtsModal: (companies?: MarketMapCompany[], scopedLabel?: string) => void;
}

type SortKey = 'urgency' | 'roles' | 'salary' | 'daysOpen' | 'name';

function formatShortSentTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const MarketResultsWorkspace: React.FC<MarketResultsWorkspaceProps> = ({
  country,
  activeMap,
  companies,
  isMapping,
  isDeepening,
  mapError,
  onMapFullMarket,
  onDeepenMarketSweep,
  onExportCsv,
  onSelectCompany,
  isCrmConfigured,
  crmTargetModule,
  crmSentByCompany,
  sendingCrmKeys,
  bulkCrmProgress,
  onSendCompanyToCrm,
  onBulkSendToCrm,
  onCancelBulkCrm,
  onOpenApiSettings,
  isAtsConfigured,
  isExportingToAts,
  onExportToAts,
  onOpenAtsModal,
}) => {
  const effectiveCountry: MarketCountry = activeMap?.params.country || country || 'UK';
  const meta = MARKET_META[effectiveCountry];
  const defaultCurrency = meta.currencyCode;
  const currencySymbol = meta.currencySymbol;
  const searchMeta = MARKET_META[country];
  const [activeResultTab, setActiveResultTab] = useState<'ACTIVE' | 'ESTABLISHED'>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [hiringFilter, setHiringFilter] = useState<'ALL' | HiringStatus>('ALL');
  const [tierFilter, setTierFilter] = useState<'ALL' | CompanyTier>('ALL');
  const [hideClientsDnp, setHideClientsDnp] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('urgency');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [dismissedBulkSummary, setDismissedBulkSummary] = useState(false);

  // Sync tab when hiringFilter is explicitly narrowed
  useEffect(() => {
    if (hiringFilter === 'ACTIVE') setActiveResultTab('ACTIVE');
    else if (hiringFilter === 'ESTABLISHED') setActiveResultTab('ESTABLISHED');
  }, [hiringFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeResultTab, searchQuery, hiringFilter, tierFilter, hideClientsDnp, sortBy, pageSize, activeMap?.id]);

  useEffect(() => {
    setSelectedKeys([]);
  }, [activeMap?.id]);

  useEffect(() => {
    if (bulkCrmProgress.active) {
      setDismissedBulkSummary(false);
    }
  }, [bulkCrmProgress.active]);

  // Summary Telemetry Calculations
  const telemetry = useMemo(() => {
    const visibleBase = hideClientsDnp
      ? companies.filter((c) => !c.isClientDnp)
      : companies;

    const totalCompanies = visibleBase.length;
    const activeCompaniesList = visibleBase.filter((c) => c.hiringStatus === 'ACTIVE');
    const totalLiveOpenRoles = activeCompaniesList.reduce(
      (sum, c) => sum + Math.max(0, c.openRoleCount || 0),
      0
    );

    const annualMidpoints = visibleBase
      .filter((c) => c.compType === 'ANNUAL' && (c.salaryMinGbp || c.salaryMaxGbp))
      .map((c) => {
        const min = c.salaryMinGbp ?? c.salaryMaxGbp ?? 0;
        const max = c.salaryMaxGbp ?? c.salaryMinGbp ?? 0;
        return (min + max) / 2;
      })
      .filter((v) => v > 0);

    const dayRateMidpoints = visibleBase
      .filter((c) => c.compType === 'DAY_RATE' && (c.salaryMinGbp || c.salaryMaxGbp))
      .map((c) => {
        const min = c.salaryMinGbp ?? c.salaryMaxGbp ?? 0;
        const max = c.salaryMaxGbp ?? c.salaryMinGbp ?? 0;
        return (min + max) / 2;
      })
      .filter((v) => v > 0);

    const avgAnnualGbp =
      annualMidpoints.length > 0
        ? Math.round(annualMidpoints.reduce((a, b) => a + b, 0) / annualMidpoints.length)
        : null;
    const avgDayRateGbp =
      dayRateMidpoints.length > 0
        ? Math.round(dayRateMidpoints.reduce((a, b) => a + b, 0) / dayRateMidpoints.length)
        : null;

    const activeRatioPct =
      totalCompanies > 0
        ? Math.round((activeCompaniesList.length / totalCompanies) * 100)
        : 0;
    const rolesPerActive =
      activeCompaniesList.length > 0
        ? (totalLiveOpenRoles / activeCompaniesList.length).toFixed(1)
        : '0.0';

    return {
      totalCompanies,
      activeCount: activeCompaniesList.length,
      establishedCount: totalCompanies - activeCompaniesList.length,
      totalLiveOpenRoles,
      avgAnnualGbp,
      avgDayRateGbp,
      activeRatioPct,
      rolesPerActive,
    };
  }, [companies, hideClientsDnp]);

  // Filtered & sorted rows
  const filteredByCommon = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return companies.filter((c) => {
      if (hideClientsDnp && c.isClientDnp) return false;
      if (tierFilter !== 'ALL' && c.companyTier !== tierFilter) return false;
      if (hiringFilter !== 'ALL' && c.hiringStatus !== hiringFilter) return false;
      if (q) {
        const hay = [
          c.companyName,
          c.region,
          c.sicSector,
          ...c.coreTechStack,
          ...c.exactJobTitlesFound,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [companies, hideClientsDnp, tierFilter, hiringFilter, searchQuery]);

  const tabCounts = useMemo(
    () => ({
      ACTIVE: filteredByCommon.filter((c) => c.hiringStatus === 'ACTIVE').length,
      ESTABLISHED: filteredByCommon.filter((c) => c.hiringStatus === 'ESTABLISHED').length,
    }),
    [filteredByCommon]
  );

  const tabRows = useMemo(() => {
    const subset = filteredByCommon.filter((c) => c.hiringStatus === activeResultTab);
    return [...subset].sort((a, b) => {
      if (sortBy === 'roles') return (b.openRoleCount || 0) - (a.openRoleCount || 0);
      if (sortBy === 'salary') {
        const sa = a.salaryMaxGbp ?? a.salaryMinGbp ?? 0;
        const sb = b.salaryMaxGbp ?? b.salaryMinGbp ?? 0;
        return sb - sa;
      }
      if (sortBy === 'daysOpen') return (b.daysOpen || 0) - (a.daysOpen || 0);
      if (sortBy === 'name') return a.companyName.localeCompare(b.companyName);
      return b.bdUrgencyScore - a.bdUrgencyScore;
    });
  }, [filteredByCommon, activeResultTab, sortBy]);

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(tabRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    if (pageSize === 0) return tabRows;
    const start = (safePage - 1) * pageSize;
    return tabRows.slice(start, start + pageSize);
  }, [tabRows, pageSize, safePage]);

  const selectedKeySet = useMemo(() => new Set(selectedKeys), [selectedKeys]);
  const selectedFilteredCompanies = useMemo(
    () => filteredByCommon.filter((c) => selectedKeySet.has(c.normalizedKey)),
    [filteredByCommon, selectedKeySet]
  );
  const allOnPageSelected =
    paginatedRows.length > 0 &&
    paginatedRows.every((c) => selectedKeySet.has(c.normalizedKey));

  const toggleCompanySelected = (companyKey: string) => {
    setSelectedKeys((prev) =>
      prev.includes(companyKey)
        ? prev.filter((k) => k !== companyKey)
        : [...prev, companyKey]
    );
  };

  const toggleSelectPage = () => {
    if (allOnPageSelected) {
      const pageSet = new Set(paginatedRows.map((c) => c.normalizedKey));
      setSelectedKeys((prev) => prev.filter((k) => !pageSet.has(k)));
    } else {
      setSelectedKeys((prev) =>
        Array.from(new Set([...prev, ...paginatedRows.map((c) => c.normalizedKey)]))
      );
    }
  };

  const renderCrmButton = (c: MarketMapCompany, compact = false) => {
    const isSending = Boolean(sendingCrmKeys[c.normalizedKey]);
    const sentInfo = crmSentByCompany[c.normalizedKey];
    const sentTime = sentInfo ? formatShortSentTime(sentInfo.sentAtUtc) : '';
    return (
      <div className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          disabled={isSending || bulkCrmProgress.active}
          onClick={(e) => {
            e.stopPropagation();
            if (!isCrmConfigured) {
              onOpenApiSettings();
              return;
            }
            void onSendCompanyToCrm(c);
          }}
          title={
            !isCrmConfigured
              ? 'Configure Zoho CRM Webhook in API Settings first'
              : sentInfo
              ? `Re-send to Zoho CRM (${crmTargetModule}) · Last sent ${new Date(
                  sentInfo.sentAtUtc
                ).toLocaleString('en-GB')}`
              : `Send ${c.companyName} & decision-makers to Zoho CRM (${crmTargetModule})`
          }
          className={`${
            compact ? 'h-7 px-2' : 'h-7 px-2.5'
          } rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60 ${
            sentInfo
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
              : 'bg-white border-slate-300 text-slate-700 hover:border-teal-700 hover:text-teal-900 hover:bg-teal-50'
          }`}
        >
          {isSending ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-teal-700" />
              <span>Sending...</span>
            </>
          ) : sentInfo ? (
            <>
              <Check className="w-3 h-3 text-emerald-700" />
              <span>Sent</span>
              {sentTime && (
                <span className="font-mono text-[10px] opacity-80 tabular-nums">
                  {sentTime}
                </span>
              )}
            </>
          ) : (
            <>
              <Send className="w-3 h-3" />
              <span>Send to CRM</span>
            </>
          )}
        </button>
      </div>
    );
  };

  // Loading Skeleton during initial sweep
  if (isMapping) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Loader2 className="w-4 h-4 text-teal-700 animate-spin" />
              <span>
                {country === 'ZA'
                  ? 'Executing parallel South African market sweeps (Adzuna ZA & multi-segment Gemini passes)...'
                  : 'Executing parallel UK market sweeps (Adzuna UK, Companies House & multi-segment Gemini passes)...'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Deduplicating employers across Enterprise, Scale-up, Startup, and Consultancy tiers for full addressable market coverage.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>

        <div className="space-y-2">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((row) => (
            <div key={row} className="h-10 rounded bg-slate-100 animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  // Empty State (before first sweep)
  if (!activeMap || companies.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
        <div className="max-w-lg mx-auto space-y-2">
          <h3 className="text-lg font-bold text-slate-900">
            Ready to Map Your Niche {searchMeta.shortLabel} Tech Market
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            {country === 'ZA'
              ? 'Configure your target South African hubs, job titles, stack, and seniority above, then run an exhaustive 3-pass market sweep combining live Adzuna ZA vacancies and South African employer intelligence.'
              : 'Configure your target UK regions, job titles, stack, and seniority above, then run an exhaustive 3-pass market sweep combining live Adzuna UK vacancies, UK Companies House SIC records, and Gemini market intelligence.'}
          </p>
          {mapError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 text-left mt-3">
              {mapError}
            </div>
          )}
        </div>
        <div>
          <button
            type="button"
            onClick={onMapFullMarket}
            className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Map Full Market
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Full Market Results Workspace" className="space-y-5">
      {mapError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {mapError}
        </div>
      )}

      {/* Top Summary Telemetry Strip (Flat hairline grid, tabular numerals) */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            Total Addressable Companies Found
          </div>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {telemetry.totalCompanies}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {telemetry.activeCount} active · {telemetry.establishedCount} established
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Total Live Open Roles</div>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {telemetry.totalLiveOpenRoles}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              across {telemetry.activeCount} hiring employers
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            Average {defaultCurrency} Salary / Day Rate
          </div>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {telemetry.avgAnnualGbp !== null
                ? `${currencySymbol}${telemetry.avgAnnualGbp.toLocaleString('en-US')}`
                : telemetry.avgDayRateGbp !== null
                ? `${currencySymbol}${telemetry.avgDayRateGbp.toLocaleString('en-US')}/day`
                : 'Undisclosed'}
            </span>
            {telemetry.avgDayRateGbp !== null && telemetry.avgAnnualGbp !== null && (
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {currencySymbol}{telemetry.avgDayRateGbp.toLocaleString('en-US')}/day avg
              </span>
            )}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Market Saturation Ratio</div>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-teal-800 font-mono tabular-nums">
              {telemetry.activeRatioPct}%
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              active · {telemetry.rolesPerActive} roles/employer
            </span>
          </div>
        </div>
      </div>

      {/* 12-Month Market Trends (Recharts Supply vs Demand) */}
      <MarketTrends
        companies={filteredByCommon}
        activeMap={activeMap}
        country={effectiveCountry}
      />

      {/* Main Workspace Surface */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Tabs + Export Bar */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => {
                setActiveResultTab('ACTIVE');
                if (hiringFilter === 'ESTABLISHED') setHiringFilter('ALL');
              }}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                activeResultTab === 'ACTIVE'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Actively Hiring Now ({tabCounts.ACTIVE})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveResultTab('ESTABLISHED');
                if (hiringFilter === 'ACTIVE') setHiringFilter('ALL');
              }}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                activeResultTab === 'ESTABLISHED'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Established Talent Footprint ({tabCounts.ESTABLISHED})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedFilteredCompanies.length > 0 ? (
              <>
                <button
                  type="button"
                  disabled={bulkCrmProgress.active}
                  onClick={() => {
                    if (!isCrmConfigured) {
                      onOpenApiSettings();
                      return;
                    }
                    setDismissedBulkSummary(false);
                    void onBulkSendToCrm(selectedFilteredCompanies);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer tabular-nums"
                >
                  {bulkCrmProgress.active ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Send Selected to CRM ({selectedFilteredCompanies.length})
                  </span>
                </button>
                <button
                  type="button"
                  disabled={bulkCrmProgress.active}
                  onClick={() => setSelectedKeys([])}
                  className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 cursor-pointer whitespace-nowrap"
                >
                  Clear ({selectedFilteredCompanies.length})
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={bulkCrmProgress.active || tabRows.length === 0}
                onClick={() => {
                  if (!isCrmConfigured) {
                    onOpenApiSettings();
                    return;
                  }
                  setDismissedBulkSummary(false);
                  void onBulkSendToCrm(tabRows);
                }}
                title={
                  isCrmConfigured
                    ? `Send all ${tabRows.length} currently filtered companies in this tab to Zoho CRM (${crmTargetModule})`
                    : 'Configure Zoho CRM Webhook in API Settings first'
                }
                className="h-9 px-3.5 rounded-lg border border-teal-700 bg-teal-50 hover:bg-teal-100 disabled:opacity-50 text-xs font-semibold text-teal-900 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer tabular-nums disabled:cursor-not-allowed"
              >
                {bulkCrmProgress.active ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>Send Filtered to CRM ({tabRows.length})</span>
              </button>
            )}

            <div className="inline-flex items-center rounded-lg overflow-hidden shadow-xs shrink-0">
              <button
                type="button"
                disabled={
                  isExportingToAts ||
                  (selectedFilteredCompanies.length === 0 && companies.length === 0)
                }
                onClick={() => {
                  if (selectedFilteredCompanies.length > 0) {
                    onExportToAts(
                      selectedFilteredCompanies,
                      `Selected (${selectedFilteredCompanies.length})`
                    );
                  } else {
                    onExportToAts(companies, `Full Map (${companies.length})`);
                  }
                }}
                title={
                  isAtsConfigured
                    ? 'Publish companies, contact people, and job leads to Expertism_ATS'
                    : 'Configure Expertism_ATS URL and publish job leads'
                }
                className="h-9 px-3.5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer tabular-nums disabled:cursor-not-allowed"
              >
                {isExportingToAts ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="w-3.5 h-3.5" />
                )}
                <span>
                  {isExportingToAts
                    ? 'Exporting to ATS...'
                    : selectedFilteredCompanies.length > 0
                    ? `Export Selected to ATS (${selectedFilteredCompanies.length})`
                    : `Export to ATS (${companies.length})`}
                </span>
              </button>
              <button
                type="button"
                disabled={companies.length === 0}
                onClick={() =>
                  onOpenAtsModal(
                    selectedFilteredCompanies.length > 0
                      ? selectedFilteredCompanies
                      : undefined,
                    selectedFilteredCompanies.length > 0
                      ? `Selected (${selectedFilteredCompanies.length})`
                      : undefined
                  )
                }
                aria-label="Configure Expertism_ATS Export"
                title="Preview leads, configure Expertism_ATS URL, or download JSON"
                className="h-9 px-2 border-l border-teal-600 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:border-slate-300 disabled:text-slate-400 text-white inline-flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={onExportCsv}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Full Market CSV</span>
            </button>

            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="Table view"
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                <TableIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-label="Card view"
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Instant Filter Bar */}
        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Filter by company name, stack, title, or ${meta.shortLabel} hub...`}
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
            />
          </div>

          <select
            aria-label="Filter by Hiring Status"
            value={hiringFilter}
            onChange={(e) => setHiringFilter(e.target.value as 'ALL' | HiringStatus)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-teal-700"
          >
            <option value="ALL">Hiring Status: All</option>
            <option value="ACTIVE">Actively Hiring Now</option>
            <option value="ESTABLISHED">Established Talent Footprint</option>
          </select>

          <select
            aria-label="Filter by Company Tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as 'ALL' | CompanyTier)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-teal-700"
          >
            <option value="ALL">Company Tier: All</option>
            <option value="Enterprise">Enterprise</option>
            <option value="Scale-up">Scale-up</option>
            <option value="Startup">Startup</option>
            <option value="Consultancy">Consultancy</option>
          </select>

          <div className="inline-flex items-center gap-1.5">
            <ArrowDownUp className="w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Sort results"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-teal-700"
            >
              <option value="urgency">Sort: BD Urgency</option>
              <option value="roles">Sort: Open Roles</option>
              <option value="salary">Sort: Salary / Rate</option>
              <option value="daysOpen">Sort: Days Open</option>
              <option value="name">Sort: Company Name</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setHideClientsDnp((v) => !v)}
            className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              hideClientsDnp
                ? 'bg-red-50 border-red-300 text-red-800'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Hide Client (Do Not Poach)</span>
          </button>
        </div>

        {/* Sequential Bulk Zoho CRM Progress & Summary Banner */}
        {(bulkCrmProgress.active ||
          (!dismissedBulkSummary && bulkCrmProgress.summaryMessage)) && (
          <div className="px-5 py-3 border-b border-slate-200 bg-teal-50/70 space-y-2">
            {bulkCrmProgress.active ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-teal-900 tabular-nums">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                    <span>
                      Sending {Math.min(bulkCrmProgress.total, bulkCrmProgress.completed + 1)} of{' '}
                      {bulkCrmProgress.total} to Zoho CRM ({crmTargetModule})
                      {bulkCrmProgress.currentCompanyName
                        ? ` — ${bulkCrmProgress.currentCompanyName}`
                        : '...'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-teal-800 tabular-nums">
                      {bulkCrmProgress.succeeded} sent
                      {bulkCrmProgress.failed > 0 ? ` · ${bulkCrmProgress.failed} failed` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={onCancelBulkCrm}
                      className="h-6 px-2 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      Stop
                    </button>
                  </div>
                </div>
                <div className="w-full h-1.5 bg-teal-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-700 transition-all duration-200"
                    style={{
                      width: `${Math.round(
                        (bulkCrmProgress.completed / Math.max(1, bulkCrmProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 tabular-nums">
                  {bulkCrmProgress.summaryMessage}
                </span>
                <button
                  type="button"
                  onClick={() => setDismissedBulkSummary(true)}
                  aria-label="Dismiss CRM export summary"
                  className="p-1 rounded text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Results Table or Cards */}
        {paginatedRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              No companies match the active filters in this tab.
            </p>
            <p className="text-xs text-slate-500">
              Try clearing your search or tier filter, switching to the other hiring tab, or deepening the market sweep below.
            </p>
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto">
            {activeResultTab === 'ACTIVE' ? (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/50 text-xs font-semibold text-slate-600">
                    <th className="py-3 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all companies on page"
                        checked={allOnPageSelected}
                        onChange={toggleSelectPage}
                        className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-3">Company Name</th>
                    <th className="py-3 px-3">Company Tier</th>
                    <th className="py-3 px-3 text-right">Open Roles</th>
                    <th className="py-3 px-3">Exact Job Titles Found</th>
                    <th className="py-3 px-3 text-right">Salary / Rate ({defaultCurrency})</th>
                    <th className="py-3 px-3 text-right">Days Open</th>
                    <th className="py-3 px-3 text-right">BD Urgency</th>
                    <th className="py-3 pl-3 pr-4 text-right">CRM Export</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedRows.map((c) => {
                    const isChecked = selectedKeySet.has(c.normalizedKey);
                    return (
                      <tr
                        key={c.id}
                        onClick={() => onSelectCompany(c)}
                        className={`hover:bg-teal-50/40 transition-colors cursor-pointer group ${
                          isChecked ? 'bg-teal-50/30' : ''
                        }`}
                      >
                        <td
                          className="py-3 pl-4 pr-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${c.companyName}`}
                            checked={isChecked}
                            onChange={() => toggleCompanySelected(c.normalizedKey)}
                            className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900 group-hover:text-teal-800 flex items-center gap-2">
                            <span>{c.companyName}</span>
                            {c.isClientDnp && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Client DNP
                              </span>
                            )}
                            <ExternalLink className="w-3 h-3 text-slate-300 group-hover:text-teal-700 shrink-0" />
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {c.region} · {c.domain}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {c.companyTier}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {c.openRoleCount}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 max-w-xs">
                          {c.exactJobTitlesFound.length > 0
                            ? c.exactJobTitlesFound.slice(0, 3).join(' · ')
                            : 'Engineering openings'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                          {formatSalaryRange(
                            c.salaryMinGbp,
                            c.salaryMaxGbp,
                            c.compType,
                            c.currency || defaultCurrency
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {c.daysOpen !== null ? `${c.daysOpen}d` : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap">
                          <span
                            className={
                              c.bdUrgencyScore >= 80
                                ? 'text-teal-800'
                                : c.bdUrgencyScore >= 60
                                ? 'text-amber-700'
                                : 'text-slate-600'
                            }
                          >
                            {c.bdUrgencyScore}/100
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          {renderCrmButton(c, true)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/50 text-xs font-semibold text-slate-600">
                    <th className="py-3 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all companies on page"
                        checked={allOnPageSelected}
                        onChange={toggleSelectPage}
                        className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-3">Company Name</th>
                    <th className="py-3 px-3">Company Tier</th>
                    <th className="py-3 px-3">Core Tech Stack</th>
                    <th className="py-3 px-3 whitespace-nowrap">Est. Eng Team Size</th>
                    <th className="py-3 px-3">SIC Sector</th>
                    <th className="py-3 px-3">Headhunting / MPC Angle</th>
                    <th className="py-3 pl-3 pr-4 text-right">CRM Export</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedRows.map((c) => {
                    const isChecked = selectedKeySet.has(c.normalizedKey);
                    return (
                      <tr
                        key={c.id}
                        onClick={() => onSelectCompany(c)}
                        className={`hover:bg-teal-50/40 transition-colors cursor-pointer group ${
                          isChecked ? 'bg-teal-50/30' : ''
                        }`}
                      >
                        <td
                          className="py-3 pl-4 pr-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${c.companyName}`}
                            checked={isChecked}
                            onChange={() => toggleCompanySelected(c.normalizedKey)}
                            className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900 group-hover:text-teal-800 flex items-center gap-2">
                            <span>{c.companyName}</span>
                            {c.isClientDnp && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Client DNP
                              </span>
                            )}
                            <ExternalLink className="w-3 h-3 text-slate-300 group-hover:text-teal-700 shrink-0" />
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {c.region} · {c.domain}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {c.companyTier}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 max-w-xs">
                          {c.coreTechStack.join(' · ')}
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-slate-800 tabular-nums whitespace-nowrap">
                          {c.estimatedEngTeamSize}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 max-w-[180px]">
                          {c.sicSector}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 max-w-sm leading-relaxed">
                          {c.headhuntingAngle}
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          {renderCrmButton(c, true)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          /* Card View */
          <div className="p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {paginatedRows.map((c) => {
              const isChecked = selectedKeySet.has(c.normalizedKey);
              return (
                <div
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectCompany(c)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectCompany(c);
                    }
                  }}
                  className={`text-left p-4 rounded-xl border bg-white hover:border-teal-600 transition-colors flex flex-col justify-between gap-3 cursor-pointer ${
                    isChecked ? 'border-teal-700 bg-teal-50/20' : 'border-slate-200'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          aria-label={`Select ${c.companyName}`}
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleCompanySelected(c.normalizedKey)}
                          className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 truncate">
                            {c.companyName}
                          </h3>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {c.companyTier} · {c.region} · {c.domain}
                          </div>
                        </div>
                      </div>
                      {c.hiringStatus === 'ACTIVE' ? (
                        <span className="text-xs font-mono font-bold text-teal-800 tabular-nums shrink-0">
                          {c.bdUrgencyScore}/100
                        </span>
                      ) : (
                        <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                          {c.estimatedEngTeamSize}
                        </span>
                      )}
                    </div>

                    {c.isClientDnp && (
                      <div className="text-xs font-semibold text-red-700 flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Client — Do Not Poach</span>
                      </div>
                    )}

                    {activeResultTab === 'ACTIVE' ? (
                      <div className="text-xs text-slate-700 space-y-1">
                        <div className="font-medium text-slate-900 tabular-nums">
                          {c.openRoleCount} open roles ·{' '}
                          {formatSalaryRange(
                            c.salaryMinGbp,
                            c.salaryMaxGbp,
                            c.compType,
                            c.currency || defaultCurrency
                          )}
                          {c.daysOpen !== null ? ` · ${c.daysOpen}d open` : ''}
                        </div>
                        <div className="text-slate-600 line-clamp-2">
                          {c.exactJobTitlesFound.join(' · ') || 'Active engineering roles'}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-700 space-y-1">
                        <div className="text-slate-900 font-medium">
                          {c.coreTechStack.join(' · ')}
                        </div>
                        <div className="text-slate-600 line-clamp-2">{c.headhuntingAngle}</div>
                      </div>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-teal-800 inline-flex items-center gap-1">
                      <span>View Intel</span>
                      <ExternalLink className="w-3 h-3" />
                    </span>
                    {renderCrmButton(c)}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination & Deepen Market Sweep Footer */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
            <span>
              Showing {paginatedRows.length} of {tabRows.length} companies in tab (
              {companies.length} total mapped)
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="h-8 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-700"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={0}>Show all</option>
            </select>

            {totalPages > 1 && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono">
                  {safePage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onDeepenMarketSweep}
            disabled={isDeepening}
            className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            {isDeepening ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <PlusCircle className="w-4 h-4" />
            )}
            <span>
              {isDeepening
                ? 'Sweeping Next Market Tier...'
                : 'Deepen Market Sweep (+25 More Companies)'}
            </span>
          </button>
        </div>
      </div>

      {/* Provenance Summary */}
      {activeMap.sweepMetadata.passesExecuted.length > 0 && (
        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
          <span className="font-semibold text-slate-700">Sources:</span>
          <span>{activeMap.sweepMetadata.passesExecuted.join(' · ')}</span>
          {activeMap.sweepMetadata.deepenRounds > 0 && (
            <span className="font-mono tabular-nums">
              · Deepen rounds: {activeMap.sweepMetadata.deepenRounds}
            </span>
          )}
        </div>
      )}
    </section>
  );
};
