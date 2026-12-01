import { useId, useState } from 'react';
import {
  AlertCircle, AlertTriangle, BookmarkCheck, CheckCircle2, GitBranch, Plus, RotateCcw, Sparkles, Trash2,
} from 'lucide-react';
import { AdminModal } from '../../components/common/AdminModal';
import type { DeliverablesDirectoryData } from '../../types/deliverablesDirectory';
import { ORIGIN_LABELS, REQUIREMENT_LABELS, ecsTypeLabel } from './deliverablesDirectory';
import type { DeliverableWorkingDraft, EcsLinkMode } from './deliverablesEditor';
import {
  applyEcsSuggestionsToAll,
  createCustomDeliverableDraft,
  mapDeliverableItemToDraft,
  suggestEcsForDeliverable,
  validateDeliverablesDraft,
} from './deliverablesEditor';

const ITEM_TYPE_OPTIONS = [
  'DOCUMENTO', 'CODIGO_FUENTE', 'DISENO', 'CONTRATO_API', 'SCRIPT_BD', 'CONFIGURACION_INFRA', 'PRUEBAS',
  'DOCUMENTO_TECNICO', 'ESQUEMA_BD', 'SCRIPT_DESPLIEGUE',
];

const ECS_MODE_LABELS: Record<EcsLinkMode, string> = {
  NONE: 'Sin vincular',
  SUGGESTED: 'ECS sugerido del snapshot MIMCP',
  OFFICIAL: 'ECS oficial existente en BD',
  NEW_CANDIDATE: 'Nuevo candidato ECS (temporal)',
};

