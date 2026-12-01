import { useEffect, useMemo, useRef, useState } from 'react';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type { ProjectSetupProgress } from '../../services/api/apiClient';
import type { PlanningRevision, PlanningState } from '../../types/methodology';
import type { buildSchedule } from './methodologyScheduleModel';
import { activityIntent, fixedScheduleRows, originalActivities, placeActivities, removeActivity } from './methodologyWorkingPlan';
import type { PlacedActivity, ProposedActivity } from './methodologyWorkingPlan';

interface Revision {
  items: ProposedActivity[];
  placed: Map<string, PlacedActivity>;
}

interface Editing {
  original: Revision;
  baseline: Revision;
  current: Revision;
  history: Revision[];
}

interface ActivityForm {
  initial: ProposedActivity;
  values: ProposedActivity;
  existing: boolean;
  error?: string;
}

export interface PlanningPersistence {
  projectId: string;
  state: PlanningState;
  onUpdate: (planning: PlanningState, setup?: ProjectSetupProgress | null) => void;
}

function persistedRevision(record: PlanningRevision): Revision {
  return { items: record.activities.map(activityIntent), placed: new Map(record.activities.map(item => [item.code, item])) };
}

function differs(left: Revision, right: Revision) {
  return JSON.stringify(left.items) !== JSON.stringify(right.items);
}

