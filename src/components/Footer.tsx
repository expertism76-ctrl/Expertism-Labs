import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { ExpertismModuleTab } from './Navbar';

interface FooterProps {
  setActiveTab: (tab: ExpertismModuleTab) => void;
}

export const Footer: React.FC<FooterProps> = ({ setActiveTab }) => {
  return (
    <footer className="bg-slate-950 text-slate-400 border-t border-slate-900 py-8 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2 text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>
            © {new Date().getFullYear()} Expertism UK • UK GDPR Art 6(1)(f) &amp; PECR Compliant Intelligence
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono">
          <button onClick={() => setActiveTab('market-jobs')} className="hover:text-emerald-400">
            Benchmarks &amp; Jobs
          </button>
          <button onClick={() => setActiveTab('talent-graph')} className="hover:text-emerald-400">
            Talent Graph
          </button>
          <button onClick={() => setActiveTab('bd-leads')} className="hover:text-emerald-400">
            BD Leads
          </button>
          <button onClick={() => setActiveTab('pipeline')} className="hover:text-emerald-400">
            Pipeline
          </button>
          <button onClick={() => setActiveTab('telemetry')} className="hover:text-emerald-400">
            KPI Telemetry
          </button>
          <button onClick={() => setActiveTab('data-connectors')} className="hover:text-emerald-400">
            Data Connectors
          </button>
        </div>
      </div>
    </footer>
  );
};
