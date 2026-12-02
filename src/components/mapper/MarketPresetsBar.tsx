import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Layers,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  MarketMapPreset,
  MarketMapSearchParams,
  PRESET_VERTICALS,
} from '../../types/marketMap';
import {
  CATEGORY_PRESET_PREFIX,
  MASTER_ALL_PRESETS_ID,
} from '../../hooks/useMarketMapper';

interface MarketPresetsBarProps {
  presets: MarketMapPreset[];
  activePresetId: string | null;
  deletedBuiltinCount?: number;
  currentParams: MarketMapSearchParams;
  activeExpandedCount: number;
  isMapping: boolean;
  onApplyPreset: (presetId: string, autoRun: boolean) => void;
  onApplyAllPresets: (autoRun: boolean) => void;
  onApplyCategoryPreset: (vertical: string, autoRun: boolean) => void;
  onCreatePreset: (
    name: string,
    includeExpandedTitles: boolean,
    vertical?: string
  ) => MarketMapPreset | null;
  onUpdatePreset: (
    id: string,
    updates: {
      name?: string;
      vertical?: string;
      overwriteWithCurrentParams?: boolean;
      includeExpandedTitles?: boolean;
    }
  ) => void;
  onDeletePreset: (id: string) => void;
  onRestoreBuiltIns?: () => void;
}

type PresetPanelMode = 'idle' | 'create' | 'edit' | 'confirm-delete';

const VERTICAL_SHORT_LABELS: Record<string, string> = {
  'Digital Transformation': 'Digital Transformation',
  'Software & Application Engineering and Development': 'Software & App Eng',
  'Data Development & Analysis': 'Data & BI',
  'Machine Learning & Automation': 'ML & Automation',
  'Cybersecurity & DevSecOps': 'Cybersecurity & DevSecOps',
  'AI Development & Engineering': 'AI Development & Eng',
};

