import { useId } from 'react';
import { X } from 'lucide-react';
import { AdminModal } from '../../components/common/AdminModal';
import { calendarDay, scheduleInputDate } from './methodologyScheduleModel';
import type { ProposedActivity } from './methodologyWorkingPlan';

const field = 'mt-1 block w-full rounded-lg border border-gray-300 bg-white p-2 text-sm text-gray-900';
const label = 'block text-xs font-semibold text-gray-700';
const secondary = 'rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50';
const primary = 'rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700';

interface Option {
  code: string;
  name: string;
}

interface ActivityEditorProps {
  values: ProposedActivity;
  existing: boolean;
  phases: Option[];
  options: Option[];
  parent?: string;
  error?: string;
  onChange: (next: ProposedActivity) => void;
  onPhaseChange: (phase: string) => void;
  onApply: () => void;
  onClose: () => void;
}

export function ActivityEditor({ values, existing, phases, options, parent, error, onChange, onPhaseChange, onApply, onClose }: ActivityEditorProps) {
  const datesHelp = useId();
  const start = scheduleInputDate(values.requestedStart);
  const end = scheduleInputDate(values.requestedStart + values.duration - 1);
  const names = new Map(options.map(option => [option.code, option.name]));
  const candidates = options.filter(option => option.code !== values.code && option.code !== values.parentCode
    && !values.dependencies.includes(option.code));

  return (
    <AdminModal open onClose={onClose} title={existing ? 'Editar actividad propuesta' : parent ? 'Nueva subtarea' : 'Nueva actividad'}
      subtitle={parent ? 'Actividad superior · ' + parent : undefined} maxWidthClass="max-w-lg" error={error}>
      <form className="space-y-4" noValidate onSubmit={event => { event.preventDefault(); onApply(); }}>
        <label className={label}>
          Nombre
          <input data-autofocus="true" className={field} value={values.name} maxLength={250} required
            onChange={event => onChange({ ...values, name: event.target.value })} />
        </label>
        {existing || parent ? (
          <p className="text-sm text-gray-700"><strong>Fase</strong> · {phases.find(phase => phase.code === values.phaseCode)?.name}</p>
        ) : (
          <label className={label}>
            Fase
            <select className={field} value={values.phaseCode} onChange={event => onPhaseChange(event.target.value)}>
              {phases.map(phase => <option key={phase.code} value={phase.code}>{phase.name}</option>)}
            </select>
          </label>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={label}>
            Inicio previsto
            <input type="date" className={field} value={start} required aria-describedby={datesHelp}
              onChange={event => onChange({ ...values, requestedStart: calendarDay(event.target.value) })} />
          </label>
          <label className={label}>
            Fin previsto
            <input type="date" className={field} value={end} required
              onChange={event => onChange({ ...values, duration: calendarDay(event.target.value) - values.requestedStart + 1 })} />
          </label>
          <label className={label}>
            Duración en días
            <input type="number" min={1} step={1} className={field} required
              value={Number.isFinite(values.duration) ? values.duration : ''}
              onChange={event => onChange({ ...values, duration: event.target.valueAsNumber })} />
          </label>
        </div>
        <p id={datesHelp} className="text-xs text-gray-600">El inicio mostrado se ajusta a las dependencias. La duración incluye el primer y el último día.</p>
        <label className={label}>
          Añadir dependencia
          <select className={field} value="" onChange={event => {
            if (event.target.value) onChange({ ...values, dependencies: [...values.dependencies, event.target.value] });
          }}>
            <option value="">Selecciona una actividad o referencia</option>
            {candidates.map(option => <option key={option.code} value={option.code}>{option.name}</option>)}
          </select>
        </label>
        {values.dependencies.length > 0 && (
          <ul aria-label="Dependencias seleccionadas" className="space-y-1">
            {values.dependencies.map(code => (
              <li key={code} className="flex items-center justify-between gap-2 rounded-md bg-indigo-50 px-2 py-1 text-xs text-indigo-900">
                <span>{names.get(code) ?? code}</span>
                <button type="button" className="rounded p-1 hover:bg-indigo-100" aria-label={`Quitar dependencia ${names.get(code) ?? code}`}
                  onClick={() => onChange({ ...values, dependencies: values.dependencies.filter(item => item !== code) })}>
                  <X aria-hidden="true" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 pt-3">
          <button type="button" className={secondary} onClick={onClose}>Cancelar</button>
          <button type="submit" className={primary}>Aplicar a la copia</button>
        </div>
      </form>
    </AdminModal>
  );
}
