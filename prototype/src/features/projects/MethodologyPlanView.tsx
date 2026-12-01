import { useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { CalendarDays, CheckCircle2, ChevronRight, Layers3 } from 'lucide-react';
import type { GeneratedProjectPlan } from '../../types/methodology';
import { MethodologySchedule } from './MethodologySchedule';
import type { PlanningPersistence } from './useMethodologyEditor';
import { confirmPendingEditExit, PendingEditContext } from '../../components/layout/PendingEditContext';

type PlanContent = Omit<GeneratedProjectPlan, 'metadata'>;
const sections = [
  ['schedule', 'Fases y WBS'],
  ['timeline', 'Cronograma'],
  ['responsibilities', 'Entregables y RACI'],
  ['governance', 'ECS y gobernanza'],
] as const;

const dateFormat = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function date(value: string) {
  return dateFormat.format(new Date(value + 'T00:00:00Z'));
}

interface PlanViewProps {
  plan: PlanContent;
  templateName: string;
  projectCode: string;
  version?: number;
  showTimelineFirst?: boolean;
  canEditSchedule?: boolean;
  onScheduleDirtyChange?: (dirty: boolean) => void;
  planningPersistence?: PlanningPersistence;
  actions?: ReactNode;
}

export function MethodologyPlanView({ plan, templateName, projectCode, version, showTimelineFirst, actions,
  canEditSchedule, onScheduleDirtyChange, planningPersistence }: PlanViewProps) {
  const [section, setSection] = useState<(typeof sections)[number][0]>(version && showTimelineFirst ? 'timeline' : 'schedule');
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const pendingEdit = useContext(PendingEditContext);
  const blocker = useBlocker(() => pendingEdit?.hasPending() ?? scheduleDirty);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (confirmPendingEditExit()) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!scheduleDirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [scheduleDirty]);
  useEffect(() => () => pendingEdit?.setPending(false), [pendingEdit]);

  function changeScheduleDirty(dirty: boolean) {
    setScheduleDirty(dirty);
    pendingEdit?.setPending(dirty);
    onScheduleDirtyChange?.(dirty);
  }

  function leaveSchedule() {
    if (!scheduleDirty) return true;
    if (!confirmPendingEditExit()) return false;
    changeScheduleDirty(false);
    return true;
  }

  const { parameters, summary } = plan;
  const counts = [
    [summary.totalDays, 'Días calendario'], [summary.totalPhases, 'Fases'],
    [summary.totalMilestones, 'Hitos'], [summary.totalDeliverables, 'Entregables'], [summary.totalEcs, 'ECS candidatos'],
  ] as const;

  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-sm" aria-label={version ? 'Metodología confirmada' : 'Vista previa metodológica'}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 bg-indigo-50/60 px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-indigo-100 bg-white text-indigo-700">
            {version ? <CheckCircle2 aria-hidden="true" className="size-5" /> : <Layers3 aria-hidden="true" className="size-5" />}
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900">{version ? 'Metodología confirmada' : 'Vista previa metodológica'}</h2>
            <p className="mt-1 text-sm text-indigo-900">
              <span className="font-mono text-xs font-semibold">{projectCode}</span> · {templateName}
            </p>
          </div>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${version
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
          {version ? `Versión ${version} guardada` : 'Sin aplicar'}
        </span>
      </div>
      <div className="space-y-4 p-5">
        <p className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
          <CalendarDays aria-hidden="true" className="size-4 text-indigo-700" />
          {date(parameters.startDate)} – {date(parameters.endDate)} · {parameters.teamSize} integrantes estimados
        </p>
        {section !== 'timeline' && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {counts.map(([count, label]) => (
            <div key={label} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
              <dt className="text-xs text-gray-600">{label}</dt>
              <dd className="text-lg font-semibold text-gray-900">{count}</dd>
            </div>
          ))}
        </dl>}
        <nav aria-label="Contenido del plan" className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
          {sections.filter(([key]) => key !== 'timeline' || version).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={section === key} onClick={() => {
              if (key !== section && leaveSchedule()) setSection(key);
            }}
              className={`rounded-lg px-3 py-2 text-sm font-semibold ${section === key
                ? 'bg-indigo-100 text-indigo-950' : 'text-gray-700 hover:bg-gray-100'}`}>{label}</button>
          ))}
        </nav>
        {section === 'schedule' && <Schedule plan={plan} />}
        {section === 'timeline' && <MethodologySchedule plan={plan} canEdit={canEditSchedule}
          onDirtyChange={changeScheduleDirty} persistence={planningPersistence} />}
        {section === 'responsibilities' && <Responsibilities plan={plan} />}
        {section === 'governance' && <Governance plan={plan} />}
      </div>
      {actions && <div className="flex flex-wrap justify-end gap-3 border-t border-gray-100 px-5 py-4" onClickCapture={event => {
        if (!leaveSchedule()) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}>{actions}</div>}
    </section>
  );
}