export const MarketPresetsBar: React.FC<MarketPresetsBarProps> = ({
  presets,
  activePresetId,
  deletedBuiltinCount = 0,
  currentParams,
  activeExpandedCount,
  isMapping,
  onApplyPreset,
  onApplyAllPresets,
  onApplyCategoryPreset,
  onCreatePreset,
  onUpdatePreset,
  onDeletePreset,
  onRestoreBuiltIns,
}) => {
  const [mode, setMode] = useState<PresetPanelMode>('idle');
  const [autoRunOnSelect, setAutoRunOnSelect] = useState(false);
  const [selectedVertical, setSelectedVertical] = useState<string>('ALL');
  const [filterQuery, setFilterQuery] = useState('');

  const [nameInput, setNameInput] = useState('');
  const [verticalInput, setVerticalInput] = useState<string>('Custom');
  const [includePills, setIncludePills] = useState(true);
  const [overwriteParams, setOverwriteParams] = useState(true);

  const isMasterActive = activePresetId === MASTER_ALL_PRESETS_ID;
  const activeCategoryName =
    activePresetId && activePresetId.startsWith(CATEGORY_PRESET_PREFIX)
      ? activePresetId.slice(CATEGORY_PRESET_PREFIX.length)
      : null;
  const activePreset = presets.find((p) => p.id === activePresetId) || null;

  useEffect(() => {
    if (mode === 'edit' && !activePreset) {
      setMode('idle');
    }
    if (mode === 'confirm-delete' && !activePreset) {
      setMode('idle');
    }
  }, [mode, activePreset]);

  const totalUniqueTitleCount = useMemo(() => {
    const s = new Set<string>();
    for (const p of presets) {
      for (const t of p.params.primaryTitles) {
        if (t.trim()) s.add(t.trim());
      }
    }
    return s.size;
  }, [presets]);

  const verticalTabs = useMemo(() => {
    const counts = new Map<string, number>();
    const titlesByVertical = new Map<string, Set<string>>();
    for (const p of presets) {
      const v = p.vertical || 'Custom';
      counts.set(v, (counts.get(v) || 0) + 1);
      const tSet = titlesByVertical.get(v) || new Set<string>();
      for (const t of p.params.primaryTitles) {
        if (t.trim()) tSet.add(t.trim());
      }
      titlesByVertical.set(v, tSet);
    }

    const ordered: Array<{
      key: string;
      label: string;
      count: number;
      titleCount: number;
    }> = [];
    if ((counts.get('Custom') || 0) > 0) {
      ordered.push({
        key: 'Custom',
        label: 'Custom',
        count: counts.get('Custom') || 0,
        titleCount: titlesByVertical.get('Custom')?.size || 0,
      });
    }
    for (const v of PRESET_VERTICALS) {
      const c = counts.get(v) || 0;
      if (c > 0) {
        ordered.push({
          key: v,
          label: VERTICAL_SHORT_LABELS[v] || v,
          count: c,
          titleCount: titlesByVertical.get(v)?.size || 0,
        });
      }
    }
    for (const [k, c] of counts.entries()) {
      if (
        k !== 'Custom' &&
        !PRESET_VERTICALS.includes(k as (typeof PRESET_VERTICALS)[number])
      ) {
        ordered.push({
          key: k,
          label: k,
          count: c,
          titleCount: titlesByVertical.get(k)?.size || 0,
        });
      }
    }
    return ordered;
  }, [presets]);

  const groupedForSelect = useMemo(() => {
    const groups = new Map<string, MarketMapPreset[]>();
    for (const p of presets) {
      const v = p.vertical || 'Custom';
      const list = groups.get(v) || [];
      list.push(p);
      groups.set(v, list);
    }
    const result: Array<{ label: string; items: MarketMapPreset[] }> = [];
    const customItems = groups.get('Custom');
    if (customItems && customItems.length > 0) {
      result.push({ label: 'Custom Presets', items: customItems });
    }
    for (const v of PRESET_VERTICALS) {
      const items = groups.get(v);
      if (items && items.length > 0) {
        result.push({ label: v, items });
      }
    }
    for (const [k, items] of groups.entries()) {
      if (
        k !== 'Custom' &&
        !PRESET_VERTICALS.includes(k as (typeof PRESET_VERTICALS)[number])
      ) {
        result.push({ label: k, items });
      }
    }
    return result;
  }, [presets]);

  const visiblePresets = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return presets.filter((p) => {
      const v = p.vertical || 'Custom';
      if (selectedVertical !== 'ALL' && v !== selectedVertical) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        v.toLowerCase().includes(q) ||
        p.params.primaryTitles.some((t) => t.toLowerCase().includes(q)) ||
        p.params.skills.some((s) => s.toLowerCase().includes(q)) ||
        (p.params.skillsBoolean || '').toLowerCase().includes(q)
      );
    });
  }, [presets, selectedVertical, filterQuery]);

  const selectedVerticalTab =
    selectedVertical !== 'ALL'
      ? verticalTabs.find((t) => t.key === selectedVertical) || null
      : null;

  const suggestedName = (() => {
    const regionPart =
      currentParams.regions[0] || (currentParams.country === 'ZA' ? 'SA' : 'UK');
    const titlePart = currentParams.primaryTitles[0] || 'Engineering';
    const stackPart = currentParams.skills.slice(0, 2).join(' / ');
    return stackPart
      ? `${regionPart} — ${currentParams.seniority} ${titlePart} (${stackPart})`
      : `${regionPart} — ${currentParams.seniority} ${titlePart}`;
  })();

  const openCreate = () => {
    setNameInput(suggestedName);
    setVerticalInput(
      selectedVertical !== 'ALL' ? selectedVertical : 'Custom'
    );
    setIncludePills(true);
    setMode('create');
  };

  const openEdit = () => {
    if (!activePreset) return;
    setNameInput(activePreset.name);
    setVerticalInput(activePreset.vertical || 'Custom');
    setOverwriteParams(true);
    setIncludePills(true);
    setMode('edit');
  };

  const handleSaveCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const created = onCreatePreset(nameInput, includePills, verticalInput);
    if (created) {
      setMode('idle');
      setNameInput('');
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePreset) return;
    onUpdatePreset(activePreset.id, {
      name: nameInput,
      vertical: verticalInput,
      overwriteWithCurrentParams: overwriteParams,
      includeExpandedTitles: includePills,
    });
    setMode('idle');
  };

  const handleConfirmDelete = () => {
    if (!activePreset) return;
    onDeletePreset(activePreset.id);
    setMode('idle');
  };

  return (
    <section
      aria-label="Market Map Presets"
      className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 space-y-3"
    >
      {/* Top Compact Controls Strip */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <Bookmark className="w-4 h-4 text-teal-700" />
            <span className="text-xs font-bold text-slate-900 whitespace-nowrap">
              Market Map Presets
            </span>
            <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
              {presets.length} saved
            </span>
          </div>

          {/* Grouped Preset Selector Dropdown */}
          <select
            aria-label="Select Market Map Preset"
            value={activePresetId || ''}
            disabled={isMapping || presets.length === 0}
            onChange={(e) => {
              if (e.target.value) {
                onApplyPreset(e.target.value, autoRunOnSelect);
                setMode('idle');
              }
            }}
            className="h-8 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 max-w-[340px] truncate focus:outline-none focus:border-teal-700"
          >
            {presets.length === 0 ? (
              <option value="">No presets saved</option>
            ) : (
              <>
                {!activePresetId && <option value="">Select a preset...</option>}
                <optgroup label="Master &amp; Category-Wide Presets">
                  <option value={MASTER_ALL_PRESETS_ID}>
                    All Market Map Presets — Master Map ({presets.length} presets · {totalUniqueTitleCount} roles)
                  </option>
                  {verticalTabs.map((tab) => (
                    <option key={tab.key} value={`${CATEGORY_PRESET_PREFIX}${tab.key}`}>
                      Entire Category: {tab.label} ({tab.count} preset{tab.count === 1 ? '' : 's'} · {tab.titleCount} role{tab.titleCount === 1 ? '' : 's'})
                    </option>
                  ))}
                </optgroup>
                {groupedForSelect.map((grp) => (
                  <optgroup key={grp.label} label={grp.label}>
                    {grp.items.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </>
            )}
          </select>

          {/* Search Filter inside Presets */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter roles or skills..."
              aria-label="Filter saved presets"
              className="h-8 w-44 sm:w-52 pl-8 pr-7 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                aria-label="Clear preset filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Right CRUD & Auto-Run Controls */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isMapping || presets.length === 0}
            onClick={() => {
              onApplyAllPresets(true);
              setMode('idle');
            }}
            title={`Combine all ${presets.length} presets (${totalUniqueTitleCount} job titles) into one master market map and run immediately`}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
              isMasterActive
                ? 'bg-teal-700 border-teal-700 text-white'
                : 'bg-teal-50 border-teal-700 text-teal-900 hover:bg-teal-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Map All Presets</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoRunOnSelect((v) => !v)}
            aria-pressed={autoRunOnSelect}
            title="When enabled, selecting a preset immediately runs Map Full Market"
            className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              autoRunOnSelect
                ? 'bg-teal-50 border-teal-700 text-teal-900'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Play className="w-3 h-3" />
            <span>Auto-map on select</span>
          </button>

          <button
            type="button"
            onClick={openCreate}
            className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save as Preset</span>
          </button>

          <button
            type="button"
            disabled={!activePreset}
            onClick={openEdit}
            className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Edit</span>
          </button>

          {mode === 'confirm-delete' && activePreset ? (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="h-8 px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setMode('idle')}
                className="h-8 px-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!activePreset}
              onClick={() => setMode('confirm-delete')}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-red-50 hover:border-red-300 hover:text-red-700 disabled:opacity-40 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}

          {deletedBuiltinCount > 0 && onRestoreBuiltIns && (
            <button
              type="button"
              onClick={onRestoreBuiltIns}
              title={`Restore ${deletedBuiltinCount} deleted built-in preset(s)`}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-600 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restore ({deletedBuiltinCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Vertical Category Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 border-t border-slate-100 pt-2.5">
        <button
          type="button"
          onClick={() => setSelectedVertical('ALL')}
          className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
            selectedVertical === 'ALL'
              ? 'bg-slate-900 text-white font-semibold'
              : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
          }`}
        >
          All Verticals ({presets.length})
        </button>

        {verticalTabs.map((tab) => {
          const active = selectedVertical === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSelectedVertical(tab.key)}
              title={tab.key}
              className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                active
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      {/* Category-Wide or Master-All Action Strip */}
      {presets.length > 0 && !filterQuery && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          {selectedVertical === 'ALL' ? (
            <>
              <div className="text-xs text-slate-700 min-w-0">
                <span className="font-semibold text-slate-900">Master Market Preset:</span>{' '}
                <span className="tabular-nums">
                  Combine all {presets.length} presets ({totalUniqueTitleCount} job titles &amp; role skill matrices) as one unified map.
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isMapping}
                  onClick={() => {
                    onApplyAllPresets(false);
                    setMode('idle');
                  }}
                  className={`h-7 px-2.5 rounded-md border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 ${
                    isMasterActive
                      ? 'bg-teal-50 border-teal-700 text-teal-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Load All Presets ({totalUniqueTitleCount} titles)
                </button>
                <button
                  type="button"
                  disabled={isMapping}
                  onClick={() => {
                    onApplyAllPresets(true);
                    setMode('idle');
                  }}
                  className="h-7 px-3 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  <span>Map Entire Library</span>
                </button>
              </div>
            </>
          ) : selectedVerticalTab ? (
            <>
              <div className="text-xs text-slate-700 min-w-0">
                <span className="font-semibold text-slate-900">
                  Category: {selectedVerticalTab.key}
                </span>{' '}
                <span className="text-slate-500 tabular-nums">
                  ({selectedVerticalTab.count} preset{selectedVerticalTab.count === 1 ? '' : 's'} · {selectedVerticalTab.titleCount} job title{selectedVerticalTab.titleCount === 1 ? '' : 's'})
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isMapping}
                  onClick={() => {
                    onApplyCategoryPreset(selectedVerticalTab.key, false);
                    setMode('idle');
                  }}
                  className={`h-7 px-2.5 rounded-md border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 ${
                    activeCategoryName === selectedVerticalTab.key
                      ? 'bg-teal-50 border-teal-700 text-teal-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Select Entire Category ({selectedVerticalTab.titleCount} titles)
                </button>
                <button
                  type="button"
                  disabled={isMapping}
                  onClick={() => {
                    onApplyCategoryPreset(selectedVerticalTab.key, true);
                    setMode('idle');
                  }}
                  className="h-7 px-3 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  <span>Map Entire Category</span>
                </button>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Preset Quick-Select Buttons */}
      {visiblePresets.length > 0 ? (
        <div
          className={`flex flex-wrap gap-1.5 ${
            selectedVertical === 'ALL' && !filterQuery ? 'max-h-24 overflow-y-auto pr-1' : ''
          }`}
        >
          {visiblePresets.map((preset) => {
            const isSelected = preset.id === activePresetId;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isMapping}
                onClick={() => {
                  onApplyPreset(preset.id, autoRunOnSelect);
                  setMode('idle');
                }}
                title={`${preset.vertical || 'Custom'} · ${preset.params.regions.join(', ')} · ${
                  preset.params.seniority
                }${
                  preset.params.skillsBoolean?.trim()
                    ? ` · Stack: ${preset.params.skillsBoolean.trim()}`
                    : preset.params.skills.length > 0
                    ? ` · Stack: ${preset.params.skills.join(', ')}`
                    : ''
                }`}
                className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border disabled:opacity-60 ${
                  isSelected
                    ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-slate-500 py-1">
          No presets match &ldquo;{filterQuery}&rdquo; in this vertical.
        </p>
      )}

      {/* Quiet Unboxed Active Preset Stack Metadata */}
      {mode === 'idle' && (isMasterActive || activeCategoryName) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100 tabular-nums">
          <span className="font-semibold text-teal-800">
            {isMasterActive
              ? `Master Preset · All ${presets.length} Market Presets`
              : `Category Preset · ${activeCategoryName}`}
          </span>
          <span aria-hidden="true">·</span>
          <span>{currentParams.regions.join(', ')}</span>
          <span aria-hidden="true">·</span>
          <span>{currentParams.seniority}</span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-700 font-medium">
            {currentParams.primaryTitles.length} job titles &amp; {currentParams.skills.length} skills loaded
          </span>
          <span aria-hidden="true">·</span>
          <span>Click &ldquo;Save as Preset&rdquo; to store a custom copy</span>
        </div>
      )}

      {activePreset && mode === 'idle' && !isMasterActive && !activeCategoryName && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
          <span className="font-semibold text-slate-700">
            {activePreset.vertical || 'Custom'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{activePreset.params.regions.join(', ')}</span>
          <span aria-hidden="true">·</span>
          <span>{activePreset.params.seniority}</span>
          {activePreset.params.skillsBoolean?.trim() ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-600 truncate max-w-2xl">
                Boolean: {activePreset.params.skillsBoolean.trim()}
              </span>
            </>
          ) : activePreset.params.skills.length > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-600">
                Non-negotiable stack: {activePreset.params.skills.join(', ')}
              </span>
            </>
          ) : null}
        </div>
      )}

      {/* Inline Create / Edit Form */}
      {(mode === 'create' || (mode === 'edit' && activePreset)) && (
        <form
          onSubmit={mode === 'create' ? handleSaveCreate : handleSaveEdit}
          className="pt-2.5 border-t border-slate-200 flex flex-col xl:flex-row xl:items-center gap-2.5"
        >
          <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-2">
            <label
              htmlFor="preset-name-input"
              className="text-xs font-semibold text-slate-700 whitespace-nowrap"
            >
              {mode === 'create' ? 'New Preset Name:' : 'Edit Preset:'}
            </label>
            <input
              id="preset-name-input"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. London — Senior Backend Software Engineer"
              autoFocus
              className="flex-1 h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-teal-700"
            />
            <select
              aria-label="Preset Vertical Category"
              value={verticalInput}
              onChange={(e) => setVerticalInput(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-teal-700"
            >
              <option value="Custom">Custom</option>
              {PRESET_VERTICALS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
            {mode === 'edit' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={overwriteParams}
                  onChange={(e) => setOverwriteParams(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                <span>Update with current search parameters</span>
              </label>
            )}

            {(mode === 'create' || overwriteParams) && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={includePills}
                  onChange={(e) => setIncludePills(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                <span className="tabular-nums">
                  Include active title pills ({activeExpandedCount})
                </span>
              </label>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={!nameInput.trim()}
                className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{mode === 'create' ? 'Save Preset' : 'Save Changes'}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('idle')}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
};
