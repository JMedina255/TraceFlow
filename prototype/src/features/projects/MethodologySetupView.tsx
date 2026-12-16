import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ArrowLeft, BookmarkCheck, FolderGit2 } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { AdminModal } from '../../components/common/AdminModal';
import { authApi, methodologiesApi, projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type { ProjectRecord, ProjectSetupData } from '../../services/api/apiClient';
import { useAuthStore } from '../../store/useAuthStore';
import type { GeneratedProjectPlan, MethodologyPreviewInput, MethodologyTemplateContract, ProjectMethodologySnapshot } from '../../types/methodology';
import { AccessDeniedView } from '../auth/AccessDeniedView';
import { MethodologyCatalog } from './MethodologyCatalog';
import { MethodologyParametersForm } from './MethodologyParametersForm';
import { MethodologyPlanView } from './MethodologyPlanView';
import { ProjectWizardSteps } from './ProjectWizardSteps';
import { ProjectTeamDirectory } from './ProjectTeamDirectory';
import { ProjectDeliverablesDirectory } from './ProjectDeliverablesDirectory';
import { ProjectGitHubDiagnostics } from './ProjectGitHubDiagnostics';
import { ProjectActivationPanel } from './ProjectActivationPanel';
import {
  canEditMethodology, defaultForm, fieldsForModel, formFromSnapshot, makeMethodologyDraft, normalizeTemplate,
  planFromSnapshot, restoreMethodologyDraft, serializeParameters, shortTemplateName,
} from './methodologyDraft';
import type { ParameterErrors, ParameterForm, ParameterKey } from './methodologyDraft';

interface WorkspaceData {
  setupData: ProjectSetupData;
  templates: MethodologyTemplateContract[];
  snapshot: ProjectMethodologySnapshot | null;
  draft: ReturnType<typeof restoreMethodologyDraft>;
  preview: PreviewCandidate | null;
  signal: AbortSignal;
}

interface PreviewCandidate {
  plan: GeneratedProjectPlan;
  input: MethodologyPreviewInput;
  baseVersion: number | null;
}

type LoadState = { kind: 'loading' | 'denied' | 'expired' | 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: WorkspaceData };

export function MethodologySetupView() {
  const { projectId } = useParams<{ projectId: string }>();
  const userId = useAuthStore(state => state.currentUser?.id);
  const [search] = useSearchParams();
  const step = search.get('paso');
  if (projectId && step === '2') {
    return <ProjectTeamDirectory key={`${projectId}:${userId}`} projectId={projectId} wizard />;
  }
  if (projectId && step === '4') {
    return <ProjectDeliverablesDirectory key={`${projectId}:${userId}`} projectId={projectId} wizard />;
  }
  if (projectId && step === 'github') {
    return <ProjectGitHubDiagnostics key={`${projectId}:${userId}`} projectId={projectId} wizard />;
  }
  if (projectId && step === 'activar') {
    return <ProjectActivationWorkspace key={`${projectId}:${userId}`} projectId={projectId} />;
  }
  return <MethodologySetup key={`${projectId}:${userId}`} projectId={projectId ?? ''} />;
}

function ProjectActivationWorkspace({ projectId }: { projectId: string }) {
  const refreshSession = useAuthStore((state) => state.refreshSession);
  const [state, setState] = useState<
    | { kind: 'loading' | 'denied' | 'expired' | 'missing' }
    | { kind: 'error'; message: string }
    | { kind: 'ready'; setupData: ProjectSetupData }
  >({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { user } = await authApi.getMe(controller.signal);
        if (controller.signal.aborted) return;
        if (user.activeRoleId !== 'PU-09') {
          setState({ kind: 'denied' });
          return;
        }
        const { data: setupData } = await projectsApi.getProjectSetup(projectId, controller.signal);
        if (controller.signal.aborted) return;
        if (!canEditMethodology(setupData.project, Boolean(setupData.methodology), user, user.activeRoleId)) {
          setState({ kind: 'denied' });
          return;
        }
        setState({ kind: 'ready', setupData });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof TraceFlowApiError) {
          if (error.statusCode === 401) {
            setState({ kind: 'expired' });
            void refreshSession();
            return;
          }
          if (error.statusCode === 403) {
            setState({ kind: 'denied' });
            return;
          }
          if (error.statusCode === 404) {
            setState({ kind: 'missing' });
            return;
          }
          setState({ kind: 'error', message: error.message });
          return;
        }
        setState({ kind: 'error', message: 'No fue posible cargar el panel de activación SCM.' });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, projectId, refreshSession]);

  if (state.kind === 'denied') return <AccessDeniedView />;
  if (state.kind === 'expired') {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        Tu sesión expiró. <Link to="/login" className="font-semibold underline">Inicia sesión</Link> para continuar.
      </div>
    );
  }
  if (state.kind === 'missing') {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
        Proyecto no encontrado. <Link to="/projects" className="font-semibold text-indigo-700 underline">Volver al directorio</Link>
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
        <p className="font-semibold">{state.message}</p>
        <button
          type="button"
          onClick={() => { setState({ kind: 'loading' }); setAttempt((n) => n + 1); }}
          className="mt-3 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
        >
          Reintentar
        </button>
      </div>
    );
  }
  if (state.kind === 'loading' || state.kind !== 'ready') {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="h-8 w-56 animate-pulse rounded bg-gray-200" />
        <div className="h-56 animate-pulse rounded-xl border border-gray-200 bg-white" />
      </div>
    );
  }

  return (
    <ProjectActivationPanel
      wizard
      project={state.setupData.project}
      setup={state.setupData.setup}
      canManageActivation
      onActivated={(receipt) => {
        setState((current) =>
          current.kind === 'ready'
            ? {
                kind: 'ready',
                setupData: {
                  ...current.setupData,
                  project: receipt.project,
                  setup: receipt.setup,
                },
              }
            : current,
        );
      }}
    />
  );
}

