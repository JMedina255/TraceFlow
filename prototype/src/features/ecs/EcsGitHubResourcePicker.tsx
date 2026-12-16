import { useEffect, useState } from 'react';
import { AlertTriangle, Folder, FileCode2, GitBranch, RefreshCw, Search } from 'lucide-react';
import { ecsApi, type EcsGitHubResourcesData, TraceFlowApiError } from '../../services/api/apiClient';

interface EcsGitHubResourcePickerProps {
  projectId: string;
  selectedBranch: string;
  selectedPath: string;
  onSelect: (selection: { filePath: string; targetBranch: string; resourceKind: 'FILE' | 'DIRECTORY' }) => void;
}

export function EcsGitHubResourcePicker({
  projectId,
  selectedBranch,
  selectedPath,
  onSelect,
}: EcsGitHubResourcePickerProps) {
  const [branch, setBranch] = useState(selectedBranch);
  const [query, setQuery] = useState('');
  const [data, setData] = useState<EcsGitHubResourcesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBranch(selectedBranch);
  }, [selectedBranch]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await ecsApi.getGitHubResources(
          projectId,
          { branch: branch || undefined, q: query || undefined },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setData(res.data);
          if (!branch && res.data.selectedBranch) {
            setBranch(res.data.selectedBranch);
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(
          err instanceof TraceFlowApiError
            ? err.message
            : 'No fue posible consultar el árbol del repositorio GitHub en solo lectura.',
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [projectId, branch, query]);

  const branchOptions = Array.from(
    new Set([
      ...(data?.primaryBranch ? [data.primaryBranch] : []),
      ...(data?.branches.map((b) => b.name) ?? []),
      ...(data?.proposedBranches.map((b) => b.name) ?? []),
    ]),
  );

  return (
    <div
      data-testid="ecs-github-picker"
      className="rounded-lg border border-gray-200 bg-slate-50/70 p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-gray-800">
          <GitBranch className="size-3.5 text-indigo-600" />
          <span>Selector de recursos GitHub (solo lectura)</span>
          {data?.repositoryFullName && (
            <span className="font-mono text-[11px] font-normal text-gray-500">
              {data.repositoryFullName}
            </span>
          )}
        </div>
        {data?.remoteStatus === 'DEGRADED' && (
          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
            <AlertTriangle className="size-3" /> Conexión GitHub degradada
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label htmlFor="ecs-picker-branch" className="block text-[11px] font-semibold text-gray-600 mb-1">
            Rama de consulta
          </label>
          <select
            id="ecs-picker-branch"
            value={branch}
            onChange={(e) => {
              const nextBranch = e.target.value;
              setBranch(nextBranch);
              if (selectedPath) {
                onSelect({
                  filePath: selectedPath,
                  targetBranch: nextBranch,
                  resourceKind: selectedPath.includes('.') ? 'FILE' : 'DIRECTORY',
                });
              }
            }}
            className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {branchOptions.length === 0 ? (
              <option value={branch || ''}>{branch || 'Sin ramas'}</option>
            ) : (
              branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                  {b === data?.primaryBranch ? ' (Principal)' : ''}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label htmlFor="ecs-picker-search" className="block text-[11px] font-semibold text-gray-600 mb-1">
            Filtrar archivo o carpeta
          </label>
          <div className="relative">
            <Search className="size-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              id="ecs-picker-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ej. src/, auth, schema.sql..."
              className="w-full rounded-md border border-gray-300 bg-white pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
      </div>

      {data?.warning && (
        <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          {data.warning}
        </div>
      )}

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800">
          {error}
        </div>
      )}

      <div className="max-h-40 overflow-y-auto rounded-md border border-gray-200 bg-white divide-y divide-gray-100">
        {loading ? (
          <div className="py-5 text-center text-xs text-gray-500 flex items-center justify-center gap-1.5">
            <RefreshCw className="size-3.5 animate-spin text-indigo-500" />
            Consultando árbol remoto...
          </div>
        ) : !data?.resources.length ? (
          <div className="py-4 px-3 text-center text-[11px] text-gray-500">
            No se encontraron recursos remotos para esta rama o filtro. Puedes ingresar manualmente la ruta autorizada.
          </div>
        ) : (
          data.resources.map((entry) => {
            const isSelected = selectedPath === entry.path;
            const kind = entry.type === 'tree' ? 'DIRECTORY' : 'FILE';
            return (
              <button
                key={`${entry.type}:${entry.path}`}
                type="button"
                data-testid={`ecs-picker-entry-${entry.path}`}
                onClick={() =>
                  onSelect({
                    filePath: entry.path,
                    targetBranch: branch || data.selectedBranch || data.primaryBranch || 'main',
                    resourceKind: kind,
                  })
                }
                className={`w-full flex items-center justify-between px-2.5 py-1.5 text-left text-xs transition-colors ${
                  isSelected ? 'bg-indigo-50 text-indigo-900 font-semibold' : 'hover:bg-gray-50 text-gray-700'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {kind === 'DIRECTORY' ? (
                    <Folder className="size-3.5 text-amber-500 shrink-0" />
                  ) : (
                    <FileCode2 className="size-3.5 text-indigo-600 shrink-0" />
                  )}
                  <span className="font-mono truncate">{entry.path}</span>
                </span>
                <span className="text-[10px] font-mono text-gray-400 shrink-0 ml-2">
                  {kind === 'DIRECTORY' ? 'CARPETA' : entry.sha.slice(0, 7)}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
