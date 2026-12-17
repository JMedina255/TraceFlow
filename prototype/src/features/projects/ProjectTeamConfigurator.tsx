import { useId, useState } from 'react';
import {
  AlertCircle, AlertTriangle, BookmarkCheck, CheckCircle2, Mail, Plus, RotateCcw, Sparkles, X,
} from 'lucide-react';
import { AdminModal } from '../../components/common/AdminModal';
import { CANONICAL_ROLES } from '../../types/auth';
import type { CanonicalRoleId } from '../../types/auth';
import type { RaciRoleType } from '../../types/methodology';
import type {
  PersistedTeamInvitation,
  TeamDirectoryData,
  TeamDirectoryPerson,
} from '../../types/teamDirectory';
import {
  PROJECT_ASSIGNABLE_ROLES,
  RACI_LABELS,
  createInitialTeamDraft,
  getSingleEligibleOperationalRole,
  isProjectManagerPerson,
  suggestMimcpConfigForPerson,
  validateTeamConfiguration,
} from './teamRoleConfig';
import type { TeamRoleDraft } from './teamRoleConfig';

interface ConfiguratorProps {
  directory: TeamDirectoryData;
  participants: TeamDirectoryPerson[];
  drafts: Record<string, TeamRoleDraft>;
  invitations: PersistedTeamInvitation[];
  dirty: boolean;
  busy?: boolean;
  actionError?: string;
  actionNotice?: string;
  onChangeDraft: (userId: string, next: TeamRoleDraft) => void;
  onChangeInvitations: (next: PersistedTeamInvitation[]) => void;
  onSaveDraft?: () => void;
  onConfirmTeam?: () => Promise<boolean>;
  onDiscard: () => void;
}

const raciOptions: RaciRoleType[] = ['RESPONSIBLE', 'ACCOUNTABLE', 'CONSULTED', 'INFORMED'];