export function useMethodologyEditor(schedule: ReturnType<typeof buildSchedule>, onDirtyChange?: (dirty: boolean) => void,
  persistence?: PlanningPersistence) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [form, setForm] = useState<ActivityForm | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<'saved' | 'confirmed' | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);
  const fixed = useMemo(() => fixedScheduleRows(schedule), [schedule]);
  const dirty = editing !== null && differs(editing.current, editing.baseline);
  const differsFromOriginal = editing !== null && differs(editing.current, editing.original);
  const currentRevision = persistence?.state.draft ?? persistence?.state.confirmed;

  function begin() {
    const items = originalActivities(schedule).map(activityIntent);
    const result = placeActivities(schedule, items);
    setError(result.ok ? '' : result.error);
    if (result.ok) {
      const original = { items, placed: result.placed };
      const baseline = currentRevision ? persistedRevision(currentRevision) : original;
      setEditing({ original, baseline, current: baseline, history: [] });
    }
  }

  function open(code?: string, parentCode?: string) {
    if (!editing || inFlight.current) return;
    const parent = parentCode ? editing.current.placed.get(parentCode) : undefined;
    const phase = parent ? schedule.phases.find(phase => phase.row.code === parent.phaseCode)! : schedule.phases[0];
    const item = code ? editing.current.items.find(activity => activity.code === code) : {
      code: 'ACT-' + crypto.randomUUID(), name: '', phaseCode: phase.row.code, parentCode,
      requestedStart: parent?.start ?? phase.row.start, duration: 1, dependencies: [],
    };
    if (item) setForm({ initial: item, values: item, existing: Boolean(code) });
    setError('');
  }

  function changeForm(values: ProposedActivity) {
    if (!form) return;
    setForm({ ...form, values, error: undefined });
    onDirtyChange?.(dirty || JSON.stringify(form.initial) !== JSON.stringify(values));
  }

  function changeFormPhase(code: string) {
    const phase = schedule.phases.find(entry => entry.row.code === code);
    if (form && phase) changeForm({ ...form.values, phaseCode: code, requestedStart: phase.row.start });
  }

  function closeForm() {
    if (form && JSON.stringify(form.initial) !== JSON.stringify(form.values)
      && !window.confirm('¿Cerrar el formulario y perder los cambios de esta actividad?')) return;
    setForm(null);
    onDirtyChange?.(dirty);
  }

  function record(items: ProposedActivity[]) {
    if (!editing || inFlight.current) return;
    items = items.map(activityIntent);
    if (JSON.stringify(editing.current.items) === JSON.stringify(items)) {
      onDirtyChange?.(dirty);
      return;
    }
    const result = placeActivities(schedule, items);
    if (!result.ok) return result.error;
    const current = { items, placed: result.placed };
    setEditing({ ...editing, current, history: [...editing.history, editing.current] });
    setError('');
    onDirtyChange?.(differs(current, editing.baseline));
  }

  function applyForm() {
    if (!form || !editing) return;
    const item = { ...form.values, name: form.values.name.trim() };
    const items = form.existing ? editing.current.items.map(activity => activity.code === item.code ? item : activity)
      : [...editing.current.items, item];
    const issue = record(items);
    if (issue) {
      setForm({ ...form, error: issue });
      return;
    }
    setForm(null);
    return item;
  }

  function move(code: string, delta: number, resize: boolean) {
    if (!editing || !delta) return;
    const current = editing.current.placed.get(code);
    if (!current) return;
    const items = editing.current.items.map(item => item.code !== code ? item : resize
      ? { ...item, duration: item.duration + delta } : { ...item, requestedStart: current.start + delta });
    setError(record(items) ?? '');
  }

  function remove(code: string) {
    if (!editing || !window.confirm('¿Eliminar esta actividad, sus subtareas y las referencias a ellas?')) return;
    setError(record(removeActivity(editing.current.items, code)) ?? '');
  }

  function undo() {
    if (!editing?.history.length) return;
    const current = editing.history.at(-1)!;
    setEditing({ ...editing, current, history: editing.history.slice(0, -1) });
    setError('');
    onDirtyChange?.(differs(current, editing.baseline));
  }

  function restore() {
    if (!editing || !differsFromOriginal || !window.confirm('¿Restaurar la propuesta original del snapshot en la copia?')) return;
    setEditing({ ...editing, current: editing.original, history: [...editing.history, editing.current] });
    setError('');
    onDirtyChange?.(differs(editing.original, editing.baseline));
  }

  function discard() {
    if (dirty && !window.confirm('¿Salir del editor y descartar los cambios de la copia temporal?')) return;
    setEditing(null);
    setError('');
    onDirtyChange?.(false);
  }

  async function save() {
    if (!editing || !persistence || inFlight.current) return;
    const { projectId, state, onUpdate } = persistence;
    await send('saved', async signal => {
      const { data } = await projectsApi.savePlanningDraft(projectId, {
        snapshotId: state.snapshotId, baseVersion: state.confirmed?.version ?? 0,
        expectedRevision: state.draft?.id ?? null, activities: editing.current.items,
      }, signal);
      if (signal.aborted) return;
      if (data.planning.snapshotId !== state.snapshotId || !data.planning.draft) throw new Error();
      const saved = persistedRevision(data.planning.draft);
      setEditing({ ...editing, baseline: saved, current: saved });
      onUpdate(data.planning);
      onDirtyChange?.(false);
    });
  }

  async function confirm() {
    if (!persistence?.state.draft || dirty || inFlight.current) return false;
    const { projectId, state, onUpdate } = persistence;
    const draftId = persistence.state.draft.id;
    return send('confirmed', async signal => {
      const { data } = await projectsApi.confirmPlanning(projectId, state.snapshotId, draftId, signal);
      if (signal.aborted) return;
      if (data.planning.snapshotId !== state.snapshotId || data.planning.confirmed?.id !== draftId) throw new Error();
      setEditing(null);
      onUpdate(data.planning, data.setup);
      onDirtyChange?.(false);
    });
  }

  async function send(action: 'saved' | 'confirmed', fn: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    inFlight.current = controller;
    setError('');
    setPending(action);
    try {
      await fn(controller.signal);
      return !controller.signal.aborted;
    } catch (issue: unknown) {
      if (controller.signal.aborted) return false;
      setError(issue instanceof TraceFlowApiError && [400, 401, 403, 409].includes(issue.statusCode) ? issue.message
        : 'No se pudo completar la operación. Los cambios de esta sesión siguen disponibles.');
      return false;
    } finally {
      inFlight.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  }

  return {
    editing, dirty, differsFromOriginal, form, error, fixed, pending,
    begin, open, changeForm, changeFormPhase, closeForm, applyForm, move, remove, undo, restore, discard,
    save, confirm, clearError: () => setError(''),
  };
}
