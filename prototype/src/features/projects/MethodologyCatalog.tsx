import { useEffect, useRef, useState } from 'react';
import { BookOpen, Braces, Columns2, Layers3, Search, ShieldCheck, Timer, Workflow } from 'lucide-react';
import { AdminModal } from '../../components/common/AdminModal';
import { methodologiesApi } from '../../services/api/apiClient';
import type { MethodologyTemplateContract, PlanningModelType } from '../../types/methodology';
import { categoryLabels, normalizeTemplate, planningLabels, shortTemplateName } from './methodologyDraft';

type Template = MethodologyTemplateContract;
type Dialog = { kind: 'detail'; entry: Template } | { kind: 'comparison'; entries: [Template, Template] };

const icons = {
  SEQUENTIAL_PHASES: Layers3,
  TIMEBOXED_SPRINTS: Timer,
  CONTINUOUS_FLOW: ShieldCheck,
  HYBRID_GATES: Workflow,
  SPEC_CYCLE: Braces,
};

const backgrounds: Record<PlanningModelType, string> = {
  SEQUENTIAL_PHASES: 'bg-blue-50 text-blue-700',
  TIMEBOXED_SPRINTS: 'bg-indigo-50 text-indigo-700',
  CONTINUOUS_FLOW: 'bg-emerald-50 text-emerald-800',
  HYBRID_GATES: 'bg-violet-50 text-violet-700',
  SPEC_CYCLE: 'bg-amber-50 text-amber-800',
};

const selectClass = 'min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';
const actionClass = 'rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50';

interface CatalogProps {
  templates: Template[];
  selectedId?: string;
  onSelect: (template: Template) => void;
  onRestricted: (error: unknown) => boolean;
}

function searchable(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
}