export function ProjectTeamConfigurator({
  directory, participants, drafts, invitations, dirty, busy = false,
  actionError, actionNotice, onChangeDraft, onChangeInvitations, onSaveDraft, onConfirmTeam, onDiscard,
}: ConfiguratorProps) {
  const deliverables = directory.deliverables ?? [];
  const activities = directory.activities ?? [];
  const hasMethodology = Boolean(directory.methodology || directory.responsibilities.length || deliverables.length);
  const validation = validateTeamConfiguration(directory, participants, drafts, invitations);
  const teamConfig = directory.teamConfig;
  const revalidation = teamConfig?.revalidation;
  const [confirmOpen, setConfirmOpen] = useState(false);

  const canSave = Boolean(
    teamConfig !== undefined && teamConfig !== null && onSaveDraft
    && (dirty || (revalidation?.required && !teamConfig.draft))
    && validation.errors.length === 0 && !busy,
  );
  const canConfirm = Boolean(
    teamConfig?.draft && !dirty && !busy && validation.errors.length === 0 && onConfirmTeam,
  );

  const coverageBadge = validation.coverageStatus === 'NOT_EVALUABLE_NO_METHODOLOGY'
    ? { label: 'Cobertura: No evaluable (sin metodología)', tone: 'bg-gray-100 text-gray-800' }
    : validation.coverageStatus === 'PENDING_COVERAGE'
      ? { label: 'Cobertura: Pendiente', tone: 'bg-amber-100 text-amber-900' }
      : { label: 'Cobertura: Completa', tone: 'bg-emerald-100 text-emerald-900' };

  const statusBadge = revalidation?.required
    ? { label: 'Revalidación requerida', tone: 'bg-amber-100 text-amber-900' }
    : teamConfig?.draft
      ? { label: 'Borrador guardado', tone: 'bg-indigo-100 text-indigo-900' }
      : teamConfig?.confirmed
        ? { label: `Equipo confirmado · Versión ${teamConfig.confirmed.version}`, tone: 'bg-emerald-100 text-emerald-900' }
        : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-indigo-100 bg-indigo-50/70 p-3 text-xs text-indigo-950">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">
              {directory.methodology
                ? `Metodología vigente: ${directory.methodology.code} · Versión ${directory.methodology.version}`
                : 'Sin metodología confirmada'}
            </p>
            {statusBadge && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusBadge.tone}`}>
                {statusBadge.label}
              </span>
            )}
          </div>
          <p className="text-indigo-900">
            {hasMethodology
              ? 'Guarda el borrador del equipo y confirma el Paso 2 cuando esté listo. No concede perfiles globales ni envía invitaciones reales.'
              : 'Puedes configurar roles (PU-01..PU-07), funciones e invitaciones sin metodología; al confirmar el Paso 3 deberás revalidar la cobertura.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && (
            <button type="button" disabled={busy} onClick={onDiscard}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-50">
              <RotateCcw aria-hidden="true" className="size-3.5" /> Descartar cambios
            </button>
          )}
          {teamConfig && onSaveDraft && (
            <button type="button" disabled={!canSave} onClick={onSaveDraft}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-50">
              <BookmarkCheck aria-hidden="true" className="size-3.5" /> Guardar borrador
            </button>
          )}
          {teamConfig && onConfirmTeam && (
            <button type="button" disabled={!canConfirm} onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              <CheckCircle2 aria-hidden="true" className="size-3.5" /> Confirmar equipo
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <p role="alert" className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
          <span>{actionError}</span>
        </p>
      )}
      {actionNotice && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          <span>{actionNotice}</span>
        </p>
      )}
      {revalidation?.required && (
        <div role="alert" className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          <p className="font-semibold">Revalidación requerida del equipo antes de completar el Paso 2</p>
          <ul className="list-disc pl-4">
            {revalidation.reasons.map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      )}

      <section aria-label="Validación y cobertura del equipo" className="space-y-3 rounded-lg border border-gray-200 bg-gray-50/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-gray-900">Validación, segregación y cobertura</h3>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-full bg-white px-2.5 py-0.5 text-gray-800 ring-1 ring-gray-200">
              Participantes: {participants.length}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 ${coverageBadge.tone}`}>
              {coverageBadge.label}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 ${validation.errors.length
              ? 'bg-red-100 text-red-900' : 'bg-emerald-100 text-emerald-900'}`}>
              Incompatibilidades: {validation.errors.length}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 ${validation.warnings.length
              ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>
              Advertencias: {validation.warnings.length}
            </span>
          </div>
        </div>

        {validation.errors.length > 0 && (
          <ul role="alert" aria-label="Errores e incompatibilidades" className="space-y-1.5 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {validation.errors.map(item => (
              <li key={item.id} className="flex items-start gap-2">
                <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{item.message}</span>
              </li>
            ))}
          </ul>
        )}

        {validation.warnings.length > 0 && (
          <ul aria-label="Advertencias y pendientes" className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            {validation.warnings.map(item => (
              <li key={item.id} className="flex items-start gap-2">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{item.message}</span>
              </li>
            ))}
          </ul>
        )}

        {validation.errors.length === 0 && validation.warnings.length === 0 && participants.length > 0 && (
          <p className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-medium text-emerald-900">
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            Sin incompatibilidades SoD, duplicidades ni responsabilidades obligatorias pendientes.
          </p>
        )}

        {deliverables.length > 0 && (
          <details className="rounded-md border border-gray-200 bg-white p-2.5 text-xs">
            <summary className="cursor-pointer font-semibold text-indigo-900">
              Matriz RACI y cobertura de entregables ({validation.deliverableCoverage.filter(row => !row.missingPrimary && !row.duplicateAccountable).length}/{deliverables.length} completos · {validation.coveredActivityCodes.length}/{activities.length} actividades)
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
                <thead className="bg-indigo-50 text-indigo-950">
                  <tr>
                    <th scope="col" className="p-2">Entregable</th>
                    <th scope="col" className="p-2">R · Ejecuta</th>
                    <th scope="col" className="p-2">A · Final</th>
                    <th scope="col" className="p-2">C / I</th>
                    <th scope="col" className="p-2">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {validation.deliverableCoverage.map(row => (
                    <tr key={row.deliverable.code}>
                      <th scope="row" className="p-2 font-semibold text-gray-900">{row.deliverable.name}</th>
                      <td className="p-2 text-gray-700">{row.responsible.join(', ') || '—'}</td>
                      <td className="p-2 text-gray-700">{row.accountable.join(', ') || '—'}</td>
                      <td className="p-2 text-gray-600">{[...row.consulted, ...row.informed].join(', ') || '—'}</td>
                      <td className="p-2">
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${row.duplicateAccountable
                          ? 'bg-red-100 text-red-900'
                          : row.missingPrimary ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>
                          {row.duplicateAccountable ? 'Duplicidad A' : row.missingPrimary ? 'Pendiente R/A' : 'Cubierto'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      {teamConfig && (
        <InvitationDraftPanel
          invitations={invitations}
          onChange={onChangeInvitations}
        />
      )}

      {participants.length === 0 ? (
        <p role="status" className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-5 text-sm text-gray-700">
          Selecciona candidatos en la pestaña «Candidatos» o revisa los integrantes actuales para configurar roles y responsabilidades.
        </p>
      ) : (
        <ul aria-label="Configuración por integrante" className="space-y-4">
          {participants.map(person => (
            <ParticipantRoleCard
              key={person.id}
              person={person}
              directory={directory}
              draft={drafts[person.id] ?? createInitialTeamDraft(person)}
              onChange={next => onChangeDraft(person.id, next)}
            />
          ))}
        </ul>
      )}

      {confirmOpen && onConfirmTeam && (
        <AdminModal open onClose={() => !busy && setConfirmOpen(false)} title="Confirmar equipo">
          <div className="space-y-3 text-sm text-gray-700">
            <p>
              Se confirmará la versión del Paso 2 para <strong>{directory.project.code}</strong> con{' '}
              <strong>{participants.length}</strong> participantes y{' '}
              <strong>{invitations.length}</strong> invitaciones pendientes nuevas (sin envío externo ni concesión de perfiles globales).
            </p>
            {validation.coverageStatus === 'PENDING_COVERAGE' && (
              <p className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950">
                Hay responsabilidades o entregables RACI pendientes de cobertura activa. Quedarán registrados en el resumen de la versión.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" disabled={busy} onClick={() => setConfirmOpen(false)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                Cancelar
              </button>
              <button type="button" disabled={busy} onClick={async () => {
                if (await onConfirmTeam()) setConfirmOpen(false);
              }}
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                Confirmar versión
              </button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}

function InvitationDraftPanel({
  invitations, onChange,
}: {
  invitations: PersistedTeamInvitation[];
  onChange: (next: PersistedTeamInvitation[]) => void;
}) {
  const uid = useId();
  const [channel, setChannel] = useState<'EMAIL' | 'GITHUB'>('EMAIL');
  const [recipient, setRecipient] = useState('');
  const [intendedProfile, setIntendedProfile] = useState<CanonicalRoleId>('PU-06');
  const [functionalTitle, setFunctionalTitle] = useState('');
  const [localError, setLocalError] = useState('');

  function addInvitation() {
    const clean = channel === 'EMAIL' ? recipient.trim().toLowerCase() : recipient.trim().replace(/^@/, '');
    if (!clean) {
      setLocalError('Indica el destinatario de la invitación.');
      return;
    }
    if (invitations.some(item => item.channel === channel
      && item.recipient.toLowerCase() === clean.toLowerCase()
      && item.intendedProfile === intendedProfile)) {
      setLocalError('Esa invitación ya está agregada en el borrador.');
      return;
    }
    setLocalError('');
    onChange([
      ...invitations,
      { channel, recipient: clean, intendedProfile, functionalTitle: functionalTitle.trim(), notes: '' },
    ]);
    setRecipient('');
    setFunctionalTitle('');
  }

  return (
    <section aria-label="Invitaciones pendientes por registrar" className="space-y-2.5 rounded-lg border border-gray-200 bg-white p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
          <Mail aria-hidden="true" className="size-4 text-amber-700" />
          Invitaciones pendientes ({invitations.length})
        </h3>
        <span className="text-[11px] text-gray-600">Se guardan como PENDIENTES sin envío real ni permisos activos.</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr_11rem_1fr_auto]">
        <div>
          <label htmlFor={`${uid}-ch`} className="block text-[11px] font-semibold text-gray-700">Canal</label>
          <select id={`${uid}-ch`} value={channel} onChange={event => setChannel(event.target.value as 'EMAIL' | 'GITHUB')}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs">
            <option value="EMAIL">Correo</option>
            <option value="GITHUB">GitHub</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${uid}-rec`} className="block text-[11px] font-semibold text-gray-700">
            {channel === 'EMAIL' ? 'Correo institucional' : 'Usuario de GitHub'}
          </label>
          <input id={`${uid}-rec`} type="text" value={recipient} onChange={event => setRecipient(event.target.value)}
            placeholder={channel === 'EMAIL' ? 'persona@ejemplo.invalid' : 'usuario-github'}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 px-2 text-xs" />
        </div>
        <div>
          <label htmlFor={`${uid}-prof`} className="block text-[11px] font-semibold text-gray-700">Perfil previsto</label>
          <select id={`${uid}-prof`} value={intendedProfile} onChange={event => setIntendedProfile(event.target.value as CanonicalRoleId)}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs">
            {PROJECT_ASSIGNABLE_ROLES.map(code => <option key={code} value={code}>{code} · {CANONICAL_ROLES[code].label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${uid}-note`} className="block text-[11px] font-semibold text-gray-700">Función prevista</label>
          <input id={`${uid}-note`} type="text" value={functionalTitle} onChange={event => setFunctionalTitle(event.target.value)}
            placeholder="Opcional" className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 px-2 text-xs" />
        </div>
        <div className="flex items-end">
          <button type="button" onClick={addInvitation}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100">
            <Plus aria-hidden="true" className="size-3.5" /> Añadir invitación
          </button>
        </div>
      </div>
      {localError && <p role="alert" className="text-xs font-medium text-red-800">{localError}</p>}
      {invitations.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {invitations.map(item => (
            <li key={`${item.channel}:${item.recipient}:${item.intendedProfile}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-950">
              <span>{item.channel === 'EMAIL' ? 'Correo' : 'GitHub'}: {item.recipient} · {item.intendedProfile}</span>
              <button type="button" aria-label={`Quitar invitación ${item.recipient}`}
                onClick={() => onChange(invitations.filter(other => other !== item))}
                className="rounded-full p-0.5 hover:bg-amber-200"><X aria-hidden="true" className="size-3" /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ParticipantRoleCard({
  person, directory, draft, onChange,
}: {
  person: TeamDirectoryPerson;
  directory: TeamDirectoryData;
  draft: TeamRoleDraft;
  onChange: (next: TeamRoleDraft) => void;
}) {
  const uid = useId();
  const deliverables = directory.deliverables ?? [];
  const activities = directory.activities ?? [];
  const hasSnapshot = directory.responsibilities.length > 0 || deliverables.length > 0;
  const isMember = person.projectAssigned || person.roles.length > 0;
  const isManager = isProjectManagerPerson(person, directory);
  const singleAutoRole = !isMember ? getSingleEligibleOperationalRole(person) : null;
  const showAutoProposalNote = Boolean(
    singleAutoRole && draft.assignedRoles.length === 1 && draft.assignedRoles[0] === singleAutoRole,
  );
  const [extraRole, setExtraRole] = useState<CanonicalRoleId>('PU-06');
  const [duplicateNotice, setDuplicateNotice] = useState('');
  const [selectedDeliverable, setSelectedDeliverable] = useState(deliverables[0]?.code ?? '');
  const [selectedRaci, setSelectedRaci] = useState<RaciRoleType>('RESPONSIBLE');

  function setPrimaryRole(value: string) {
    setDuplicateNotice('');
    const rest = draft.assignedRoles.slice(1).filter(code => code !== value);
    const nextRoles = value ? [value as CanonicalRoleId, ...rest] : rest;
    onChange({ ...draft, assignedRoles: nextRoles });
  }

  function addExtraRole() {
    if (draft.assignedRoles.includes(extraRole)) {
      setDuplicateNotice(`El rol ${extraRole} ya está asignado a ${person.name}.`);
      return;
    }
    setDuplicateNotice('');
    onChange({ ...draft, assignedRoles: [...draft.assignedRoles, extraRole] });
  }

  function removeRoleAt(index: number) {
    setDuplicateNotice('');
    onChange({ ...draft, assignedRoles: draft.assignedRoles.filter((_, idx) => idx !== index) });
  }

  function toggleResponsibility(respId: string) {
    const exists = draft.responsibilityIds.includes(respId);
    onChange({
      ...draft,
      responsibilityIds: exists
        ? draft.responsibilityIds.filter(id => id !== respId)
        : [...draft.responsibilityIds, respId],
    });
  }

  function toggleActivity(code: string) {
    const exists = draft.activityCodes.includes(code);
    onChange({
      ...draft,
      activityCodes: exists
        ? draft.activityCodes.filter(item => item !== code)
        : [...draft.activityCodes, code],
    });
  }

  function addDeliverableLink() {
    if (!selectedDeliverable) return;
    const filtered = draft.deliverableLinks.filter(item => item.deliverableCode !== selectedDeliverable);
    onChange({
      ...draft,
      deliverableLinks: [...filtered, { deliverableCode: selectedDeliverable, raciRole: selectedRaci }],
    });
  }

  function removeDeliverableLink(code: string) {
    onChange({
      ...draft,
      deliverableLinks: draft.deliverableLinks.filter(item => item.deliverableCode !== code),
    });
  }

  const deliverableNames = new Map(deliverables.map(item => [item.code, item.name]));

  return (
    <li className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-gray-950">{person.name}</h4>
            <span className="font-mono text-xs text-gray-600">{person.code}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${isMember
              ? 'bg-gray-100 text-gray-800' : 'bg-indigo-50 text-indigo-900'}`}>
              {isMember ? 'Integrante actual' : 'Candidato seleccionado'}
            </span>
            {isManager && (
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-900">
                Responsable PU-09
              </span>
            )}
          </div>
          <p className="text-xs text-gray-700">
            <strong>Perfiles efectivos</strong> · {person.profiles.map(code => `${code} ${CANONICAL_ROLES[code]?.label ?? code}`).join(' · ') || 'Sin perfil activo'}
          </p>
          {person.roles.length > 0 && (
            <p className="text-xs text-gray-600">
              <strong>Asignaciones actuales</strong> · {person.roles.map(role => [role.profile, role.title].filter(Boolean).join(' ')).join(' · ')}
            </p>
          )}
          {showAutoProposalNote && singleAutoRole && (
            <p className="text-[11px] font-medium text-indigo-800" data-testid={`auto-role-proposal-${person.code}`}>
              Rol {singleAutoRole} propuesto automáticamente por perfil único elegible · Sujeto a confirmación manual.
            </p>
          )}
        </div>
        {hasSnapshot && (
          <button type="button" onClick={() => onChange(suggestMimcpConfigForPerson(person, directory, draft))}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100">
            <Sparkles aria-hidden="true" className="size-3.5" /> Aplicar sugerencia MIMCP
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-role`} className="block text-xs font-semibold text-gray-700">
            Rol propuesto en el proyecto ({person.name})
          </label>
          <select id={`${uid}-role`} value={draft.assignedRoles[0] ?? ''} onChange={event => setPrimaryRole(event.target.value)}
            className="mt-1 block min-h-9 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-xs text-gray-900">
            <option value="">{isManager ? 'Rol operativo opcional (cubre PU-09)' : 'Seleccionar rol (PU-01..PU-07)'}</option>
            {PROJECT_ASSIGNABLE_ROLES.map(code => (
              <option key={code} value={code}>
                {code} · {CANONICAL_ROLES[code].label} {person.profiles.includes(code) ? '(perfil activo)' : '(sin perfil efectivo)'}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${uid}-title`} className="block text-xs font-semibold text-gray-700">
            Función en el proyecto ({person.name})
          </label>
          <input id={`${uid}-title`} type="text" value={draft.functionalTitle}
            onChange={event => onChange({ ...draft, functionalTitle: event.target.value })}
            placeholder="Ej. Responsable técnico, QA funcional"
            className="mt-1 block min-h-9 w-full rounded-lg border border-gray-300 px-2.5 text-xs text-gray-900" />
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2 rounded-md bg-gray-50 p-2.5">
        <div className="min-w-48 flex-1">
          <label htmlFor={`${uid}-extra-role`} className="block text-[11px] font-semibold text-gray-700">
            Rol adicional propuesto ({person.name})
          </label>
          <select id={`${uid}-extra-role`} value={extraRole} onChange={event => setExtraRole(event.target.value as CanonicalRoleId)}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs">
            {PROJECT_ASSIGNABLE_ROLES.map(code => (
              <option key={code} value={code}>{code} · {CANONICAL_ROLES[code].label}</option>
            ))}
          </select>
        </div>
        <button type="button" onClick={addExtraRole}
          className="inline-flex min-h-8 items-center gap-1 rounded-md border border-indigo-200 bg-white px-2.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">
          <Plus aria-hidden="true" className="size-3.5" /> Añadir rol
        </button>
        {draft.assignedRoles.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label={`Roles propuestos para ${person.name}`}>
            {draft.assignedRoles.map((code, index) => (
              <li key={`${code}-${index}`} className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-950">
                <span>{code}</span>
                <button type="button" aria-label={`Quitar rol ${code} de ${person.name}`} onClick={() => removeRoleAt(index)}
                  className="rounded-full p-0.5 hover:bg-indigo-200"><X aria-hidden="true" className="size-3" /></button>
              </li>
            ))}
          </ul>
        )}
        {duplicateNotice && <p className="w-full text-[11px] font-medium text-amber-900">{duplicateNotice}</p>}
      </div>

      {directory.responsibilities.length > 0 ? (
        <fieldset className="space-y-1.5 rounded-md border border-gray-200 p-2.5">
          <legend className="px-1 text-xs font-semibold text-gray-800">Responsabilidades metodológicas ({person.name})</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {directory.responsibilities.map(resp => {
              const checked = draft.responsibilityIds.includes(resp.id);
              return (
                <label key={resp.id} className="flex items-start gap-2 rounded p-1 text-xs hover:bg-gray-50">
                  <input type="checkbox" checked={checked} onChange={() => toggleResponsibility(resp.id)}
                    className="mt-0.5 size-3.5 shrink-0 accent-indigo-600" />
                  <span>
                    <strong className="text-gray-900">{resp.name}</strong>{' '}
                    <span className="text-gray-600">({resp.profile} · {resp.canBeShared === false ? 'Única' : 'Compartible'})</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <div>
          <label htmlFor={`${uid}-custom-resp`} className="block text-xs font-semibold text-gray-700">
            Responsabilidad propuesta sin metodología ({person.name})
          </label>
          <input id={`${uid}-custom-resp`} type="text" value={draft.customResponsibility}
            onChange={event => onChange({ ...draft, customResponsibility: event.target.value })}
            placeholder="Describe la responsabilidad operativa en el proyecto"
            className="mt-1 block min-h-9 w-full rounded-lg border border-gray-300 px-2.5 text-xs text-gray-900" />
        </div>
      )}

      {deliverables.length > 0 && (
        <div className="space-y-2 rounded-md border border-gray-200 p-2.5 text-xs">
          <p className="font-semibold text-gray-800">Entregables y matriz RACI ({person.name})</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1">
              <label htmlFor={`${uid}-deliv`} className="block text-[11px] font-semibold text-gray-700">Entregable ({person.name})</label>
              <select id={`${uid}-deliv`} value={selectedDeliverable} onChange={event => setSelectedDeliverable(event.target.value)}
                className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs">
                {deliverables.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select>
            </div>
            <div className="w-40">
              <label htmlFor={`${uid}-raci`} className="block text-[11px] font-semibold text-gray-700">Rol RACI ({person.name})</label>
              <select id={`${uid}-raci`} value={selectedRaci} onChange={event => setSelectedRaci(event.target.value as RaciRoleType)}
                className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs">
                {raciOptions.map(role => <option key={role} value={role}>{RACI_LABELS[role]}</option>)}
              </select>
            </div>
            <button type="button" onClick={addDeliverableLink}
              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100">
              <Plus aria-hidden="true" className="size-3.5" /> Vincular entregable
            </button>
          </div>
          {draft.deliverableLinks.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {draft.deliverableLinks.map(link => (
                <li key={link.deliverableCode} className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-900">
                  <span>{deliverableNames.get(link.deliverableCode) ?? link.deliverableCode} · <strong>{link.raciRole.charAt(0)}</strong></span>
                  <button type="button" aria-label={`Quitar entregable ${link.deliverableCode} de ${person.name}`}
                    onClick={() => removeDeliverableLink(link.deliverableCode)}
                    className="rounded-full p-0.5 hover:bg-gray-200"><X aria-hidden="true" className="size-3" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activities.length > 0 && (
        <details className="rounded-md border border-gray-200 p-2.5 text-xs">
          <summary className="cursor-pointer font-semibold text-gray-800">
            Actividades vinculadas ({draft.activityCodes.length}/{activities.length})
          </summary>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {activities.map(activity => (
              <label key={activity.code} className="flex items-start gap-2 rounded p-1 hover:bg-gray-50">
                <input type="checkbox" checked={draft.activityCodes.includes(activity.code)}
                  onChange={() => toggleActivity(activity.code)} className="mt-0.5 size-3.5 shrink-0 accent-indigo-600" />
                <span>{activity.name}</span>
              </label>
            ))}
          </div>
        </details>
      )}
    </li>
  );
}
