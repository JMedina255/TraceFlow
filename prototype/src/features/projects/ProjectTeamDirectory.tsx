import { useContext, useEffect, useId, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Mail, Search, Users, X } from 'lucide-react';
import { Link, useBlocker } from 'react-router-dom';
import { confirmPendingEditExit, PendingEditContext } from '../../components/layout/PendingEditContext';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import { CANONICAL_ROLES } from '../../types/auth';
import type { CanonicalRoleId } from '../../types/auth';
import type {
  PersistedTeamInvitation,
  TeamDirectoryData,
  TeamDirectoryPerson,
  TeamResponsibility,
} from '../../types/teamDirectory';
import { ProjectTeamConfigurator } from './ProjectTeamConfigurator';
import { ProjectWizardSteps } from './ProjectWizardSteps';
import {
  createCandidateSelectionDraft,
  createInitialTeamDraft,
  hasTeamDraftChanges,
  hydrateTeamFromRevision,
  serializeTeamDraftPayload,
  validateTeamConfiguration,
} from './teamRoleConfig';
import type { TeamRoleDraft } from './teamRoleConfig';

type LoadState = { kind: 'loading' | 'denied' | 'error' } | { kind: 'ready'; directory: TeamDirectoryData };
const tabs = [
  ['candidates', 'Candidatos'],
  ['members', 'Integrantes actuales'],
  ['invitations', 'Invitaciones pendientes'],
  ['configure', 'Roles y RACI'],
] as const;
type Tab = (typeof tabs)[number][0];
const empty = {
  candidates: 'No hay candidatos elegibles en esta organización.',
  members: 'El proyecto aún no tiene integrantes registrados.',
  invitations: 'El proyecto no tiene invitaciones pendientes vigentes.',
};
const button = 'rounded-lg border border-indigo-200 px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50';
const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es').trim();
const profileLabel = (role: CanonicalRoleId) => CANONICAL_ROLES[role]?.label ?? role;

