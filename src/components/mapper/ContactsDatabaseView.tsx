import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  Linkedin,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  Sparkles,
  UploadCloud,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { DbContactRecord, UkBdLead } from '../../types/database';
import {
  CompanyDecisionMakerIntel,
  EnrichmentPassProgress,
  ExtractedDecisionMakerRecord,
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  RestructuredLeadBundle,
  SavedMarketMap,
} from '../../types/marketMap';
import {
  companyNeedsRemoteEnrichment,
  enrichCompanyViaAvailableConnectors,
  isPlaceholderContactName,
  normalizePersonDisplayName,
  restructureCompaniesForAts,
} from '../../utils/atsLeadRestructurer';
import { inferEmailFromPattern, sanitizeExternalUrl } from '../../utils/marketMapUtils';

interface ContactsDatabaseViewProps {
  country: MarketCountry;
  activeMap: SavedMarketMap | null;
  companies: MarketMapCompany[];
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  decisionMakerIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  isSyncingSupabase: boolean;
  onSelectCompany: (companyKey: string) => void;
  onUpdateDecisionMaker: (
    companyKey: string,
    recordId: string,
    patch: Partial<ExtractedDecisionMakerRecord>
  ) => void;
  onEnrichTargetCompanies: (
    targetCompanies: MarketMapCompany[],
    options?: {
      forceRefreshAll?: boolean;
      fastMode?: boolean;
      onProgress?: (progress: EnrichmentPassProgress) => void;
    }
  ) => Promise<{
    bundle: RestructuredLeadBundle;
    updatedIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
    updatedCompanies: MarketMapCompany[];
    enrichedCount: number;
    skippedCount: number;
    failedCount: number;
  }>;
  onSyncSupabase: () => Promise<{
    ok: boolean;
    companiesCount: number;
    contactsCount: number;
    jobsCount: number;
    errors?: string[];
    skippedReason?: string;
  }>;
  onOpenAtsModal: (companies?: MarketMapCompany[], scopedLabel?: string) => void;
  onNavigateToMapper: () => void;
}

type ContactFilterMode =
  | 'ALL'
  | 'NAMED'
  | 'PLACEHOLDERS'
  | 'MISSING_INFO'
  | 'HAS_EMAIL';

