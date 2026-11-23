import React, { useState } from 'react';
import { Toaster } from 'sonner';
import { TopBar, MapperTab } from './components/mapper/TopBar';
import { SearchParameterBar } from './components/mapper/SearchParameterBar';
import { BooleanExpansionPanel } from './components/mapper/BooleanExpansionPanel';
import { MarketResultsWorkspace } from './components/mapper/MarketResultsWorkspace';
import { CompanyDrillDownDrawer } from './components/mapper/CompanyDrillDownDrawer';
import { SavedMapsView } from './components/mapper/SavedMapsView';
import { DataSourcesView } from './components/mapper/DataSourcesView';
import { useMarketMapper } from './hooks/useMarketMapper';
import { MarketMapCompany } from './types/marketMap';

export default function App() {
  const [activeTab, setActiveTab] = useState<MapperTab>('mapper');
  const [selectedCompanyKey, setSelectedCompanyKey] = useState<string | null>(null);

  const {
    savedMaps,
    activeMap,
    activeCompanies,
    params,
    setParams,
    expandedTitles,
    activeExpandedTitles,
    isExpanding,
    isMapping,
    isDeepening,
    isSyncingSupabase,
    mapError,
    clientDnpCount,
    switchCountry,
    expandTitles,
    mapFullMarket,
    deepenMarketSweep,
    toggleExpandedTitle,
    addCustomExpandedTitle,
    toggleClientDnp,
    selectSavedMap,
    deleteSavedMap,
    renameSavedMap,
    exportActiveCsv,
    syncActiveMapToSupabase,
  } = useMarketMapper();

  const country = params.country || 'UK';

  const selectedCompany: MarketMapCompany | null = selectedCompanyKey
    ? activeCompanies.find((c) => c.normalizedKey === selectedCompanyKey) || null
    : null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans antialiased">
      <TopBar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        country={country}
        onSwitchCountry={switchCountry}
        savedCount={savedMaps.length}
        hasActiveCompanies={activeCompanies.length > 0}
        onExportCsv={exportActiveCsv}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {activeTab === 'mapper' && (
          <>
            <SearchParameterBar
              params={params}
              setParams={setParams}
              onSwitchCountry={switchCountry}
              isMapping={isMapping}
              onMapFullMarket={() => void mapFullMarket()}
            />

            <BooleanExpansionPanel
              country={country}
              expandedTitles={expandedTitles}
              activeExpandedTitles={activeExpandedTitles}
              skills={params.skills}
              regions={params.regions}
              isExpanding={isExpanding}
              onToggleTitle={toggleExpandedTitle}
              onAddCustomTitle={addCustomExpandedTitle}
              onReExpand={() => void expandTitles()}
            />

            <MarketResultsWorkspace
              country={country}
              activeMap={activeMap}
              companies={activeCompanies}
              isMapping={isMapping}
              isDeepening={isDeepening}
              mapError={mapError}
              onMapFullMarket={() => void mapFullMarket()}
              onDeepenMarketSweep={() => void deepenMarketSweep()}
              onExportCsv={exportActiveCsv}
              onSelectCompany={(company) => setSelectedCompanyKey(company.normalizedKey)}
            />
          </>
        )}

        {activeTab === 'saved' && (
          <SavedMapsView
            savedMaps={savedMaps}
            activeMapId={activeMap?.id || null}
            clientDnpCount={clientDnpCount}
            isSyncingSupabase={isSyncingSupabase}
            onSelectMap={selectSavedMap}
            onRenameMap={renameSavedMap}
            onDeleteMap={deleteSavedMap}
            onSyncActiveSupabase={() => void syncActiveMapToSupabase()}
            onNavigateToMapper={() => setActiveTab('mapper')}
          />
        )}

        {activeTab === 'sources' && <DataSourcesView />}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Expertism 360 Niche Recruitment Market Mapper ·{' '}
            {country === 'ZA' ? 'South Africa (ZAR)' : 'UK (GBP)'} Technology Market
          </span>
          <span>
            {country === 'ZA'
              ? 'Live Adzuna ZA & Multi-Segment Market Sweeps'
              : 'Live Adzuna UK, Companies House & Multi-Segment Market Sweeps'}
          </span>
        </div>
      </footer>

      <CompanyDrillDownDrawer
        company={selectedCompany}
        searchParams={activeMap?.params || params}
        expandedTitles={activeExpandedTitles}
        onClose={() => setSelectedCompanyKey(null)}
        onToggleClientDnp={toggleClientDnp}
      />

      <Toaster theme="light" richColors position="bottom-right" />
    </div>
  );
}
