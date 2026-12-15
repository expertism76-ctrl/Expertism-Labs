import React from 'react';
import { Download, Loader2, Settings, SlidersHorizontal, UploadCloud } from 'lucide-react';
import { MarketCountry } from '../../types/marketMap';

export type MapperTab = 'mapper' | 'contacts' | 'saved' | 'sources';

interface TopBarProps {
  activeTab: MapperTab;
  setActiveTab: (tab: MapperTab) => void;
  country: MarketCountry;
  onSwitchCountry: (country: MarketCountry) => void;
  savedCount: number;
  contactsCount?: number;
  hasActiveCompanies: boolean;
  isCrmConfigured: boolean;
  isAtsConfigured: boolean;
  isExportingToAts: boolean;
  onOpenApiSettings: () => void;
  onOpenAtsModal: () => void;
  onExportToAts: () => void;
  onExportCsv: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  setActiveTab,
  country,
  onSwitchCountry,
  savedCount,
  contactsCount = 0,
  hasActiveCompanies,
  isCrmConfigured,
  isAtsConfigured,
  isExportingToAts,
  onOpenApiSettings,
  onOpenAtsModal,
  onExportToAts,
  onExportCsv,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('mapper')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded"
        >
          Expertism Mapper
        </button>

        {/* Zone 2: Clean text navigation links */}
        <nav className="flex items-center gap-6 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('mapper')}
            className={`py-2 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'mapper'
                ? 'border-teal-700 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Market Mapper
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('contacts')}
            className={`py-2 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer tabular-nums ${
              activeTab === 'contacts'
                ? 'border-teal-700 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Contacts Database{contactsCount > 0 ? ` (${contactsCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`py-2 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer tabular-nums ${
              activeTab === 'saved'
                ? 'border-teal-700 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Saved Maps ({savedCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sources')}
            className={`py-2 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'sources'
                ? 'border-teal-700 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Data Sources
          </button>
        </nav>

        {/* Zone 3: Market Switcher + API Settings + Export to ATS + CSV Export */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Target Market Country"
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
          >
            <button
              type="button"
              onClick={() => onSwitchCountry('UK')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                country === 'UK'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              UK (£)
            </button>
            <button
              type="button"
              onClick={() => onSwitchCountry('ZA')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                country === 'ZA'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              South Africa (R)
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenApiSettings}
            title={
              isCrmConfigured
                ? 'API & Zoho CRM Settings (Webhook Configured)'
                : 'API & Zoho CRM Settings (Configure Webhook)'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isCrmConfigured
                ? 'bg-teal-50 border-teal-700 text-teal-900 hover:bg-teal-100'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">API Settings</span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                isCrmConfigured
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {isCrmConfigured ? 'CRM ✓' : 'CRM'}
            </span>
          </button>

          <div className="inline-flex items-center rounded-lg overflow-hidden shadow-xs shrink-0">
            <button
              type="button"
              onClick={onExportToAts}
              disabled={!hasActiveCompanies || isExportingToAts}
              title={
                isAtsConfigured
                  ? 'Publish map companies, contact people, and job leads to Expertism_ATS'
                  : 'Configure Expertism_ATS URL and publish map leads'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
            >
              {isExportingToAts ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UploadCloud className="w-3.5 h-3.5" />
              )}
              <span>{isExportingToAts ? 'Exporting...' : 'Export to ATS'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenAtsModal}
              disabled={!hasActiveCompanies}
              aria-label="Configure Expertism_ATS Export"
              title="Configure Expertism_ATS endpoint or download JSON lead bundle"
              className="inline-flex items-center justify-center px-2 py-2 border-l border-teal-600 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:border-slate-300 disabled:text-slate-400 text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={!hasActiveCompanies}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Export CSV</span>
          </button>
        </div>
      </div>
    </header>
  );
};