function Schedule({ plan }: { plan: PlanContent }) {
  const phaseNodes = plan.wbs.filter(node => node.type === 'PHASE');
  const names = new Map([
    ...plan.phases.map(item => [item.phaseCode, item.phaseName] as const),
    ...plan.milestones.map(item => [item.milestoneCode, item.milestoneName] as const),
    ...plan.deliverables.map(item => [item.deliverableCode, item.deliverableName] as const),
    ...(plan.cycles ?? []).map(item => [item.cycleCode, item.name] as const),
  ]);
  const references = (codes: string[]) => codes.map(code => names.get(code) ?? code).join(' · ');
  return (
    <ol className="space-y-2" aria-label="Fases del proyecto">
      {plan.phases.map((phase, index) => (
        <li key={phase.id}>
          <details open={index === 0} className="group rounded-lg border border-gray-200">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-gray-50 px-3 py-2.5 text-sm">
              <ChevronRight aria-hidden="true" className="size-4 text-indigo-600 group-open:rotate-90" />
              <span className="font-mono text-xs text-indigo-700">{phaseNodes[index]?.code ?? phase.phaseCode}</span>
              <span className="font-semibold text-gray-900">{phase.phaseName}</span>
              <span className="text-xs text-gray-600 sm:ml-auto">{date(phase.startDate)} – {date(phase.endDate)} · {phase.durationDays} días</span>
            </summary>
            <div className="space-y-3 px-4 py-3 text-sm text-gray-700">
              <p><strong>Trabajo previsto</strong> · {phase.description}</p>
              {phase.isConcurrent && <p className="font-medium text-indigo-800">Fase concurrente</p>}
              {phase.dependencies.length > 0 && <p><strong>Depende de</strong> {references(phase.dependencies)}</p>}
              <ul className="space-y-2 border-l border-indigo-100 pl-3">
                {plan.cycles?.filter(cycle => cycle.associatedPhaseCode === phase.phaseCode).map(cycle => (
                  <li key={cycle.id}>
                    <p className="font-medium text-gray-900">{cycle.name}</p>
                    <p className="text-xs text-gray-600">{date(cycle.startDate)} – {date(cycle.endDate)} · {cycle.durationDays} días</p>
                    {cycle.goal && <p>{cycle.goal}</p>}
                    {cycle.dependencies.length > 0 && <p className="text-xs"><strong>Depende de</strong> {references(cycle.dependencies)}</p>}
                  </li>
                ))}
                {phase.milestones.map(milestone => (
                  <li key={milestone.id}>
                    <p className="font-medium text-gray-900">{milestone.isFormalGate ? 'Compuerta formal' : 'Hito'} · {milestone.milestoneName}</p>
                    <p className="text-xs text-gray-600">{date(milestone.targetDate)} · {milestone.description}</p>
                    {milestone.dependencies.length > 0 && <p className="text-xs"><strong>Depende de</strong> {references(milestone.dependencies)}</p>}
                    {milestone.requiredDeliverables.length > 0 && <p className="text-xs"><strong>Requiere</strong> {references(milestone.requiredDeliverables)}</p>}
                  </li>
                ))}
                {phase.deliverables.map(item => (
                  <li key={item.id}><strong>Entregable</strong> · {item.deliverableName} · {date(item.estimatedDueDate)}</li>
                ))}
              </ul>
            </div>
          </details>
        </li>
      ))}
    </ol>
  );
}

