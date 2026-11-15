import React, { useState } from 'react';
import {
  Building2,
  Flame,
  ShieldAlert,
  ShieldCheck,
  Clock,
  PlusCircle,
  X,
  Loader2,
  Users,
  PoundSterling,
} from 'lucide-react';
import { UkBdLead, PriorityTier } from '../types/database';
import { CreateBdLeadInput } from '../hooks/useExpertismData';
import { formatGbp } from '../lib/supabase';

interface BdLeadsModuleProps {
  bdLeads: UkBdLead[];
  loading: boolean;
  onToggleNonPoach: (lead: UkBdLead, enable: boolean) => Promise<boolean>;
  onCreateLead: (input: CreateBdLeadInput) => Promise<boolean>;
}

export const BdLeadsModule: React.FC<BdLeadsModuleProps> = ({
  bdLeads,
  loading,
  onToggleNonPoach,
  onCreateLead,
}) => {
  const [tierFilter, setTierFilter] = useState<'ALL' | PriorityTier>('ALL');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Add BD Lead Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [domain, setDomain] = useState('');
  const [chNumber, setChNumber] = useState('');
  const [hqCity, setHqCity] = useState('London');
  const [stage, setStage] = useState('Series B');
  const [fundingGbp, setFundingGbp] = useState('');
  const [headcount, setHeadcount] = useState('');
  const [openRolesCount, setOpenRolesCount] = useState(6);
  const [staleRolesText, setStaleRolesText] = useState('Staff Backend Engineer (42d)');
  const [taBottleneck, setTaBottleneck] = useState(true);
  const [leadScore, setLeadScore] = useState(85);
  const [priorityTier, setPriorityTier] = useState<PriorityTier>('P1_IMMEDIATE');
  const [decisionMakersText, setDecisionMakersText] = useState('CTO / VP Engineering');
  const [pitchAngle, setPitchAngle] = useState('');
  const [sendHook, setSendHook] = useState('');

  const filteredLeads = bdLeads.filter(
    (l) => tierFilter === 'ALL' || l.priority_tier === tierFilter
  );

  const handleToggle = async (lead: UkBdLead) => {
    setTogglingId(lead.id);
    await onToggleNonPoach(lead, !lead.non_poach_active);
    setTogglingId(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    const staleRoles = staleRolesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((title) => ({ title, days_open: 35 }));
    const dms = decisionMakersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((title) => ({ title }));

    const ok = await onCreateLead({
      company_name: companyName,
      domain,
      companies_house_number: chNumber || undefined,
      uk_hq_city: hqCity,
      company_stage: stage,
      latest_funding_gbp: fundingGbp ? Number(fundingGbp) : null,
      headcount_estimate: headcount ? Number(headcount) : null,
      total_open_tech_roles: Number(openRolesCount) || 0,
      roles_open_over_30_days: staleRoles,
      internal_ta_bottleneck_detected: taBottleneck,
      lead_score_0_to_100: Number(leadScore),
      priority_tier: priorityTier,
      target_decision_makers: dms,
      recommended_pitch_angle: pitchAngle,
      ready_to_send_hook: sendHook,
    });
    setCreating(false);
    if (ok) {
      setIsAddOpen(false);
      setCompanyName('');
      setDomain('');
      setChNumber('');
      setPitchAngle('');
      setSendHook('');
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <section className="rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-bold">
            <Building2 className="w-3.5 h-3.5" />
            <span>MODULE 3 • UK BD LEADS & CLIENT NON-POACH GUARD</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            UK Buying Signals & Active Client Non-Poach
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Ranked by <code className="text-emerald-400">lead_score_0_to_100 DESC</code>. Toggling{' '}
            <strong className="text-white">Convert to Active Client / Enable Non-Poach</strong> fires Postgres trigger{' '}
            <code className="text-emerald-400">sync_client_non_poach()</code> to lock matching employees in the Talent Graph.
          </p>
        </div>

        <button
          onClick={() => setIsAddOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/20 flex items-center gap-2 shrink-0"
        >
          <PlusCircle className="w-4 h-4 stroke-[2.5]" />
          <span>Add UK BD Target</span>
        </button>
      </section>

      {/* Priority Tier Filter */}
      <div className="flex flex-wrap items-center gap-2">
        {(['ALL', 'P1_IMMEDIATE', 'P2_THIS_WEEK', 'P3_MONITOR'] as const).map((tier) => (
          <button
            key={tier}
            onClick={() => setTierFilter(tier)}
            className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold border transition-colors ${
              tierFilter === tier
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            {tier}
          </button>
        ))}
      </div>

      {/* Leads List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-44 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : filteredLeads.length === 0 ? (
        <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-white">No UK BD leads found in `uk_bd_leads`</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Add a UK technology company with Companies House number, funding signals, and open roles &gt;30 days.
          </p>
          <button
            onClick={() => setIsAddOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
          >
            Add First UK BD Lead
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredLeads.map((lead) => {
            const isP1 = lead.priority_tier === 'P1_IMMEDIATE';
            const staleRoles = Array.isArray(lead.roles_open_over_30_days)
              ? lead.roles_open_over_30_days
              : [];
            const dms = Array.isArray(lead.target_decision_makers)
              ? lead.target_decision_makers
              : [];

            return (
              <div
                key={lead.id}
                className={`rounded-2xl border p-5 sm:p-6 space-y-4 transition-all ${
                  isP1
                    ? 'bg-slate-900 border-amber-500/40 shadow-lg shadow-amber-500/5'
                    : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                          isP1
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                            : lead.priority_tier === 'P2_THIS_WEEK'
                            ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {isP1 && <Flame className="w-3 h-3 text-amber-400" />}
                        <span>{lead.priority_tier}</span>
                      </span>

                      <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-emerald-400 font-bold">
                        Score: {lead.lead_score_0_to_100}/100
                      </span>

                      {lead.internal_ta_bottleneck_detected && (
                        <span className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[10px] font-mono font-bold">
                          TA_BOTTLENECK
                        </span>
                      )}

                      {lead.non_poach_active && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold">
                          <ShieldCheck className="w-3 h-3" />
                          <span>ACTIVE CLIENT • NON-POACH LOCKED</span>
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-bold text-white">
                      {lead.company_name}{' '}
                      <span className="text-xs font-mono font-normal text-slate-400">({lead.domain})</span>
                    </h3>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 font-mono">
                      <span>HQ: {lead.uk_hq_city || 'UK'}</span>
                      <span>Stage: {lead.company_stage || 'Unverified'}</span>
                      {lead.companies_house_number && <span>CH #: {lead.companies_house_number}</span>}
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <PoundSterling className="w-3 h-3" />
                        Funding: {formatGbp(lead.latest_funding_gbp)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        Headcount: {lead.headcount_estimate ?? 'null'}
                      </span>
                    </div>
                  </div>

                  {/* Non-Poach Toggle Switch */}
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      disabled={togglingId === lead.id}
                      onClick={() => handleToggle(lead)}
                      className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all ${
                        lead.non_poach_active
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-rose-500/15 hover:border-rose-500/40 hover:text-rose-200'
                          : 'bg-slate-950 border-slate-700 text-slate-200 hover:border-emerald-500 hover:text-emerald-300'
                      }`}
                    >
                      {togglingId === lead.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : lead.non_poach_active ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-amber-400" />
                      )}
                      <span>
                        {lead.non_poach_active
                          ? 'Active Client / Non-Poach ON'
                          : 'Convert to Active Client / Enable Non-Poach'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Roles Open > 30 Days */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80 text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono font-bold text-amber-400 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Roles Open &gt;30 Days ({staleRoles.length})</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        Total Open Tech: {lead.total_open_tech_roles}
                      </span>
                    </div>
                    {staleRoles.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {staleRoles.map((r, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-200 text-[11px] font-mono"
                          >
                            {r.title || 'Tech Role'}
                            {r.days_open ? ` (${r.days_open}d)` : ''}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">No &gt;30 day aged tech vacancies recorded.</p>
                    )}
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <span className="text-[11px] font-mono font-bold text-emerald-400 block">
                      Pitch Angle & Decision Makers ({dms.length})
                    </span>
                    <p className="text-[11px] text-slate-300">
                      {lead.recommended_pitch_angle || lead.ready_to_send_hook || 'No outreach hook attached yet.'}
                    </p>
                    {dms.length > 0 && (
                      <p className="text-[10px] font-mono text-slate-500">
                        Targets: {dms.map((d) => [d.name, d.title].filter(Boolean).join(' — ')).join(' | ')}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add BD Lead Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full p-6 sm:p-8 space-y-4 shadow-2xl my-8 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-lg font-bold text-white">Add UK BD Lead</h3>
              <button onClick={() => setIsAddOpen(false)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Company Name</label>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g. Synthesia Ltd"
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Primary Domain</label>
                  <input
                    type="text"
                    required
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="synthesia.io"
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Companies House #</label>
                  <input
                    type="text"
                    value={chNumber}
                    onChange={(e) => setChNumber(e.target.value)}
                    placeholder="10939103"
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">UK HQ City</label>
                  <input
                    type="text"
                    value={hqCity}
                    onChange={(e) => setHqCity(e.target.value)}
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Stage</label>
                  <input
                    type="text"
                    value={stage}
                    onChange={(e) => setStage(e.target.value)}
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Latest Funding (£ GBP)</label>
                  <input
                    type="number"
                    value={fundingGbp}
                    onChange={(e) => setFundingGbp(e.target.value)}
                    placeholder="Leave blank if unverified"
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Headcount Estimate</label>
                  <input
                    type="number"
                    value={headcount}
                    onChange={(e) => setHeadcount(e.target.value)}
                    placeholder="Leave blank if unverified"
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Open Tech Roles</label>
                  <input
                    type="number"
                    min={0}
                    value={openRolesCount}
                    onChange={(e) => setOpenRolesCount(Number(e.target.value))}
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Lead Score (0-100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={leadScore}
                    onChange={(e) => setLeadScore(Number(e.target.value))}
                    className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Priority Tier</label>
                  <select
                    value={priorityTier}
                    onChange={(e) => setPriorityTier(e.target.value as PriorityTier)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800"
                  >
                    <option value="P1_IMMEDIATE">P1_IMMEDIATE</option>
                    <option value="P2_THIS_WEEK">P2_THIS_WEEK</option>
                    <option value="P3_MONITOR">P3_MONITOR</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800">
                    <span className="text-slate-300">TA Bottleneck</span>
                    <input
                      type="checkbox"
                      checked={taBottleneck}
                      onChange={(e) => setTaBottleneck(e.target.checked)}
                      className="accent-emerald-500"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Roles Open &gt;30 Days (comma-separated)</label>
                <input
                  type="text"
                  value={staleRolesText}
                  onChange={(e) => setStaleRolesText(e.target.value)}
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Target Decision Makers</label>
                <input
                  type="text"
                  value={decisionMakersText}
                  onChange={(e) => setDecisionMakersText(e.target.value)}
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Recommended Pitch Angle / Hook</label>
                <textarea
                  rows={2}
                  value={pitchAngle}
                  onChange={(e) => setPitchAngle(e.target.value)}
                  className="w-full bg-slate-950 text-white p-2.5 rounded-xl border border-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold flex items-center gap-2 disabled:opacity-60"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Save UK BD Lead</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
