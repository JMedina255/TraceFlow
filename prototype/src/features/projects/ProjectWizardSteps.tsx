import { Check } from 'lucide-react';

const steps = ['Datos generales', 'Equipo y roles', 'Metodología y WBS', 'Aprobación final'];

interface ProjectWizardStepsProps {
  current: number;
  completed?: number[];
}

export function ProjectWizardSteps({ current, completed = [] }: ProjectWizardStepsProps) {
  return (
    <ol aria-label="Progreso del asistente"
      className="grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:grid-cols-4">
      {steps.map((label, index) => {
        const step = index + 1;
        const active = current === step;
        const done = completed.includes(step);
        const style = active ? 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
          : done ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-50 text-gray-600';
        const badge = active ? 'bg-indigo-600 text-white'
          : done ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-700';
        return (
          <li key={label} aria-current={active ? 'step' : undefined}
            className={`flex items-center gap-2.5 rounded-lg p-2.5 ${style}`}>
            <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${badge}`}>
              {done && !active ? <Check className="size-3.5" /> : step}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold">{label}</span>
              <span className="block text-[11px]">{done ? 'Completado' : active ? 'Paso actual' : 'Pendiente'}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
