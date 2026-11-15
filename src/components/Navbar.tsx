import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Users,
  Building2,
  GitPullRequest,
  Activity,
  Sparkles,
  LogOut,
  Menu,
  X,
  Radio,
  Plug,
  ShieldCheck,
} from 'lucide-react';

export type ExpertismModuleTab =
  | 'market-jobs'
  | 'talent-graph'
  | 'bd-leads'
  | 'pipeline'
  | 'telemetry'
  | 'data-connectors';

interface NavbarProps {
  activeTab: ExpertismModuleTab;
  setActiveTab: (tab: ExpertismModuleTab) => void;
  userEmail: string;
  isAdmin?: boolean;
  onSignOut: () => Promise<void>;
  realtimeStatus: 'CONNECTING' | 'SUBSCRIBED' | 'ERROR';
  alertCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  userEmail,
  isAdmin = false,
  onSignOut,
  realtimeStatus,
  alertCount,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const tabs: Array<{
    id: ExpertismModuleTab;
    path: string;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    {
      id: 'market-jobs',
      path: '/market-jobs',
      label: 'Market & Jobs',
      subtitle: 'GBP Benchmarks & Briefs',
      icon: BarChart3,
    },
    {
      id: 'talent-graph',
      path: '/talent-graph',
      label: 'Talent Graph',
      subtitle: 'Golden Records & GDPR',
      icon: Users,
    },
    {
      id: 'bd-leads',
      path: '/bd-leads',
      label: 'BD Leads',
      subtitle: 'Signals & Non-Poach',
      icon: Building2,
    },
    {
      id: 'pipeline',
      path: '/pipeline',
      label: 'Pipeline',
      subtitle: '48h SLAs & Competing Bids',
      icon: GitPullRequest,
      badge: alertCount > 0 ? alertCount : undefined,
    },
    {
      id: 'telemetry',
      path: '/telemetry',
      label: 'Telemetry',
      subtitle: 'Daily Logs & 30d GBP',
      icon: Activity,
    },
    {
      id: 'data-connectors',
      path: '/connectors',
      label: 'Data Connectors',
      subtitle: 'APIs & Ingestion Queue',
      icon: Plug,
    },
  ];

  return (
    <header className="sticky top-0 z-40 bg-slate-950/95 backdrop-blur-md border-b border-slate-800 text-slate-100 select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        {/* Brand */}
        <div
          onClick={() => setActiveTab('market-jobs')}
          className="flex items-center gap-2.5 cursor-pointer shrink-0"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <Sparkles className="w-4 h-4 text-slate-950 stroke-[2.5]" />
          </div>
          <div>
            <div className="font-extrabold text-base tracking-tight text-white flex items-center gap-1.5">
              Expertism
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">
                UK LIVE
              </span>
            </div>
            <p className="text-[10px] text-slate-400 font-medium hidden sm:block">
              UK Tech Recruitment Intelligence
            </p>
          </div>
        </div>

        {/* Desktop Module Tabs */}
        <nav className="hidden lg:flex items-center gap-1 bg-slate-900/90 p-1 rounded-2xl border border-slate-800">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <Link
                key={tab.id}
                to={tab.path}
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1.5 rounded-xl transition-all flex items-center gap-1.5 text-left relative whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-800 text-white border border-slate-700 shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span className="text-xs font-bold whitespace-nowrap">{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                    {tab.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right Status & Auth */}
        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          <div
            className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1.5 ${
              realtimeStatus === 'SUBSCRIBED'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : realtimeStatus === 'ERROR'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            }`}
            title="Supabase Realtime postgres_changes status"
          >
            <Radio className="w-3 h-3" />
            <span>{realtimeStatus === 'SUBSCRIBED' ? 'REALTIME' : realtimeStatus}</span>
          </div>

          {isAdmin && (
            <div
              className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-mono font-bold flex items-center gap-1 whitespace-nowrap"
              title="Full Admin RLS & Workspace Privileges Active"
            >
              <ShieldCheck className="w-3 h-3 shrink-0" />
              <span>
                ADMIN<span className="hidden xl:inline"> • FULL PRIVILEGES</span>
              </span>
            </div>
          )}

          <div className="text-[11px] text-slate-400 font-mono max-w-[160px] truncate">
            {userEmail}
          </div>

          <button
            onClick={onSignOut}
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Mobile Hamburger */}
        <button
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="lg:hidden p-2 rounded-xl bg-slate-900 text-slate-300 border border-slate-800"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-slate-900 border-b border-slate-800 px-4 py-4 space-y-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <Link
                key={tab.id}
                to={tab.path}
                onClick={() => {
                  setActiveTab(tab.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full p-3 rounded-xl flex items-center justify-between text-left border ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-white font-bold'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                  <div>
                    <span className="text-xs font-bold block">{tab.label}</span>
                    <span className="text-[10px] text-slate-400">{tab.subtitle}</span>
                  </div>
                </div>
                {tab.badge !== undefined && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-500/20 text-rose-300">
                    {tab.badge}
                  </span>
                )}
              </Link>
            );
          })}

          <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {isAdmin && (
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-mono font-bold shrink-0">
                  ADMIN • FULL
                </span>
              )}
              <span className="text-slate-400 font-mono truncate">{userEmail}</span>
            </div>
            <button
              onClick={onSignOut}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-semibold flex items-center gap-1.5 shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
