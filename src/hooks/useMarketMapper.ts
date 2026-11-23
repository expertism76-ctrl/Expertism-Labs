import { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import {
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  SavedMarketMap,
  SweepMetadata,
} from '../types/marketMap';
import { exportCompaniesToCsv } from '../utils/marketMapUtils';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const STORAGE_MAPS_KEY = 'expertism_saved_market_maps_v1';
const STORAGE_ACTIVE_ID_KEY = 'expertism_active_market_map_id_v1';
const STORAGE_DNP_KEY = 'expertism_client_dnp_keys_v1';

const DEFAULT_PARAMS: MarketMapSearchParams = {
  country: 'UK',
  regions: ['London'],
  primaryTitles: ['Java Developer'],
  skills: ['Spring Boot', 'AWS', 'Kafka'],
  seniority: 'Senior',
};

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildFallbackExpandedTitles(primaryTitles: string[]): string[] {
  const base = primaryTitles.map((t) => t.trim()).filter(Boolean);
  const seed = (base[0] || 'Software Engineer').toLowerCase();
  const extras =
    seed.includes('java') || seed.includes('jvm')
      ? [
          'Java Developer',
          'Senior Java Engineer',
          'Java Software Engineer',
          'Backend Software Engineer (JVM)',
          'JVM Engineer',
          'Java / Kotlin Engineer',
          'Distributed Systems Engineer',
          'Platform Engineer (Java)',
          'Microservices Software Engineer',
          'Principal Java Developer',
        ]
      : seed.includes('python') || seed.includes('ml') || seed.includes('ai')
      ? [
          'Python Developer',
          'Senior Python Engineer',
          'Backend Engineer (Python)',
          'Machine Learning Engineer',
          'AI Systems Engineer',
          'Data Platform Engineer',
          'MLOps Engineer',
          'Distributed Systems Engineer',
          'Staff Python Engineer',
        ]
      : seed.includes('platform') || seed.includes('devops') || seed.includes('sre')
      ? [
          'Platform Engineer',
          'Site Reliability Engineer (SRE)',
          'Senior DevOps Engineer',
          'Cloud Infrastructure Engineer',
          'Kubernetes Platform Engineer',
          'Staff Infrastructure Engineer',
          'Cloud Reliability Engineer',
          'Principal Platform Architect',
        ]
      : [
          'Software Engineer',
          'Senior Software Engineer',
          'Backend Software Engineer',
          'Full Stack Engineer',
          'Staff Software Engineer',
          'Principal Software Engineer',
          'Platform Engineer',
          'Engineering Lead',
          'Distributed Systems Engineer',
        ];

  return Array.from(new Set([...base, ...extras])).slice(0, 12);
}

export function useMarketMapper() {
  const [savedMaps, setSavedMaps] = useState<SavedMarketMap[]>(() =>
    readStorageJson<SavedMarketMap[]>(STORAGE_MAPS_KEY, [])
  );
  const [activeMapId, setActiveMapId] = useState<string | null>(() => {
    const stored = localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
    if (stored) return stored;
    const maps = readStorageJson<SavedMarketMap[]>(STORAGE_MAPS_KEY, []);
    return maps[0]?.id ?? null;
  });
  const [clientDnpKeys, setClientDnpKeys] = useState<string[]>(() =>
    readStorageJson<string[]>(STORAGE_DNP_KEY, [])
  );

  const activeMap = useMemo(
    () => savedMaps.find((m) => m.id === activeMapId) || null,
    [savedMaps, activeMapId]
  );

  const [params, setParams] = useState<MarketMapSearchParams>(() =>
    activeMap?.params
      ? { ...activeMap.params, country: activeMap.params.country || 'UK' }
      : DEFAULT_PARAMS
  );
  const [expandedTitles, setExpandedTitles] = useState<string[]>(
    () => activeMap?.expandedTitles || buildFallbackExpandedTitles(DEFAULT_PARAMS.primaryTitles)
  );
  const [activeExpandedTitles, setActiveExpandedTitles] = useState<string[]>(
    () =>
      activeMap?.activeExpandedTitles ||
      buildFallbackExpandedTitles(DEFAULT_PARAMS.primaryTitles)
  );

  const [isExpanding, setIsExpanding] = useState(false);
  const [isMapping, setIsMapping] = useState(false);
  const [isDeepening, setIsDeepening] = useState(false);
  const [isSyncingSupabase, setIsSyncingSupabase] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MAPS_KEY, JSON.stringify(savedMaps));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [savedMaps]);

  useEffect(() => {
    try {
      if (activeMapId) localStorage.setItem(STORAGE_ACTIVE_ID_KEY, activeMapId);
      else localStorage.removeItem(STORAGE_ACTIVE_ID_KEY);
    } catch {
      // Ignore
    }
  }, [activeMapId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DNP_KEY, JSON.stringify(clientDnpKeys));
    } catch {
      // Ignore
    }
  }, [clientDnpKeys]);

  const dnpKeySet = useMemo(() => new Set(clientDnpKeys), [clientDnpKeys]);

  const applyDnpFlags = useCallback(
    (companies: MarketMapCompany[]): MarketMapCompany[] =>
      companies.map((c) => ({
        ...c,
        isClientDnp: dnpKeySet.has(c.normalizedKey),
      })),
    [dnpKeySet]
  );

  const activeCompanies = useMemo(
    () => applyDnpFlags(activeMap?.companies || []),
    [activeMap, applyDnpFlags]
  );

  const expandTitles = useCallback(
    async (customParams?: MarketMapSearchParams): Promise<string[]> => {
      const target = customParams || params;
      if (target.primaryTitles.length === 0) return [];
      setIsExpanding(true);
      try {
        const res = await fetch('/api/market-map/expand-titles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            country: target.country || 'UK',
            jobTitles: target.primaryTitles,
            skills: target.skills,
            seniority: target.seniority,
            regions: target.regions,
          }),
        });
        if (!res.ok) {
          const fallback = buildFallbackExpandedTitles(target.primaryTitles);
          setExpandedTitles(fallback);
          setActiveExpandedTitles(fallback);
          return fallback;
        }
        const json = (await res.json()) as { expandedTitles?: string[] };
        const expanded =
          json.expandedTitles && json.expandedTitles.length > 0
            ? json.expandedTitles
            : buildFallbackExpandedTitles(target.primaryTitles);
        setExpandedTitles(expanded);
        setActiveExpandedTitles(expanded);
        return expanded;
      } catch {
        const fallback = buildFallbackExpandedTitles(target.primaryTitles);
        setExpandedTitles(fallback);
        setActiveExpandedTitles(fallback);
        return fallback;
      } finally {
        setIsExpanding(false);
      }
    },
    [params]
  );

  const switchCountry = useCallback(
    (nextCountry: MarketCountry) => {
      const meta = MARKET_META[nextCountry];
      setParams((prev) => {
        if ((prev.country || 'UK') === nextCountry) return prev;
        const nextRegions =
          prev.regions.some((r) => r.startsWith('All '))
            ? [meta.allRegion]
            : [meta.defaultRegion];
        return {
          ...prev,
          country: nextCountry,
          regions: nextRegions,
        };
      });
      toast.info(`Switched market scope to ${meta.label} (${meta.currencyCode})`);
    },
    []
  );

  const mapFullMarket = useCallback(
    async (overrideParams?: MarketMapSearchParams) => {
      const rawParams = overrideParams || params;
      const country: MarketCountry = rawParams.country || 'UK';
      const searchParams: MarketMapSearchParams = { ...rawParams, country };
      const meta = MARKET_META[country];

      if (searchParams.primaryTitles.length === 0) {
        toast.error('Add at least one primary job title before mapping.');
        return;
      }
      if (searchParams.regions.length === 0) {
        toast.error(`Select at least one ${meta.shortLabel} region.`);
        return;
      }

      setIsMapping(true);
      setMapError(null);

      try {
        // Step 1: Expand job titles dynamically if primary titles changed or empty
        const expandedList = await expandTitles(searchParams);

        // Step 2: Execute multi-segment parallel sweep
        const res = await fetch('/api/market-map/sweep', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            country,
            regions: searchParams.regions,
            primaryTitles: searchParams.primaryTitles,
            expandedTitles: expandedList,
            skills: searchParams.skills,
            seniority: searchParams.seniority,
            excludeCompanies: [],
            isDeepen: false,
            deepenRound: 0,
          }),
        });

        const payload = (await res.json()) as {
          companies?: MarketMapCompany[];
          sweepMetadata?: SweepMetadata;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(payload.error || 'Market sweep failed.');
        }

        const companies = applyDnpFlags(payload.companies || []);
        const nowIso = new Date().toISOString();
        const regionTitle = searchParams.regions.slice(0, 2).join(', ');
        const mapName = `${meta.shortLabel} · ${searchParams.primaryTitles[0]} · ${regionTitle}${
          searchParams.regions.length > 2 ? ` +${searchParams.regions.length - 2}` : ''
        }`;

        const newMap: SavedMarketMap = {
          id: `map-${Date.now()}`,
          name: mapName,
          createdAtUtc: nowIso,
          updatedAtUtc: nowIso,
          params: searchParams,
          expandedTitles: expandedList,
          activeExpandedTitles: expandedList,
          companies,
          sweepMetadata: payload.sweepMetadata || {
            country,
            passesExecuted: [],
            adzunaCount: 0,
            companiesHouseCount: 0,
            geminiCount: companies.length,
            deepenRounds: 0,
            warnings: [],
          },
        };

        setSavedMaps((prev) => [newMap, ...prev]);
        setActiveMapId(newMap.id);

        if (newMap.sweepMetadata.warnings.length > 0) {
          toast.warning(`Mapped ${companies.length} companies with partial connector warnings`, {
            description: newMap.sweepMetadata.warnings[0],
          });
        } else {
          toast.success(`Mapped ${companies.length} ${meta.marketNoun} companies`, {
            description: `${newMap.sweepMetadata.passesExecuted.length} parallel sweeps completed`,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to complete market sweep.';
        setMapError(msg);
        toast.error('Market Sweep Error', { description: msg });
      } finally {
        setIsMapping(false);
      }
    },
    [params, expandTitles, applyDnpFlags]
  );

  const deepenMarketSweep = useCallback(async () => {
    if (!activeMap) return;
    setIsDeepening(true);
    setMapError(null);

    try {
      const country: MarketCountry = activeMap.params.country || 'UK';
      const meta = MARKET_META[country];
      const existingNames = activeMap.companies.map((c) => c.companyName);
      const existingKeys = new Set(activeMap.companies.map((c) => c.normalizedKey));

      const res = await fetch('/api/market-map/sweep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country,
          regions: activeMap.params.regions,
          primaryTitles: activeMap.params.primaryTitles,
          expandedTitles: activeExpandedTitles,
          skills: activeMap.params.skills,
          seniority: activeMap.params.seniority,
          excludeCompanies: existingNames,
          isDeepen: true,
          deepenRound: activeMap.sweepMetadata.deepenRounds,
        }),
      });

      const payload = (await res.json()) as {
        companies?: MarketMapCompany[];
        sweepMetadata?: SweepMetadata;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Deepen market sweep failed.');
      }

      const incoming = applyDnpFlags(payload.companies || []).filter(
        (c) => !existingKeys.has(c.normalizedKey)
      );

      if (incoming.length === 0) {
        toast.info('No additional unique employers uncovered in this sweep round.');
        return;
      }

      const nowIso = new Date().toISOString();
      setSavedMaps((prev) =>
        prev.map((m) =>
          m.id === activeMap.id
            ? {
                ...m,
                updatedAtUtc: nowIso,
                companies: [...m.companies, ...incoming],
                sweepMetadata: {
                  passesExecuted: Array.from(
                    new Set([
                      ...m.sweepMetadata.passesExecuted,
                      ...(payload.sweepMetadata?.passesExecuted || []),
                    ])
                  ),
                  adzunaCount:
                    m.sweepMetadata.adzunaCount + (payload.sweepMetadata?.adzunaCount || 0),
                  companiesHouseCount:
                    m.sweepMetadata.companiesHouseCount +
                    (payload.sweepMetadata?.companiesHouseCount || 0),
                  geminiCount:
                    m.sweepMetadata.geminiCount + (payload.sweepMetadata?.geminiCount || 0),
                  deepenRounds: m.sweepMetadata.deepenRounds + 1,
                  warnings: payload.sweepMetadata?.warnings || [],
                },
              }
            : m
        )
      );

      toast.success(`Uncovered +${incoming.length} new ${meta.shortLabel} companies`, {
        description: `Total addressable map expanded to ${
          activeMap.companies.length + incoming.length
        } companies.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to deepen market sweep.';
      setMapError(msg);
      toast.error('Deepen Sweep Failed', { description: msg });
    } finally {
      setIsDeepening(false);
    }
  }, [activeMap, activeExpandedTitles, applyDnpFlags]);

  const toggleExpandedTitle = useCallback(
    (title: string) => {
      setActiveExpandedTitles((prev) => {
        const next = prev.includes(title)
          ? prev.filter((t) => t !== title)
          : [...prev, title];
        if (activeMap) {
          setSavedMaps((maps) =>
            maps.map((m) => (m.id === activeMap.id ? { ...m, activeExpandedTitles: next } : m))
          );
        }
        return next;
      });
    },
    [activeMap]
  );

  const addCustomExpandedTitle = useCallback(
    (title: string) => {
      const clean = title.trim();
      if (!clean) return;
      setExpandedTitles((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      setActiveExpandedTitles((prev) => {
        const next = prev.includes(clean) ? prev : [...prev, clean];
        if (activeMap) {
          setSavedMaps((maps) =>
            maps.map((m) =>
              m.id === activeMap.id
                ? {
                    ...m,
                    expandedTitles: m.expandedTitles.includes(clean)
                      ? m.expandedTitles
                      : [...m.expandedTitles, clean],
                    activeExpandedTitles: next,
                  }
                : m
            )
          );
        }
        return next;
      });
    },
    [activeMap]
  );

  const toggleClientDnp = useCallback((company: MarketMapCompany) => {
    const key = company.normalizedKey;
    setClientDnpKeys((prev) => {
      const exists = prev.includes(key);
      const next = exists ? prev.filter((k) => k !== key) : [...prev, key];
      toast[exists ? 'info' : 'warning'](
        exists
          ? `Removed Client Do-Not-Poach flag on ${company.companyName}`
          : `Marked ${company.companyName} as Client (Do Not Poach)`
      );
      return next;
    });
  }, []);

  const selectSavedMap = useCallback(
    (id: string) => {
      const target = savedMaps.find((m) => m.id === id);
      if (!target) return;
      setActiveMapId(id);
      setParams({ ...target.params, country: target.params.country || 'UK' });
      setExpandedTitles(target.expandedTitles);
      setActiveExpandedTitles(target.activeExpandedTitles);
      setMapError(null);
    },
    [savedMaps]
  );

  const deleteSavedMap = useCallback(
    (id: string) => {
      setSavedMaps((prev) => {
        const remaining = prev.filter((m) => m.id !== id);
        if (activeMapId === id) {
          const next = remaining[0] || null;
          setActiveMapId(next?.id ?? null);
          if (next) {
            setParams({ ...next.params, country: next.params.country || 'UK' });
            setExpandedTitles(next.expandedTitles);
            setActiveExpandedTitles(next.activeExpandedTitles);
          }
        }
        return remaining;
      });
      toast.info('Saved market map deleted.');
    },
    [activeMapId]
  );

  const renameSavedMap = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setSavedMaps((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, name: clean, updatedAtUtc: new Date().toISOString() } : m
      )
    );
  }, []);

  const exportActiveCsv = useCallback(() => {
    if (!activeMap || activeCompanies.length === 0) {
      toast.error('Run a Market Sweep first before exporting CSV.');
      return;
    }
    exportCompaniesToCsv(
      activeMap.name,
      activeCompanies,
      activeMap.params.country || 'UK'
    );
    toast.success(`Exported ${activeCompanies.length} companies to CSV.`);
  }, [activeMap, activeCompanies]);

  const syncActiveMapToSupabase = useCallback(async () => {
    if (!activeMap || !isSupabaseConfigured) return;
    setIsSyncingSupabase(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        toast.info('Saved locally in browser storage', {
          description:
            'Supabase URL is configured, but no authenticated RLS session is active. Map remains safely saved in localStorage.',
        });
        return;
      }

      const payloadRows = activeCompanies.slice(0, 50).map((c) => ({
        company_id: `uk-${c.normalizedKey}`,
        company_name: c.companyName,
        domain: c.domain,
        companies_house_number: c.companyNumber,
        uk_hq_city: c.region,
        company_stage: c.companyTier,
        total_open_tech_roles: c.openRoleCount,
        internal_ta_bottleneck_detected: (c.daysOpen || 0) >= 30,
        lead_score_0_to_100: c.bdUrgencyScore,
        priority_tier:
          c.bdUrgencyScore >= 80 ? 'HOT' : c.bdUrgencyScore >= 55 ? 'WARM' : 'MONITOR',
        recommended_pitch_angle: c.headhuntingAngle,
        is_active_client: Boolean(c.isClientDnp),
        non_poach_active: Boolean(c.isClientDnp),
      }));

      const { error } = await supabase
        .from('uk_bd_leads')
        .upsert(payloadRows, { onConflict: 'company_id' });

      if (error) throw error;
      toast.success(`Synced ${payloadRows.length} companies to Supabase uk_bd_leads.`);
    } catch (err) {
      toast.warning('Supabase sync skipped; localStorage copy preserved', {
        description: err instanceof Error ? err.message : 'RLS session required for cloud sync.',
      });
    } finally {
      setIsSyncingSupabase(false);
    }
  }, [activeMap, activeCompanies]);

  return {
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
    clientDnpCount: clientDnpKeys.length,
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
  };
}