export function MethodologyCatalog({ templates, selectedId, onSelect, onRestricted }: CatalogProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [model, setModel] = useState('');
  const [comparedIds, setComparedIds] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [result, setResult] = useState<{ dialog: Dialog; entries?: Template[]; failed?: true } | null>(null);
  const [retry, setRetry] = useState(0);
  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!dialog) return;
    const controller = new AbortController();
    const entries = dialog.kind === 'detail' ? [dialog.entry] : dialog.entries;
    Promise.all(entries.map(async (entry) => {
      const { data } = await methodologiesApi.get(entry.id, entry.version, controller.signal);
      if (data.id !== entry.id || data.version !== entry.version) throw new Error('Versión distinta');
      return normalizeTemplate(data);
    })).then(loaded => {
      if (!controller.signal.aborted) setResult({ dialog, entries: loaded });
    }).catch(error => {
      if (!controller.signal.aborted && !onRestricted(error)) setResult({ dialog, failed: true });
    });
    return () => controller.abort();
  }, [dialog, onRestricted, retry]);

  const search = searchable(query.trim());
  const visible = templates.filter(template =>
    (!category || template.category === category)
    && (!model || template.planningModel === model)
    && searchable([template.name, template.code, ...template.recommendedFor].join(' ')).includes(search));
  const compared = comparedIds.flatMap(id => templates.find(template => template.id === id) ?? []);
  const loaded = result?.dialog === dialog ? result : null;
  const filtersActive = Boolean(query || category || model);
  function resetFilters() {
    setQuery('');
    setCategory('');
    setModel('');
  }

  function openDialog(value: Dialog, source?: HTMLElement) {
    if (source) trigger.current = source;
    setDialog(value);
  }

  function closeDialog() {
    setDialog(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function choose(template: Template) {
    setDialog(null);
    onSelect(template);
  }

  return (
    <section aria-labelledby="methodology-catalog-heading" className="space-y-5">
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="methodology-catalog-heading" className="text-lg font-bold text-gray-900">Catálogo metodológico</h2>
          <span role="status" className="text-sm text-gray-600">
            {visible.length} {visible.length === 1 ? 'plantilla' : 'plantillas'}
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-[1.6fr_1fr_1fr_auto] md:items-end">
          <label className="space-y-1.5 text-xs font-semibold text-gray-700">
            <span className="block">Buscar metodología</span>
            <span className="relative block">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-gray-400" />
              <input type="search" value={query} onChange={event => setQuery(event.target.value)}
                placeholder="Nombre, código o uso" className={`${selectClass} pl-9`} />
            </span>
          </label>
          <div className="space-y-1.5">
            <label htmlFor="catalog-category" className="block text-xs font-semibold text-gray-700">Categoría</label>
            <select id="catalog-category" value={category} onChange={event => setCategory(event.target.value)} className={selectClass}>
              <option value="">Todas</option>
              {Object.entries(categoryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="catalog-model" className="block text-xs font-semibold text-gray-700">Modelo</label>
            <select id="catalog-model" value={model} onChange={event => setModel(event.target.value)} className={selectClass}>
              <option value="">Todos</option>
              {Object.entries(planningLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          <button type="button" disabled={!filtersActive} onClick={resetFilters}
            className="min-h-10 rounded-md px-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:text-gray-400">
            Limpiar filtros
          </button>
        </div>
      </div>

      {visible.length ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map(template => {
            const Icon = icons[template.planningModel] ?? BookOpen;
            const selected = selectedId === template.id;
            const checked = comparedIds.includes(template.id);
            return (
              <li key={template.id} className={`flex min-w-0 flex-col rounded-xl border bg-white p-4 shadow-sm ${selected ? 'border-indigo-400' : 'border-gray-200'}`}>
                <div className="flex items-start justify-between gap-3">
                  <span className={`grid size-10 place-items-center rounded-lg ${backgrounds[template.planningModel] ?? 'bg-gray-100 text-gray-700'}`}>
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  <span className="rounded-full bg-gray-100 px-2 py-1 font-mono text-[11px] text-gray-700">v{template.version}</span>
                </div>
                <h3 className="mt-3 text-base font-bold text-gray-900">{shortTemplateName(template)}</h3>
                <p className="mt-1 text-xs font-semibold text-indigo-800">{categoryLabels[template.category]} · {planningLabels[template.planningModel]}</p>
                <p className="mb-4 mt-2 flex-1 text-sm leading-relaxed text-gray-600 line-clamp-3">{template.description}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
                  <button type="button" onClick={event => openDialog({ kind: 'detail', entry: template }, event.currentTarget)}
                    aria-label={`Ver detalle de ${shortTemplateName(template)}`}
                    className="rounded-md px-1 py-2 text-sm font-semibold text-indigo-700 hover:text-indigo-900">Ver detalle</button>
                  <button type="button" onClick={() => choose(template)} className={actionClass}
                    aria-label={`Seleccionar ${shortTemplateName(template)}`}>
                    {selected ? 'Seleccionada' : 'Seleccionar'}
                  </button>
                </div>
                <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-gray-700">
                  <input type="checkbox" checked={checked} disabled={!checked && comparedIds.length === 2}
                    aria-label={`Comparar ${shortTemplateName(template)}`} className="size-4 accent-indigo-600"
                    onChange={event => setComparedIds(event.target.checked
                      ? [...comparedIds, template.id] : comparedIds.filter(id => id !== template.id))}
                  />
                  Comparar
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <div role="status" className="rounded-xl border border-dashed border-gray-300 bg-white py-12 text-center">
          <BookOpen aria-hidden="true" className="mx-auto mb-3 size-7 text-gray-400" />
          <p className="font-semibold text-gray-900">{templates.length ? 'Sin resultados para estos filtros' : 'No hay metodologías activas'}</p>
          <p className="mt-1 text-sm text-gray-600">
            {templates.length ? 'Limpia los filtros o cambia la búsqueda.' : 'El catálogo está vacío en este momento.'}
          </p>
        </div>
      )}

      {templates.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-indigo-950">
            <Columns2 aria-hidden="true" className="size-4 text-indigo-700" />
            {compared.length ? compared.map(shortTemplateName).join(' · ') : 'Selecciona dos metodologías para compararlas.'}
          </div>
          <button type="button" className={actionClass} disabled={compared.length !== 2}
            onClick={event => openDialog({ kind: 'comparison', entries: [compared[0], compared[1]] }, event.currentTarget)}>
            Comparar ({compared.length}/2)
          </button>
        </div>
      )}

      <AdminModal open={dialog !== null} onClose={closeDialog}
        title={dialog?.kind === 'detail' ? shortTemplateName(dialog.entry) : 'Comparar metodologías'}
        subtitle={dialog?.kind === 'detail' ? `${categoryLabels[dialog.entry.category]} · v${dialog.entry.version}` : undefined}
        maxWidthClass="max-w-4xl">
        {!loaded && <p role="status" className="py-8 text-center text-sm text-gray-600">Cargando detalle…</p>}
        {loaded?.failed && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            No fue posible cargar la versión seleccionada.{' '}
            <button type="button" className="font-semibold underline" onClick={() => { setResult(null); setRetry(value => value + 1); }}>
              Reintentar
            </button>
          </div>
        )}
        {loaded?.entries && (dialog?.kind === 'detail'
          ? <TemplateDetails template={loaded.entries[0]} onChoose={choose} />
          : <Comparison entries={loaded.entries} onChoose={choose} onDetail={entry => openDialog({ kind: 'detail', entry })} />)}
      </AdminModal>
    </section>
  );
}

function TemplateDetails({ template, onChoose }: { template: Template; onChoose: (template: Template) => void }) {
  const roles = template.roles.filter(role => role.isMandatory);
  return (
    <div className="space-y-5 text-sm">
      <p className="text-gray-700">{template.description}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold text-gray-900">Recomendada para</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-gray-600">
            {template.recommendedFor.map(use => <li key={use}>{use}</li>)}
          </ul>
        </section>
        <section className="rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold text-gray-900">Gobernanza SCM</h3>
          <p className="mt-2 text-gray-600">{governanceSummary(template)}</p>
          <p className="mt-1 text-gray-600">{baselineSummary(template)}</p>
        </section>
      </div>
      <section>
        <h3 className="font-semibold text-gray-900">Fases e hitos de control</h3>
        <div className="mt-2 space-y-2">
          {template.phases.map(phase => (
            <details key={phase.phaseCode} className="rounded-lg border border-gray-200 p-3">
              <summary className="cursor-pointer font-medium text-indigo-900">{phase.phaseName}</summary>
              <p className="mt-2 text-gray-600">{phase.description}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-600">
                {phase.milestones.map(milestone => (
                  <li key={milestone.milestoneCode}>{milestone.milestoneName}{milestone.isFormalGate ? ' · Compuerta formal' : ''}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <section>
          <h3 className="font-semibold text-gray-900">Roles metodológicos obligatorios</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-gray-600">
            {roles.map(role => <li key={role.roleIdentifier}>{role.roleName}</li>)}
          </ul>
        </section>
        <section>
          <h3 className="font-semibold text-gray-900">ECS sugeridos</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-gray-600">
            {template.suggestedEcs.map(ecs => <li key={ecs.ecsCode}>{ecs.name}</li>)}
          </ul>
        </section>
      </div>
      <div className="flex justify-end">
        <button type="button" disabled={template.isActive === false} className={actionClass} onClick={() => onChoose(template)}>
          Seleccionar {shortTemplateName(template)}
        </button>
      </div>
    </div>
  );
}

const branchingLabels = {
  GIT_FLOW: 'Git Flow', GITHUB_FLOW: 'GitHub Flow', TRUNK_BASED: 'Trunk-based', SPEC_BRANCH: 'Ramas de especificación',
};

function governanceSummary(template: Template) {
  const { requiresFormalCCB, defaultBranchingStrategy } = template.defaultParameters;
  return `${requiresFormalCCB ? 'CCB formal' : 'CCB según política SCM'} · ${branchingLabels[defaultBranchingStrategy]}`;
}

function baselineSummary(template: Template) {
  const rules = template.baselineRules;
  return [
    rules.some(rule => rule.baselineAtMilestone) && 'Línea base en hitos',
    rules.some(rule => rule.strictLocking) && 'Bloqueo estricto',
    rules.some(rule => rule.requiresQaPassForRelease) && 'QA para liberación',
  ].filter(Boolean).join(' · ');
}

const comparisonRows: { label: string; value: (template: Template) => string }[] = [
  { label: 'Categoría', value: item => categoryLabels[item.category] },
  { label: 'Modelo', value: item => planningLabels[item.planningModel] },
  { label: 'Cadencia', value: item => item.planningModel === 'TIMEBOXED_SPRINTS'
    ? `Sprints de ${item.defaultParameters.sprintDurationWeeks} semanas`
    : item.planningModel === 'HYBRID_GATES' ? 'Revisiones periódicas de flujo' : planningLabels[item.planningModel] },
  { label: 'Equipo recomendado', value: item => `${item.defaultParameters.minTeamSize}–${item.defaultParameters.maxTeamSize} integrantes` },
  { label: 'Fases', value: item => item.phases.map(phase => phase.phaseName).join(' · ') },
  { label: 'Hitos formales', value: item => String(item.phases.flatMap(phase => phase.milestones).filter(milestone => milestone.isFormalGate).length) },
  { label: 'Gobernanza SCM', value: governanceSummary },
  { label: 'Líneas base', value: baselineSummary },
];

function Comparison({ entries, onChoose, onDetail }: {
  entries: Template[]; onChoose: (template: Template) => void; onDetail: (template: Template) => void;
}) {
  const buttons = (template: Template) => (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={actionClass} disabled={template.isActive === false}
        onClick={() => onChoose(template)}>Elegir {shortTemplateName(template)}</button>
      <button type="button" className="px-2 py-2 font-semibold text-indigo-700 hover:underline"
        aria-label={`Ver detalle de ${shortTemplateName(template)}`} onClick={() => onDetail(template)}>Ver detalle</button>
    </div>
  );
  return (
    <>
      <table aria-label="Comparación de metodologías" className="hidden w-full table-fixed border-collapse text-left text-sm sm:table">
        <thead className="bg-indigo-50 text-indigo-950">
          <tr>
            <th scope="col" className="w-1/4 p-3">Criterio</th>
            {entries.map(template => <th scope="col" key={template.id} className="p-3">{shortTemplateName(template)} · v{template.version}</th>)}
          </tr>
        </thead>
        <tbody>
          {comparisonRows.map(row => (
            <tr key={row.label} className="border-b border-gray-100">
              <th scope="row" className="p-3 align-top font-semibold text-gray-800">{row.label}</th>
              {entries.map(template => <td key={template.id} className="p-3 align-top text-gray-700">{row.value(template) || '—'}</td>)}
            </tr>
          ))}
          <tr><td />{entries.map(template => <td key={template.id} className="p-3 align-top">{buttons(template)}</td>)}</tr>
        </tbody>
      </table>
      <div className="space-y-3 sm:hidden">
        {entries.map(template => (
          <section key={template.id} className="space-y-3 rounded-lg border border-gray-200 p-3">
            <h3 className="text-base font-semibold text-indigo-950">{shortTemplateName(template)} · v{template.version}</h3>
            <dl className="space-y-2">
              {comparisonRows.map(row => (
                <div key={row.label}><dt className="font-semibold">{row.label}</dt><dd>{row.value(template) || '—'}</dd></div>
              ))}
            </dl>
            {buttons(template)}
          </section>
        ))}
      </div>
    </>
  );
}