function preparePreview(template: MethodologyTemplateContract, form: ParameterForm) {
  const { parameters, errors } = serializeParameters(form, template.planningModel);
  if (!parameters.startDate && !errors.startDate) errors.startDate = 'Indica una fecha de inicio.';
  if (!parameters.estimatedTeamSize && !errors.estimatedTeamSize) errors.estimatedTeamSize = 'Indica el tamaño estimado del equipo.';
  const input = parameters.startDate && !Object.keys(errors).length
    ? { ...parameters, templateId: template.id, startDate: parameters.startDate } : null;
  return { input, errors };
}

async function fetchPreview(
  project: ProjectRecord, template: MethodologyTemplateContract, input: MethodologyPreviewInput,
  baseVersion: number | null, signal: AbortSignal,
): Promise<PreviewCandidate> {
  const { data: plan } = await projectsApi.previewMethodology(project.id, input, signal);
  if (plan.metadata.templateId !== template.id || plan.metadata.templateVersion !== template.version
    || plan.metadata.projectCode !== project.code) throw new Error('La vista previa corresponde a otra selección.');
  return { plan, input, baseVersion };
}

async function readSnapshot(projectId: string, signal: AbortSignal) {
  const { data } = await projectsApi.getProjectMethodology(projectId, signal);
  const snapshot = data?.snapshot ?? null;
  if (snapshot && snapshot.projectId !== projectId) throw new Error('El snapshot corresponde a otro proyecto.');
  return snapshot;
}

