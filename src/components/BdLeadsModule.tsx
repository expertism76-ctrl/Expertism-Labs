import React, { useState } from 'react';
import {
  Building2,
  Flame,
  ShieldCheck,
  Clock,
  PlusCircle,
  X,
  Loader2,
  Users,
  PoundSterling,
  Eye,
  ExternalLink,
  Mail,
  Phone,
  Linkedin,
} from 'lucide-react';
import { UkBdLead, PriorityTier, DbContactRecord } from '../types/database';
import { CreateBdLeadInput } from '../hooks/useExpertismData';
import { formatGbp } from '../lib/supabase';
import { sanitizeExternalUrl } from '../utils/marketMapUtils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

interface BdLeadsModuleProps {
  bdLeads: UkBdLead[];
  contacts?: DbContactRecord[];
  loading: boolean;
  onToggleNonPoach: (lead: UkBdLead, enable: boolean) => Promise<boolean>;
  onCreateLead: (input: CreateBdLeadInput) => Promise<boolean>;
}

export const BdLeadsModule: React.FC<BdLeadsModuleProps> = ({
  bdLeads,
  contacts = [],
  loading,
  onToggleNonPoach,
  onCreateLead,
}) => {
  const [tierFilter, setTierFilter] = useState<'ALL' | PriorityTier>('ALL');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);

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

  // Always derive active drawer lead from live state so optimistic/realtime updates appear instantly
  const selectedLead = selectedLeadId
    ? bdLeads.find((l) => l.id === selectedLeadId) || null
    : null;

  const selectedLeadContacts = selectedLead
    ? contacts.filter(
        (c) =>
          (c.company_uuid && c.company_uuid === selectedLead.id) ||
          (c.company_name &&
            selectedLead.company_name &&
            c.company_name.trim().toLowerCase() === selectedLead.company_name.trim().toLowerCase())
      )
    : [];

  const handleToggle = async (lead: UkBdLead, e?: React.MouseEvent) => {
    e?.stopPropagation();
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

  const renderNonPoachSwitch = (lead: UkBdLead, showFullLabel = false) => {
    const enabled = Boolean(lead.is_active_client || lead.non_poach_active);
    const busy = togglingId === lead.id;

    return (
      <div
        className="inline-flex items-center gap-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={`Active Client & Non-Poach Protection for ${lead.company_name}`}
          disabled={busy}
          onClick={(e) => handleToggle(lead, e)}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none disabled:opacity-60 ${
            enabled
              ? 'bg-emerald-500 border-emerald-400'
              : 'bg-slate-800 border-slate-700 hover:border-slate-600'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
        <span className="text-[11px] font-mono font-bold">
          {busy ? (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Syncing...</span>
            </span>
          ) : showFullLabel ? (
            <span className={enabled ? 'text-emerald-300' : 'text-slate-300'}>
              Active Client &amp; Non-Poach Protection ({enabled ? 'ON' : 'OFF'})
            </span>
          ) : (
            <span className={enabled ? 'text-emerald-300' : 'text-slate-400'}>
              {enabled ? 'Protected' : 'Prospect'}
            </span>
          )}
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <section className="rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-bold">
            <Building2 className="w-3.5 h-3.5" />
            <span>MODULE 3 • UK BD LEADS &amp; CLIENT NON-POACH GUARD</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Client &amp; BD Lead Management Table
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Ranked by <code className="text-emerald-400">lead_score_0_to_100 DESC</code>. Enabling{' '}
            <strong className="text-white">Active Client &amp; Non-Poach Protection</strong> runs Postgres trigger{' '}
            <code className="text-emerald-400">sync_client_non_poach()</code> to lock matching employees in <code className="text-emerald-400">uk_talent_golden_records</code>.
          </p>
        </div>

        <button
          type="button"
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
            type="button"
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

      {/* Leads Management Table */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-20 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : filteredLeads.length === 0 ? (
        <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-white">No UK BD leads found in `uk_bd_leads`</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Add a UK technology company with Companies House number, funding signals, and open roles &gt;30 days.
          </p>
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
          >
            Add First UK BD Lead
          </button>
        </div>
      ) : (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-mono uppercase text-slate-400">
                <tr>
                  <th className="py-3.5 px-4">Company &amp; Domain</th>
                  <th className="py-3.5 px-4">Tier / Score</th>
                  <th className="py-3.5 px-4">HQ &amp; Funding</th>
                  <th className="py-3.5 px-4">Aged Tech Roles (&gt;30d)</th>
                  <th className="py-3.5 px-4">Active Client &amp; Non-Poach Protection</th>
                  <th className="py-3.5 px-4 text-right">Dossier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredLeads.map((lead) => {
                  const isP1 = lead.priority_tier === 'P1_IMMEDIATE';
                  const staleRoles = Array.isArray(lead.roles_open_over_30_days)
                    ? lead.roles_open_over_30_days
                    : [];

                  return (
                    <tr
                      key={lead.id}
                      onClick={() => setSelectedLeadId(lead.id)}
                      className={`cursor-pointer transition-colors hover:bg-slate-950/60 ${
                        lead.non_poach_active ? 'bg-emerald-950/10' : ''
                      }`}
                    >
                      <td className="py-4 px-4">
                        <div className="font-bold text-white text-sm">{lead.company_name}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {lead.domain}
                          {lead.companies_house_number ? ` • CH #${lead.companies_house_number}` : ''}
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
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
                          <span className="font-mono font-bold text-emerald-400">
                            {lead.lead_score_0_to_100}/100
                          </span>
                        </div>
                      </td>

                      <td className="py-4 px-4 font-mono text-[11px] text-slate-300">
                        <div>{lead.uk_hq_city || 'UK'} • {lead.company_stage || 'Private'}</div>
                        <div className="text-emerald-400">
                          {formatGbp(lead.latest_funding_gbp)}
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-mono text-[11px]">
                          <span className="text-white font-bold">{lead.total_open_tech_roles}</span>{' '}
                          <span className="text-slate-400">open</span>
                          {staleRoles.length > 0 && (
                            <span className="ml-2 px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 font-bold">
                              {staleRoles.length} &gt;30d
                            </span>
                          )}
                        </div>
                        {lead.internal_ta_bottleneck_detected && (
                          <span className="text-[10px] font-mono text-rose-300 font-bold">
                            TA_BOTTLENECK
                          </span>
                        )}
                      </td>

                      <td className="py-4 px-4">{renderNonPoachSwitch(lead, false)}</td>

                      <td className="py-4 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLeadId(lead.id);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 font-semibold text-[11px]"
                        >
                          <Eye className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Company Detail Slide-Over Drawer */}
      {selectedLead && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm"
          onClick={() => setSelectedLeadId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-slate-900 border-l border-slate-800 h-full overflow-y-auto p-6 sm:p-7 space-y-6 shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-emerald-400 font-bold">
                    Score {selectedLead.lead_score_0_to_100}/100
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold">
                    {selectedLead.priority_tier}
                  </span>
                </div>
                <h3 className="text-xl font-bold text-white mt-2">{selectedLead.company_name}</h3>
                <p className="text-xs text-slate-400 font-mono">
                  {selectedLead.domain}
                  {selectedLead.companies_house_number
                    ? ` • Companies House #${selectedLead.companies_house_number}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLeadId(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Active Client & Non-Poach Protection Switch Card */}
            <div
              className={`p-4 rounded-2xl border space-y-2 ${
                selectedLead.non_poach_active
                  ? 'bg-emerald-500/10 border-emerald-500/40'
                  : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                {renderNonPoachSwitch(selectedLead, true)}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                When enabled, Postgres trigger <code className="text-emerald-400">sync_client_non_poach()</code> marks all employees matching <code className="text-emerald-400">{selectedLead.domain}</code> in <code className="text-emerald-400">uk_talent_golden_records</code> as <code className="text-rose-300">do_not_contact = true</code>.
              </p>
            </div>

            {/* Firmographic & Financial Signals */}
            <div className="grid grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs font-mono">
              <div>
                <span className="text-slate-500 block text-[10px]">UK HQ / Stage</span>
                <span className="text-white font-bold">
                  {selectedLead.uk_hq_city || 'UK'} ({selectedLead.company_stage || 'Private'})
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Latest Funding (GBP)</span>
                <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                  <PoundSterling className="w-3 h-3" />
                  {formatGbp(selectedLead.latest_funding_gbp)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Headcount Est.</span>
                <span className="text-white font-bold inline-flex items-center gap-1">
                  <Users className="w-3 h-3 text-slate-400" />
                  {selectedLead.headcount_estimate ?? 'Unverified'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Financial Health</span>
                <span className="text-cyan-300 font-bold">
                  {selectedLead.financial_health_flag || 'Active'}
                </span>
              </div>
            </div>

            {/* Stale Roles >30d */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-amber-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Open Tech Roles &gt;30 Days</span>
                </span>
                <span className="font-mono text-slate-400">
                  Total Open: {selectedLead.total_open_tech_roles}
                </span>
              </div>
              {Array.isArray(selectedLead.roles_open_over_30_days) &&
              selectedLead.roles_open_over_30_days.length > 0 ? (
                <div className="space-y-1.5">
                  {selectedLead.roles_open_over_30_days.map((r, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-white">{r.title || 'Engineering Role'}</div>
                        {r.location && (
                          <div className="text-[10px] font-mono text-slate-400">{r.location}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {r.days_open && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono text-[10px] font-bold">
                            {r.days_open}d open
                          </span>
                        )}
                        {r.url && (
                          <a
                            href={r.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-cyan-400 hover:text-cyan-300"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500 text-[11px]">No aged &gt;30 day postings recorded.</p>
              )}
            </div>

            {/* Pitch Angle & Decision Makers */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-mono font-bold text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Recommended UK BD Pitch &amp; Hook</span>
              </div>
              <p className="text-slate-300 leading-relaxed">
                {selectedLead.recommended_pitch_angle || 'No pitch angle generated yet.'}
              </p>
              {selectedLead.ready_to_send_hook && (
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-200 italic">
                  &ldquo;{selectedLead.ready_to_send_hook}&rdquo;
                </div>
              )}

              {selectedLeadContacts.length > 0 && (
                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <span className="text-[10px] font-mono uppercase text-emerald-400 font-bold block">
                    Exported Contacts ({selectedLeadContacts.length})
                  </span>
                  <div className="space-y-1.5">
                    {selectedLeadContacts.map((ct) => {
                      const safeLi = sanitizeExternalUrl(ct.linkedin_url);
                      const safeSrc = sanitizeExternalUrl(ct.source_url);
                      return (
                        <div
                          key={ct.id}
                          className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-white">{ct.full_name}</span>
                            {ct.job_title && (
                              <span className="text-[10px] font-mono text-slate-400">
                                {ct.job_title}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-slate-300">
                            {ct.email && (
                              <span className="inline-flex items-center gap-1">
                                <Mail className="w-3 h-3 text-emerald-400" />
                                {ct.email}
                              </span>
                            )}
                            {ct.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-3 h-3 text-emerald-400" />
                                {ct.phone}
                              </span>
                            )}
                            {safeLi && (
                              <a
                                href={safeLi}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 underline"
                              >
                                <Linkedin className="w-3 h-3" />
                                LinkedIn
                              </a>
                            )}
                            {safeSrc && (
                              <a
                                href={safeSrc}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200 underline"
                              >
                                <ExternalLink className="w-3 h-3" />
                                Source
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {Array.isArray(selectedLead.target_decision_makers) &&
                selectedLead.target_decision_makers.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-1">
                    <span className="text-[10px] font-mono uppercase text-slate-400 font-bold block">
                      Target Decision Makers
                    </span>
                    {selectedLead.target_decision_makers.map((dm, idx) => (
                      <div key={idx} className="text-[11px] font-mono text-slate-300">
                        {[dm.name, dm.title].filter(Boolean).join(' — ')}
                      </div>
                    ))}
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      {/* Add BD Lead Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-w-xl text-xs" onClose={() => setIsAddOpen(false)}>
          <DialogHeader>
            <DialogTitle>Add UK BD Lead</DialogTitle>
            <DialogDescription>
              Stage a UK technology hiring target in <code className="text-emerald-400">uk_bd_leads</code>.
            </DialogDescription>
          </DialogHeader>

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
              <label className="block font-semibold text-slate-300 mb-1">
                Roles Open &gt;30 Days (comma-separated)
              </label>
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
              <label className="block font-semibold text-slate-300 mb-1">
                Recommended Pitch Angle / Hook
              </label>
              <textarea
                rows={2}
                value={pitchAngle}
                onChange={(e) => setPitchAngle(e.target.value)}
                className="w-full bg-slate-950 text-white p-2.5 rounded-xl border border-slate-800"
              />
            </div>

            <DialogFooter>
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
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
