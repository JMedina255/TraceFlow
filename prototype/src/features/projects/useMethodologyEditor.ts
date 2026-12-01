import { useMemo, useState } from 'react';
import type { buildSchedule } from './methodologyScheduleModel';
import { fixedScheduleRows, originalActivities, placeActivities, removeActivity } from './methodologyWorkingPlan';
import type { PlacedActivity, ProposedActivity } from './methodologyWorkingPlan';

interface Revision {
  items: ProposedActivity[];
  placed: Map<string, PlacedActivity>;
}

interface Editing {
  original: Revision;
  current: Revision;
  history: Revision[];
}

interface ActivityForm {
  initial: ProposedActivity;
  values: ProposedActivity;
  existing: boolean;
  error?: string;
}

export function useMethodologyEditor(schedule: ReturnType<typeof buildSchedule>, onDirtyChange?: (dirty: boolean) => void) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [form, setForm] = useState<ActivityForm | null>(null);
  const [error, setError] = useState('');
  const fixed = useMemo(() => fixedScheduleRows(schedule), [schedule]);
  const dirty = editing !== null && JSON.stringify(editing.current.items) !== JSON.stringify(editing.original.items);

  function begin() {
    const items = originalActivities(schedule);
    const result = placeActivities(schedule, items);
    setError(result.ok ? '' : result.error);
    if (result.ok) {
      const initial = { items, placed: result.placed };
      setEditing({ original: initial, current: initial, history: [] });
    }
  }

  function open(code?: string, parentCode?: string) {
    if (!editing) return;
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
    if (!editing) return;
    if (JSON.stringify(editing.current.items) === JSON.stringify(items)) {
      onDirtyChange?.(dirty);
      return;
    }
    const result = placeActivities(schedule, items);
    if (!result.ok) return result.error;
    setEditing({ ...editing, current: { items, placed: result.placed }, history: [...editing.history, editing.current] });
    setError('');
    onDirtyChange?.(JSON.stringify(items) !== JSON.stringify(editing.original.items));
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
    onDirtyChange?.(JSON.stringify(current.items) !== JSON.stringify(editing.original.items));
  }

  function restore() {
    if (!editing || !dirty || !window.confirm('¿Restaurar la propuesta original del snapshot en la copia?')) return;
    setEditing({ ...editing, current: editing.original, history: [...editing.history, editing.current] });
    setError('');
    onDirtyChange?.(false);
  }

  function discard() {
    if (dirty && !window.confirm('¿Salir del editor y descartar los cambios de la copia temporal?')) return;
    setEditing(null);
    setError('');
    onDirtyChange?.(false);
  }

  return {
    editing, dirty, form, error, fixed,
    begin, open, changeForm, changeFormPhase, closeForm, applyForm, move, remove, undo, restore, discard,
  };
}