interface UnifiedContactRow {
  rowKey: string;
  contactId: string;
  origin: 'active_map' | 'supabase_db';
  companyKey: string;
  dbCompanyId: string;
  companyUuid: string | null;
  companyName: string;
  companyDomain: string;
  fullName: string;
  jobTitle: string;
  roleType: string;
  department: string;
  targetRoles: string;
  email: string;
  phone: string;
  linkedinUrl: string | null;
  location: string;
  outreachStatus: string;
  sourceUrl: string | null;
  sourceChannel: string | null;
  confidenceScore: number | null;
  isPlaceholder: boolean;
  isFallback: boolean;
  needsEnrichment: boolean;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ContactsDatabaseView: React.FC<ContactsDatabaseViewProps> = ({
  country,
  activeMap,
  companies,
  searchParams,
  expandedTitles,
  decisionMakerIntelByCompany,
  isSyncingSupabase,
  onSelectCompany,
  onUpdateDecisionMaker,
  onEnrichTargetCompanies,
  onSyncSupabase,
  onOpenAtsModal,
  onNavigateToMapper,
}) => {
  const effectiveParams = activeMap?.params || searchParams;
  const effectiveCountry: MarketCountry = effectiveParams.country || country || 'UK';
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ContactFilterMode>('ALL');
  const [selectedCompanyKeys, setSelectedCompanyKeys] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [enrichProgress, setEnrichProgress] = useState<EnrichmentPassProgress | null>(null);
  const [enrichingCompanyKey, setEnrichingCompanyKey] = useState<string | null>(null);
  const [lastEnrichSummary, setLastEnrichSummary] = useState<string | null>(null);

  // Supabase direct DB contacts state
  const [sbUserEmail, setSbUserEmail] = useState<string | null>(null);
  const [sbEmailInput, setSbEmailInput] = useState('');
  const [sbPasswordInput, setSbPasswordInput] = useState('');
  const [sbAuthLoading, setSbAuthLoading] = useState(false);
  const [sbAuthError, setSbAuthError] = useState<string | null>(null);
  const [showSbSignIn, setShowSbSignIn] = useState(false);
  const [sbLoading, setSbLoading] = useState(false);
  const [sbError, setSbError] = useState<string | null>(null);
  const [dbContacts, setDbContacts] = useState<DbContactRecord[]>([]);
  const [dbLeadsByCompanyId, setDbLeadsByCompanyId] = useState<Record<string, UkBdLead>>({});

  // Inline contact editor state
  const [editingRow, setEditingRow] = useState<UnifiedContactRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLinkedIn, setEditLinkedIn] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadSupabaseContacts = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setSbLoading(true);
    setSbError(null);
    try {
      const [contactsRes, leadsRes] = await Promise.all([
        supabase
          .from('contacts')
          .select('*')
          .order('updated_at_utc', { ascending: false })
          .limit(500),
        supabase
          .from('uk_bd_leads')
          .select('*')
          .order('updated_at_utc', { ascending: false })
          .limit(500),
      ]);

      if (contactsRes.error) {
        const msg = contactsRes.error.message || 'Unable to load Supabase contacts.';
        setSbError(msg);
      } else {
        setDbContacts((contactsRes.data || []) as DbContactRecord[]);
      }

      if (!leadsRes.error && leadsRes.data) {
        const map: Record<string, UkBdLead> = {};
        for (const lead of leadsRes.data as UkBdLead[]) {
          if (lead.company_id) map[lead.company_id] = lead;
        }
        setDbLeadsByCompanyId(map);
      }
    } catch (err) {
      setSbError(err instanceof Error ? err.message : 'Failed to fetch Supabase contacts.');
    } finally {
      setSbLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      const email = data.session?.user?.email || null;
      setSbUserEmail(email);
      if (email) void loadSupabaseContacts();
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const email = nextSession?.user?.email || null;
      setSbUserEmail(email);
      if (email) void loadSupabaseContacts();
      else {
        setDbContacts([]);
        setDbLeadsByCompanyId({});
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [loadSupabaseContacts]);

  const activeBundle = useMemo(
    () =>
      restructureCompaniesForAts({
        activeMap,
        companies,
        decisionMakerIntelByCompany,
        searchParams: effectiveParams,
      }),
    [activeMap, companies, decisionMakerIntelByCompany, effectiveParams]
  );

  const companyByNormalizedKey = useMemo(() => {
    const map = new Map<string, MarketMapCompany>();
    for (const c of companies) {
      map.set(c.normalizedKey, c);
      map.set(c.id, c);
    }
    return map;
  }, [companies]);

  const unifiedRows = useMemo<UnifiedContactRow[]>(() => {
    const rows: UnifiedContactRow[] = [];
    const seenContactKeys = new Set<string>();
    const activeDbCompanyIds = new Set<string>();

    for (const rc of activeBundle.companies) {
      activeDbCompanyIds.add(`uk-${rc.id}`);
    }

    for (const ct of activeBundle.contacts) {
      const comp = companyByNormalizedKey.get(ct.companyId);
      const intel = comp ? decisionMakerIntelByCompany[comp.normalizedKey] || null : null;
      const cleanName = normalizePersonDisplayName(ct.name) || ct.name;
      const placeholder = ct.isFallbackContact || isPlaceholderContactName(cleanName);
      const needsEnrich = comp
        ? companyNeedsRemoteEnrichment(comp, intel, effectiveCountry) ||
          placeholder ||
          (!ct.email && !ct.phone && !ct.linkedinUrl)
        : false;

      const dedupKey = `${ct.companyId}::${ct.id}`;
      seenContactKeys.add(dedupKey);
      rows.push({
        rowKey: `map:${dedupKey}`,
        contactId: ct.id,
        origin: 'active_map',
        companyKey: comp?.normalizedKey || ct.companyId,
        dbCompanyId: `uk-${ct.companyId}`,
        companyUuid: null,
        companyName: ct.companyName,
        companyDomain:
          activeBundle.companies.find((c) => c.id === ct.companyId)?.domain || '',
        fullName: cleanName,
        jobTitle: ct.jobTitle || 'Decision Maker',
        roleType: ct.roleType || 'Hiring Manager',
        department: ct.department || 'Engineering',
        targetRoles: ct.targetRoles || '',
        email: ct.email || '',
        phone: ct.phone || '',
        linkedinUrl: ct.linkedinUrl || null,
        location: ct.location || '',
        outreachStatus: ct.outreachStatus || 'Not Contacted',
        sourceUrl: ct.sourceMetadata.sourceUrl || null,
        sourceChannel: ct.sourceMetadata.sourceChannel || null,
        confidenceScore: ct.sourceMetadata.confidenceScore ?? null,
        isPlaceholder: placeholder,
        isFallback: ct.isFallbackContact,
        needsEnrichment: needsEnrich,
      });
    }

    // Merge Supabase contacts that belong to companies not already in activeBundle
    for (const dbCt of dbContacts) {
      if (activeDbCompanyIds.has(dbCt.company_id)) continue;
      const cleanName = normalizePersonDisplayName(dbCt.full_name) || dbCt.full_name;
      const placeholder =
        Boolean(dbCt.is_fallback_contact) || isPlaceholderContactName(cleanName);
      const missingInfo = !dbCt.email && !dbCt.phone && !dbCt.linkedin_url;

      rows.push({
        rowKey: `db:${dbCt.contact_id || dbCt.id}`,
        contactId: dbCt.contact_id,
        origin: 'supabase_db',
        companyKey: dbCt.company_id,
        dbCompanyId: dbCt.company_id,
        companyUuid: dbCt.company_uuid,
        companyName: dbCt.company_name,
        companyDomain: dbCt.company_domain || '',
        fullName: cleanName,
        jobTitle: dbCt.job_title || 'Decision Maker',
        roleType: dbCt.role_type || 'Hiring Manager',
        department: dbCt.department || 'Engineering',
        targetRoles: dbCt.target_roles || '',
        email: dbCt.email || '',
        phone: dbCt.phone || '',
        linkedinUrl: dbCt.linkedin_url || null,
        location: dbCt.location || '',
        outreachStatus: dbCt.outreach_status || 'Not Contacted',
        sourceUrl: dbCt.source_url || null,
        sourceChannel: 'supabase_db',
        confidenceScore: dbCt.confidence_score ?? null,
        isPlaceholder: placeholder,
        isFallback: Boolean(dbCt.is_fallback_contact),
        needsEnrichment: placeholder || missingInfo,
      });
    }

    return rows;
  }, [
    activeBundle,
    companyByNormalizedKey,
    decisionMakerIntelByCompany,
    effectiveCountry,
    dbContacts,
  ]);

  const metrics = useMemo(() => {
    const totalContacts = unifiedRows.length;
    const namedContacts = unifiedRows.filter((r) => !r.isPlaceholder).length;
    const placeholderContacts = totalContacts - namedContacts;
    const withEmail = unifiedRows.filter((r) => Boolean(r.email)).length;
    const withPhone = unifiedRows.filter((r) => Boolean(r.phone)).length;
    const withLinkedIn = unifiedRows.filter((r) => Boolean(r.linkedinUrl)).length;
    const uniqueCompanies = new Set(unifiedRows.map((r) => r.dbCompanyId)).size;
    const companiesNeedingEnrichment = new Set(
      unifiedRows.filter((r) => r.needsEnrichment).map((r) => r.dbCompanyId)
    ).size;

    return {
      totalContacts,
      namedContacts,
      placeholderContacts,
      withEmail,
      withPhone,
      withLinkedIn,
      uniqueCompanies,
      companiesNeedingEnrichment,
    };
  }, [unifiedRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedRows.filter((r) => {
      if (filterMode === 'NAMED' && r.isPlaceholder) return false;
      if (filterMode === 'PLACEHOLDERS' && !r.isPlaceholder) return false;
      if (
        filterMode === 'MISSING_INFO' &&
        !r.isPlaceholder &&
        Boolean(r.email) &&
        (Boolean(r.phone) || Boolean(r.linkedinUrl))
      ) {
        return false;
      }
      if (filterMode === 'HAS_EMAIL' && !r.email) return false;

      if (!q) return true;
      const haystack = [
        r.fullName,
        r.companyName,
        r.companyDomain,
        r.jobTitle,
        r.email,
        r.phone,
        r.targetRoles,
        r.location,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [unifiedRows, filterMode, searchQuery]);

  // Build synthetic MarketMapCompany for Supabase-only contacts so they can also be enriched live
  const buildSyntheticCompanyFromDb = useCallback(
    (dbCompanyId: string): MarketMapCompany | null => {
      const lead = dbLeadsByCompanyId[dbCompanyId];
      const matchingRow = unifiedRows.find((r) => r.dbCompanyId === dbCompanyId);
      if (!lead && !matchingRow) return null;

      const cleanId = dbCompanyId.replace(/^uk-/, '');
      const domain = lead?.domain || matchingRow?.companyDomain || '';
      const companyName = lead?.company_name || matchingRow?.companyName || cleanId;

      return {
        id: cleanId,
        normalizedKey: cleanId,
        companyName,
        domain,
        emailPattern: domain ? `{first}.{last}@${domain}` : '',
        region: lead?.uk_hq_city || matchingRow?.location || MARKET_META[effectiveCountry].defaultRegion,
        currency: MARKET_META[effectiveCountry].currencyCode,
        companyTier: (lead?.company_stage as MarketMapCompany['companyTier']) || 'Scaleup',
        hiringStatus: (lead?.total_open_tech_roles || 0) > 0 ? 'ACTIVE' : 'ESTABLISHED',
        openRoleCount: lead?.total_open_tech_roles || 0,
        exactJobTitlesFound: [],
        salaryMinGbp: null,
        salaryMaxGbp: null,
        compType: 'ANNUAL',
        daysOpen: null,
        bdUrgencyScore: lead?.lead_score_0_to_100 || 65,
        coreTechStack: [],
        estimatedEngTeamSize: '10-50 engineers',
        sicSector: 'Technology',
        companyNumber: lead?.companies_house_number || null,
        headhuntingAngle: lead?.recommended_pitch_angle || '',
        decisionMakers: [],
        sources: ['supabase_db'],
        isClientDnp: Boolean(lead?.non_poach_active),
      };
    },
    [dbLeadsByCompanyId, unifiedRows, effectiveCountry]
  );

  // Enrich Supabase-only companies and persist directly back into public.contacts + uk_bd_leads
  const enrichSupabaseOnlyCompanies = useCallback(
    async (dbCompanyIds: string[]) => {
      if (!isSupabaseConfigured || !sbUserEmail || dbCompanyIds.length === 0) {
        return { enriched: 0, failed: 0, newContacts: 0 };
      }

      const targetTitles =
        expandedTitles.length > 0 ? expandedTitles : effectiveParams.primaryTitles || [];
      let enriched = 0;
      let failed = 0;
      let newContacts = 0;

      for (const dbCompanyId of dbCompanyIds) {
        const synth = buildSyntheticCompanyFromDb(dbCompanyId);
        if (!synth) continue;

        const lead = dbLeadsByCompanyId[dbCompanyId];
        const existingRow = unifiedRows.find((r) => r.dbCompanyId === dbCompanyId);

        const res = await enrichCompanyViaAvailableConnectors({
          company: synth,
          country: effectiveCountry,
          targetTitles,
          skills: effectiveParams.skills || [],
          roleSkillMatrix: effectiveParams.roleSkillMatrix,
          cachedIntel: null,
          fastMode: dbCompanyIds.length > 3,
        });

        if (!res.ok || !res.intel) {
          failed += 1;
          continue;
        }

        const resolvedDomain = res.companyPatch?.domain || synth.domain;
        const resolvedPattern =
          res.companyPatch?.emailPattern ||
          (resolvedDomain ? `{first}.{last}@${resolvedDomain}` : '');
        const resolvedPhone =
          res.intel.companyContactNumber || res.companyPatch?.companyPhone || '';

        const namedDms = (res.intel.decisionMakers || []).filter(
          (d) => !isPlaceholderContactName(normalizePersonDisplayName(d.fullName) || d.fullName)
        );
        const officerContacts: ExtractedDecisionMakerRecord[] =
          namedDms.length > 0
            ? namedDms
            : (res.intel.registrySummary?.officers || [])
                .map((off, idx) => {
                  const cleanName = normalizePersonDisplayName(off.name);
                  if (!cleanName || isPlaceholderContactName(cleanName)) return null;
                  return {
                    id: `${synth.id}-officer-${idx + 1}`,
                    companyId: synth.id,
                    companyName: synth.companyName,
                    fullName: cleanName,
                    currentTitle: off.role
                      ? `Statutory ${off.role.replace(/-/g, ' ')}`
                      : 'Statutory Director',
                    roleType: 'Economic Buyer',
                    department: 'Executive Board',
                    targetRoles: existingRow?.targetRoles || targetTitles.slice(0, 3).join(', '),
                    inferredEmail: resolvedDomain
                      ? inferEmailFromPattern(cleanName, resolvedPattern, resolvedDomain)
                      : '',
                    contactNumber: resolvedPhone,
                    confidenceScore: 86,
                    sourceUrl: res.intel?.registrySummary?.registryUrl || null,
                    sourceTitle: 'Companies House / Registry Officer',
                    sourceChannel: 'company_registry',
                  } as ExtractedDecisionMakerRecord;
                })
                .filter((x): x is ExtractedDecisionMakerRecord => Boolean(x));

        if (officerContacts.length === 0) {
          failed += 1;
          continue;
        }

        const upsertRows = officerContacts.map((dm, idx) => {
          const cleanName = normalizePersonDisplayName(dm.fullName) || dm.fullName;
          const resolvedEmail =
            (dm.inferredEmail || '').trim() ||
            (resolvedDomain ? inferEmailFromPattern(cleanName, resolvedPattern, resolvedDomain) : '');
          return {
            contact_id: dm.id || `${synth.id}-enriched-${idx + 1}`,
            company_uuid: lead?.id || existingRow?.companyUuid || null,
            company_id: dbCompanyId,
            company_name: synth.companyName,
            company_domain: resolvedDomain || null,
            full_name: cleanName,
            job_title: dm.currentTitle || 'Decision Maker',
            role_type: dm.roleType || 'Hiring Manager',
            seniority: 'Director / Head',
            department: dm.department || 'Engineering',
            target_roles: dm.targetRoles || existingRow?.targetRoles || null,
            email: resolvedEmail || null,
            phone: dm.contactNumber || resolvedPhone || null,
            linkedin_url: sanitizeExternalUrl(dm.sourceUrl) && /linkedin\.com\/in\//i.test(dm.sourceUrl || '')
              ? sanitizeExternalUrl(dm.sourceUrl)
              : null,
            location: dm.location || synth.region || null,
            outreach_status: dm.outreachStatus || 'Not Contacted',
            notes: dm.notes || null,
            is_fallback_contact: false,
            confidence_score: dm.confidenceScore || 80,
            source_url: sanitizeExternalUrl(dm.sourceUrl),
          };
        });

        const { error: upsertErr } = await supabase
          .from('contacts')
          .upsert(upsertRows, { onConflict: 'contact_id' });

        if (!upsertErr) {
          enriched += 1;
          newContacts += upsertRows.length;

          // Clean up stale placeholder rows for this company
          await supabase
            .from('contacts')
            .delete()
            .eq('company_id', dbCompanyId)
            .or('is_fallback_contact.eq.true,full_name.ilike.Target %,full_name.ilike.Hiring Team%');

          if (lead?.id) {
            await supabase
              .from('uk_bd_leads')
              .update({
                domain: resolvedDomain || lead.domain,
                companies_house_number:
                  res.companyPatch?.companyNumber || lead.companies_house_number,
                target_decision_makers: upsertRows.map((u) => ({
                  contact_id: u.contact_id,
                  company_id: u.company_id,
                  company_name: u.company_name,
                  name: u.full_name,
                  full_name: u.full_name,
                  title: u.job_title,
                  email: u.email,
                  phone: u.phone,
                  linkedin_url: u.linkedin_url,
                  source_url: u.source_url,
                })),
              })
              .eq('id', lead.id);
          }
        } else {
          failed += 1;
        }
      }

      if (enriched > 0) {
        await loadSupabaseContacts();
      }
      return { enriched, failed, newContacts };
    },
    [
      sbUserEmail,
      expandedTitles,
      effectiveParams,
      buildSyntheticCompanyFromDb,
      dbLeadsByCompanyId,
      unifiedRows,
      effectiveCountry,
      loadSupabaseContacts,
    ]
  );

  const handleRunBulkEnrich = async (mode: 'missing' | 'selected' | 'all') => {
    setLastEnrichSummary(null);

    let targetMapCompanies: MarketMapCompany[] = [];
    let targetDbOnlyCompanyIds: string[] = [];

    if (mode === 'selected') {
      const selectedSet = new Set(selectedCompanyKeys);
      targetMapCompanies = companies.filter((c) => selectedSet.has(c.normalizedKey));
      targetDbOnlyCompanyIds = Array.from(
        new Set(
          unifiedRows
            .filter(
              (r) =>
                r.origin === 'supabase_db' &&
                (selectedSet.has(r.companyKey) || selectedSet.has(r.dbCompanyId))
            )
            .map((r) => r.dbCompanyId)
        )
      );
    } else if (mode === 'missing') {
      const needyMapKeys = new Set(
        unifiedRows
          .filter((r) => r.origin === 'active_map' && r.needsEnrichment)
          .map((r) => r.companyKey)
      );
      targetMapCompanies = companies.filter(
        (c) =>
          needyMapKeys.has(c.normalizedKey) ||
          companyNeedsRemoteEnrichment(
            c,
            decisionMakerIntelByCompany[c.normalizedKey] || null,
            effectiveCountry
          )
      );
      targetDbOnlyCompanyIds = Array.from(
        new Set(
          unifiedRows
            .filter((r) => r.origin === 'supabase_db' && r.needsEnrichment)
            .map((r) => r.dbCompanyId)
        )
      );
    } else {
      targetMapCompanies = [...companies];
      targetDbOnlyCompanyIds = Array.from(
        new Set(
          unifiedRows
            .filter((r) => r.origin === 'supabase_db')
            .map((r) => r.dbCompanyId)
        )
      );
    }

    if (targetMapCompanies.length === 0 && targetDbOnlyCompanyIds.length === 0) {
      toast.info('All contacts in this view already have named decision makers & contact info.');
      return;
    }

    const totalTargets = targetMapCompanies.length + targetDbOnlyCompanyIds.length;
    const toastId = toast.loading(
      `Enriching decision makers & contact info across ${totalTargets} ${
        totalTargets === 1 ? 'company' : 'companies'
      }...`
    );

    let totalEnriched = 0;
    let totalFailed = 0;
    let namedFound = 0;

    try {
      if (targetMapCompanies.length > 0) {
        const res = await onEnrichTargetCompanies(targetMapCompanies, {
          forceRefreshAll: mode !== 'missing',
          fastMode: targetMapCompanies.length > 4,
          onProgress: (p) => {
            setEnrichProgress(p);
            if (p.active && p.currentCompanyName) {
              toast.loading(
                `Finding contacts (${p.completed}/${p.total}): ${p.currentCompanyName}...`,
                { id: toastId }
              );
            }
          },
        });
        totalEnriched += res.enrichedCount;
        totalFailed += res.failedCount;
        namedFound = res.bundle.summary.namedContactCount;
      }

      if (targetDbOnlyCompanyIds.length > 0) {
        const dbRes = await enrichSupabaseOnlyCompanies(targetDbOnlyCompanyIds);
        totalEnriched += dbRes.enriched;
        totalFailed += dbRes.failed;
      }

      if (sbUserEmail) {
        await loadSupabaseContacts();
      }

      const summary = `Enriched ${totalEnriched} ${
        totalEnriched === 1 ? 'company' : 'companies'
      }${namedFound > 0 ? ` · ${namedFound} named decision makers in active map` : ''}${
        totalFailed > 0 ? ` · ${totalFailed} had no additional public contacts` : ''
      }`;
      setLastEnrichSummary(summary);
      toast.success('Contacts database enrichment finished', {
        id: toastId,
        description: summary,
      });
    } catch (err) {
      toast.error('Contact enrichment failed', {
        id: toastId,
        description: err instanceof Error ? err.message : 'Network or server error.',
      });
    } finally {
      setEnrichProgress(null);
    }
  };

  const handleEnrichSingleRow = async (row: UnifiedContactRow) => {
    setEnrichingCompanyKey(row.companyKey);
    const toastId = toast.loading(`Finding real decision makers for ${row.companyName}...`);
    try {
      if (row.origin === 'active_map') {
        const comp = companyByNormalizedKey.get(row.companyKey);
        if (!comp) {
          toast.error('Parent company not found in active map.', { id: toastId });
          return;
        }
        const res = await onEnrichTargetCompanies([comp], {
          forceRefreshAll: true,
          fastMode: false,
        });
        if (res.enrichedCount > 0) {
          const updatedComp = res.bundle.companies.find(
            (c) => c.id === comp.id || c.normalizedKey === comp.normalizedKey
          );
          const named = (updatedComp?.contacts || []).filter(
            (ct) => !isPlaceholderContactName(ct.name)
          );
          toast.success(
            named.length > 0
              ? `Found ${named.length} decision ${named.length === 1 ? 'maker' : 'makers'} at ${row.companyName}`
              : `Updated corporate registry & contact intel for ${row.companyName}`,
            { id: toastId }
          );
        } else {
          toast.info(`No additional contacts found for ${row.companyName}`, { id: toastId });
        }
      } else {
        const dbRes = await enrichSupabaseOnlyCompanies([row.dbCompanyId]);
        if (dbRes.enriched > 0) {
          toast.success(
            `Enriched ${dbRes.newContacts} contacts for ${row.companyName} in Supabase`,
            { id: toastId }
          );
        } else {
          toast.info(`No additional contacts found for ${row.companyName}`, { id: toastId });
        }
      }
    } catch (err) {
      toast.error(`Failed to enrich ${row.companyName}`, {
        id: toastId,
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setEnrichingCompanyKey(null);
    }
  };

  const handleCopyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      toast.error('Clipboard copy failed.');
    }
  };

  const openEditRow = (row: UnifiedContactRow) => {
    setEditingRow(row);
    setEditName(row.fullName);
    setEditTitle(row.jobTitle);
    setEditEmail(row.email);
    setEditPhone(row.phone);
    setEditLinkedIn(row.linkedinUrl || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setSavingEdit(true);
    try {
      const cleanName = editName.trim() || editingRow.fullName;
      const cleanTitle = editTitle.trim() || editingRow.jobTitle;
      const cleanEmail = editEmail.trim();
      const cleanPhone = editPhone.trim();
      const cleanLinkedIn = sanitizeExternalUrl(editLinkedIn.trim());

      if (editingRow.origin === 'active_map') {
        onUpdateDecisionMaker(editingRow.companyKey, editingRow.contactId, {
          fullName: cleanName,
          currentTitle: cleanTitle,
          inferredEmail: cleanEmail,
          contactNumber: cleanPhone,
          ...(cleanLinkedIn ? { sourceUrl: cleanLinkedIn } : {}),
        });
      }

      if (isSupabaseConfigured && sbUserEmail) {
        await supabase
          .from('contacts')
          .update({
            full_name: cleanName,
            job_title: cleanTitle,
            email: cleanEmail || null,
            phone: cleanPhone || null,
            linkedin_url: cleanLinkedIn || null,
            is_fallback_contact: isPlaceholderContactName(cleanName),
          })
          .eq('contact_id', editingRow.contactId);

        if (editingRow.origin === 'supabase_db') {
          await loadSupabaseContacts();
        }
      }

      toast.success(`Updated ${cleanName}`);
      setEditingRow(null);
    } catch (err) {
      toast.error('Failed to update contact', {
        description: err instanceof Error ? err.message : 'Save error.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleExportContactsCsv = () => {
    if (filteredRows.length === 0) {
      toast.info('No contacts to export.');
      return;
    }
    const headers = [
      'Full Name',
      'Job Title',
      'Role Type',
      'Company Name',
      'Company ID',
      'Domain',
      'Email',
      'Phone',
      'LinkedIn URL',
      'Target Roles',
      'Location',
      'Outreach Status',
      'Source URL',
      'Named Contact',
    ];
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredRows.map((r) =>
        [
          r.fullName,
          r.jobTitle,
          r.roleType,
          r.companyName,
          r.dbCompanyId,
          r.companyDomain,
          r.email,
          r.phone,
          r.linkedinUrl || '',
          r.targetRoles,
          r.location,
          r.outreachStatus,
          r.sourceUrl || '',
          r.isPlaceholder ? 'Placeholder' : 'Verified/Named',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expertism-contacts-database-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredRows.length} contacts to CSV.`);
  };

  const handleSbSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sbEmailInput.trim() || !sbPasswordInput) return;
    setSbAuthLoading(true);
    setSbAuthError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: sbEmailInput.trim(),
        password: sbPasswordInput,
      });
      if (error) {
        setSbAuthError(error.message);
      } else {
        setSbPasswordInput('');
        setShowSbSignIn(false);
        toast.success('Connected to Supabase Contacts Database.');
      }
    } catch (err) {
      setSbAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSbAuthLoading(false);
    }
  };

  const handleSbSignOut = async () => {
    await supabase.auth.signOut();
    toast.info('Signed out of Supabase.');
  };

  const toggleSelectCompany = (companyKey: string) => {
    setSelectedCompanyKeys((prev) =>
      prev.includes(companyKey)
        ? prev.filter((k) => k !== companyKey)
        : [...prev, companyKey]
    );
  };

  const visibleCompanyKeys = Array.from(new Set(filteredRows.map((r) => r.companyKey)));
  const allVisibleSelected =
    visibleCompanyKeys.length > 0 &&
    visibleCompanyKeys.every((k) => selectedCompanyKeys.includes(k));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedCompanyKeys((prev) =>
        prev.filter((k) => !visibleCompanyKeys.includes(k))
      );
    } else {
      setSelectedCompanyKeys((prev) =>
        Array.from(new Set([...prev, ...visibleCompanyKeys]))
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Enrichment Action Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-teal-700" />
              <h1 className="text-lg font-bold text-slate-900">
                Decision-Maker Contacts Database
              </h1>
            </div>
            <p className="text-sm text-slate-600 max-w-3xl">
              Discover real decision-maker names, direct/pattern emails, corporate phone
              numbers, and LinkedIn profiles via live X-Ray search, company websites, Companies
              House, and search grounding—removing generic target placeholders automatically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunBulkEnrich('missing')}
              disabled={
                Boolean(enrichProgress?.active) ||
                (companies.length === 0 && dbContacts.length === 0)
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white transition-colors cursor-pointer disabled:cursor-not-allowed shadow-xs"
            >
              {enrichProgress?.active ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {enrichProgress?.active
                  ? `Enriching (${enrichProgress.completed}/${enrichProgress.total})...`
                  : `Enrich Missing Contacts (${metrics.companiesNeedingEnrichment})`}
              </span>
            </button>

            {selectedCompanyKeys.length > 0 ? (
              <button
                type="button"
                onClick={() => void handleRunBulkEnrich('selected')}
                disabled={Boolean(enrichProgress?.active)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Deep Enrich Selected ({selectedCompanyKeys.length} cos)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleRunBulkEnrich('all')}
                disabled={
                  Boolean(enrichProgress?.active) ||
                  (companies.length === 0 && dbContacts.length === 0)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Deep Refresh All</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportContactsCsv}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>

            {companies.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onOpenAtsModal(companies, `Enriched Contacts (${companies.length} companies)`)
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-teal-700 text-teal-800 hover:bg-teal-50 transition-colors cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Export to ATS</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Total Contacts</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">
              {metrics.totalContacts}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              Across {metrics.uniqueCompanies} companies
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Named Decision Makers</div>
            <div className="text-xl font-bold text-teal-700 tabular-nums">
              {metrics.namedContacts}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {metrics.totalContacts > 0
                ? `${Math.round((metrics.namedContacts / metrics.totalContacts) * 100)}% identified`
                : '0% identified'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Placeholder Seats</div>
            <div
              className={`text-xl font-bold tabular-nums ${
                metrics.placeholderContacts > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {metrics.placeholderContacts}
            </div>
            <div className="text-[11px] text-slate-500">Target roles needing names</div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Work Emails</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">
              {metrics.withEmail}
            </div>
            <div className="text-[11px] text-slate-500">Verified or domain-matched</div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Phone Numbers</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">
              {metrics.withPhone}
            </div>
            <div className="text-[11px] text-slate-500">Direct or switchboard</div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">LinkedIn Profiles</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">
              {metrics.withLinkedIn}
            </div>
            <div className="text-[11px] text-slate-500">Verified X-Ray links</div>
          </div>
        </div>

        {/* Live Enrichment Progress Bar */}
        {enrichProgress?.active && (
          <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-teal-900">
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                Enriching{' '}
                <strong className="font-semibold">
                  {enrichProgress.currentCompanyName || 'company contacts'}
                </strong>
                ...
              </span>
              <span className="tabular-nums font-semibold">
                {enrichProgress.completed} / {enrichProgress.total} companies (
                {enrichProgress.enrichedCount} updated)
              </span>
            </div>
            <div className="w-full h-1.5 bg-teal-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-700 transition-all duration-300"
                style={{
                  width: `${
                    enrichProgress.total > 0
                      ? Math.round((enrichProgress.completed / enrichProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {lastEnrichSummary && !enrichProgress?.active && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              {lastEnrichSummary}
            </span>
            <button
              type="button"
              onClick={() => setLastEnrichSummary(null)}
              className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Supabase Contacts Database Connection Strip */}
        {isSupabaseConfigured && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-slate-600">
              <Database className="w-4 h-4 text-slate-500" />
              {sbUserEmail ? (
                <span>
                  Connected to Supabase <code className="font-mono text-slate-800">public.contacts</code>{' '}
                  as <strong className="text-slate-900">{sbUserEmail}</strong> ·{' '}
                  <span className="tabular-nums">{dbContacts.length}</span> stored DB records
                </span>
              ) : (
                <span>
                  Sign in to Supabase to pull &amp; save enriched records directly in{' '}
                  <code className="font-mono text-slate-800">public.contacts</code>.
                </span>
              )}
              {sbError && (
                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {sbError}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {sbUserEmail ? (
                <>
                  <button
                    type="button"
                    onClick={() => void loadSupabaseContacts()}
                    disabled={sbLoading}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${sbLoading ? 'animate-spin' : ''}`} />
                    <span>Reload DB</span>
                  </button>
                  {companies.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void onSyncSupabase().then((res) => {
                          if (res.ok) void loadSupabaseContacts();
                        })
                      }
                      disabled={isSyncingSupabase}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-teal-700 bg-teal-50 hover:bg-teal-100 text-teal-800 font-semibold cursor-pointer"
                    >
                      {isSyncingSupabase ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <UploadCloud className="w-3 h-3" />
                      )}
                      <span>Save Active Contacts to DB</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSbSignOut()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign out</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSbSignIn((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in to Supabase DB</span>
                </button>
              )}
            </div>
          </div>
        )}

        {showSbSignIn && !sbUserEmail && (
          <form
            onSubmit={(e) => void handleSbSignIn(e)}
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
          >
            <input
              type="email"
              value={sbEmailInput}
              onChange={(e) => setSbEmailInput(e.target.value)}
              placeholder="Supabase email"
              required
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
            <input
              type="password"
              value={sbPasswordInput}
              onChange={(e) => setSbPasswordInput(e.target.value)}
              placeholder="Password"
              required
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
            <button
              type="submit"
              disabled={sbAuthLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
            >
              {sbAuthLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>Connect</span>
            </button>
            {sbAuthError && <span className="text-xs text-red-600">{sbAuthError}</span>}
          </form>
        )}
      </section>

      {/* Filter & Search Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `All (${metrics.totalContacts})` },
                { id: 'NAMED', label: `Named Contacts (${metrics.namedContacts})` },
                { id: 'PLACEHOLDERS', label: `Placeholders (${metrics.placeholderContacts})` },
                { id: 'MISSING_INFO', label: 'Needs Email / Phone' },
                { id: 'HAS_EMAIL', label: `Has Email (${metrics.withEmail})` },
              ] as Array<{ id: ContactFilterMode; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  filterMode === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, company, title, email, phone..."
              className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Contacts Table */}
        {unifiedRows.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <h2 className="text-base font-semibold text-slate-900">
              No contacts in your database yet
            </h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Run a Market Sweep in the Market Mapper tab or sign in to Supabase to load existing
              contacts and enrich them with real decision-maker names and contact info.
            </p>
            <button
              type="button"
              onClick={onNavigateToMapper}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
            >
              <span>Go to Market Mapper</span>
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-2 text-sm text-slate-500">
            No contacts match the active search or filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pl-4 pr-2 w-9">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible companies"
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3">Decision Maker</th>
                  <th className="py-2.5 px-3">Company</th>
                  <th className="py-2.5 px-3">Title &amp; Target Roles</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-3">Phone</th>
                  <th className="py-2.5 px-3">Profiles</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRows.map((row) => {
                  const isSelected = selectedCompanyKeys.includes(row.companyKey);
                  const isRowEnriching = enrichingCompanyKey === row.companyKey;
                  const canOpenDrawer = row.origin === 'active_map' && companyByNormalizedKey.has(row.companyKey);
                  return (
                    <tr
                      key={row.rowKey}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        row.isPlaceholder ? 'bg-amber-50/25' : ''
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2 align-top">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectCompany(row.companyKey)}
                          aria-label={`Select ${row.companyName}`}
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer mt-0.5"
                        />
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-semibold ${
                              row.isPlaceholder ? 'text-amber-800' : 'text-slate-900'
                            }`}
                          >
                            {row.fullName}
                          </span>
                          {!row.isPlaceholder && (
                            <span title="Named decision maker" className="inline-flex">
                              <UserCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                          <span>
                            {row.isPlaceholder
                              ? 'Placeholder — click Enrich'
                              : row.roleType}
                          </span>
                          {row.origin === 'supabase_db' && (
                            <span className="font-mono text-[10px] text-slate-400">
                              Supabase DB
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        {canOpenDrawer ? (
                          <button
                            type="button"
                            onClick={() => onSelectCompany(row.companyKey)}
                            className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:text-teal-950 hover:underline text-left cursor-pointer"
                          >
                            <Building2 className="w-3.5 h-3.5 shrink-0 text-teal-700" />
                            <span>{row.companyName}</span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1 font-semibold text-slate-800">
                            <Building2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                            <span>{row.companyName}</span>
                          </div>
                        )}
                        {row.companyDomain && (
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {row.companyDomain}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top max-w-[240px]">
                        <div className="font-medium text-slate-800">{row.jobTitle}</div>
                        {row.targetRoles && (
                          <div
                            className="text-[11px] text-slate-500 truncate mt-0.5"
                            title={row.targetRoles}
                          >
                            Hiring: {row.targetRoles}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top">
                        {row.email ? (
                          <div className="inline-flex items-center gap-1.5 group">
                            <a
                              href={`mailto:${row.email}`}
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-800 hover:text-teal-700"
                            >
                              <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{row.email}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyValue(`em:${row.rowKey}`, row.email)
                              }
                              title="Copy email"
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              {copiedId === `em:${row.rowKey}` ? (
                                <Check className="w-3 h-3 text-teal-700" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        {row.phone ? (
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={`tel:${row.phone}`}
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-800 hover:text-teal-700"
                            >
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{row.phone}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyValue(`ph:${row.rowKey}`, row.phone)
                              }
                              title="Copy phone"
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              {copiedId === `ph:${row.rowKey}` ? (
                                <Check className="w-3 h-3 text-teal-700" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {row.linkedinUrl && (
                            <a
                              href={row.linkedinUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open LinkedIn Profile"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:text-sky-900 hover:underline"
                            >
                              <Linkedin className="w-3.5 h-3.5" />
                              <span>LinkedIn</span>
                            </a>
                          )}
                          {row.sourceUrl && row.sourceUrl !== row.linkedinUrl && (
                            <a
                              href={row.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open Source Reference"
                              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Source</span>
                            </a>
                          )}
                          {!row.linkedinUrl && !row.sourceUrl && (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 pl-3 pr-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleEnrichSingleRow(row)}
                            disabled={isRowEnriching || Boolean(enrichProgress?.active)}
                            title="Run deep X-Ray, website & Companies House lookup for this company"
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                              row.needsEnrichment
                                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                                : 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            {isRowEnriching ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Sparkles className="w-3 h-3" />
                            )}
                            <span>{isRowEnriching ? 'Enriching...' : 'Enrich'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditRow(row)}
                            title="Edit contact details"
                            className="inline-flex items-center justify-center p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Inline Edit Contact Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Edit Contact Details</h3>
                <p className="text-xs text-slate-500">{editingRow.companyName}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Job Title</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+44 20 ..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">LinkedIn URL</label>
                <input
                  type="url"
                  value={editLinkedIn}
                  onChange={(e) => setEditLinkedIn(e.target.value)}
                  placeholder="https://www.linkedin.com/in/..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                >
                  {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Contact</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