function MethodologySetup({ projectId }: { projectId: string }) {
  const location = useLocation();
  const refreshSession = useAuthStore(state => state.refreshSession);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  const onRestricted = useCallback((error: unknown) => {
    if (!(error instanceof TraceFlowApiError)) return false;
    if (error.statusCode === 403) {
      setState({ kind: 'denied' });
      return true;
    }
    if (error.statusCode === 401) {
      setState({ kind: 'expired' });
      void refreshSession();
      return true;
    }
    return false;
  }, [refreshSession]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      let errorMessage = 'No fue posible cargar la configuración del proyecto.';
      try {
        const { user } = await authApi.getMe(signal);
        if (signal.aborted) return;
        if (user.activeRoleId !== 'PU-09') {
          setState({ kind: 'denied' });
          return;
        }
        const { data: setupData } = await projectsApi.getProjectSetup(projectId, signal);
        if (signal.aborted) return;
        if (!canEditMethodology(setupData.project, Boolean(setupData.methodology), user, user.activeRoleId)) {
          setState({ kind: 'denied' });
          return;
        }

        const snapshot = setupData.methodology ? await readSnapshot(setupData.project.id, signal) : null;
        if (setupData.planning && setupData.planning.snapshotId !== snapshot?.id) {
          errorMessage = 'El snapshot vigente cambió. Recarga la configuración del proyecto.';
          throw new Error(errorMessage);
        }
        errorMessage = 'No fue posible cargar el catálogo metodológico.';
        const { data } = await methodologiesApi.list(signal);
        const templates = data.filter(item => item.isActive !== false).map(normalizeTemplate);
        const version = snapshot?.snapshotVersion ?? null;
        let draft = restoreMethodologyDraft(setupData.setup?.draft_payload.mimcp, templates, version);
        if (snapshot && draft?.template.id === snapshot.templateId) {
          const saved = formFromSnapshot(snapshot);
          const { template, form } = draft;
          if (fieldsForModel(template.planningModel).every(key => saved[key] === form[key])) draft = null;
        }
        let preview: PreviewCandidate | null = null;
        if (draft?.view === 'preview') {
          const { input } = preparePreview(draft.template, draft.form);
          if (input) {
            try {
              preview = await fetchPreview(setupData.project, draft.template, input, version, signal);
            } catch (error: unknown) {
              if (signal.aborted || onRestricted(error)) return;
            }
          }
        }
        if (!signal.aborted) setState({ kind: 'ready', data: { setupData, templates, snapshot, draft, preview, signal } });
      } catch (error: unknown) {
        if (signal.aborted || onRestricted(error)) return;
        if (error instanceof TraceFlowApiError && error.statusCode === 404 && error.path?.endsWith('/setup')) {
          setState({ kind: 'missing' });
        } else {
          setState({ kind: 'error', message: errorMessage });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [projectId, attempt, onRestricted]);

  if (state.kind === 'denied') {
    return <AccessDeniedView allowedRoles={['PU-09']} moduleName="Configuración metodológica del proyecto" attemptedPath={location.pathname} />;
  }
  if (state.kind === 'ready') return <Workspace data={state.data} onRestricted={onRestricted} />;
  if (state.kind === 'loading') {
    return (
      <section aria-busy="true" className="mx-auto max-w-6xl space-y-4">
        <p role="status" className="text-sm font-medium text-gray-700">Cargando configuración metodológica…</p>
        <div aria-hidden="true" className="h-24 animate-pulse rounded-xl border border-gray-200 bg-white" />
        <div aria-hidden="true" className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map(item => <div key={item} className="h-44 animate-pulse rounded-xl border border-gray-200 bg-white" />)}
        </div>
      </section>
    );
  }

  const message = state.kind === 'error' ? state.message : state.kind === 'expired'
    ? 'Tu sesión venció. Inicia sesión para continuar con el borrador.' : 'No se encontró el proyecto.';
  return (
    <section role="alert" className="mx-auto max-w-3xl rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
      <p className="flex items-center gap-2 font-semibold"><AlertCircle aria-hidden="true" className="size-5" /> {message}</p>
      {state.kind === 'error' && (
        <button type="button" className="mt-3 font-semibold underline" onClick={() => {
          setState({ kind: 'loading' });
          setAttempt(value => value + 1);
        }}>Reintentar</button>
      )}
      {state.kind === 'missing' && <Link className="mt-3 inline-block font-semibold underline" to="/projects">Volver al directorio</Link>}
    </section>
  );
}

function Workspace({ data, onRestricted }: { data: WorkspaceData; onRestricted: (error: unknown) => boolean }) {
  const { setupData, templates, signal, draft } = data;
  const { project, team } = setupData;
  const [setup, setSetup] = useState(setupData.setup);
  const [planning, setPlanning] = useState(setupData.planning);
  const [snapshot, setSnapshot] = useState(data.snapshot);
  const [preview, setPreview] = useState(data.preview);
  const [selection, setSelection] = useState<{ template: MethodologyTemplateContract; form: ParameterForm } | null>(draft);
  const [screen, setScreen] = useState<'catalog' | 'parameters' | 'confirmed'>(draft ? 'parameters'
    : data.snapshot ? 'confirmed' : 'catalog');
  const [notice, setNotice] = useState(draft ? 'Borrador recuperado desde el servidor.' :
    setup?.draft_payload.mimcp ? (data.snapshot ? 'Se muestra la versión confirmada vigente.'
      : 'El borrador guardado ya no está disponible para esta versión. Selecciona una plantilla vigente.') : '');
  const [dirty, setDirty] = useState(false);
  const [operation, setOperation] = useState<'draft' | 'preview' | 'apply' | null>(null);
  const inProgress = useRef(false);
  const applyButton = useRef<HTMLButtonElement>(null);
  const planSection = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [errors, setErrors] = useState<ParameterErrors>({});
  const activeMembers = new Set(team.filter(member => member.status === 'ACTIVE').map(member => member.user_id)).size;
  const completed = [1];
  if (setup?.team_completed) completed.push(2);
  if (setup?.methodology_completed) completed.push(3);
  if (setup?.validation_completed) completed.push(4);

  useEffect(() => {
    if (!dirty) return;
    function warnOnReload(event: BeforeUnloadEvent) { event.preventDefault(); }
    window.addEventListener('beforeunload', warnOnReload);
    return () => window.removeEventListener('beforeunload', warnOnReload);
  }, [dirty]);

  function select(template: MethodologyTemplateContract) {
    setScreen('parameters');
    if (selection?.template.id === template.id && selection.template.version === template.version) return;
    setSelection({ template, form: defaultForm(template, activeMembers, selection?.form ?? (snapshot ? formFromSnapshot(snapshot) : undefined)) });
    setPreview(null);
    setNotice('');
    setDirty(true);
    setErrors({});
    setSaveError(null);
  }

  function edit(key: ParameterKey, value: string) {
    setSelection(current => current && { ...current, form: { ...current.form, [key]: value } });
    setDirty(true);
    setPreview(null);
    setNotice('');
    setSaveError(null);
    setErrors(current => ({ ...current, [key]: undefined }));
  }

  async function perform(kind: NonNullable<typeof operation>, action: () => Promise<void>) {
    if (inProgress.current || signal.aborted) return;
    inProgress.current = true;
    setOperation(kind);
    try {
      await action();
    } finally {
      inProgress.current = false;
      if (!signal.aborted) setOperation(null);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || !dirty || operation) return;
    const { template, form } = selection;
    const parsed = serializeParameters(form, template.planningModel);
    setErrors(parsed.errors);
    setSaveError(null);
    if (Object.keys(parsed.errors).length) return;
    const payload = makeMethodologyDraft(template, parsed.parameters, snapshot?.snapshotVersion ?? null, preview ? 'preview' : 'parameters');
    await perform('draft', async () => {
      try {
        const { data: saved } = await projectsApi.saveDraftProgress(project.id, 3, { mimcp: payload }, signal);
        if (signal.aborted) return;
        if (saved.project_id !== project.id) throw new Error('Respuesta fuera del proyecto');
        setSetup(saved);
        setDirty(false);
        setNotice('Borrador guardado en el servidor.');
      } catch (error: unknown) {
        if (!signal.aborted && !onRestricted(error)) setSaveError('No se confirmó el guardado. Revisa la conexión e inténtalo de nuevo.');
      }
    });
  }

  async function generate() {
    if (!selection || operation) return;
    const { template, form } = selection;
    const { input, errors: validationErrors } = preparePreview(template, form);
    setErrors(validationErrors);
    setSaveError(null);
    if (!input) return;
    await perform('preview', async () => {
      setPreview(null);
      try {
        const candidate = await fetchPreview(project, template, input, snapshot?.snapshotVersion ?? null, signal);
        if (signal.aborted) return;
        setPreview(candidate);
        requestAnimationFrame(() => planSection.current?.focus());
      } catch (error: unknown) {
        if (signal.aborted || onRestricted(error)) return;
        setSaveError(error instanceof TraceFlowApiError && error.statusCode === 400
          ? error.message : 'No fue posible generar la vista previa. Revisa la plantilla e inténtalo de nuevo.');
      }
    });
  }

  async function acceptSnapshot(current: ProjectMethodologySnapshot) {
    const { data: latest } = await projectsApi.getProjectSetup(project.id, signal);
    if (signal.aborted) return;
    if (latest.project.id !== project.id) throw new Error('Respuesta fuera del proyecto');
    if (latest.planning && latest.planning.snapshotId !== current.id) throw new Error('Snapshot obsoleto.');
    setSetup(latest.setup);
    setPlanning(latest.planning);
    setSnapshot(current);
    setPreview(null);
    setConfirming(false);
    setDirty(false);
    setNotice('');
    setScreen('confirmed');
  }

  function handleConflict(current: ProjectMethodologySnapshot | null) {
    setSnapshot(current);
    setPreview(null);
    setConfirming(false);
    setSaveError(current ? `La versión vigente es la ${current.snapshotVersion}. Revisa el plan guardado y vuelve a generar la vista previa.`
      : 'La vista previa perdió vigencia. Vuelve a generarla antes de confirmar.');
  }

  async function confirm() {
    if (!preview || !confirming || operation) return;
    const previewHash = preview.plan.metadata.deterministicHash;
    await perform('apply', async () => {
      setConfirmationError(null);
      let verifiedHash = previewHash;
      try {
        const current = await readSnapshot(project.id, signal);
        if (signal.aborted) return;
        if (current?.deterministicHash === previewHash) {
          await acceptSnapshot(current);
          return;
        }
        if ((current?.snapshotVersion ?? null) !== preview.baseVersion) {
          handleConflict(current);
          return;
        }
        const { data: receipt } = await projectsApi.confirmMethodology(project.id, preview.input, {
          previewHash, baseSnapshotVersion: preview.baseVersion,
        }, signal);
        verifiedHash = receipt.methodology.snapshot.deterministicHash;
        const saved = await readSnapshot(project.id, signal);
        if (signal.aborted) return;
        if (saved?.deterministicHash === verifiedHash) await acceptSnapshot(saved);
        else handleConflict(saved);
      } catch (error: unknown) {
        if (signal.aborted || onRestricted(error)) return;
        try {
          const current = await readSnapshot(project.id, signal);
          if (signal.aborted) return;
          if (current?.deterministicHash === verifiedHash) {
            await acceptSnapshot(current);
            return;
          }
          if ((current?.snapshotVersion ?? null) !== preview.baseVersion ||
            (error instanceof TraceFlowApiError && error.statusCode === 409)) {
            handleConflict(current);
            return;
          }
        } catch (readError: unknown) {
          if (signal.aborted || onRestricted(readError)) return;
        }
        setConfirmationError(error instanceof TraceFlowApiError && error.statusCode === 400 ? error.message
          : 'No se pudo verificar el guardado. Vuelve a intentarlo para comprobar la versión vigente.');
      }
    });
  }

  function editSnapshot() {
    const template = templates.find(item => item.id === snapshot?.templateId);
    if (snapshot && template) {
      setSelection({ template, form: formFromSnapshot(snapshot) });
      setSaveError(null);
      setErrors({});
      setScreen('parameters');
    } else {
      setScreen('catalog');
    }
  }

  const button = 'rounded-lg border border-indigo-200 px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50';
  const primaryButton = 'rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to={`/projects/${encodeURIComponent(project.id)}`}
          onClick={event => {
            if (dirty && !window.confirm('Hay cambios sin guardar. ¿Volver a la ficha?')) event.preventDefault();
          }}
          className="inline-flex items-center gap-2 rounded-md text-sm font-medium text-gray-600 hover:text-indigo-800">
          <ArrowLeft aria-hidden="true" className="size-4" /> Volver a la ficha
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link to="?paso=2" onClick={event => {
            if (dirty && !window.confirm('Hay cambios sin guardar. ¿Volver al equipo?')) event.preventDefault();
          }} className={button}>Paso 2 · Equipo y roles</Link>
          <Link to="?paso=4" onClick={event => {
            if (dirty && !window.confirm('Hay cambios sin guardar. ¿Abrir el directorio de entregables?')) event.preventDefault();
          }} className={button}>Paso 4 · Directorio de entregables</Link>
          <Link to="?paso=activar" onClick={event => {
            if (dirty && !window.confirm('Hay cambios sin guardar. ¿Ir a Aprobación Final?')) event.preventDefault();
          }} className={primaryButton}>Aprobación Final · Activar SCM</Link>
        </div>
      </div>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700">
            <FolderGit2 aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-gray-950">Metodología y WBS</h1>
            <p className="mt-1 text-sm text-gray-600"><span className="font-mono font-semibold text-indigo-800">{project.code}</span> · {project.name}</p>
          </div>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${project.status === 'BORRADOR'
          ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-gray-200 bg-white text-gray-700'}`}>
          {project.status === 'BORRADOR' ? 'Borrador' : project.status.replaceAll('_', ' ').toLocaleLowerCase('es')}
        </span>
      </header>
      <ProjectWizardSteps current={screen === 'confirmed' && planning?.confirmed && setup?.methodology_completed ? 4 : 3} completed={completed} />

      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
          <BookmarkCheck aria-hidden="true" className="size-5 shrink-0 text-indigo-700" /> {notice}
        </div>
      )}
      {screen === 'catalog' && (
        <MethodologyCatalog templates={templates} selectedId={selection?.template.id} onSelect={select} onRestricted={onRestricted} />
      )}
      {screen === 'parameters' && selection && (
        <>
          {snapshot && <button type="button" disabled={Boolean(operation)} className={button} onClick={() => {
            if (dirty && !window.confirm('Hay cambios sin guardar. ¿Ver el snapshot vigente?')) return;
            setDirty(false);
            setPreview(null);
            setScreen('confirmed');
          }}>Ver snapshot vigente</button>}
          <MethodologyParametersForm template={selection.template} values={selection.form} errors={errors} saving={operation === 'draft'}
            generating={operation === 'preview'} busy={Boolean(operation)} dirty={dirty} saveError={saveError}
            onEdit={edit} onSave={save} onPreview={generate} onReturn={() => { setPreview(null); setScreen('catalog'); }} />
          {preview && (
            <div ref={planSection} tabIndex={-1} className="outline-none">
              <MethodologyPlanView key={preview.plan.metadata.deterministicHash} plan={preview.plan} projectCode={project.code}
                templateName={`${shortTemplateName(selection.template)} · v${selection.template.version}`}
                actions={<>
                  <button type="button" disabled={Boolean(operation)} className={button}
                    onClick={() => document.getElementById('methodology-startDate')?.focus()}>Editar parámetros</button>
                  <button ref={applyButton} type="button" disabled={Boolean(operation)}
                    className={primaryButton} onClick={() => { setConfirmationError(null); setConfirming(true); }}>Aplicar metodología</button>
                </>} />
            </div>
          )}
        </>
      )}
      {screen === 'confirmed' && snapshot && (
        <MethodologyPlanView key={snapshot.id} plan={planFromSnapshot(snapshot)} projectCode={snapshot.projectCode}
          templateName={templates.find(item => item.id === snapshot.templateId)?.name ?? snapshot.methodologyCode}
          version={snapshot.snapshotVersion} showTimelineFirst canEditSchedule
          planningPersistence={planning?.snapshotId === snapshot.id ? {
            projectId: project.id, state: planning,
            onUpdate: (next, progress) => {
              setPlanning(next);
              if (progress) setSetup(progress);
            },
          } : undefined}
          actions={<button type="button" className={button} onClick={editSnapshot}>
            {templates.some(item => item.id === snapshot.templateId) ? 'Editar parámetros' : 'Elegir plantilla vigente'}
          </button>} />
      )}
      <AdminModal open={confirming && preview !== null} title="Confirmar metodología" error={confirmationError}
        closedBy={operation === 'apply' ? 'none' : 'closerequest'} onClose={() => {
          if (operation === 'apply') return;
          setConfirming(false);
          requestAnimationFrame(() => applyButton.current?.focus());
        }}>
        <p className="text-sm text-gray-700">
          Guardar la propuesta de <strong>{selection && shortTemplateName(selection.template)}</strong> en <strong>{project.code}</strong>.
          {snapshot && ` La versión ${snapshot.snapshotVersion} quedará en el historial si la propuesta cambió.`}
        </p>
        <p className="text-sm text-gray-600">Los entregables, ECS y roles se guardan como propuestas. La planificación y la aprobación continúan por sus flujos.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={button} disabled={Boolean(operation)} data-autofocus="true"
            onClick={() => { setConfirming(false); requestAnimationFrame(() => applyButton.current?.focus()); }}>Cancelar</button>
          <button type="button" className={primaryButton} disabled={Boolean(operation)} onClick={confirm}>
            {operation === 'apply' ? 'Confirmando…' : 'Confirmar versión'}
          </button>
        </div>
      </AdminModal>
    </div>
  );
}
