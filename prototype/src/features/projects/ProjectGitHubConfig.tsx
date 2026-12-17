import { useContext, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderGit2,
  GitBranch,
  History,
  Link2,
  Link2Off,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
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
  GitHubRepositoryCapabilities,
  GitStrategyCode,
} from '../../types/github';
import {
  buildGitStructurePreview,
  buildProposedBranchesForStrategy,
  createInitialTempGitConfig,
  DEFAULT_GIT_STRATEGIES,
  getActiveLinkBannerMeta,
  getConfirmedGitConfigMeta,
  hasTempGitConfigChanges,
  PURPOSE_LABELS,
  rebaseTempGitConfigPrimary,
  summarizeBranchSync,
  validateTempGitConfig,
} from './githubConfig';
import type { ProposedBranchPurpose, TempGitConfigDraft } from './githubConfig';
import { ACCESS_META, BRANCH_WRITE_LABEL } from './githubDirectory';

interface ProjectGitHubConfigProps {
  projectId: string;
  wizard?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onConfigUpdated?: () => void;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'denied'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; context: GitHubConfigContextData; directory: GitHubDirectoryData };

export function ProjectGitHubConfig({
  projectId,
  wizard = false,
  onDirtyChange,
  onConfigUpdated,
}: ProjectGitHubConfigProps) {
  const pendingCtx = useContext(PendingEditContext);
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [reloadTick, setReloadTick] = useState(0);
  const [branchRefreshTick, setBranchRefreshTick] = useState(0);

  const [baseline, setBaseline] = useState<TempGitConfigDraft | null>(null);
  const [draft, setDraft] = useState<TempGitConfigDraft | null>(null);
  const [branchesData, setBranchesData] = useState<GitHubBranchesData | null>(null);
  const [branchesLoading, setBranchesLoading] = useState(false);

  const [actionBusy, setActionBusy] = useState<'saving' | 'confirming' | 'revalidating' | 'validating' | 'unlinking' | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ kind: 'ok' | 'err'; message: string } | null>(null);

  // 1. Cargar contexto MIMCP/ECS/persistencia + directorio de instalaciones/repositorios
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    void projectsApi
      .getGitHubConfigContext(projectId, controller.signal)
      .then(async (ctxRes) => {
        if (controller.signal.aborted) return;
        const context = ctxRes.data;
        const preferredInstId =
          context.persistence?.draft?.installationId ??
          context.persistence?.confirmed?.installationId ??
          undefined;
        const dirRes = await projectsApi.getGitHubDirectory(
          projectId,
          { installationId: preferredInstId, page: 1, pageSize: 50 },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const directory = dirRes.data;
        setLoadState({ kind: 'ready', context, directory });

        const savedRepoId =
          context.persistence?.draft?.githubRepoId ??
          context.persistence?.confirmed?.githubRepoId ??
          null;
        const initialRepo =
          (savedRepoId ? directory.items.find(i => i.id === savedRepoId) : undefined) ??
          directory.items.find(i => i.linkStatus === 'LINKED_CURRENT') ??
          directory.items[0] ??
          null;
        const initialDraft = createInitialTempGitConfig(context, directory.selectedInstallationId, initialRepo);
        setBaseline(initialDraft);
        setDraft(initialDraft);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof TraceFlowApiError && [401, 403].includes(err.statusCode)) {
          setLoadState({ kind: 'denied', message: err.message || 'Acceso denegado.' });
        } else {
          setLoadState({
            kind: 'error',
            message: err instanceof Error ? err.message : 'No fue posible cargar la configuración Git.',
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
  const isMockMode = (readyContext?.persistence?.clientMode ?? readyDirectory?.mode) === 'mock';
  const canReadCatalog = Boolean(readyDirectory?.capabilities.readCatalog.enabled);
  const primaryBranch = draft?.primaryBranch.trim() ?? '';
  const scopeKey = JSON.stringify([projectId, repoInstId, repoOwner, repoName, primaryBranch, reloadTick, branchRefreshTick]);
  const [branchAccess, setBranchAccess] = useState<{ key: string; data: GitHubRepositoryCapabilities | null } | null>(null);
  const branchCapabilities = branchAccess?.key === scopeKey ? branchAccess.data : null;
  const canLinkApp = Boolean(branchCapabilities?.writeGranted || branchCapabilities?.simulatedLink);
  const canWriteSelectedBranch = Boolean(branchCapabilities?.canLink || branchCapabilities?.simulatedLink);

  useEffect(() => {
    if (!canReadCatalog || !repoInstId || !repoOwner || !repoName || !primaryBranch) return;
    const controller = new AbortController();
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    void projectsApi
      .getGitHubRepoCapabilities(projectId, repoOwner, repoName, repoInstId, primaryBranch, controller.signal)
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setBranchAccess({ key: scopeKey, data });
        const evidence = data.verifiedOperations.find(item => item.operation === 'UPDATE_REF' &&
          item.ref === `refs/heads/${data.branch}`);
        if (evidence) {
          expiryTimer = setTimeout(() => setBranchAccess({ key: scopeKey, data: null }),
            Math.max(0, Date.parse(evidence.expiresAt) - Date.now()));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setBranchAccess({ key: scopeKey, data: null });
      });
    return () => {
      controller.abort();
      clearTimeout(expiryTimer);
    };
  }, [projectId, canReadCatalog, repoInstId, repoOwner, repoName, primaryBranch, scopeKey]);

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
  }, [projectId, repoOwner, repoName, repoInstId, canReadCatalog, reloadTick, branchRefreshTick]);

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
      if (confirmPendingEditExit('Hay cambios sin guardar en la configuración Git. ¿Salir y descartarlos?')) {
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
      canLinkApp,
      canWriteSelectedBranch,
      selectedRepo,
      existingBranches,
      ecsReferences: readyContext.ecsReferences,
      hasConfirmedMethodology: readyContext.methodology.hasConfirmedSnapshot,
      suggestedStrategy: readyContext.methodology.suggestedStrategy,
      currentSnapshotId: readyContext.methodology.snapshotId,
      currentSnapshotVersion: readyContext.methodology.snapshotVersion,
      currentDeliverablesRevisionId: readyContext.deliverables?.revisionId ?? null,
    });
  }, [draft, readyContext, readyDirectory, canLinkApp, canWriteSelectedBranch, selectedRepo, existingBranches]);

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
        Cargando estrategia MIMCP, entregables confirmados y estado Git del proyecto…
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
  const persistence = readyContext.persistence;
  const savedDraft = persistence?.draft ?? null;
  const confirmedRev = persistence?.confirmed ?? null;
  const revalidation = persistence?.revalidation ?? null;
  const baseOptions = Array.from(new Set([draft.primaryBranch.trim(), ...existingBranches].filter(Boolean)));

  const applyContextSync = (nextContext: GitHubConfigContextData) => {
    setLoadState(prev => (prev.kind === 'ready' ? { ...prev, context: nextContext } : prev));
    const syncRepo = readyDirectory.items.find(i =>
      i.id === (nextContext.persistence?.draft?.githubRepoId ?? nextContext.persistence?.confirmed?.githubRepoId ?? draft.repoId),
    ) ?? selectedRepo;
    const synced = createInitialTempGitConfig(nextContext, nextContext.persistence?.draft?.installationId ?? draft.installationId, syncRepo);
    setBaseline(synced);
    setDraft(synced);
    setBranchRefreshTick(t => t + 1);
    onConfigUpdated?.();
  };

  const handleInstallationChange = (instId: number) => {
    setLoadState({ kind: 'loading' });
    setBranchesData(null);
    setActionFeedback(null);
    void projectsApi
      .getGitHubDirectory(projectId, { installationId: instId, page: 1, pageSize: 50 })
      .then(res => {
        setLoadState({ kind: 'ready', context: readyContext, directory: res.data });
        const nextRepo = res.data.items[0] ?? null;
        setDraft(prev => prev
          ? rebaseTempGitConfigPrimary(prev, nextRepo?.defaultBranch || prev.primaryBranch, {
              installationId: instId,
              repoId: nextRepo?.id ?? null,
            })
          : prev);
      });
  };

  const handleStrategySelect = (nextStrategy: GitStrategyCode) => {
    const contract = strategies.find(s => s.code === nextStrategy) ?? DEFAULT_GIT_STRATEGIES[nextStrategy];
    const nextPrimary = selectedRepo?.defaultBranch || contract.defaultPrimaryBranch || draft.primaryBranch;
    setActionFeedback(null);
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
    setActionFeedback(null);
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
            baseBranch: prev.primaryBranch.trim() || 'main',
            protected: false,
            ecsPathPrefix: readyContext.methodology.scmDirectories[0] ?? '',
          },
        ],
      };
    });
  };

  const handleReset = () => {
    if (!baseline) return;
    if (!dirty || confirmPendingEditExit('¿Descartar los cambios sin guardar y volver al último borrador?')) {
      setDraft(baseline);
      setActionFeedback(null);
    }
  };

  const handleSaveDraft = () => {
    if (!selectedRepo || !draft.installationId || !validation.dimensions.operational.canSaveDraft) return;
    setActionBusy('saving');
    setActionFeedback(null);
    void projectsApi
      .saveGitHubConfigDraft(projectId, {
        installationId: draft.installationId,
        repoId: selectedRepo.id,
        repoOwner: selectedRepo.ownerLogin,
        repoName: selectedRepo.name,
        strategy: draft.strategy,
        primaryBranch: draft.primaryBranch.trim(),
        proposedBranches: draft.proposedBranches.map(b => ({
          name: b.name.trim(),
          purpose: b.purpose,
          baseBranch: b.baseBranch.trim() || draft.primaryBranch.trim(),
          protected: b.protected,
          ecsPathPrefix: b.ecsPathPrefix.trim(),
        })),
        snapshotId: readyContext.methodology.snapshotId,
        deliverablesRevisionId: readyContext.deliverables?.revisionId ?? null,
        baseVersion: confirmedRev?.version ?? 0,
        expectedRevision: savedDraft?.id ?? null,
      })
      .then(res => {
        applyContextSync(res.data.context);
        setActionFeedback({ kind: 'ok', message: res.message });
      })
      .catch((err: unknown) => {
        setActionFeedback({
          kind: 'err',
          message: err instanceof Error ? err.message : 'No fue posible guardar el borrador Git.',
        });
      })
      .finally(() => setActionBusy(null));
  };

  const handleConfirmOperational = () => {
    if (!savedDraft || dirty || !validation.dimensions.operational.canConfirmOperational) return;
    setActionBusy('confirming');
    setActionFeedback(null);
    void projectsApi
      .confirmGitHubConfig(projectId, {
        draftRevision: savedDraft.id,
        snapshotId: readyContext.methodology.snapshotId,
        deliverablesRevisionId: readyContext.deliverables?.revisionId ?? null,
      })
      .then(res => {
        applyContextSync(res.data.context);
        setActionFeedback({ kind: 'ok', message: res.message });
      })
      .catch((err: unknown) => {
        setActionFeedback({
          kind: 'err',
          message: err instanceof Error ? err.message : 'No fue posible confirmar la configuración Git.',
        });
      })
      .finally(() => setActionBusy(null));
  };

  const handleRevalidate = () => {
    setBranchesLoading(true);
    setBranchRefreshTick(t => t + 1);
    if (!savedDraft && !confirmedRev) {
      setReloadTick(t => t + 1);
      return;
    }
    setActionBusy('revalidating');
    setActionFeedback(null);
    void projectsApi
      .revalidateGitHubConfig(projectId)
      .then(res => {
        applyContextSync(res.data.context);
        setActionFeedback({ kind: 'ok', message: res.message });
      })
      .catch((err: unknown) => {
        setActionFeedback({
          kind: 'err',
          message: err instanceof Error ? err.message : 'Error al revalidar la configuración Git.',
        });
      })
      .finally(() => setActionBusy(null));
  };

  const handleValidateLinkedAccess = () => {
    if (!persistence?.linkedIntegration || actionBusy !== null) return;
    setActionBusy('validating');
    setBranchesLoading(true);
    setActionFeedback(null);
    void projectsApi
      .validateGitHubIntegration(projectId)
      .then(async res => {
        const ctxRes = await projectsApi.getGitHubConfigContext(projectId);
        applyContextSync(ctxRes.data);
        setActionFeedback({
          kind: res.data.validation_status === 'VALIDATED' ? 'ok' : 'err',
          message:
            res.data.validation_status === 'VALIDATED'
              ? res.message
              : res.data.validation_error_message || `Estado de vínculo: ${res.data.validation_status}`,
        });
      })
      .catch((err: unknown) => {
        setActionFeedback({
          kind: 'err',
          message: err instanceof Error ? err.message : 'No fue posible verificar el acceso remoto del vínculo.',
        });
      })
      .finally(() => setActionBusy(null));
  };

  const handleUnlinkRepository = () => {
    const linked = persistence?.linkedIntegration;
    if (!linked || actionBusy !== null) return;
    if (!confirmPendingEditExit(`¿Desvincular lógicamente '${linked.repoFullName}' del proyecto? El repositorio remoto en GitHub no será modificado.`)) {
      return;
    }
    setActionBusy('unlinking');
    setActionFeedback(null);
    void projectsApi
      .unlinkGitHubRepo(projectId)
      .then(async res => {
        const ctxRes = await projectsApi.getGitHubConfigContext(projectId);
        applyContextSync(ctxRes.data);
        setActionFeedback({ kind: 'ok', message: res.message });
      })
      .catch((err: unknown) => {
        setActionFeedback({
          kind: 'err',
          message: err instanceof Error ? err.message : 'No fue posible desvincular el repositorio.',
        });
      })
      .finally(() => setActionBusy(null));
  };

  const canConfirmNow = Boolean(
    savedDraft &&
      !dirty &&
      validation.dimensions.operational.canConfirmOperational &&
      actionBusy === null,
  );
  const confirmedMeta = getConfirmedGitConfigMeta(persistence);
  const linkBanner = getActiveLinkBannerMeta(persistence);
  const branchSync =
    !dirty && persistence?.branchSyncSummary
      ? persistence.branchSyncSummary
      : summarizeBranchSync(draft, preview.repoFullName, existingBranches);
  const historyEntries = persistence?.history ?? [];
  const draftTargetsOtherRepo = Boolean(
    confirmedRev &&
      ((selectedRepo && selectedRepo.id !== confirmedRev.githubRepoId) ||
        (savedDraft && savedDraft.githubRepoId !== confirmedRev.githubRepoId)),
  );

  return (
    <section aria-label="Configuración Git temporal" className="space-y-4">
      {/* Cabecera de estado, persistencia y acciones */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 font-semibold text-indigo-900">
              Operación de Jefe de Proyecto (PU-09)
            </span>
            {confirmedMeta && (
              <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${confirmedMeta.badgeClass}`}>
                {confirmedMeta.label}
              </span>
            )}
            {savedDraft && (
              <span className="rounded-full border border-sky-300 bg-sky-100 px-2.5 py-0.5 font-semibold text-sky-950">
                {confirmedRev && savedDraft.githubRepoId !== confirmedRev.githubRepoId
                  ? `Borrador en otro repo (${savedDraft.repoFullName})`
                  : 'Borrador guardado'}
              </span>
            )}
            {!confirmedRev && !savedDraft && (
              <span className="rounded-full border border-indigo-300 bg-white px-2.5 py-0.5 font-semibold text-indigo-900">
                Sin borrador guardado
              </span>
            )}
            <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${
              dirty
                ? 'border-amber-300 bg-amber-100 text-amber-950'
                : 'border-emerald-300 bg-emerald-100 text-emerald-950'
            }`}>
              {dirty ? 'Cambios sin guardar' : 'Sin cambios pendientes'}
            </span>
          </div>
          {confirmedRev && confirmedMeta && (
            <p className="text-[11px] font-medium text-gray-800">
              Base confirmada v{confirmedRev.version}: <strong className="font-mono">{confirmedRev.repoFullName}</strong> ({confirmedRev.config.strategy} · {confirmedMeta.detail})
            </p>
          )}
          {draftTargetsOtherRepo && confirmedRev && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-950">
              Diferencia de repositorio: estás editando un borrador en{' '}
              <strong className="font-mono">{selectedRepo?.fullName ?? savedDraft?.repoFullName}</strong>{' '}
              (aún no confirmado ni vinculado); la versión confirmada pertenece a{' '}
              <strong className="font-mono">{confirmedRev.repoFullName}</strong>.
            </p>
          )}
          <p className="text-indigo-950">{readyContext.readOnlyNotice}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {readyContext.canConfigure && (
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={handleRevalidate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-40"
            >
              <RefreshCw className="size-3.5" /> Revalidar configuración
            </button>
          )}
          <button
            type="button"
            disabled={!dirty || actionBusy !== null}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" /> Descartar cambios
          </button>
          {readyContext.canConfigure && (
            <>
              <button
                type="button"
                disabled={!validation.dimensions.operational.canSaveDraft || actionBusy !== null}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
              >
                <Save className="size-3.5" /> {actionBusy === 'saving' ? 'Guardando…' : 'Guardar borrador'}
              </button>
              <button
                type="button"
                disabled={!canConfirmNow}
                onClick={handleConfirmOperational}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold text-white disabled:opacity-40 ${
                  isMockMode ? 'bg-indigo-700 hover:bg-indigo-800' : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                <Link2 className="size-3.5" />{' '}
                {actionBusy === 'confirming'
                  ? 'Confirmando…'
                  : isMockMode
                    ? 'Confirmar simulación'
                    : 'Confirmar y vincular'}
              </button>
            </>
          )}
        </div>
      </div>

      {actionFeedback && (
        <div
          role={actionFeedback.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            actionFeedback.kind === 'err'
              ? 'border-rose-300 bg-rose-50 text-rose-900'
              : 'border-emerald-300 bg-emerald-50 text-emerald-950'
          }`}
        >
          {actionFeedback.message}
        </div>
      )}

      {revalidation?.required && (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1">
          <p className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="size-4 shrink-0" /> Configuracion Git desactualizada o con bloqueo operativo ({revalidation.status})
          </p>
          <ul className="list-disc pl-5 space-y-0.5">
            {revalidation.reasons.map(reason => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Referencia metodológica y de entregables */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm text-xs">
        <div>
          {readyContext.methodology.hasConfirmedSnapshot ? (
            <>
              <p className="font-bold text-gray-950">
                Snapshot MIMCP vigente: {readyContext.methodology.templateCode} · Versión {readyContext.methodology.snapshotVersion}
              </p>
              <p className="text-gray-600 mt-0.5">
                Estrategia recomendada: <strong className="font-mono text-indigo-800">{readyContext.methodology.suggestedStrategy}</strong>
                {readyContext.deliverables?.hasConfirmedRevision
                  ? ` · Entregables confirmados: v${readyContext.deliverables.version}`
                  : ' · Sin revisión confirmada de entregables'}
              </p>
            </>
          ) : (
            <>
              <p className="font-bold text-gray-950">Sin metodología MIMCP confirmada</p>
              <p className="text-gray-600 mt-0.5">
                Puedes configurar y guardar borrador manualmente mientras defines el Paso 3.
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
                    if (nextRepo && canReadCatalog && nextRepo.id !== draft.repoId) {
                      setBranchesLoading(true);
                    }
                    setActionFeedback(null);
                    setDraft(prev => prev
                      ? rebaseTempGitConfigPrimary(prev, nextRepo?.defaultBranch || prev.primaryBranch, {
                          repoId: Number.isFinite(nextId) && nextId > 0 ? nextId : null,
                        })
                      : prev);
                  }}
                  className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                >
                  {readyDirectory.items.length === 0 ? (
                    <option value="">Sin repositorios disponibles</option>
                  ) : (
                    readyDirectory.items.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.fullName} ({ACCESS_META[item.effectiveAccess].label})
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>
          </div>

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
                  onChange={e => {
                    const value = e.target.value;
                    setDraft(prev => prev ? rebaseTempGitConfigPrimary(prev, value) : prev);
                  }}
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
              {branchCapabilities && (
                <p className="text-xs text-gray-600">{BRANCH_WRITE_LABEL[branchCapabilities.writeStatus]}</p>
              )}
            </div>

            <p className="rounded-lg border border-gray-100 bg-gray-50 p-2.5 text-[11px] text-gray-700">
              {selectedStrategyContract.description}
            </p>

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
                      onClick={() => setDraft(prev => prev ? rebaseTempGitConfigPrimary(prev, name) : prev)}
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

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
                          <span className="mb-0.5 block text-[11px]">Rama base</span>
                          <select
                            value={branch.baseBranch}
                            onChange={e => setDraft(prev => prev ? {
                              ...prev,
                              proposedBranches: prev.proposedBranches.map(b => b.id === branch.id ? { ...b, baseBranch: e.target.value } : b),
                            } : prev)}
                            className="w-full rounded border border-gray-300 bg-white px-2 py-1 font-mono text-xs"
                          >
                            {(baseOptions.includes(branch.baseBranch) ? baseOptions : [branch.baseBranch, ...baseOptions]).map(opt => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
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

        {/* Columna derecha: 3 dimensiones diferenciadas y vista previa de estructura Git */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3 text-xs" aria-label="Validaciones de configuración Git">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h3 className="text-sm font-bold text-gray-950">Validaciones y dimensiones</h3>
            </div>

            {/* 1. Validez estructural */}
            <div className="rounded-lg border border-gray-200 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-gray-900">1. Validez estructural</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  validation.dimensions.structural.valid ? 'bg-emerald-100 text-emerald-950' : 'bg-rose-100 text-rose-950'
                }`}>
                  {validation.dimensions.structural.valid ? 'Estructura válida' : `${validation.dimensions.structural.errors.length} error(es)`}
                </span>
              </div>
              {validation.dimensions.structural.errors.map(err => (
                <p key={err} className="flex items-start gap-1 text-rose-800">
                  <ShieldAlert className="size-3.5 shrink-0 mt-0.5" /> {err}
                </p>
              ))}
              {validation.dimensions.structural.warnings.map(warn => (
                <p key={warn} className="flex items-start gap-1 text-amber-900">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" /> {warn}
                </p>
              ))}
            </div>

            {/* 2. Compatibilidad metodológica */}
            <div className="rounded-lg border border-gray-200 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-gray-900">2. Compatibilidad metodológica</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  validation.dimensions.methodological.compatible
                    ? 'bg-emerald-100 text-emerald-950'
                    : 'bg-amber-100 text-amber-950'
                }`}>
                  {validation.dimensions.methodological.status === 'ALIGNED'
                    ? 'Alineada a MIMCP'
                    : validation.dimensions.methodological.status === 'CUSTOM_STRATEGY'
                      ? 'Estrategia personalizada'
                      : validation.dimensions.methodological.status === 'NO_METHODOLOGY'
                        ? 'Sin metodología'
                        : 'Referencias desactualizadas'}
                </span>
              </div>
              {validation.dimensions.methodological.warnings.length > 0 ? (
                validation.dimensions.methodological.warnings.map(warn => (
                  <p key={warn} className="flex items-start gap-1 text-amber-900">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" /> {warn}
                  </p>
                ))
              ) : (
                <p className="flex items-center gap-1 text-emerald-900">
                  <CheckCircle2 className="size-3.5 shrink-0" /> Alineada con el snapshot y las referencias ECS vigentes.
                </p>
              )}
            </div>

            {/* 3. Disponibilidad operativa */}
            <div className="rounded-lg border border-gray-200 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-gray-900">3. Disponibilidad operativa</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  !validation.dimensions.operational.available
                    ? 'bg-amber-100 text-amber-950'
                    : isMockMode
                      ? 'bg-indigo-100 text-indigo-950'
                      : 'bg-emerald-100 text-emerald-950'
                }`}>
                  {!validation.dimensions.operational.available
                    ? 'Solo borrador / bloqueada'
                    : isMockMode
                      ? 'Simulación lista (mock)'
                      : 'Vinculación real disponible'}
                </span>
              </div>
              {validation.dimensions.operational.blockingReasons.map(reason => (
                <p key={reason} className="flex items-start gap-1 text-amber-950">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" /> {reason}
                </p>
              ))}
              {validation.dimensions.operational.warnings.map(warn => (
                <p key={warn} className="flex items-start gap-1 text-gray-700">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" /> {warn}
                </p>
              ))}
              {validation.dimensions.operational.available && (
                isMockMode ? (
                  <p className="flex items-start gap-1 text-indigo-900">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" /> Modo simulado (mock): no acredita vinculación real con GitHub ni habilita activación del proyecto.
                  </p>
                ) : (
                  <p className="flex items-center gap-1 text-emerald-900">
                    <CheckCircle2 className="size-3.5 shrink-0" /> Permiso push, contents:write y rama principal disponibles en GitHub real.
                  </p>
                )
              )}
            </div>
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
                    {node.kind.startsWith('PRIMARY')
                      ? 'HEAD -> '
                      : node.kind === 'EXISTING_REMOTE'
                        ? '• '
                        : `├─ (desde ${node.baseBranch}) -> `}
                    <strong className="text-white">{node.name}</strong>
                    {node.ecsPathPrefix ? ` [${node.ecsPathPrefix}]` : ''}
                  </span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] ${
                    node.kind === 'PROPOSED_NEW' || node.kind === 'PRIMARY_INITIAL'
                      ? 'bg-indigo-900 text-indigo-200'
                      : node.kind === 'EXISTING_REMOTE'
                        ? 'bg-slate-800 text-slate-300'
                        : 'bg-emerald-900 text-emerald-200'
                  }`}>
                    {node.kind === 'PRIMARY_EXISTING'
                      ? 'Principal existente'
                      : node.kind === 'PRIMARY_INITIAL'
                        ? 'Principal inicial propuesta'
                        : node.kind === 'EXISTING_REMOTE'
                          ? 'Existente (origen no verificado)'
                          : node.kind === 'PROPOSED_EXISTING'
                            ? 'Coincide con rama existente'
                            : 'Propuesta sin crear'}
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

          {/* Gestión del vínculo activo, desvinculación lógica y sincronización de ramas */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3 text-xs" aria-label="Ciclo de vida del vínculo Git">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-950">
                <ShieldCheck className="size-4 text-indigo-700" /> Vínculo y sincronización (solo lectura)
              </h3>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                linkBanner.kind === 'LINKED_LIVE'
                  ? 'border-emerald-300 bg-emerald-100 text-emerald-950'
                  : linkBanner.kind === 'LINKED_MOCK'
                    ? 'border-indigo-300 bg-indigo-100 text-indigo-950'
                    : linkBanner.kind === 'DEGRADED' || linkBanner.kind === 'UNLINKED'
                      ? 'border-amber-300 bg-amber-100 text-amber-950'
                      : 'border-slate-300 bg-slate-100 text-slate-800'
              }`}>
                {linkBanner.label}
              </span>
            </div>
            <p className="text-[11px] text-gray-700">{linkBanner.detail}</p>

            {readyContext.canConfigure && persistence?.linkedIntegration && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={handleValidateLinkedAccess}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-40"
                >
                  <ShieldCheck className="size-3.5" />
                  {actionBusy === 'validating' ? 'Verificando…' : 'Verificar acceso remoto'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={handleUnlinkRepository}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-40"
                >
                  <Link2Off className="size-3.5" />
                  {actionBusy === 'unlinking' ? 'Desvinculando…' : 'Desvincular repositorio'}
                </button>
              </div>
            )}

            <div className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 space-y-1">
              <p className="font-semibold text-gray-900">
                Sincronización de ramas propuestas ({branchSync.proposedExistingRemote}/{branchSync.proposedTotal} existentes)
              </p>
              <p className="text-[11px] text-gray-600">
                Rama principal <strong className="font-mono">{branchSync.primaryBranch || 'sin definir'}</strong>:{' '}
                {branchSync.primaryBranchExistsRemote ? 'publicada en GitHub' : 'pendiente / ausente en GitHub'} ·{' '}
                {branchSync.proposedPendingCreation} rama(s) adicional(es) pendiente(s) de creación (no se escribe en GitHub).
              </p>
            </div>

            {historyEntries.length > 0 && (
              <div className="space-y-1.5 border-t border-gray-100 pt-2">
                <p className="flex items-center gap-1.5 font-semibold text-gray-900">
                  <History className="size-3.5 text-indigo-700" /> Historial de revisiones confirmadas ({historyEntries.length})
                </p>
                <ul className="space-y-1 max-h-36 overflow-y-auto">
                  {historyEntries.map(entry => (
                    <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-[11px]">
                      <span>
                        <strong>v{entry.version}</strong> · <span className="font-mono">{entry.repoFullName}</span> ({entry.strategy} · {entry.primaryBranch})
                      </span>
                      <span className="font-mono text-[10px] text-gray-500">
                        {entry.contentHash.slice(0, 8)} · {entry.proposedBranchesCount} rama(s)
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
