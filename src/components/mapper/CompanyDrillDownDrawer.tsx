import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CompaniesHouseLookupResult,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  OutreachPack,
} from '../../types/marketMap';
import {
  buildCompaniesHouseUrl,
  buildLinkedInXRayUrl,
  formatSalaryRange,
} from '../../utils/marketMapUtils';

interface CompanyDrillDownDrawerProps {
  company: MarketMapCompany | null;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  onClose: () => void;
  onToggleClientDnp: (company: MarketMapCompany) => void;
}

export const CompanyDrillDownDrawer: React.FC<CompanyDrillDownDrawerProps> = ({
  company,
  searchParams,
  expandedTitles,
  onClose,
  onToggleClientDnp,
}) => {
  const [drawerTab, setDrawerTab] = useState<'intel' | 'outreach'>('intel');
  const [chLookup, setChLookup] = useState<CompaniesHouseLookupResult | null>(null);
  const [loadingCh, setLoadingCh] = useState(false);

  const [outreach, setOutreach] = useState<OutreachPack | null>(null);
  const [generatingOutreach, setGeneratingOutreach] = useState(false);
  const [outreachError, setOutreachError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const country: MarketCountry =
    searchParams.country || (company?.currency === 'ZAR' ? 'ZA' : 'UK');
  const isZa = country === 'ZA';
  const currency = company?.currency || (isZa ? 'ZAR' : 'GBP');

  useEffect(() => {
    if (!company) return;
    setDrawerTab('intel');
    setOutreach(null);
    setOutreachError(null);
    setChLookup(null);

    if (country === 'ZA') {
      setLoadingCh(false);
      return;
    }

    let cancelled = false;
    setLoadingCh(true);
    const qs = new URLSearchParams({
      country,
      companyName: company.companyName,
      ...(company.companyNumber ? { companyNumber: company.companyNumber } : {}),
    });

    fetch(`/api/market-map/companies-house-lookup?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CompaniesHouseLookupResult | null) => {
        if (!cancelled && data) setChLookup(data);
      })
      .catch(() => {
        // Non-blocking Companies House enrichment
      })
      .finally(() => {
        if (!cancelled) setLoadingCh(false);
      });

    return () => {
      cancelled = true;
    };
  }, [company, country]);

  if (!company) return null;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore
    }
  };

  const handleGenerateOutreach = async () => {
    setGeneratingOutreach(true);
    setOutreachError(null);
    try {
      const res = await fetch('/api/market-map/outreach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country,
          company,
          targetTitles:
            expandedTitles.length > 0 ? expandedTitles : searchParams.primaryTitles,
          skills: searchParams.skills,
          seniority: searchParams.seniority,
        }),
      });
      const json = (await res.json()) as OutreachPack & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Failed to generate 360 outreach.');
      }
      setOutreach(json);
    } catch (err) {
      setOutreachError(err instanceof Error ? err.message : 'Outreach generation failed.');
    } finally {
      setGeneratingOutreach(false);
    }
  };

  const resolvedCompanyNumber = chLookup?.companyNumber || company.companyNumber;
  const chRegisterUrl = buildCompaniesHouseUrl(company.companyName, resolvedCompanyNumber, country);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        aria-label={`${company.companyName} Drill-Down`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Drawer Header */}
        <div className="px-6 py-5 border-b border-slate-200 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">{company.companyName}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {company.companyTier} · {company.region} ·{' '}
                {company.hiringStatus === 'ACTIVE'
                  ? `Actively Hiring (${company.openRoleCount} open roles)`
                  : 'Established Talent Footprint'}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Sub-Tabs */}
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setDrawerTab('intel')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  drawerTab === 'intel'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hiring Managers & Registry
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab('outreach');
                  if (!outreach && !generatingOutreach) {
                    handleGenerateOutreach();
                  }
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  drawerTab === 'outreach'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                360 Outreach Generator
              </button>
            </div>

            {/* Mark as Client (Do Not Poach) Toggle */}
            <button
              type="button"
              onClick={() => onToggleClientDnp(company)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                company.isClientDnp
                  ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                {company.isClientDnp
                  ? 'Client (Do Not Poach) — Active'
                  : 'Mark as Client (Do Not Poach)'}
              </span>
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {drawerTab === 'intel' ? (
            <>
              {/* Corporate Email Pattern & Domain + Companies House Register Link */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-800">
                    {isZa
                      ? 'Corporate Email Pattern & CIPC Company Lookup'
                      : 'Corporate Email Pattern & Companies House Registry'}
                  </h3>
                  <a
                    href={chRegisterUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 hover:text-teal-900 underline underline-offset-2"
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>
                      {isZa
                        ? 'Search SA CIPC / BizPortal Registry'
                        : resolvedCompanyNumber
                        ? `Companies House #${resolvedCompanyNumber}`
                        : 'Search UK Companies House Register'}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-slate-500 text-[11px]">Inferred Domain</div>
                      <div className="font-mono font-semibold text-slate-900 truncate mt-0.5">
                        {company.domain}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('domain', company.domain)}
                      className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
                      title="Copy domain"
                    >
                      {copiedField === 'domain' ? (
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-slate-500 text-[11px]">Email Pattern</div>
                      <div className="font-mono font-semibold text-slate-900 truncate mt-0.5 flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{company.emailPattern}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('pattern', company.emailPattern)}
                      className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
                      title="Copy email pattern"
                    >
                      {copiedField === 'pattern' ? (
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Hiring Managers & Decision Makers Table */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Hiring Managers & Decision Makers
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    1-click Google X-Ray LinkedIn lookups tailored to {company.companyName} in {company.region}.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-3">Role Title</th>
                        <th className="py-2.5 px-3">Department</th>
                        <th className="py-2.5 px-3">Decision-Maker Type</th>
                        <th className="py-2.5 px-3 text-right">LinkedIn X-Ray</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {company.decisionMakers.map((dm, idx) => {
                        const searchTarget = dm.personName || dm.roleTitle;
                        const xrayUrl = buildLinkedInXRayUrl(
                          company.companyName,
                          searchTarget,
                          company.region,
                          country
                        );
                        return (
                          <tr key={`${dm.roleTitle}-${idx}`} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-semibold text-slate-900">
                              {dm.roleTitle}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">{dm.department}</td>
                            <td className="py-2.5 px-3 font-medium text-slate-700">
                              {dm.decisionMakerType}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <a
                                href={xrayUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold whitespace-nowrap"
                              >
                                <span>Find on LinkedIn</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Live UK Companies House Statutory Officers */}
              {!isZa && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    UK Companies House Statutory Officers
                  </h3>
                  {loadingCh && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Querying Companies House...</span>
                    </span>
                  )}
                </div>

                {!loadingCh && chLookup?.officers && chLookup.officers.length > 0 ? (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-2.5 px-3">Statutory Officer</th>
                          <th className="py-2.5 px-3">Role</th>
                          <th className="py-2.5 px-3">Appointed</th>
                          <th className="py-2.5 px-3 text-right">LinkedIn X-Ray</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {chLookup.officers.map((off, idx) => (
                          <tr key={`${off.name}-${idx}`}>
                            <td className="py-2.5 px-3 font-semibold text-slate-900">
                              {off.name}
                            </td>
                            <td className="py-2.5 px-3 capitalize text-slate-600">{off.role}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-600 tabular-nums">
                              {off.appointedOn || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <a
                                href={buildLinkedInXRayUrl(
                                  company.companyName,
                                  off.name,
                                  company.region,
                                  country
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-semibold whitespace-nowrap"
                              >
                                <span>Find on LinkedIn</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  !loadingCh && (
                    <p className="text-xs text-slate-500">
                      {chLookup?.companyNumber
                        ? `Matched Companies House #${chLookup.companyNumber} (${chLookup.companyStatus || 'active'}). View full filings via the register link above.`
                        : 'Use the UK Companies House register link above to inspect exact statutory directors and accounts.'}
                    </p>
                  )
                )}
              </div>
              )}

              {/* Engineering Footprint & Compensation Summary */}
              <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
                <h3 className="text-sm font-bold text-slate-900">
                  Role, Stack & Headhunting Intelligence
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-slate-500">Salary / Rate Range ({currency})</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {formatSalaryRange(
                        company.salaryMinGbp,
                        company.salaryMaxGbp,
                        company.compType,
                        currency
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Estimated Eng Team Size</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {company.estimatedEngTeamSize}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-500">Core Tech Stack</div>
                    <div className="text-slate-900 font-medium mt-0.5">
                      {company.coreTechStack.join(' · ') || 'Modern Cloud / Backend Stack'}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-500">Headhunting / MPC Angle</div>
                    <div className="text-slate-800 mt-0.5 leading-relaxed">
                      {company.headhuntingAngle}
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* 360 Outreach Generator Tab */
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    360 Outreach Generator
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dual-sided BD client pitch and passive candidate headhunt hook tailored to {company.companyName}.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateOutreach}
                  disabled={generatingOutreach}
                  className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {generatingOutreach ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{outreach ? 'Regenerate Outreach' : 'Generate 360 Outreach'}</span>
                </button>
              </div>

              {outreachError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {outreachError}
                </div>
              )}

              {generatingOutreach && !outreach && (
                <div className="space-y-4">
                  <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
                  <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
                </div>
              )}

              {outreach && (
                <div className="space-y-5">
                  {/* BD Pitch */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <Send className="w-3.5 h-3.5 text-teal-700" />
                        <span>Client BD Pitch (Hiring Manager / Head of TA)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'bd',
                            `Subject: ${outreach.bdPitchSubject}\n\n${outreach.bdPitchBody}`
                          )
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'bd' ? (
                          <Check className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'bd' ? 'Copied' : 'Copy Pitch'}</span>
                      </button>
                    </div>
                    <div className="text-xs font-semibold text-slate-800 border-b border-slate-100 pb-2">
                      Subject: {outreach.bdPitchSubject}
                    </div>
                    <div className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {outreach.bdPitchBody}
                    </div>
                  </div>

                  {/* Candidate Headhunt Hook */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <Mail className="w-3.5 h-3.5 text-teal-700" />
                        <span>Candidate Headhunt Hook (Passive Engineer Approach)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'cand',
                            `Subject: ${outreach.candidateHookSubject}\n\n${outreach.candidateHookBody}`
                          )
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'cand' ? (
                          <Check className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'cand' ? 'Copied' : 'Copy Hook'}</span>
                      </button>
                    </div>
                    <div className="text-xs font-semibold text-slate-800 border-b border-slate-100 pb-2">
                      Subject: {outreach.candidateHookSubject}
                    </div>
                    <div className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {outreach.candidateHookBody}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
