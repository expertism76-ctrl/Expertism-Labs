import React from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Session } from '@supabase/supabase-js';
import { Toaster } from 'sonner';
import { AuthGate } from './components/AuthGate';
import { Navbar, ExpertismModuleTab } from './components/Navbar';
import { QuickActivityLogger } from './components/QuickActivityLogger';
import { Footer } from './components/Footer';
import { MarketIntelJobsModule } from './components/MarketIntelJobsModule';
import { TalentGraphModule } from './components/TalentGraphModule';
import { BdLeadsModule } from './components/BdLeadsModule';
import { PipelineOverlapModule } from './components/PipelineOverlapModule';
import { TelemetryKpiModule } from './components/TelemetryKpiModule';
import { DataConnectors } from './pages/DataConnectors';
import { useExpertismData } from './hooks/useExpertismData';

interface AuthenticatedWorkspaceProps {
  session: Session;
  onSignOut: () => Promise<void>;
}

const TAB_TO_PATH: Record<ExpertismModuleTab, string> = {
  'market-jobs': '/market-jobs',
  'talent-graph': '/talent-graph',
  'bd-leads': '/bd-leads',
  pipeline: '/pipeline',
  telemetry: '/telemetry',
  'data-connectors': '/connectors',
};

function getTabFromPath(pathname: string): ExpertismModuleTab {
  if (pathname.startsWith('/talent-graph')) return 'talent-graph';
  if (pathname.startsWith('/bd-leads')) return 'bd-leads';
  if (pathname.startsWith('/pipeline')) return 'pipeline';
  if (pathname.startsWith('/telemetry')) return 'telemetry';
  if (pathname.startsWith('/connectors')) return 'data-connectors';
  return 'market-jobs';
}

const AuthenticatedWorkspace: React.FC<AuthenticatedWorkspaceProps> = ({
  session,
  onSignOut,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const activeTab = getTabFromPath(location.pathname);
  const setActiveTab = (tab: ExpertismModuleTab) => {
    navigate(TAB_TO_PATH[tab]);
  };

  const data = useExpertismData(session);
  const alertCount = data.activeOverlapMap.size + data.slaBreachedMap.size;

  const marketIntelElement = (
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
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        userEmail={session.user.email || 'authenticated'}
        isAdmin={data.isAdmin}
        onSignOut={onSignOut}
        realtimeStatus={data.realtimeStatus}
        alertCount={alertCount}
      />

      {/* Persistent Quick Activity Logger & Live Telemetry Strip */}
      <QuickActivityLogger
        todayLog={data.todayActivityLog}
        latestTelemetry={data.latestTelemetry}
        alertCount={alertCount}
        onIncrementCounter={data.incrementActivityCounter}
      />

      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 w-full">
        <Routes>
          <Route path="/" element={marketIntelElement} />
          <Route path="/market-jobs" element={marketIntelElement} />
          <Route
            path="/talent-graph"
            element={
              <TalentGraphModule
                candidates={data.candidates}
                jobs={data.jobs}
                gdprSuppressionList={data.gdprSuppressionList}
                loading={data.loadingCandidates}
                filter={data.talentFilter}
                setFilter={data.setTalentFilter}
                onSuppressGdpr={data.suppressCandidateGdpr}
                onMapToJob={data.createSubmission}
                onCreateCandidate={data.createCandidateRecord}
              />
            }
          />
          <Route
            path="/bd-leads"
            element={
              <BdLeadsModule
                bdLeads={data.bdLeads}
                loading={data.loadingBdLeads}
                onToggleNonPoach={data.toggleClientNonPoach}
                onCreateLead={data.createBdLead}
              />
            }
          />
          <Route
            path="/pipeline"
            element={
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
            }
          />
          <Route
            path="/telemetry"
            element={
              <TelemetryKpiModule
                todayLog={data.todayActivityLog}
                activityLogs={data.activityLogs}
                latestTelemetry={data.latestTelemetry}
                telemetryLogs={data.telemetryLogs}
                ingestionQueue={data.ingestionQueue}
                loadingActivity={data.loadingActivity}
                loadingTelemetry={data.loadingTelemetry}
                loadingIngestionQueue={data.loadingIngestionQueue}
                onIncrementCounter={data.incrementActivityCounter}
                onRefreshTelemetry={() => data.computeAndSaveTelemetry()}
                onEnqueueIngestion={data.enqueueRawIngestion}
                onUpdateIngestionStatus={data.updateIngestionStatus}
              />
            }
          />
          <Route
            path="/connectors"
            element={<DataConnectors session={session} addToast={data.addToast} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <Footer setActiveTab={setActiveTab} />
      <Toaster theme="dark" richColors position="bottom-right" />
    </div>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <AuthGate>
        {(session, onSignOut) => (
          <AuthenticatedWorkspace session={session} onSignOut={onSignOut} />
        )}
      </AuthGate>
    </BrowserRouter>
  );
}
