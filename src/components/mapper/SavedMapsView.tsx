import React, { useState } from 'react';
import {
  Check,
  CloudUpload,
  Download,
  FolderOpen,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { SavedMarketMap } from '../../types/marketMap';
import { exportCompaniesToCsv } from '../../utils/marketMapUtils';
import { isSupabaseConfigured } from '../../lib/supabase';

interface SavedMapsViewProps {
  savedMaps: SavedMarketMap[];
  activeMapId: string | null;
  clientDnpCount: number;
  isSyncingSupabase: boolean;
  onSelectMap: (id: string) => void;
  onRenameMap: (id: string, name: string) => void;
  onDeleteMap: (id: string) => void;
  onSyncActiveSupabase: () => void;
  onNavigateToMapper: () => void;
}

export const SavedMapsView: React.FC<SavedMapsViewProps> = ({
  savedMaps,
  activeMapId,
  clientDnpCount,
  isSyncingSupabase,
  onSelectMap,
  onRenameMap,
  onDeleteMap,
  onSyncActiveSupabase,
  onNavigateToMapper,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const startRename = (map: SavedMarketMap) => {
    setEditingId(map.id);
    setDraftName(map.name);
  };

  const commitRename = (id: string) => {
    if (draftName.trim()) {
      onRenameMap(id, draftName.trim());
    }
    setEditingId(null);
  };

  return (
    <section className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Saved Market Maps
          </h1>
          <p className="text-xs text-slate-600 mt-1 tabular-nums">
            Stored locally in your browser ({savedMaps.length} saved maps · {clientDnpCount}{' '}
            Do-Not-Poach client flags active across all maps).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isSupabaseConfigured && activeMapId && (
            <button
              type="button"
              onClick={onSyncActiveSupabase}
              disabled={isSyncingSupabase}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50 cursor-pointer"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>{isSyncingSupabase ? 'Syncing...' : 'Sync Active Map to Supabase'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onNavigateToMapper}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white cursor-pointer"
          >
            New Market Sweep
          </button>
        </div>
      </div>

      {savedMaps.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">No saved market maps yet</h2>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Run a full-market sweep in the Market Mapper workspace and every generated niche map
            will be saved automatically here for instant reload or CSV export.
          </p>
          <button
            type="button"
            onClick={onNavigateToMapper}
            className="inline-flex items-center px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white cursor-pointer"
          >
            Open Market Mapper
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <th className="py-3 px-4">Map Name & Parameters</th>
                  <th className="py-3 px-4">Companies</th>
                  <th className="py-3 px-4">Hiring Split</th>
                  <th className="py-3 px-4">Updated</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {savedMaps.map((m) => {
                  const isActive = m.id === activeMapId;
                  const activeHiring = m.companies.filter((c) => c.hiringStatus === 'ACTIVE').length;
                  const established = m.companies.length - activeHiring;
                  const isEditing = editingId === m.id;

                  return (
                    <tr
                      key={m.id}
                      className={isActive ? 'bg-teal-50/40' : 'hover:bg-slate-50/80'}
                    >
                      <td className="py-3.5 px-4 align-top">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5 max-w-sm">
                            <input
                              type="text"
                              value={draftName}
                              onChange={(e) => setDraftName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename(m.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              className="flex-1 px-2.5 py-1 text-sm border border-teal-600 rounded bg-white text-slate-900 focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => commitRename(m.id)}
                              className="p-1 text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                              aria-label="Save map name"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-1 text-slate-500 hover:bg-slate-100 rounded cursor-pointer"
                              aria-label="Cancel rename"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900">{m.name}</span>
                              {isActive && (
                                <span className="text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                                  Active
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {m.params.country === 'ZA' ? 'South Africa (ZAR)' : 'UK (GBP)'} ·{' '}
                              {m.params.seniority} · {m.params.regions.join(', ')}
                              {m.params.skills.length > 0
                                ? ` · ${m.params.skills.join(', ')}`
                                : ''}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top tabular-nums font-semibold text-slate-900">
                        {m.companies.length}
                        {m.sweepMetadata.deepenRounds > 0 && (
                          <div className="text-[11px] font-normal text-slate-500">
                            +{m.sweepMetadata.deepenRounds} deepen sweep
                            {m.sweepMetadata.deepenRounds > 1 ? 's' : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs text-slate-700 tabular-nums">
                        {activeHiring} actively hiring · {established} established
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(m.updatedAtUtc).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectMap(m.id);
                              onNavigateToMapper();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>Open</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              exportCompaniesToCsv(
                                m.name,
                                m.companies,
                                m.params.country || 'UK'
                              )
                            }
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                            title="Export CSV"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(m)}
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                            title="Rename map"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMap(m.id)}
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-red-700 hover:border-red-200 hover:bg-red-50 cursor-pointer"
                            title="Delete map"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
