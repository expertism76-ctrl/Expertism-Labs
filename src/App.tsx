import React, { useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { AuthGate } from './components/AuthGate';
import { Navbar, ExpertismModuleTab } from './components/Navbar';
import { Footer } from './components/Footer';
import { ToastContainer } from './components/ToastContainer';
import { MarketIntelJobsModule } from './components/MarketIntelJobsModule';
import { TalentGraphModule } from './components/TalentGraphModule';
import { BdLeadsModule } from './components/BdLeadsModule';
import { PipelineOverlapModule } from './components/PipelineOverlapModule';
import { TelemetryKpiModule } from './components/TelemetryKpiModule';
import { useExpertismData } from './hooks/useExpertismData';

interface AuthenticatedWorkspaceProps {
  session: Session;
  onSignOut: () => Promise<void>;
}

const AuthenticatedWorkspace: React.FC<AuthenticatedWorkspaceProps> = ({
  session,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState<ExpertismModuleTab>('market-jobs');
  const data = useExpertismData(session);

  const alertCount = data.activeOverlapMap.size + data.slaBreachedMap.size;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        userEmail={session.user.email || 'authenticated'}
        onSignOut={onSignOut}
        realtimeStatus={data.realtimeStatus}
        alertCount={alertCount}
      />

      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 w-full">
        {activeTab === 'market-jobs' && (
          <MarketIntelJobsModule
            benchmarks={data.benchmarks}
            jobs={data.jobs}
            bdLeads={data.bdLeads}
            loadingBenchmarks={data.loadingBenchmarks}
            loadingJobs={data.loadingJobs}
            filter={data.benchmarkFilter}
            setFilter={data.setBenchmarkFilter}
            onSaveJob={data.saveJobWithCalibration}
            onSyncMarketIntel={data.runMarketIntelSync}
          />
        )}

        {activeTab === 'talent-graph' && (
          <TalentGraphModule
            candidates={data.candidates}
            jobs={data.jobs}
            loading={data.loadingCandidates}
            filter={data.talentFilter}
            setFilter={data.setTalentFilter}
            onSuppressGdpr={data.suppressCandidateGdpr}
            onMapToJob={data.createSubmission}
            onCreateCandidate={data.createCandidateRecord}
          />
        )}

        {activeTab === 'bd-leads' && (
          <BdLeadsModule
            bdLeads={data.bdLeads}
            loading={data.loadingBdLeads}
            onToggleNonPoach={data.toggleClientNonPoach}
            onCreateLead={data.createBdLead}
          />
        )}

        {activeTab === 'pipeline' && (
          <PipelineOverlapModule
            submissions={data.submissions}
            jobs={data.jobs}
            candidates={data.candidates}
            activeOverlapMap={data.activeOverlapMap}
            slaBreachedMap={data.slaBreachedMap}
            loading={data.loadingSubmissions}
            onMoveStage={data.moveSubmissionStage}
            onCreateSubmission={data.createSubmission}
          />
        )}

        {activeTab === 'telemetry' && (
          <TelemetryKpiModule
            todayLog={data.todayActivityLog}
            activityLogs={data.activityLogs}
            latestTelemetry={data.latestTelemetry}
            telemetryLogs={data.telemetryLogs}
            loadingActivity={data.loadingActivity}
            loadingTelemetry={data.loadingTelemetry}
            onIncrementCounter={data.incrementActivityCounter}
            onRefreshTelemetry={() => data.computeAndSaveTelemetry()}
          />
        )}
      </main>

      <Footer setActiveTab={setActiveTab} />
      <ToastContainer toasts={data.toasts} onDismiss={data.dismissToast} />
    </div>
  );
};

export default function App() {
  return (
    <AuthGate>
      {(session, onSignOut) => (
        <AuthenticatedWorkspace session={session} onSignOut={onSignOut} />
      )}
    </AuthGate>
  );
}