const raciColumns = ['responsible', 'accountable', 'consulted', 'informed'] as const;
const raciLabels = ['R · Ejecuta', 'A · Responsable final', 'C · Consultado', 'I · Informado'];

function Responsibilities({ plan }: { plan: PlanContent }) {
  const names = new Map(plan.roles.map(role => [role.roleIdentifier, role.roleName]));
  const roleLabel = (key: string) => names.get(key) ?? key;

  return (
    <div className="space-y-2">
      <h3 className="font-semibold text-gray-900">Matriz RACI propuesta</h3>
      <p className="text-sm text-gray-600">Roles sugeridos para la planificación del proyecto.</p>
      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full min-w-[48rem] border-collapse text-left text-xs">
          <thead className="bg-indigo-50 text-indigo-950">
            <tr><th scope="col" className="w-1/3 p-3">Entregable</th>{raciLabels.map(label => <th key={label} scope="col" className="p-3">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {plan.deliverables.map(item => (
              <tr key={item.id}>
                <th scope="row" className="space-y-1 p-3 align-top font-normal">
                  <p className="text-sm font-semibold text-gray-900">{item.deliverableName}</p>
                  <p className="text-gray-600">{date(item.estimatedDueDate)} · {item.candidateEcsType.replaceAll('_', ' ')}</p>
                  <p className="text-gray-600">Rol responsable · {roleLabel(item.responsibleRole)}</p>
                  <p className="break-all font-mono text-gray-600">{item.suggestedPath}</p>
                  {item.isBaselineItem && <p className="text-indigo-800">Candidato a línea base</p>}
                </th>
                {raciColumns.map(key => (
                  <td key={key} className="p-3 align-top text-gray-700">
                    {([item.raci[key]].flat()).filter(Boolean).map(roleLabel).join(' · ') || '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Governance({ plan }: { plan: PlanContent }) {
  const governance = plan.scmGovernance;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
      <section className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">
        <h3 className="font-semibold text-gray-900">Gobernanza SCM propuesta</h3>
        <p>{governance.requiresFormalCCB ? 'CCB formal' : 'CCB según política SCM'}</p>
        <p><strong>Estrategia de ramas</strong> {governance.branchingStrategy.replaceAll('_', ' ')}</p>
        <p className="break-words font-mono text-xs">{governance.suggestedBranches.join(' · ')}</p>
        {governance.wipLimitTotal !== undefined && <p><strong>Límite WIP total</strong> {governance.wipLimitTotal}</p>}
        <ul className="space-y-1">
          {governance.baselineRules.some(rule => rule.baselineAtMilestone) && <li>Línea base propuesta en hitos</li>}
          {governance.baselineRules.some(rule => rule.strictLocking) && <li>Bloqueo estricto</li>}
          {governance.baselineRules.some(rule => rule.requiresQaPassForRelease) && <li>QA para liberación</li>}
        </ul>
      </section>
      <section className="space-y-2" aria-label="ECS candidatos">
        <h3 className="font-semibold text-gray-900">ECS candidatos</h3>
        <ul className="space-y-2">
          {plan.suggestedEcs.map(item => (
            <li key={item.id} className="rounded-lg border border-gray-200 p-3 text-sm text-gray-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-gray-900">{item.name}</strong>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">Propuesto</span>
              </div>
              <p>{item.description}</p>
              <p className="mt-1 break-all font-mono text-xs text-gray-600">{item.defaultPath}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
