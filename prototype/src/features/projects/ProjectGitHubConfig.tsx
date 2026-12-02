import { useContext, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderGit2,
  GitBranch,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useBlocker } from 'react-router-dom';
import { confirmPendingEditExit, PendingEditContext } from '../../components/layout/PendingEditContext';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type {
  GitHubBranchesData,
  GitHubConfigContextData,
  GitHubDirectoryData,
  GitStrategyCode,
} from '../../types/github';
import {
  buildGitStructurePreview,
  buildProposedBranchesForStrategy,
  createInitialTempGitConfig,
  DEFAULT_GIT_STRATEGIES,
  hasTempGitConfigChanges,
  PURPOSE_LABELS,
  validateTempGitConfig,
} from './githubConfig';
import type { ProposedBranchPurpose, TempGitConfigDraft } from './githubConfig';

interface ProjectGitHubConfigProps {
  projectId: string;
  wizard?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'denied'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; context: GitHubConfigContextData; directory: GitHubDirectoryData };

export function ProjectGitHubConfig({ projectId, wizard = false, onDirtyChange }: ProjectGitHubConfigProps) {
  const pendingCtx = useContext(PendingEditContext);
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [reloadTick, setReloadTick] = useState(0);

  const [baseline, setBaseline] = useState<TempGitConfigDraft | null>(null);
  const [draft, setDraft] = useState<TempGitConfigDraft | null>(null);
  const [branchesData, setBranchesData] = useState<GitHubBranchesData | null>(null);
  const [branchesLoading, setBranchesLoading] = useState(false);

  // 1. Cargar contexto MIMCP + ECS + directorio de instalaciones/repositorios
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    void Promise.all([
      projectsApi.getGitHubConfigContext(projectId, controller.signal),
      projectsApi.getGitHubDirectory(projectId, { page: 1, pageSize: 50 }, controller.signal),
    ])
      .then(([ctxRes, dirRes]) => {
        if (controller.signal.aborted) return;
        const context = ctxRes.data;
        const directory = dirRes.data;
        setLoadState({ kind: 'ready', context, directory });
        const initialRepo = directory.items.find(i => i.linkStatus === 'LINKED_CURRENT') ?? directory.items[0] ?? null;
        const initialDraft = createInitialTempGitConfig(context, directory.selectedInstallationId, initialRepo);
        setBaseline(initialDraft);
        setDraft(prev => prev ?? initialDraft);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof TraceFlowApiError && [401, 403].includes(err.statusCode)) {
          setLoadState({ kind: 'denied', message: err.message || 'Acceso denegado.' });
        } else {
          setLoadState({
            kind: 'error',
            message: err instanceof Error ? err.message : 'No fue posible cargar la configuración Git temporal.',
          });
        }
      });
    return () => controller.abort();
  }, [projectId, reloadTick]);

  const readyDirectory = loadState.kind === 'ready' ? loadState.directory : null;
  const readyContext = loadState.kind === 'ready' ? loadState.context : null;
  const draftRepoId = draft?.repoId ?? null;

  const selectedRepo = useMemo(() => {
    if (!readyDirectory || !draftRepoId) return null;
    return readyDirectory.items.find(i => i.id === draftRepoId) ?? null;
  }, [readyDirectory, draftRepoId]);

  const repoOwner = selectedRepo?.ownerLogin ?? '';
  const repoName = selectedRepo?.name ?? '';
  const repoInstId = selectedRepo?.installationId;
  const canReadCatalog = Boolean(readyDirectory?.capabilities.readCatalog.enabled);

  // 2. Consultar ramas existentes del repositorio seleccionado en solo lectura
  useEffect(() => {
    if (!repoOwner || !repoName || !canReadCatalog) {
      return;
    }
    const controller = new AbortController();
    void projectsApi
      .getGitHubRepoBranches(projectId, repoOwner, repoName, { installationId: repoInstId, page: 1, pageSize: 50 }, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) {
          setBranchesData(res.data);
          setBranchesLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setBranchesData(null);
          setBranchesLoading(false);
        }
      });
    return () => controller.abort();
  }, [projectId, repoOwner, repoName, repoInstId, canReadCatalog]);

  const dirty = useMemo(() => {
    if (!draft || !baseline) return false;
    return hasTempGitConfigChanges(draft, baseline);
  }, [draft, baseline]);

  useEffect(() => {
    onDirtyChange?.(dirty);
    pendingCtx?.setPending(dirty);
    return () => {
      pendingCtx?.setPending(false);
    };
  }, [dirty, onDirtyChange, pendingCtx]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const blocker = useBlocker(wizard && dirty);
  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (confirmPendingEditExit('Hay cambios en la configuración Git temporal en memoria. ¿Salir y descartarlos?')) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    }
  }, [blocker]);

  const existingBranches = useMemo(
    () => (branchesData && branchesData.repoFullName === selectedRepo?.fullName ? branchesData.branches.map(b => b.name) : []),
    [branchesData, selectedRepo?.fullName],
  );

  const validation = useMemo(() => {
    if (!draft || !readyContext || !readyDirectory) return null;
    return validateTempGitConfig({
      draft,
      canConfigure: readyContext.canConfigure,
      canReadCatalog: readyDirectory.capabilities.readCatalog.enabled,
      selectedRepo,
      existingBranches,
      ecsReferences: readyContext.ecsReferences,
      currentSnapshotId: readyContext.methodology.snapshotId,
      currentSnapshotVersion: readyContext.methodology.snapshotVersion,
    });
  }, [draft, readyContext, readyDirectory, selectedRepo, existingBranches]);

  const preview = useMemo(() => {
    if (!draft || !readyContext) return null;
    return buildGitStructurePreview({
      draft,
      selectedRepo,
      existingBranches,
      ecsReferences: readyContext.ecsReferences,
    });
  }, [draft, selectedRepo, existingBranches, readyContext]);

  if (loadState.kind === 'loading') {
    return (
      <p role="status" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-950">
        Cargando estrategia MIMCP, referencias ECS y repositorios autorizados…
      </p>
    );
  }

  if (loadState.kind === 'denied') {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
        <p className="font-semibold">Acceso denegado</p>
        <p className="mt-1">{loadState.message}</p>
      </div>
    );
  }

  if (loadState.kind === 'error') {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 space-y-2">
        <p className="font-semibold">Error al cargar configuración Git</p>
        <p>{loadState.message}</p>
        <button
          type="button"
          onClick={() => {
            setLoadState({ kind: 'loading' });
            setReloadTick(t => t + 1);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900"
        >
          <RefreshCw className="size-3.5" /> Reintentar
        </button>
      </div>
    );
  }

  if (!draft || !readyContext || !readyDirectory || !validation || !preview) {
    return null;
  }

  const strategies = readyContext.strategies.length > 0 ? readyContext.strategies : Object.values(DEFAULT_GIT_STRATEGIES);
  const selectedStrategyContract = strategies.find(s => s.code === draft.strategy) ?? DEFAULT_GIT_STRATEGIES[draft.strategy];

  const handleInstallationChange = (instId: number) => {
    setLoadState({ kind: 'loading' });
    setBranchesData(null);
    void projectsApi
      .getGitHubDirectory(projectId, { installationId: instId, page: 1, pageSize: 50 })
      .then(res => {
        setLoadState({ kind: 'ready', context: readyContext, directory: res.data });
        const nextRepo = res.data.items[0] ?? null;
        setDraft(prev => prev ? {
          ...prev,
          installationId: instId,
          repoId: nextRepo?.id ?? null,
          primaryBranch: nextRepo?.defaultBranch || prev.primaryBranch,
        } : prev);
      });
  };

  const handleStrategySelect = (nextStrategy: GitStrategyCode) => {
    const contract = strategies.find(s => s.code === nextStrategy) ?? DEFAULT_GIT_STRATEGIES[nextStrategy];
    const nextPrimary = selectedRepo?.defaultBranch || contract.defaultPrimaryBranch || draft.primaryBranch;
    setDraft(prev => prev ? {
      ...prev,
      strategy: nextStrategy,
      primaryBranch: nextPrimary,
      proposedBranches: buildProposedBranchesForStrategy(
        nextStrategy,
        nextPrimary,
        strategies,
        readyContext.methodology.scmDirectories,
      ),
    } : prev);
  };

  const handleApplyMimcpSuggestion = () => {
    const suggested = readyContext.methodology.suggestedStrategy ?? 'GITHUB_FLOW';
    handleStrategySelect(suggested);
  };

  const handleAddProposedBranch = () => {
    setDraft(prev => {
      if (!prev) return prev;
      const idx = prev.proposedBranches.length + 1;
      return {
        ...prev,
        proposedBranches: [
          ...prev.proposedBranches,
          {
            id: `branch-custom-${Date.now()}-${idx}`,
            name: `feature/rama-${idx}`,
            purpose: 'FEATURE',
            baseBranch: prev.primaryBranch || 'main',
            protected: false,
            ecsPathPrefix: readyContext.methodology.scmDirectories[0] ?? '',
          },
        ],
      };
    });
  };

  const handleReset = () => {
    if (!baseline) return;
    if (!dirty || confirmPendingEditExit('¿Descartar los cambios temporales de configuración Git y volver al borrador base?')) {
      setDraft(baseline);
    }
  };

  return (
    <section aria-label="Configuración Git temporal" className="space-y-4">
      {/* Cabecera temporal y guardas */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-indigo-300 bg-white px-2.5 py-0.5 font-semibold text-indigo-900">
              Configuración temporal en memoria
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${
              dirty
                ? 'border-amber-300 bg-amber-100 text-amber-950'
                : 'border-emerald-300 bg-emerald-100 text-emerald-950'
            }`}>
              {dirty ? 'Cambios temporales sin guardar' : 'Sin cambios pendientes'}
            </span>
          </div>
          <p className="text-indigo-950">{readyContext.readOnlyNotice}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReloadTick(t => t + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
          >
            <RefreshCw className="size-3.5" /> Revalidar contexto
          </button>
          <button
            type="button"
            disabled={!dirty}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" /> Descartar cambios
          </button>
        </div>
      </div>

      {/* Sugerencia metodológica MIMCP */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm text-xs">
        <div>
          {readyContext.methodology.hasConfirmedSnapshot ? (
            <>
              <p className="font-bold text-gray-950">
                Snapshot MIMCP vigente: {readyContext.methodology.templateCode} · Versión {readyContext.methodology.snapshotVersion}
              </p>
              <p className="text-gray-600 mt-0.5">
                Estrategia Git recomendada por contrato: <strong className="font-mono text-indigo-800">{readyContext.methodology.suggestedStrategy}</strong>
                {readyContext.methodology.autoTagPattern ? ` · Tag: ${readyContext.methodology.autoTagPattern}` : ''}
              </p>
            </>
          ) : (
            <>
              <p className="font-bold text-gray-950">Sin metodología MIMCP confirmada</p>
              <p className="text-gray-600 mt-0.5">
                Puedes configurar manualmente estrategia, rama principal y ramas propuestas mientras defines el Paso 3.
              </p>
            </>
          )}
        </div>
        {readyContext.methodology.hasConfirmedSnapshot && readyContext.methodology.suggestedStrategy && (
          <button
            type="button"
            onClick={handleApplyMimcpSuggestion}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
          >
            <Sparkles className="size-3.5" /> Aplicar estrategia MIMCP
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Columna izquierda: selección, estrategia, ramas */}
        <div className="lg:col-span-7 space-y-4">
          {/* Selección de instalación y repositorio */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3 text-xs">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-950">
              <FolderGit2 className="size-4 text-indigo-700" /> Instalación y repositorio autorizado
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="font-medium text-gray-700">
                <span className="mb-1 block">Instalación organizacional</span>
                <select
                  value={draft.installationId ?? ''}
                  onChange={e => {
                    const id = Number(e.target.value);
                    if (Number.isFinite(id) && id > 0) handleInstallationChange(id);
                  }}
                  className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                >
                  {readyDirectory.installations.length === 0 ? (
                    <option value="">Sin instalaciones registradas</option>
                  ) : (
                    readyDirectory.installations.map(inst => (
                      <option key={inst.installationId} value={inst.installationId}>
                        {inst.accountLogin} (#{inst.installationId})
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="font-medium text-gray-700">
                <span className="mb-1 block">Repositorio autorizado</span>
                <select
                  value={draft.repoId ?? ''}
                  onChange={e => {
                    const nextId = Number(e.target.value);
                    const nextRepo = readyDirectory.items.find(i => i.id === nextId) ?? null;
                    setBranchesLoading(Boolean(nextRepo && canReadCatalog));
                    setDraft(prev => prev ? {
                      ...prev,
                      repoId: Number.isFinite(nextId) && nextId > 0 ? nextId : null,
                      primaryBranch: nextRepo?.defaultBranch || prev.primaryBranch,
                    } : prev);
                  }}
                  className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                >
                  {readyDirectory.items.length === 0 ? (
                    <option value="">Sin repositorios disponibles</option>
                  ) : (
                    readyDirectory.items.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.fullName} ({item.permissions.push ? 'push' : 'solo lectura'})
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>
          </div>

          {/* Estrategia Git y rama principal */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3 text-xs">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-950">
              <GitBranch className="size-4 text-indigo-700" /> Estrategia Git y rama principal
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="font-medium text-gray-700">
                <span className="mb-1 block">Estrategia Git (personalizable)</span>
                <select
                  value={draft.strategy}
                  onChange={e => handleStrategySelect(e.target.value as GitStrategyCode)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                >
                  {strategies.map(s => (
                    <option key={s.code} value={s.code}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="font-medium text-gray-700">
                <span className="mb-1 block">Rama principal</span>
                <input
                  type="text"
                  value={draft.primaryBranch}
                  onChange={e => setDraft(prev => prev ? { ...prev, primaryBranch: e.target.value } : prev)}
                  list="github-existing-branches"
                  placeholder="main o master"
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 font-mono text-xs text-gray-900"
                />
                <datalist id="github-existing-branches">
                  {existingBranches.map(b => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </label>
            </div>

            <p className="rounded-lg border border-gray-100 bg-gray-50 p-2.5 text-[11px] text-gray-700">
              {selectedStrategyContract.description}
            </p>

            {/* Ramas existentes vs propuestas */}
            <div className="space-y-1.5 border-t border-gray-100 pt-2">
              <p className="font-semibold text-gray-900">
                Ramas existentes en GitHub {branchesLoading ? '(consultando…)' : `(${existingBranches.length})`}
              </p>
              {existingBranches.length === 0 ? (
                <p className="rounded border border-dashed border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900">
                  El repositorio seleccionado no tiene ramas publicadas (repositorio vacío o aún no consultado).
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {existingBranches.map(name => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setDraft(prev => prev ? { ...prev, primaryBranch: name } : prev)}
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${
                        draft.primaryBranch.trim() === name
                          ? 'border-indigo-400 bg-indigo-100 font-bold text-indigo-950'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                      }`}
                    >
                      Existente: {name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Ramas adicionales propuestas */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-950">Ramas adicionales propuestas</h3>
              <button
                type="button"
                onClick={handleAddProposedBranch}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <Plus className="size-3.5" /> Añadir rama propuesta
              </button>
            </div>

            {draft.proposedBranches.length === 0 ? (
              <p className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-3 text-gray-500">
                Sin ramas adicionales propuestas; operará únicamente con la rama principal.
              </p>
            ) : (
              <div className="space-y-2.5">
                {draft.proposedBranches.map(branch => {
                  const err = validation.branchErrors[branch.id];
                  const existsRemote = existingBranches.includes(branch.name.trim());
                  return (
                    <div
                      key={branch.id}
                      className={`rounded-lg border p-3 space-y-2 ${
                        err ? 'border-rose-300 bg-rose-50/50' : 'border-gray-200 bg-gray-50/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          err
                            ? 'border-rose-300 bg-rose-100 text-rose-950'
                            : existsRemote
                              ? 'border-emerald-300 bg-emerald-100 text-emerald-950'
                              : 'border-indigo-300 bg-indigo-100 text-indigo-950'
                        }`}>
                          {err ? 'Con error' : existsRemote ? 'Ya existe en GitHub' : 'Propuesta nueva (sin crear)'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDraft(prev => prev ? {
                            ...prev,
                            proposedBranches: prev.proposedBranches.filter(b => b.id !== branch.id),
                          } : prev)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 hover:text-rose-900"
                        >
                          <Trash2 className="size-3.5" /> Quitar
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <label className="font-medium text-gray-700">
                          <span className="mb-0.5 block text-[11px]">Nombre de rama</span>
                          <input
                            type="text"
                            value={branch.name}
                            onChange={e => setDraft(prev => prev ? {
                              ...prev,
                              proposedBranches: prev.proposedBranches.map(b => b.id === branch.id ? { ...b, name: e.target.value } : b),
                            } : prev)}
                            className="w-full rounded border border-gray-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </label>
                        <label className="font-medium text-gray-700">
                          <span className="mb-0.5 block text-[11px]">Propósito</span>
                          <select
                            value={branch.purpose}
                            onChange={e => setDraft(prev => prev ? {
                              ...prev,
                              proposedBranches: prev.proposedBranches.map(b => b.id === branch.id ? { ...b, purpose: e.target.value as ProposedBranchPurpose } : b),
                            } : prev)}
                            className="w-full rounded border border-gray-300 bg-white px-2 py-1 text-xs"
                          >
                            {Object.entries(PURPOSE_LABELS).map(([k, lbl]) => (
                              <option key={k} value={k}>{lbl}</option>
                            ))}
                          </select>
                        </label>
                        <label className="font-medium text-gray-700">
                          <span className="mb-0.5 block text-[11px]">Prefijo ECS / directorio</span>
                          <input
                            type="text"
                            value={branch.ecsPathPrefix}
                            onChange={e => setDraft(prev => prev ? {
                              ...prev,
                              proposedBranches: prev.proposedBranches.map(b => b.id === branch.id ? { ...b, ecsPathPrefix: e.target.value } : b),
                            } : prev)}
                            placeholder="ej. src/ o docs/"
                            className="w-full rounded border border-gray-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </label>
                      </div>
                      {err && <p className="text-[11px] font-semibold text-rose-800">{err}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Columna derecha: validaciones y vista previa de estructura Git */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3 text-xs" aria-label="Validaciones de configuración Git">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h3 className="text-sm font-bold text-gray-950">Validaciones y guardas</h3>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                validation.valid ? 'bg-emerald-100 text-emerald-950' : 'bg-rose-100 text-rose-950'
              }`}>
                {validation.valid ? 'Estructura válida' : `${validation.errors.length} error(es)`}
              </span>
            </div>

            {validation.errors.length > 0 && (
              <ul className="space-y-1.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-900">
                {validation.errors.map(err => (
                  <li key={err} className="flex items-start gap-1.5">
                    <ShieldAlert className="size-3.5 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </li>
                ))}
              </ul>
            )}

            {validation.warnings.length > 0 ? (
              <ul className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-amber-950">
                {validation.warnings.map(warn => (
                  <li key={warn} className="flex items-start gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                    <span>{warn}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                <CheckCircle2 className="size-4 shrink-0" />
                Sin advertencias de permisos, duplicidades o cambios metodológicos.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-gray-200 bg-slate-950 p-4 text-slate-100 shadow-sm space-y-3 text-xs" aria-label="Vista previa de estructura Git">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h3 className="font-bold text-white">Vista previa de estructura Git</h3>
              <span className="font-mono text-[10px] text-indigo-300">{draft.strategy}</span>
            </div>
            <p className="font-mono text-xs text-emerald-300">/{preview.repoFullName}</p>
            <ul className="space-y-1.5 font-mono text-[11px]">
              {preview.nodes.map(node => (
                <li key={`${node.kind}-${node.name}`} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-900 px-2.5 py-1.5">
                  <span>
                    {node.kind.startsWith('PRIMARY') ? 'HEAD -> ' : `├─ (${node.baseBranch}) -> `}
                    <strong className="text-white">{node.name}</strong>
                    {node.ecsPathPrefix ? ` [${node.ecsPathPrefix}]` : ''}
                  </span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] ${
                    node.kind === 'PROPOSED_NEW' || node.kind === 'PRIMARY_INITIAL'
                      ? 'bg-indigo-900 text-indigo-200'
                      : 'bg-emerald-900 text-emerald-200'
                  }`}>
                    {node.kind === 'PRIMARY_EXISTING'
                      ? 'Principal existente'
                      : node.kind === 'PRIMARY_INITIAL'
                        ? 'Principal inicial propuesta'
                        : node.kind === 'EXISTING_REMOTE'
                          ? 'Existente en GitHub'
                          : node.kind === 'PROPOSED_EXISTING'
                            ? 'Ya existe en GitHub'
                            : 'Propuesta temporal'}
                  </span>
                </li>
              ))}
            </ul>
            {preview.ecsPaths.length > 0 && (
              <div className="border-t border-slate-800 pt-2 space-y-1">
                <p className="text-[11px] font-semibold text-slate-300">Rutas ECS referenciadas:</p>
                <div className="flex flex-wrap gap-1.5">
                  {preview.ecsPaths.map(p => (
                    <span key={p} className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-sky-300">
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
