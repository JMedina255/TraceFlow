import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ArrowLeft, BookmarkCheck, FolderGit2 } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { authApi, methodologiesApi, projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type { ProjectSetupData } from '../../services/api/apiClient';
import { useAuthStore } from '../../store/useAuthStore';
import type { MethodologyTemplateContract } from '../../types/methodology';
import { AccessDeniedView } from '../auth/AccessDeniedView';
import { MethodologyCatalog } from './MethodologyCatalog';
import { MethodologyParametersForm } from './MethodologyParametersForm';
import { ProjectWizardSteps } from './ProjectWizardSteps';
import {
  canEditMethodology, defaultForm, makeMethodologyDraft, normalizeTemplate, restoreMethodologyDraft, serializeParameters,
} from './methodologyDraft';
import type { ParameterErrors, ParameterForm, ParameterKey } from './methodologyDraft';

interface WorkspaceData {
  setupData: ProjectSetupData;
  templates: MethodologyTemplateContract[];
  version: number | null;
  signal: AbortSignal;
}

type LoadState = { kind: 'loading' | 'denied' | 'expired' | 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: WorkspaceData };

export function MethodologySetupView() {
  const { projectId } = useParams<{ projectId: string }>();
  const userId = useAuthStore(state => state.currentUser?.id);
  return <MethodologySetup key={`${projectId}:${userId}`} projectId={projectId ?? ''} />;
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

        const version = setupData.methodology
          ? (await projectsApi.getProjectMethodology(setupData.project.id, signal)).data?.snapshot?.snapshotVersion ?? null
          : null;
        errorMessage = 'No fue posible cargar el catálogo metodológico.';
        const { data } = await methodologiesApi.list(signal);
        const templates = data.filter(item => item.isActive !== false).map(normalizeTemplate);
        if (!signal.aborted) setState({ kind: 'ready', data: { setupData, templates, version, signal } });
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
  const { setupData, templates, version, signal } = data;
  const { project, setup, team } = setupData;
  const draftPayload = setup?.draft_payload.mimcp;
  const [initial] = useState(() => restoreMethodologyDraft(draftPayload, templates, version));
  const [selection, setSelection] = useState<{ template: MethodologyTemplateContract; form: ParameterForm } | null>(initial);
  const [showCatalog, setShowCatalog] = useState(!initial);
  const [notice, setNotice] = useState(initial ? 'Borrador recuperado desde el servidor.' :
    draftPayload ? 'El borrador guardado ya no está disponible para esta versión. Selecciona una plantilla vigente.' : '');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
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
    setShowCatalog(false);
    if (selection?.template.id === template.id && selection.template.version === template.version) return;
    setSelection({ template, form: defaultForm(template, activeMembers, selection?.form) });
    setNotice('');
    setDirty(true);
    setErrors({});
    setSaveError(null);
  }

  function edit(key: ParameterKey, value: string) {
    setSelection(current => current && { ...current, form: { ...current.form, [key]: value } });
    setDirty(true);
    setNotice('');
    setSaveError(null);
    setErrors(current => ({ ...current, [key]: undefined }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || !dirty || saving) return;
    const { template, form } = selection;
    const parsed = serializeParameters(form, template.planningModel);
    setErrors(parsed.errors);
    setSaveError(null);
    if (Object.keys(parsed.errors).length) return;
    setSaving(true);
    const draft = makeMethodologyDraft(template, parsed.parameters, version);
    try {
      const { data: saved } = await projectsApi.saveDraftProgress(project.id, 3, { mimcp: draft }, signal);
      if (signal.aborted) return;
      if (saved.project_id !== project.id) throw new Error('Respuesta fuera del proyecto');
      setDirty(false);
      setNotice('Borrador guardado en el servidor.');
    } catch (error: unknown) {
      if (!signal.aborted && !onRestricted(error)) setSaveError('No se confirmó el guardado. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      if (!signal.aborted) setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link to={`/projects/${encodeURIComponent(project.id)}`}
        onClick={event => {
          if (dirty && !window.confirm('Hay cambios sin guardar. ¿Volver a la ficha?')) event.preventDefault();
        }}
        className="inline-flex items-center gap-2 rounded-md text-sm font-medium text-gray-600 hover:text-indigo-800">
        <ArrowLeft aria-hidden="true" className="size-4" /> Volver a la ficha
      </Link>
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
      <ProjectWizardSteps current={3} completed={completed} />

      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
          <BookmarkCheck aria-hidden="true" className="size-5 shrink-0 text-indigo-700" /> {notice}
        </div>
      )}
      {showCatalog || !selection ? (
        <MethodologyCatalog templates={templates} selectedId={selection?.template.id} onSelect={select} onRestricted={onRestricted} />
      ) : (
        <MethodologyParametersForm template={selection.template} values={selection.form} errors={errors} saving={saving}
          dirty={dirty} saveError={saveError} onEdit={edit} onSave={save} onReturn={() => setShowCatalog(true)} />
      )}
    </div>
  );
}
