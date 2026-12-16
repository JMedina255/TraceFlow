import { Check } from 'lucide-react';

const steps = [
  'Datos generales',
  'Equipo y roles',
  'Metodología y WBS',
  'Entregables y RACI',
  'Integración GitHub',
  'Activación DA-04',
];

interface ProjectWizardStepsProps {
  current: number;
  completed?: number[];
}

export function ProjectWizardSteps({ current, completed = [] }: ProjectWizardStepsProps) {
  return (
    <ol aria-label="Progreso del asistente"
      className="grid grid-cols-2 gap-2.5 rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:grid-cols-3 lg:grid-cols-6">
      {steps.map((label, index) => {
        const step = index + 1;
        const active = current === step;
        const done = completed.includes(step);
        const style = active
          ? step === 6
            ? 'bg-emerald-50 text-emerald-950 ring-1 ring-emerald-300'
            : step === 5
              ? 'bg-sky-50 text-sky-950 ring-1 ring-sky-300'
              : 'bg-indigo-50 text-indigo-900 ring-1 ring-indigo-200'
          : done ? 'bg-emerald-50/70 text-emerald-800' : 'bg-gray-50 text-gray-600';
        const badge = active
          ? step === 6
            ? 'bg-emerald-700 text-white'
            : step === 5
              ? 'bg-sky-700 text-white'
              : 'bg-indigo-600 text-white'
          : done ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-700';
        return (
          <li key={label} aria-current={active ? 'step' : undefined}
            className={`flex items-center gap-2 rounded-lg p-2.5 ${style}`}>
            <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${badge}`}>
              {done && !active ? <Check className="size-3.5" /> : step}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold leading-tight">{label}</span>
              <span className="block text-[11px]">{done ? 'Completado' : active ? 'Paso actual' : 'Pendiente'}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