export function ProjectDeliverablesConfigurator({
  data, drafts, dirty, busy = false, actionError, actionNotice,
  onChangeDrafts, onSaveDraft, onConfirmDeliverables, onDiscard,
}: {
  data: DeliverablesDirectoryData;
  drafts: DeliverableWorkingDraft[];
  dirty: boolean;
  busy?: boolean;
  actionError?: string;
  actionNotice?: string;
  onChangeDrafts: (next: DeliverableWorkingDraft[]) => void;
  onSaveDraft?: () => void;
  onConfirmDeliverables?: () => Promise<boolean>;
  onDiscard: () => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(() => drafts[0]?.key ?? null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const active = drafts.find(item => item.key === selectedKey) ?? drafts[0] ?? null;
  const validation = validateDeliverablesDraft(data, drafts);
  const suggestedEcs = data.suggestedEcs ?? [];
  const officialEcs = data.officialEcs ?? [];
  const participants = data.teamParticipants ?? [];
  const milestones = data.milestonesCatalog ?? [];
  const activities = data.activitiesCatalog ?? [];
  const deliverablesConfig = data.deliverablesConfig;
  const revalidation = deliverablesConfig?.revalidation;

  const canSave = Boolean(
    deliverablesConfig !== undefined && deliverablesConfig !== null && onSaveDraft
    && drafts.length > 0
    && (dirty || (revalidation?.required && !deliverablesConfig.draft))
    && validation.errors.length === 0 && !busy,
  );
  const canConfirm = Boolean(
    deliverablesConfig?.draft && !dirty && !busy && validation.errors.length === 0 && onConfirmDeliverables,
  );

  const statusBadge = revalidation?.required
    ? { label: 'Referencias desactualizadas · Revalidación requerida', tone: 'bg-rose-100 text-rose-900' }
    : dirty
      ? { label: 'Cambios pendientes sin guardar', tone: 'bg-amber-100 text-amber-950' }
      : deliverablesConfig?.draft
        ? { label: 'Borrador guardado', tone: 'bg-indigo-100 text-indigo-900' }
        : deliverablesConfig?.confirmed
          ? { label: `Configuración confirmada · Versión ${deliverablesConfig.confirmed.version}`, tone: 'bg-emerald-100 text-emerald-900' }
          : null;

  function updateItem(key: string, patch: Partial<DeliverableWorkingDraft>) {
    onChangeDrafts(drafts.map(item => (item.key === key ? { ...item, ...patch } : item)));
  }

  function addCustom() {
    const customIndex = drafts.filter(d => d.origin === 'CUSTOM').length + 1;
    const created = createCustomDeliverableDraft(data, customIndex);
    onChangeDrafts([...drafts, created]);
    setSelectedKey(created.key);
  }

  function removeCustom(key: string) {
    const remaining = drafts.filter(item => item.key !== key);
    onChangeDrafts(remaining);
    if (selectedKey === key) setSelectedKey(remaining[0]?.key ?? null);
  }

  function restoreOriginal(key: string) {
    const original = data.items.find(item => item.key === key);
    if (!original) return;
    const reset = mapDeliverableItemToDraft(original, data);
    onChangeDrafts(drafts.map(item => (item.key === key ? reset : item)));
  }

  function applyEcsMode(item: DeliverableWorkingDraft, mode: EcsLinkMode) {
    if (mode === 'NONE') {
      updateItem(item.key, { ecsMode: 'NONE', officialEcsId: null });
      return;
    }
    if (mode === 'SUGGESTED') {
      const target = suggestedEcs.find(s => s.originDeliverableCode === item.code) ?? suggestedEcs[0];
      if (!target) return;
      updateItem(item.key, {
        ecsMode: 'SUGGESTED',
        ecsCode: target.ecsCode,
        ecsName: target.name,
        ecsItemType: target.type,
        ecsPath: target.defaultPath || item.suggestedPath,
        officialEcsId: null,
      });
      return;
    }
    if (mode === 'OFFICIAL') {
      const target = officialEcs[0];
      if (!target) return;
      updateItem(item.key, {
        ecsMode: 'OFFICIAL',
        officialEcsId: target.id,
        ecsCode: target.code,
        ecsName: target.name,
        ecsItemType: target.itemType,
        ecsPath: target.filePath,
      });
      return;
    }
    const clean = item.code.trim().toUpperCase().replace(/^DEL-/, '') || 'ITEM';
    updateItem(item.key, {
      ecsMode: 'NEW_CANDIDATE',
      officialEcsId: null,
      ecsCode: item.ecsCode || `ECS-${clean}`,
      ecsName: item.ecsName || item.name,
      ecsItemType: item.ecsType || 'DOCUMENTO',
      ecsPath: item.ecsPath || item.suggestedPath || `docs/${clean.toLowerCase()}.md`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-indigo-100 bg-indigo-50/70 p-3 text-xs text-indigo-950">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">
              {data.sources.methodology.status === 'CONFIRMED'
                ? `Configuración sobre ${data.sources.methodology.code} · v${data.sources.methodology.version}`
                : 'Configuración sin metodología confirmada'}
            </p>
            {statusBadge && (
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.tone}`}>
                {statusBadge.label}
              </span>
            )}
            {deliverablesConfig?.confirmed && (dirty || deliverablesConfig.draft) && !revalidation?.required && (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                Última confirmada · v{deliverablesConfig.confirmed.version}
              </span>
            )}
          </div>
          <p className="text-indigo-900">
            Guarda el borrador en PostgreSQL y confirma la versión trazable de entregables y ECS candidatos. No aprueba entregables, no materializa ECS oficiales, no crea líneas base ni activa el proyecto.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onChangeDrafts(applyEcsSuggestionsToAll(drafts, data))}
            disabled={drafts.length === 0 || busy}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50">
            <Sparkles aria-hidden="true" className="size-3.5" /> Aplicar sugerencias ECS MIMCP
          </button>
          <button type="button" onClick={addCustom} disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-50">
            <Plus aria-hidden="true" className="size-3.5" /> Añadir entregable
          </button>
          {dirty && (
            <button type="button" disabled={busy} onClick={onDiscard}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50">
              <RotateCcw aria-hidden="true" className="size-3.5" /> Descartar cambios
            </button>
          )}
          {deliverablesConfig && onSaveDraft && (
            <button type="button" disabled={!canSave} onClick={onSaveDraft}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-50">
              <BookmarkCheck aria-hidden="true" className="size-3.5" /> Guardar borrador
            </button>
          )}
          {deliverablesConfig && onConfirmDeliverables && (
            <button type="button" disabled={!canConfirm} onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              <CheckCircle2 aria-hidden="true" className="size-3.5" /> Confirmar configuración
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
        <div role="alert" aria-label="Revalidación requerida en entregables"
          className="space-y-1 rounded-md border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950">
          <p className="font-semibold">Referencias desactualizadas · Revalida y guarda nuevamente la configuración:</p>
          <ul className="list-disc pl-4">
            {revalidation.reasons.map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      )}

      {/* Validación y resumen ECS */}
      <section aria-label="Validación de entregables y ECS" className="space-y-2.5 rounded-lg border border-gray-200 bg-gray-50/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <h3 className="font-bold text-gray-900">Validación temporal, compuertas y trazabilidad ECS</h3>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-semibold text-indigo-900">
              ECS vinculados: {validation.linkedEcsCount}/{drafts.length}
            </span>
            <span className="rounded-full bg-purple-100 px-2.5 py-0.5 font-semibold text-purple-900">
              Obligatorios: {validation.mandatoryCount}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 font-semibold ${validation.errors.length
              ? 'bg-red-100 text-red-900' : 'bg-emerald-100 text-emerald-900'}`}>
              Errores: {validation.errors.length}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 font-semibold ${validation.warnings.length
              ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>
              Advertencias: {validation.warnings.length}
            </span>
          </div>
        </div>

        {validation.errors.length > 0 && (
          <div role="alert" aria-label="Errores en configuración de entregables y ECS"
            className="space-y-1 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-950">
            {validation.errors.map(err => (
              <p key={err.id} className="flex items-start gap-2">
                <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-600" />
                <span>{err.message}</span>
              </p>
            ))}
          </div>
        )}

        {validation.warnings.length > 0 && (
          <div role="status" aria-label="Advertencias de entregables y ECS"
            className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950">
            {validation.warnings.slice(0, 6).map(warn => (
              <p key={warn.id} className="flex items-start gap-2">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700" />
                <span>{warn.message}</span>
              </p>
            ))}
            {validation.warnings.length > 6 && (
              <p className="text-[11px] font-semibold">+{validation.warnings.length - 6} advertencias adicionales.</p>
            )}
          </div>
        )}

        {validation.errors.length === 0 && validation.warnings.length === 0 && (
          <p className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-950">
            <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" />
            Todos los entregables cuentan con compuertas íntegras, responsables y vinculación ECS sin conflictos.
          </p>
        )}
      </section>

      {drafts.length === 0 ? (
        <div role="status" className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-6 text-center text-xs text-gray-700">
          No hay entregables cargados aún. Usa «Añadir entregable» para preparar propuestas temporales o confirma el Paso 3.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
          <ul aria-label="Entregables en configuración" className="space-y-2">
            {drafts.map(item => {
              const selected = active?.key === item.key;
              const itemErrs = validation.errors.filter(e => e.deliverableKey === item.key).length;
              return (
                <li key={item.key}>
                  <button type="button" onClick={() => setSelectedKey(item.key)} aria-pressed={selected}
                    className={`w-full rounded-lg border p-3 text-left text-xs transition ${selected
                      ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-300'
                      : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-indigo-800">{item.code || 'SIN-CÓDIGO'}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.ecsMode === 'NONE'
                        ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>
                        {item.ecsMode === 'NONE' ? 'Sin ECS' : `ECS: ${item.ecsCode}`}
                      </span>
                    </div>
                    <p className="mt-1 font-semibold text-gray-900">{item.name || 'Entregable sin nombre'}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                      <span className="rounded-full bg-purple-100 px-2 py-0.5 font-semibold text-purple-900">
                        {item.isMandatory ? 'Obligatorio' : 'Opcional'}
                      </span>
                      {item.origin === 'CUSTOM' && (
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-900">
                          Propuesta manual
                        </span>
                      )}
                      {itemErrs > 0 && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-900">
                          {itemErrs} error{itemErrs > 1 ? 'es' : ''}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {active && (
            <DeliverableEditCard
              item={active}
              data={data}
              suggestedEcs={suggestedEcs}
              officialEcs={officialEcs}
              participants={participants}
              milestones={milestones}
              activities={activities}
              onUpdate={patch => updateItem(active.key, patch)}
              onApplySuggestion={() => onChangeDrafts(drafts.map(d => (d.key === active.key ? suggestEcsForDeliverable(d, data) : d)))}
              onChangeEcsMode={mode => applyEcsMode(active, mode)}
              onRestore={() => restoreOriginal(active.key)}
              onRemove={() => removeCustom(active.key)}
            />
          )}
        </div>
      )}

      {onConfirmDeliverables && (
        <DeliverablesConfirmModal
          open={confirmOpen}
          busy={busy}
          data={data}
          validation={validation}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={onConfirmDeliverables}
        />
      )}
    </div>
  );
}

function DeliverableEditCard({
  item, data, suggestedEcs, officialEcs, participants, milestones, activities,
  onUpdate, onApplySuggestion, onChangeEcsMode, onRestore, onRemove,
}: {
  item: DeliverableWorkingDraft;
  data: DeliverablesDirectoryData;
  suggestedEcs: NonNullable<DeliverablesDirectoryData['suggestedEcs']>;
  officialEcs: NonNullable<DeliverablesDirectoryData['officialEcs']>;
  participants: NonNullable<DeliverablesDirectoryData['teamParticipants']>;
  milestones: NonNullable<DeliverablesDirectoryData['milestonesCatalog']>;
  activities: NonNullable<DeliverablesDirectoryData['activitiesCatalog']>;
  onUpdate: (patch: Partial<DeliverableWorkingDraft>) => void;
  onApplySuggestion: () => void;
  onChangeEcsMode: (mode: EcsLinkMode) => void;
  onRestore: () => void;
  onRemove: () => void;
}) {
  const uid = useId();
  return (
    <div aria-label="Editor de entregable y ECS" className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 text-xs shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-100 pb-3">
        <div>
          <p className="font-mono font-bold text-indigo-800">{item.code}</p>
          <p className="text-[11px] text-gray-500">
            {item.origin === 'CUSTOM' ? 'Propuesta agregada en memoria' : ORIGIN_LABELS[item.origin]} · {REQUIREMENT_LABELS[item.requirement]}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={onApplySuggestion}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100">
            <Sparkles aria-hidden="true" className="size-3.5" /> Sugerir ECS
          </button>
          {item.origin === 'CUSTOM' ? (
            <button type="button" onClick={onRemove}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-800 hover:bg-red-100">
              <Trash2 aria-hidden="true" className="size-3.5" /> Eliminar
            </button>
          ) : (
            <button type="button" onClick={onRestore}
              className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 font-semibold text-gray-700 hover:bg-gray-50">
              <RotateCcw aria-hidden="true" className="size-3.5" /> Restaurar base
            </button>
          )}
        </div>
      </div>

      {/* Propiedades del entregable */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${uid}-code`} className="block font-semibold text-gray-700">
          Código del entregable
          <input id={`${uid}-code`} type="text" value={item.code}
            onChange={e => onUpdate({ code: e.target.value })}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 px-2.5 font-mono text-xs font-normal" />
        </label>
        <label htmlFor={`${uid}-name`} className="block font-semibold text-gray-700">
          Nombre del entregable
          <input id={`${uid}-name`} type="text" value={item.name}
            onChange={e => onUpdate({ name: e.target.value })}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 px-2.5 text-xs font-normal" />
        </label>

        <label htmlFor={`${uid}-phase`} className="block font-semibold text-gray-700">
          Fase metodológica
          <select id={`${uid}-phase`} value={item.phaseCode}
            onChange={e => onUpdate({ phaseCode: e.target.value })}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="">Sin fase</option>
            {data.phases.map(p => (
              <option key={p.code} value={p.code}>{p.name} ({p.startDate ?? '—'} – {p.endDate ?? '—'})</option>
            ))}
          </select>
        </label>

        <label htmlFor={`${uid}-date`} className="block font-semibold text-gray-700">
          Fecha objetivo (YYYY-MM-DD)
          <input id={`${uid}-date`} type="text" value={item.dueDate}
            onChange={e => onUpdate({ dueDate: e.target.value })}
            placeholder="2027-01-31"
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 px-2.5 font-mono text-xs font-normal" />
        </label>

        <label htmlFor={`${uid}-type`} className="block font-semibold text-gray-700">
          Tipo esperado
          <select id={`${uid}-type`} value={item.ecsType}
            onChange={e => onUpdate({ ecsType: e.target.value })}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            {ITEM_TYPE_OPTIONS.map(t => <option key={t} value={t}>{ecsTypeLabel(t)}</option>)}
          </select>
        </label>

        <label htmlFor={`${uid}-req`} className="block font-semibold text-gray-700">
          Obligatoriedad
          <select id={`${uid}-req`} value={item.isMandatory ? 'MANDATORY' : 'OPTIONAL'}
            onChange={e => {
              const mandatory = e.target.value === 'MANDATORY';
              onUpdate({
                isMandatory: mandatory,
                requirement: mandatory
                  ? (item.lockedGate ? 'MANDATORY_GATE' : 'MANDATORY_BASELINE')
                  : 'OPTIONAL',
              });
            }}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="MANDATORY">{item.lockedGate ? 'Obligatorio (Compuerta formal)' : 'Obligatorio (Línea base)'}</option>
            <option value="OPTIONAL">Opcional / Complementario</option>
          </select>
        </label>

        <label htmlFor={`${uid}-a`} className="block font-semibold text-gray-700">
          Responsable final (A)
          <select id={`${uid}-a`} value={item.accountableUserId}
            onChange={e => onUpdate({ accountableUserId: e.target.value })}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="">Sin asignar</option>
            {participants.map(p => <option key={p.userId} value={p.userId}>{p.name} ({p.code})</option>)}
          </select>
        </label>

        <label htmlFor={`${uid}-r`} className="block font-semibold text-gray-700">
          Ejecutor principal (R)
          <select id={`${uid}-r`} value={item.responsibleUserId}
            onChange={e => onUpdate({ responsibleUserId: e.target.value })}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="">Sin asignar</option>
            {participants.map(p => <option key={p.userId} value={p.userId}>{p.name} ({p.code})</option>)}
          </select>
        </label>
      </div>

      {/* Vinculación ECS */}
      <fieldset className="space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
        <legend className="flex items-center gap-1.5 px-1 font-bold text-indigo-950">
          <GitBranch aria-hidden="true" className="size-3.5" /> Vinculación con Elemento de Configuración (ECS)
        </legend>

        <label htmlFor={`${uid}-ecsmode`} className="block font-semibold text-gray-700">
          Origen del ECS
          <select id={`${uid}-ecsmode`} value={item.ecsMode}
            onChange={e => onChangeEcsMode(e.target.value as EcsLinkMode)}
            className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="NONE">{ECS_MODE_LABELS.NONE}</option>
            {suggestedEcs.length > 0 && <option value="SUGGESTED">{ECS_MODE_LABELS.SUGGESTED}</option>}
            {officialEcs.length > 0 && <option value="OFFICIAL">{ECS_MODE_LABELS.OFFICIAL}</option>}
            <option value="NEW_CANDIDATE">{ECS_MODE_LABELS.NEW_CANDIDATE}</option>
          </select>
        </label>

        {item.ecsMode === 'SUGGESTED' && suggestedEcs.length > 0 && (
          <label htmlFor={`${uid}-sug`} className="block font-semibold text-gray-700">
            ECS candidato del snapshot
            <select id={`${uid}-sug`} value={item.ecsCode}
              onChange={e => {
                const chosen = suggestedEcs.find(s => s.ecsCode === e.target.value);
                if (!chosen) return;
                onUpdate({
                  ecsCode: chosen.ecsCode,
                  ecsName: chosen.name,
                  ecsItemType: chosen.type,
                  ecsPath: chosen.defaultPath || item.ecsPath,
                });
              }}
              className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
              {suggestedEcs.map(s => (
                <option key={s.id} value={s.ecsCode}>{s.ecsCode} · {s.name} ({s.defaultPath})</option>
              ))}
            </select>
          </label>
        )}

        {item.ecsMode === 'OFFICIAL' && officialEcs.length > 0 && (
          <label htmlFor={`${uid}-off`} className="block font-semibold text-gray-700">
            ECS oficial en BD del proyecto
            <select id={`${uid}-off`} value={item.officialEcsId ?? ''}
              onChange={e => {
                const off = officialEcs.find(o => o.id === e.target.value);
                if (!off) return;
                onUpdate({
                  officialEcsId: off.id,
                  ecsCode: off.code,
                  ecsName: off.name,
                  ecsItemType: off.itemType,
                  ecsPath: off.filePath,
                });
              }}
              className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
              {officialEcs.map(o => (
                <option key={o.id} value={o.id}>{o.code} · {o.name} ({o.filePath})</option>
              ))}
            </select>
          </label>
        )}

        {item.ecsMode !== 'NONE' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label htmlFor={`${uid}-ecscode`} className="block font-semibold text-gray-700">
              Código ECS
              <input id={`${uid}-ecscode`} type="text" value={item.ecsCode}
                onChange={e => onUpdate({ ecsCode: e.target.value })}
                className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2.5 font-mono text-xs font-normal" />
            </label>
            <label htmlFor={`${uid}-ecsname`} className="block font-semibold text-gray-700">
              Nombre ECS
              <input id={`${uid}-ecsname`} type="text" value={item.ecsName}
                onChange={e => onUpdate({ ecsName: e.target.value })}
                className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2.5 text-xs font-normal" />
            </label>
            <label htmlFor={`${uid}-ecstype`} className="block font-semibold text-gray-700">
              Tipo ECS
              <select id={`${uid}-ecstype`} value={item.ecsItemType}
                onChange={e => onUpdate({ ecsItemType: e.target.value })}
                className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
                {ITEM_TYPE_OPTIONS.map(t => <option key={t} value={t}>{ecsTypeLabel(t)}</option>)}
              </select>
            </label>
            <label htmlFor={`${uid}-ecspath`} className="block font-semibold text-gray-700">
              Ruta ECS en repositorio
              <input id={`${uid}-ecspath`} type="text" value={item.ecsPath}
                onChange={e => onUpdate({ ecsPath: e.target.value })}
                placeholder="docs/arquitectura/SAD.md"
                className="mt-1 block min-h-8 w-full rounded-md border border-gray-300 bg-white px-2.5 font-mono text-xs font-normal" />
            </label>
          </div>
        )}
      </fieldset>

      {/* Hitos y Actividades */}
      {(milestones.length > 0 || activities.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {milestones.length > 0 && (
            <div className="rounded-md border border-gray-200 p-2.5">
              <p className="mb-1.5 font-semibold text-gray-800">Hitos y compuertas vinculados</p>
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {milestones.map(ms => {
                  const checked = item.milestoneCodes.includes(ms.code);
                  return (
                    <label key={ms.code} className="flex items-center gap-1.5 text-[11px] text-gray-700">
                      <input type="checkbox" checked={checked}
                        onChange={() => onUpdate({
                          milestoneCodes: checked
                            ? item.milestoneCodes.filter(c => c !== ms.code)
                            : [...item.milestoneCodes, ms.code],
                        })} />
                      <span>{ms.code}{ms.isFormalGate ? ' (Compuerta)' : ''}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          {activities.length > 0 && (
            <div className="rounded-md border border-gray-200 p-2.5">
              <p className="mb-1.5 font-semibold text-gray-800">Actividades planificadas</p>
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {activities.map(act => {
                  const checked = item.activityCodes.includes(act.code);
                  return (
                    <label key={act.code} className="flex items-center gap-1.5 text-[11px] text-gray-700">
                      <input type="checkbox" checked={checked}
                        onChange={() => onUpdate({
                          activityCodes: checked
                            ? item.activityCodes.filter(c => c !== act.code)
                            : [...item.activityCodes, act.code],
                        })} />
                      <span>{act.code} · {act.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function DeliverablesConfirmModal({
  open, busy, data, validation, onCancel, onConfirm,
}: {
  open: boolean;
  busy: boolean;
  data: DeliverablesDirectoryData;
  validation: ReturnType<typeof validateDeliverablesDraft>;
  onCancel: () => void;
  onConfirm: () => Promise<boolean>;
}) {
  return (
    <AdminModal open={open} onClose={() => { if (!busy) onCancel(); }}
      title="Confirmar configuración de entregables y ECS">
      <div className="space-y-4 text-sm text-gray-700">
        <p>
          Se registrará una versión inmutable de entregables y candidatos ECS para{' '}
          <strong className="text-gray-950">{data.project.code}</strong>{' '}
          vinculada a las versiones vigentes de metodología, planificación y equipo.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-gray-600">
          <li>Total de entregables configurados: <strong>{data.deliverablesConfig?.draft?.config.summary.total ?? 0}</strong> ({validation.linkedEcsCount} con ECS).</li>
          <li>Se preservan todos los ECS oficiales existentes sin modificar <code className="font-mono">config_item</code>.</li>
          <li>No aprueba entregables automáticamente, no crea versiones ni líneas base y conserva el proyecto en <strong>BORRADOR</strong>.</li>
        </ul>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" disabled={busy} onClick={onCancel}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50">
            Cancelar
          </button>
          <button type="button" disabled={busy}
            onClick={async () => {
              const ok = await onConfirm();
              if (ok) onCancel();
            }}
            className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
            {busy ? 'Confirmando…' : 'Confirmar versión'}
          </button>
        </div>
      </div>
    </AdminModal>
  );
}
