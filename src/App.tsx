import React, { useMemo, useState } from 'react';
import { Toaster } from 'sonner';
import { TopBar, MapperTab } from './components/mapper/TopBar';
import { ApiSettingsModal } from './components/mapper/ApiSettingsModal';
import { ExportToAtsModal } from './components/mapper/ExportToAtsModal';
import { MarketPresetsBar } from './components/mapper/MarketPresetsBar';
import { SearchParameterBar } from './components/mapper/SearchParameterBar';
import { BooleanExpansionPanel } from './components/mapper/BooleanExpansionPanel';
import { MarketResultsWorkspace } from './components/mapper/MarketResultsWorkspace';
import { ContactsDatabaseView } from './components/mapper/ContactsDatabaseView';
import { CompanyDrillDownDrawer } from './components/mapper/CompanyDrillDownDrawer';
import { SavedMapsView } from './components/mapper/SavedMapsView';
import { DataSourcesView } from './components/mapper/DataSourcesView';
import { useMarketMapper } from './hooks/useMarketMapper';
import { MarketMapCompany, RestructuredLeadBundle } from './types/marketMap';
import { restructureCompaniesForAts } from './utils/atsLeadRestructurer';

export default function App() {
  const [activeTab, setActiveTab] = useState<MapperTab>('mapper');
  const [selectedCompanyKey, setSelectedCompanyKey] = useState<string | null>(null);
  const [isApiSettingsOpen, setIsApiSettingsOpen] = useState(false);
  const [atsModalState, setAtsModalState] = useState<{
    isOpen: boolean;
    scopedCompanies: MarketMapCompany[] | null;
    scopedLabel: string | null;
    initialBundle: RestructuredLeadBundle | null;
    initialNotice: string | null;
  }>({
    isOpen: false,
    scopedCompanies: null,
    scopedLabel: null,
    initialBundle: null,
    initialNotice: null,
  });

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
    decisionMakerIntelByCompany,
    saveCompanyDmIntel,
    updateCompanyDmIntelMeta,
    updateDecisionMakerField,
    addDecisionMakerRecord,
    updateCompanyRecord,
    applyEnrichmentBatch,
    enrichTargetCompanies,
    presets,
    activePresetId,
    deletedBuiltinCount,
    applyPreset,
    applyAllPresetsAsOne,
    applyVerticalCategory,
    createPreset,
    updatePreset,
    deletePreset,
    restoreBuiltInPresets,
    crmSettings,
    updateCrmSettings,
    resetCrmSettings,
    crmSentByCompany,
    sendingCrmKeys,
    bulkCrmProgress,
    sendCompanyToCrm,
    bulkSendToCrm,
    cancelBulkSendToCrm,
    atsSettings,
    updateAtsSettings,
    resetAtsSettings,
    lastAtsExport,
    atsSentByCompany,
    isExportingToAts,
    outreachByCompany,
    saveCompanyOutreachPack,
    buildTransferEnvelopeForCompanies,
    buildAtsPayloadForCompanies,
    sendToAtsWindow,
    publishMapToAts,
    publishBatchedToAts,
    publishBatchedToCrm,
    exportCompaniesToAts,
  } = useMarketMapper();

  const country = params.country || 'UK';
  const isCrmConfigured = Boolean(crmSettings.webhookUrl.trim());
  const isAtsConfigured = Boolean(atsSettings.appOrEndpointUrl.trim());

  const openAtsModal = (
    scopedCompanies?: MarketMapCompany[],
    scopedLabel?: string,
    initialBundle?: RestructuredLeadBundle | null,
    initialNotice?: string | null
  ) => {
    setAtsModalState({
      isOpen: true,
      scopedCompanies: scopedCompanies && scopedCompanies.length > 0 ? scopedCompanies : null,
      scopedLabel: scopedLabel || null,
      initialBundle: initialBundle || null,
      initialNotice: initialNotice || null,
    });
  };

  const handleExportToAts = async (
    targetCompanies: MarketMapCompany[],
    scopedLabel?: string
  ) => {
    const res = await exportCompaniesToAts(targetCompanies, scopedLabel);
    if (res.needsModal) {
      openAtsModal(targetCompanies, scopedLabel, res.bundle || null, res.notice || null);
    }
  };

  const selectedCompany: MarketMapCompany | null = selectedCompanyKey
    ? activeCompanies.find((c) => c.normalizedKey === selectedCompanyKey) || null
    : null;

  const contactsCount = useMemo(
    () =>
      restructureCompaniesForAts({
        activeMap,
        companies: activeCompanies,
        decisionMakerIntelByCompany,
        searchParams: activeMap?.params || params,
      }).summary.contactCount,
    [activeMap, activeCompanies, decisionMakerIntelByCompany, params]
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans antialiased">
      <TopBar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        country={country}
        onSwitchCountry={switchCountry}
        savedCount={savedMaps.length}
        contactsCount={contactsCount}
        hasActiveCompanies={activeCompanies.length > 0}
        isCrmConfigured={isCrmConfigured}
        isAtsConfigured={isAtsConfigured}
        isExportingToAts={isExportingToAts}
        onOpenApiSettings={() => setIsApiSettingsOpen(true)}
        onOpenAtsModal={() => openAtsModal()}
        onExportToAts={() =>
          void handleExportToAts(activeCompanies, `Full Map (${activeCompanies.length})`)
        }
        onExportCsv={exportActiveCsv}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {activeTab === 'mapper' && (
          <>
            <MarketPresetsBar
              presets={presets}
              activePresetId={activePresetId}
              deletedBuiltinCount={deletedBuiltinCount}
              currentParams={params}
              activeExpandedCount={activeExpandedTitles.length}
              isMapping={isMapping}
              onApplyPreset={applyPreset}
              onApplyAllPresets={applyAllPresetsAsOne}
              onApplyCategoryPreset={applyVerticalCategory}
              onCreatePreset={createPreset}
              onUpdatePreset={updatePreset}
              onDeletePreset={deletePreset}
              onRestoreBuiltIns={restoreBuiltInPresets}
            />

            <SearchParameterBar
              params={params}
              setParams={setParams}
              onSwitchCountry={switchCountry}
              isMapping={isMapping}
              onMapFullMarket={() => void mapFullMarket()}
              presets={presets}
              onApplyAllPresets={applyAllPresetsAsOne}
              onApplyCategoryPreset={applyVerticalCategory}
            />

            <BooleanExpansionPanel
              country={country}
              expandedTitles={expandedTitles}
              activeExpandedTitles={activeExpandedTitles}
              skills={params.skills}
              skillsBoolean={params.skillsBoolean}
              skillsInputMode={params.skillsInputMode}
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
              isCrmConfigured={isCrmConfigured}
              crmTargetModule={crmSettings.targetModule}
              crmSentByCompany={crmSentByCompany}
              sendingCrmKeys={sendingCrmKeys}
              bulkCrmProgress={bulkCrmProgress}
              onSendCompanyToCrm={(company) =>
                sendCompanyToCrm(company, {
                  onMissingConfig: () => setIsApiSettingsOpen(true),
                })
              }
              onBulkSendToCrm={(targets) =>
                bulkSendToCrm(targets, {
                  onMissingConfig: () => setIsApiSettingsOpen(true),
                })
              }
              onCancelBulkCrm={cancelBulkSendToCrm}
              onOpenApiSettings={() => setIsApiSettingsOpen(true)}
              isAtsConfigured={isAtsConfigured}
              isExportingToAts={isExportingToAts}
              onExportToAts={(targets, label) => void handleExportToAts(targets, label)}
              onOpenAtsModal={(targets, label) => openAtsModal(targets, label)}
            />
          </>
        )}

        {activeTab === 'contacts' && (
          <ContactsDatabaseView
            country={country}
            activeMap={activeMap}
            companies={activeCompanies}
            searchParams={activeMap?.params || params}
            expandedTitles={activeExpandedTitles}
            decisionMakerIntelByCompany={decisionMakerIntelByCompany}
            isSyncingSupabase={isSyncingSupabase}
            onSelectCompany={(companyKey) => setSelectedCompanyKey(companyKey)}
            onUpdateDecisionMaker={updateDecisionMakerField}
            onEnrichTargetCompanies={enrichTargetCompanies}
            onSyncSupabase={() => syncActiveMapToSupabase({ silent: false })}
            onOpenAtsModal={(targets, label) => openAtsModal(targets, label)}
            onNavigateToMapper={() => setActiveTab('mapper')}
          />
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
        cachedIntel={
          selectedCompany ? decisionMakerIntelByCompany[selectedCompany.normalizedKey] || null : null
        }
        onSaveIntel={saveCompanyDmIntel}
        onUpdateIntelMeta={updateCompanyDmIntelMeta}
        onUpdateDecisionMaker={updateDecisionMakerField}
        onAddDecisionMaker={addDecisionMakerRecord}
        onUpdateCompany={updateCompanyRecord}
        onClose={() => setSelectedCompanyKey(null)}
        onToggleClientDnp={toggleClientDnp}
        isCrmConfigured={isCrmConfigured}
        crmTargetModule={crmSettings.targetModule}
        crmSentRecord={
          selectedCompany ? crmSentByCompany[selectedCompany.normalizedKey] || null : null
        }
        isSendingToCrm={
          selectedCompany ? Boolean(sendingCrmKeys[selectedCompany.normalizedKey]) : false
        }
        onSendToCrm={(company) =>
          sendCompanyToCrm(company, {
            onMissingConfig: () => setIsApiSettingsOpen(true),
          })
        }
        onOpenApiSettings={() => setIsApiSettingsOpen(true)}
        isAtsConfigured={isAtsConfigured}
        atsSentRecord={
          selectedCompany ? atsSentByCompany[selectedCompany.normalizedKey] || null : null
        }
        isExportingToAts={isExportingToAts}
        onExportCompanyToAts={(company) =>
          void handleExportToAts([company], company.companyName)
        }
        cachedOutreach={
          selectedCompany ? outreachByCompany[selectedCompany.normalizedKey] || null : null
        }
        onSaveOutreach={saveCompanyOutreachPack}
      />

      <ApiSettingsModal
        isOpen={isApiSettingsOpen}
        crmSettings={crmSettings}
        onSaveCrmSettings={updateCrmSettings}
        onClearCrmSettings={resetCrmSettings}
        onClose={() => setIsApiSettingsOpen(false)}
      />

      <ExportToAtsModal
        isOpen={atsModalState.isOpen}
        onClose={() =>
          setAtsModalState((prev) => ({
            ...prev,
            isOpen: false,
          }))
        }
        mapName={activeMap?.name || 'Active Talent Market Map'}
        activeMap={activeMap}
        searchParams={activeMap?.params || params}
        expandedTitles={activeExpandedTitles}
        allCompanies={activeCompanies}
        scopedCompanies={atsModalState.scopedCompanies}
        scopedLabel={atsModalState.scopedLabel}
        initialBundle={atsModalState.initialBundle}
        initialNotice={atsModalState.initialNotice}
        decisionMakerIntelByCompany={decisionMakerIntelByCompany}
        outreachByCompany={outreachByCompany}
        atsSettings={atsSettings}
        crmSettings={crmSettings}
        lastAtsExport={lastAtsExport}
        isExporting={isExportingToAts}
        onSaveIntel={saveCompanyDmIntel}
        onUpdateCompany={updateCompanyRecord}
        onBatchEnrichComplete={applyEnrichmentBatch}
        onSaveSettings={updateAtsSettings}
        onClearSettings={resetAtsSettings}
        onBuildEnvelope={buildTransferEnvelopeForCompanies}
        onBuildPayload={buildAtsPayloadForCompanies}
        onSendToAtsWindow={sendToAtsWindow}
        onPublish={(targets, opts) =>
          publishMapToAts(targets, {
            overrideSettings: opts.overrideSettings,
            excludeClientDnp: opts.excludeClientDnp,
            restructuredBundle: opts.restructuredBundle,
          })
        }
        onPublishBatchedToAts={publishBatchedToAts}
        onPublishBatchedToCrm={publishBatchedToCrm}
        isSyncingSupabase={isSyncingSupabase}
        onSyncSupabase={(bundleOverride) =>
          syncActiveMapToSupabase({ bundleOverride, silent: true })
        }
      />

      <Toaster theme="light" richColors position="bottom-right" />
    </div>
  );
}