export function ProjectTeamDirectory({ projectId, wizard = false, onDirtyChange, onTeamUpdated }: {
  projectId: string; wizard?: boolean; onDirtyChange?: (dirty: boolean) => void; onTeamUpdated?: () => void;
}) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>('candidates');
  const [actionNotice, setActionNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    projectsApi.getTeamDirectory(projectId, signal).then(({ data }) => {
      if (signal.aborted) return;
      if (data.project.id !== projectId && data.project.code.toLowerCase() !== projectId.toLowerCase()) {
        throw new Error('Respuesta de otro proyecto');
      }
      setState({ kind: 'ready', directory: data });
    }).catch(issue => {
      if (signal.aborted) return;
      setState({ kind: issue instanceof TraceFlowApiError && [401, 403].includes(issue.statusCode) ? 'denied' : 'error' });
    });
    return () => controller.abort();
  }, [projectId, attempt]);

  const project = state.kind === 'ready' ? state.directory.project : null;
  return (
    <div className={wizard ? 'mx-auto max-w-6xl space-y-5' : 'space-y-4'}>
      {wizard && <>
        <Link to={`/projects/${encodeURIComponent(project?.id ?? projectId)}`}
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-indigo-800">
          <ArrowLeft aria-hidden="true" className="size-4" /> Volver a la ficha
        </Link>
        <header className="flex items-center gap-3 border-b border-gray-200 pb-4">
          <div className="grid size-11 place-items-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700">
            <Users aria-hidden="true" className="size-5" />
          </div>
          <div><h1 className="text-2xl font-bold text-gray-950">Equipo y roles</h1>
            {project && <p className="mt-1 text-sm text-gray-600"><strong className="font-mono text-indigo-800">{project.code}</strong> · {project.name}</p>}
          </div>
        </header>
        <ProjectWizardSteps current={2} completed={state.kind === 'ready' ? state.directory.completedSteps : []} />
      </>}
      {state.kind === 'loading' && <p role="status" className="rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">Cargando directorio de integrantes…</p>}
      {state.kind === 'denied' && <p role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        <AlertCircle aria-hidden="true" className="size-5" /> Acceso denegado al directorio del proyecto.</p>}
      {state.kind === 'error' && <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        <p>No se pudo cargar el directorio de integrantes.</p>
        <button type="button" className={button} onClick={() => { setState({ kind: 'loading' }); setAttempt(value => value + 1); }}>Reintentar</button>
      </div>}
      {state.kind === 'ready' && (
        <DirectoryContents
          key={state.directory.teamConfig?.draft
            ? `draft:${state.directory.teamConfig.draft.id}`
            : state.directory.teamConfig?.confirmed
              ? `confirmed:${state.directory.teamConfig.confirmed.id}:v${state.directory.teamConfig.confirmed.version}`
              : 'base'}
          directory={state.directory}
          tab={tab}
          onChangeTab={setTab}
          actionNotice={actionNotice}
          onNotice={setActionNotice}
          onDirtyChange={onDirtyChange}
          onDirectoryChange={directory => setState({ kind: 'ready', directory })}
          onRefreshDirectory={async () => {
            const { data } = await projectsApi.getTeamDirectory(projectId);
            setState({ kind: 'ready', directory: data });
            onTeamUpdated?.();
          }}
        />
      )}
      {wizard && (project || state.kind === 'error') && (
        <div className="flex justify-end">
          <Link to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup`}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
            Continuar a metodología <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      )}
    </div>
  );
}

function DirectoryContents({ directory, tab, onChangeTab, actionNotice, onNotice, onDirtyChange, onDirectoryChange, onRefreshDirectory }: {
  directory: TeamDirectoryData;
  tab: Tab;
  onChangeTab: (next: Tab) => void;
  actionNotice: string;
  onNotice: (message: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onDirectoryChange: (next: TeamDirectoryData) => void;
  onRefreshDirectory: () => Promise<void>;
}) {
  const profileSelectId = useId();
  const initialRevision = directory.teamConfig?.draft ?? directory.teamConfig?.confirmed ?? null;
  const hydrated = useMemo(() => hydrateTeamFromRevision(directory, initialRevision), [directory, initialRevision]);
  const [search, setSearch] = useState('');
  const [profile, setProfile] = useState('');
  const [selected, setSelected] = useState<string[]>(hydrated.selectedIds);
  const [drafts, setDrafts] = useState<Record<string, TeamRoleDraft>>(hydrated.drafts);
  const [draftInvitations, setDraftInvitations] = useState<PersistedTeamInvitation[]>(hydrated.invitations);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const setTab = onChangeTab;
  const setActionNotice = onNotice;
  const baselines = useMemo(() => {
    const map: Record<string, TeamRoleDraft> = {};
    for (const member of directory.members) {
      map[member.id] = hydrated.drafts[member.id] ?? createInitialTeamDraft(member);
    }
    for (const id of hydrated.selectedIds) {
      if (hydrated.drafts[id]) map[id] = hydrated.drafts[id];
    }
    return map;
  }, [directory.members, hydrated]);
  const shortlist = directory.candidates.filter(person => selected.includes(person.id));
  const participants = [...directory.members, ...shortlist];
  const dirty = hasTeamDraftChanges(participants, drafts, baselines, draftInvitations, hydrated.invitations);
  const validation = validateTeamConfiguration(directory, participants, drafts, draftInvitations);

  const pendingEdit = useContext(PendingEditContext);
  const blocker = useBlocker(() => pendingEdit?.hasPending() ?? dirty);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (confirmPendingEditExit('Hay cambios temporales en la configuración de roles del equipo. ¿Salir y descartarlos?')) {
      pendingEdit?.setPending(false);
      onDirtyChange?.(false);
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker, onDirtyChange, pendingEdit]);
  useEffect(() => {
    pendingEdit?.setPending(dirty);
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange, pendingEdit]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => () => {
    pendingEdit?.setPending(false);
    onDirtyChange?.(false);
  }, [onDirtyChange, pendingEdit]);

  const term = normalize(search);
  const matches = (...values: (string | null)[]) => !term || values.some(value => value !== null && normalize(value).includes(term));
  const people = tab === 'invitations' || tab === 'configure' ? [] : directory[tab];
  const profiles = [...new Set(tab === 'invitations' ? directory.invitations.map(item => item.intendedProfile)
    : people.flatMap(person => person.profiles))].sort();
  const visiblePeople = people.filter(person => (!profile || person.profiles.some(code => code === profile))
    && matches(person.name, person.code, person.position, ...(person.competencies ?? [])));
  const visibleInvitations = directory.invitations.filter(item => (!profile || item.intendedProfile === profile)
    && matches(item.recipient, item.channel === 'EMAIL' ? 'Correo' : 'GitHub'));
  function toggle(id: string) {
    setActionError('');
    setActionNotice('');
    if (selected.includes(id)) {
      setSelected(current => current.filter(item => item !== id));
      setDrafts(prev => {
        if (!Object.hasOwn(prev, id)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    const candidate = directory.candidates.find(item => item.id === id);
    if (candidate) {
      const proposed = createCandidateSelectionDraft(candidate);
      if (proposed.assignedRoles.length > 0) {
        setDrafts(prev => (Object.hasOwn(prev, id) ? prev : { ...prev, [id]: proposed }));
      }
    }
    setSelected(current => [...current, id]);
  }
  function updateDraft(userId: string, next: TeamRoleDraft) {
    setActionError('');
    setActionNotice('');
    setDrafts(current => ({ ...current, [userId]: next }));
  }
  function updateInvitations(next: PersistedTeamInvitation[]) {
    setActionError('');
    setActionNotice('');
    setDraftInvitations(next);
  }
  function discardDraftChanges() {
    if (!dirty || !confirmPendingEditExit('¿Descartar los cambios temporales de roles y responsabilidades?')) return;
    setActionError('');
    setActionNotice('');
    setSelected(hydrated.selectedIds);
    setDrafts(hydrated.drafts);
    setDraftInvitations(hydrated.invitations);
  }
  async function handleSaveDraft() {
    if (busy) return;
    setBusy(true);
    setActionError('');
    setActionNotice('');
    try {
      const payload = serializeTeamDraftPayload(directory, participants, drafts, draftInvitations);
      const { data } = await projectsApi.saveTeamDraft(directory.project.id, payload);
      onDirectoryChange({ ...directory, teamConfig: data.teamConfig });
      setActionNotice('Borrador del equipo guardado.');
    } catch (issue) {
      setActionError(issue instanceof TraceFlowApiError ? issue.message : 'No fue posible guardar el borrador del equipo.');
    } finally {
      setBusy(false);
    }
  }
  async function handleConfirmTeam(): Promise<boolean> {
    const draft = directory.teamConfig?.draft;
    if (!draft || busy) return false;
    setBusy(true);
    setActionError('');
    setActionNotice('');
    try {
      await projectsApi.confirmTeamConfiguration(directory.project.id, {
        snapshotId: directory.teamConfig?.snapshotId ?? directory.methodology?.snapshotId ?? null,
        planningRevisionId: directory.teamConfig?.planningRevisionId ?? null,
        draftRevision: draft.id,
      });
      await onRefreshDirectory();
      setActionNotice('Equipo del proyecto confirmado y Paso 2 completado.');
      return true;
    } catch (issue) {
      setActionError(issue instanceof TraceFlowApiError ? issue.message : 'No fue posible confirmar el equipo.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  const hasResults = tab === 'invitations' ? visibleInvitations.length > 0 : visiblePeople.length > 0;
  return (
    <section aria-label="Directorio de integrantes" className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-5 py-4">
        <h2 className="text-base font-bold text-gray-950">Directorio de integrantes</h2>
        <p className="mt-1 text-sm text-gray-600">Consulta el equipo, prepara candidatos y configura roles del proyecto.</p>
      </div>
      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0 space-y-4">
          <nav aria-label="Categorías del directorio" className="flex flex-wrap gap-1 rounded-lg bg-gray-50 p-1">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setTab(key); setProfile(''); }}
                className={`rounded-md px-3 py-2 text-xs font-semibold ${tab === key ? 'bg-indigo-100 text-indigo-950' : 'text-gray-700 hover:bg-gray-100'}`}>
                {label} <span className="ml-1 tabular-nums">{key === 'configure' ? participants.length : directory[key].length}</span>
              </button>
            ))}
          </nav>
          {tab === 'configure' ? (
            <ProjectTeamConfigurator directory={directory} participants={participants} drafts={drafts}
              invitations={draftInvitations} dirty={dirty} busy={busy} actionError={actionError} actionNotice={actionNotice}
              onChangeDraft={updateDraft} onChangeInvitations={updateInvitations}
              onSaveDraft={handleSaveDraft} onConfirmTeam={handleConfirmTeam} onDiscard={discardDraftChanges} />
          ) : <>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <label className="block text-xs font-semibold text-gray-700">Buscar
                <span className="mt-1 flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 px-3 focus-within:ring-2 focus-within:ring-indigo-500">
                  <Search aria-hidden="true" className="size-4 shrink-0 text-gray-500" />
                  <input type="search" value={search} onChange={event => setSearch(event.target.value)}
                    placeholder={tab === 'invitations' ? 'Destinatario o canal' : 'Nombre, código o cargo'}
                    className="min-w-0 flex-1 bg-transparent text-sm font-normal outline-none" />
                </span>
              </label>
              <div>
                <label htmlFor={profileSelectId} className="block text-xs font-semibold text-gray-700">Perfil</label>
                <select id={profileSelectId} value={profile} onChange={event => setProfile(event.target.value)}
                  className="mt-1 block min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-normal">
                  <option value="">Todos los perfiles</option>
                  {profiles.map(code => <option key={code} value={code}>{code} · {profileLabel(code)}</option>)}
                </select>
              </div>
            </div>
            {!hasResults && <p role="status" className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-5 text-sm text-gray-700">
              {directory[tab].length ? 'No hay coincidencias con los filtros.' : empty[tab]}</p>}
            {tab === 'invitations' && hasResults && (
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {visibleInvitations.map(item => (
                  <li key={item.id} className="flex flex-wrap items-start gap-3 px-3 py-3">
                    <Mail aria-hidden="true" className="mt-1 size-4 text-amber-700" />
                    <div className="min-w-0 flex-1"><p className="break-all text-sm font-semibold text-gray-950">{item.recipient}</p>
                      <p className="mt-1 text-xs text-gray-600">{item.channel === 'EMAIL' ? 'Correo' : 'GitHub'} · Perfil previsto {item.intendedProfile}</p></div>
                    <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">Pendiente</span>
                  </li>
                ))}
              </ul>
            )}
            {tab !== 'invitations' && hasResults && (
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {visiblePeople.map(person => (
                  <PersonRow key={person.id} person={person} responsibilities={directory.responsibilities}
                    selected={selected.includes(person.id)} onToggle={tab === 'candidates' ? () => toggle(person.id) : undefined} />
                ))}
              </ul>
            )}
          </>}
        </div>
        <aside className="space-y-3">
          <section aria-label="Selección temporal" className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3">
            <h3 className="text-sm font-bold text-indigo-950">Selección temporal <span className="ml-1 tabular-nums">{shortlist.length}</span></h3>
            <p className="mt-1 text-xs text-gray-700">{shortlist.length ? 'La selección es temporal hasta guardar borrador o confirmar equipo (si sales sin guardar se solicitará confirmación).' : 'Selecciona candidatos para revisarlos aquí.'}</p>
            {shortlist.length > 0 && <ul className="mt-3 space-y-2">
              {shortlist.map(person => (
                <li key={person.id} className="flex items-center justify-between gap-2 rounded-md border border-indigo-100 bg-white px-2 py-1.5">
                  <span className="min-w-0 wrap-break-word text-xs font-semibold text-gray-900">{person.name}</span>
                  <button type="button" aria-label={`Retirar ${person.name} de la selección`} onClick={() => toggle(person.id)}
                    className="shrink-0 rounded p-1 text-indigo-800 hover:bg-indigo-50"><X aria-hidden="true" className="size-4" /></button>
                </li>
              ))}
            </ul>}
            {tab !== 'configure' && (
              <button type="button" onClick={() => setTab('configure')}
                className="mt-3 w-full rounded-md border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100">
                Configurar roles y RACI ({participants.length})
              </button>
            )}
            {dirty && (
              <p className="mt-2 text-[11px] font-semibold text-amber-900">
                Cambios temporales activos · {validation.errors.length} incompatibilidades
              </p>
            )}
          </section>
          <section className="rounded-lg border border-gray-200 p-3">
            <h3 className="text-sm font-bold text-gray-900">Responsabilidades metodológicas</h3>
            <p className="mt-1 text-xs text-gray-700">{directory.responsibilities.length
              ? 'Sugerencias del snapshot por perfil registrado.' : 'Disponibles cuando el proyecto tenga un snapshot MIMCP.'}</p>
            {directory.responsibilities.length > 0 && <details className="mt-2 text-xs text-gray-700">
              <summary className="cursor-pointer font-semibold text-indigo-800">Ver sugerencias de la metodología</summary>
              <ul className="mt-2 space-y-2">{directory.responsibilities.map(role =>
                <li key={role.id}><strong>{role.name} · {role.profile}</strong><p>{role.description}</p></li>)}</ul>
            </details>}
          </section>
        </aside>
      </div>
    </section>
  );
}

function PersonRow({ person, responsibilities, selected, onToggle }: {
  person: TeamDirectoryPerson; responsibilities: TeamResponsibility[]; selected: boolean; onToggle?: () => void;
}) {
  const suggestions = responsibilities.filter(role => person.profiles.includes(role.profile));
  return (
    <li className={`flex items-start gap-3 px-3 py-3 ${selected ? 'bg-indigo-50/60' : ''}`}>
      {onToggle && <input type="checkbox" aria-label={`Seleccionar ${person.name}`} checked={selected} onChange={onToggle}
        className="mt-1 size-4 shrink-0 accent-indigo-600" />}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-semibold text-gray-950">{person.name} <span className="ml-1 font-mono text-xs font-normal text-gray-600">{person.code}</span></p>
        {person.position && <p className="text-xs text-gray-700">{person.position}</p>}
        <p className="text-xs text-gray-700"><strong>Perfiles</strong> · {person.profiles.map(code => `${code} ${profileLabel(code)}`).join(' · ') || 'Sin perfil activo'}</p>
        <p className="text-xs text-gray-600"><strong>Competencias</strong> · {person.competencies?.join(' · ') || 'Sin registro'}</p>
        {person.roles.length > 0 && <p className="text-xs text-gray-700"><strong>Roles del proyecto</strong> · {person.roles.map(role =>
          [role.profile, role.title].filter(Boolean).join(' ')).join(' · ')}</p>}
        {suggestions.length > 0 && <p className="text-xs text-indigo-800"><strong>Sugerencias MIMCP</strong> · {suggestions.map(role => role.name).join(' · ')}</p>}
      </div>
      <span className={`max-w-28 rounded-full px-2 py-1 text-center text-xs font-medium ${onToggle ? 'bg-indigo-50 text-indigo-900' : 'bg-gray-100 text-gray-800'}`}>
        {onToggle ? 'Candidato' : !person.membershipActive ? 'Membresía suspendida' : !person.accountActive ? 'Cuenta inactiva' : 'Integrante'}
      </span>
    </li>
  );
}
