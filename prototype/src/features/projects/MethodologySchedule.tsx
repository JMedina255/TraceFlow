import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, List, ListPlus, PencilLine, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { AdminModal } from '../../components/common/AdminModal';
import { buildSchedule, scheduleDate, timelineWindow } from './methodologyScheduleModel';
import type { ScheduleKind, SchedulePlan, ScheduleRow, ScheduleScale } from './methodologyScheduleModel';
import { ActivityEditor } from './ActivityEditor';
import { ScheduleActivityBar } from './ScheduleActivityBar';
import { useMethodologyEditor } from './useMethodologyEditor';
import type { PlanningPersistence } from './useMethodologyEditor';
import { projectWorkingSchedule } from './methodologyWorkingPlan';

const labels: Record<ScheduleKind, string> = {
  phase: 'Fase', activity: 'Actividad propuesta', cycle: 'Ciclo', milestone: 'Hito', deliverable: 'Entregable',
};
const colors: Record<ScheduleKind, string> = {
  phase: 'bg-indigo-600', activity: 'bg-sky-600', cycle: 'bg-teal-700',
  milestone: 'rotate-45 bg-amber-500', deliverable: 'rounded-full border-2 border-violet-700 bg-white',
};
const toggle = 'inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-indigo-600';
const iconButton = 'grid size-8 place-items-center rounded-md border border-gray-200 bg-white text-indigo-900 hover:bg-indigo-50 disabled:opacity-35';
const rowHeight = 56;

function selected(active: boolean) {
  return toggle + (active ? ' bg-indigo-100 text-indigo-950' : ' text-gray-700 hover:bg-gray-100');
}

function rowDates(row: ScheduleRow, full = false) {
  return row.start === row.end ? scheduleDate(row.start, full)
    : scheduleDate(row.start, full) + ' – ' + scheduleDate(row.end, full);
}

export function MethodologySchedule({ plan, canEdit, onDirtyChange, persistence }: {
  plan: SchedulePlan; canEdit?: boolean; onDirtyChange?: (dirty: boolean) => void; persistence?: PlanningPersistence;
}) {
  const original = useMemo(() => buildSchedule(plan), [plan]);
  const editor = useMethodologyEditor(original, onDirtyChange, persistence);
  const { editing, form, pending } = editor;
  const { draft, confirmed } = persistence?.state ?? {};
  const persisted = draft ?? confirmed;
  const contentId = useId();
  const [view, setView] = useState<'timeline' | 'table'>('timeline');
  const [confirming, setConfirming] = useState(false);
  const [scale, setScale] = useState<ScheduleScale>('week');
  const [anchor, setAnchor] = useState(original.start);
  const [expanded, setExpanded] = useState<string[]>(original.phases[0] ? [original.phases[0].row.code] : []);
  const editedActivities = editing?.current.placed;
  const working = useMemo(() => {
    const placed = editedActivities ?? (persisted && new Map(persisted.activities.map(item => [item.code, item])));
    return placed ? projectWorkingSchedule(original, placed, expanded) : null;
  }, [original, editedActivities, persisted, expanded]);
  const chart = working ?? original;
  const window = timelineWindow(anchor, scale, chart.start, chart.end);
  const rows = chart.phases.flatMap(({ row, children }) => expanded.includes(row.code) ? [row, ...children] : [row]);
  const parentCodes = [...new Set([
    ...chart.phases.filter(phase => phase.children.length > 0).map(phase => phase.row.code), ...(working?.parents ?? []),
  ])];
  const allExpanded = parentCodes.every(code => expanded.includes(code));
  const periodLabel = scale === 'week' ? 'semana' : 'mes';
  const previousLabel = scale === 'week' ? 'Semana anterior' : 'Mes anterior';
  const nextLabel = scale === 'week' ? 'Semana siguiente' : 'Mes siguiente';

  function rowName(row: ScheduleRow) {
    const isParent = parentCodes.includes(row.code);
    const open = expanded.includes(row.code);
    const title = (
      <>
        <span className={view === 'timeline' ? 'line-clamp-2 leading-tight' : 'block wrap-break-word'} title={row.name}>{row.name}</span>
        <span className="block truncate text-xs font-normal text-gray-600">
          {labels[row.kind]}{row.note && ' · ' + row.note}{view === 'timeline' && ' · ' + rowDates(row)}
        </span>
      </>
    );
    return (
      <div className="min-w-0" style={row.depth ? { paddingLeft: `${Math.min(row.depth, 6) * 0.75}rem` } : undefined}>
        {isParent ? (
          <button type="button" aria-expanded={open}
            className={`flex w-full min-w-0 items-center gap-2 rounded px-1 text-left hover:text-indigo-800 ${row.kind === 'activity' ? 'pl-5' : ''}`}
            onClick={() => setExpanded(current => open ? current.filter(code => code !== row.code) : [...current, row.code])}>
            <ChevronRight aria-hidden="true" className={`size-4 shrink-0 text-indigo-700 ${open ? 'rotate-90' : ''}`} />
            <span className="min-w-0">{title}</span>
          </button>
        ) : <div className={row.kind === 'phase' ? 'pl-7' : 'border-l border-indigo-200 pl-3 ml-5'}>{title}</div>}
      </div>
    );
  }

  function rowActions(row: ScheduleRow) {
    if (!editing || row.kind !== 'activity') return null;
    const actions = [
      [PencilLine, 'Editar', () => editor.open(row.code)],
      [ListPlus, 'Añadir subtarea a', () => editor.open(undefined, row.code)],
      [Trash2, 'Eliminar', () => editor.remove(row.code)],
    ] as const;
    return (
      <div className="flex shrink-0 justify-end gap-0.5">
        {actions.map(([Icon, label, action]) => (
          <button key={label} type="button" onClick={action} title={label + ' ' + row.name} disabled={Boolean(pending)}
            aria-label={label + ' ' + row.name}
            className={`grid size-6 place-items-center rounded text-indigo-800 hover:bg-indigo-100 ${label === 'Eliminar' ? 'hover:text-red-800' : ''}`}>
            <Icon aria-hidden="true" className="size-3.5" />
          </button>
        ))}
      </div>
    );
  }

  if (!chart.phases.length) return <p className="text-sm text-gray-600">El snapshot no contiene fases para el cronograma.</p>;

  return (
    <section className="min-w-0 space-y-4" aria-label="Cronograma metodológico">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-gray-900">Cronograma de planificación</h3>
          <p className="mt-1 text-sm text-gray-600">{editing
            ? view === 'timeline'
              ? 'Arrastra una barra para moverla, su extremo para cambiar la duración o haz clic para editar sus dependencias.'
              : 'Usa las acciones de cada actividad para editar fechas, duración y dependencias o añadir subtareas.'
            : 'Las actividades propuestas usan los intervalos WBS de los entregables.'}</p>
        </div>
        <div className="flex h-fit gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1" role="group" aria-label="Vista del cronograma">
          <button type="button" aria-pressed={view === 'timeline'} aria-controls={contentId} className={selected(view === 'timeline')} onClick={() => setView('timeline')}>
            <CalendarRange aria-hidden="true" className="size-4" /> Temporal
          </button>
          <button type="button" aria-pressed={view === 'table'} aria-controls={contentId} className={selected(view === 'table')} onClick={() => setView('table')}>
            <List aria-hidden="true" className="size-4" /> Tabular
          </button>
        </div>
      </div>
      {persistence && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Estado de la planificación">
          {confirmed && <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
            <CheckCircle2 aria-hidden="true" className="size-3.5" /> Planificación confirmada · Versión {confirmed.version}
          </span>}
          {draft && <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-900">Borrador guardado</span>}
          {!persisted && <span className="text-xs text-gray-600">Propuesta del snapshot pendiente de confirmación</span>}
        </div>
      )}
      {canEdit && (
        editing ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
            <div>
              <p className="text-sm font-semibold text-amber-950">{persistence ? 'Copia de trabajo' : 'Copia de trabajo temporal'}</p>
              <p className="mt-0.5 text-xs text-amber-900" role="status">{editor.dirty
                ? persistence ? 'Cambios pendientes de guardar.' : 'Cambios en memoria. Se perderán al salir.'
                : draft ? 'El borrador está disponible al recargar.'
                  : confirmed ? 'La copia coincide con la planificación confirmada.' : 'La copia coincide con el snapshot.'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={Boolean(pending)} className={toggle + ' border border-indigo-200 bg-white text-indigo-900 hover:bg-indigo-50'} onClick={() => editor.open()}>
                <Plus aria-hidden="true" className="size-4" /> Nueva actividad
              </button>
              <button type="button" className={selected(false) + ' disabled:opacity-40'}
                disabled={Boolean(pending) || !editing.history.length} onClick={editor.undo}><Undo2 aria-hidden="true" className="size-4" /> Deshacer</button>
              <button type="button" className={selected(false) + ' disabled:opacity-40'}
                disabled={Boolean(pending) || !editor.differsFromOriginal} onClick={editor.restore}>Restaurar propuesta original</button>
              <button type="button" disabled={Boolean(pending)} className={selected(false)} onClick={editor.discard}>{editor.dirty ? 'Descartar cambios' : 'Salir de edición'}</button>
            </div>
          </div>
        ) : (
          <button type="button" className={toggle + ' bg-indigo-600 text-white hover:bg-indigo-700'} onClick={editor.begin}>
            <PencilLine aria-hidden="true" className="size-4" /> {draft ? 'Reanudar borrador' : 'Editar cronograma'}
          </button>
        )
      )}
      {canEdit && persistence && (editing || draft) && (
        <div className="flex flex-wrap justify-end gap-2">
          {editing && <button type="button" onClick={() => void editor.save()}
            disabled={Boolean(pending) || (!editor.dirty && Boolean(persisted))}
            className={toggle + ' border border-indigo-200 bg-white text-indigo-900 hover:bg-indigo-50 disabled:opacity-50'}>
            <Save aria-hidden="true" className="size-4" /> {pending === 'saved' ? 'Guardando…' : 'Guardar borrador'}
          </button>}
          <button type="button" disabled={!draft || editor.dirty || Boolean(pending)} onClick={() => {
            editor.clearError();
            setConfirming(true);
          }} className={toggle + ' bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50'}>Confirmar planificación</button>
        </div>
      )}
      {editor.error && !confirming && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{editor.error}</p>}
      <dl className="grid grid-cols-3 gap-2">
        {[[plan.summary.totalDays, 'Días calendario'], [chart.activities, 'Actividades propuestas'], [plan.summary.totalDeliverables, 'Entregables']].map(([count, label]) => (
          <div key={label} className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2">
            <dt className="text-xs text-indigo-950">{label}</dt>
            <dd className="text-lg font-bold text-indigo-950">{count}</dd>
          </div>
        ))}
      </dl>
      {chart.sprints && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          <p><strong>{chart.sprints.total} {chart.sprints.total === 1 ? 'sprint' : 'sprints'}</strong> · Preparación {chart.sprints.preparation}
            {' · '}Desarrollo {chart.sprints.development} · Cierre {chart.sprints.closure}</p>
          {chart.sprints.total <= 2 && <p className="mt-1 text-xs">Las fases sin sprint asignado conservan las fechas del snapshot.</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {view === 'timeline' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-md border border-gray-200 bg-gray-50 p-0.5" role="group" aria-label="Escala temporal">
              <button type="button" aria-pressed={scale === 'week'} className={selected(scale === 'week')} onClick={() => setScale('week')}>Semanas</button>
              <button type="button" aria-pressed={scale === 'month'} className={selected(scale === 'month')} onClick={() => setScale('month')}>Meses</button>
            </div>
            <div className="flex gap-1" role="group" aria-label={`Navegar por ${periodLabel}`}>
              <button type="button" className={iconButton} aria-label={previousLabel} disabled={window.previous === null}
                onClick={() => { if (window.previous !== null) setAnchor(window.previous); }}>
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>
              <button type="button" className={iconButton} aria-label={nextLabel} disabled={window.next === null}
                onClick={() => { if (window.next !== null) setAnchor(window.next); }}>
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </div>
            <p role="status" className="text-xs font-semibold text-gray-700">
              {scheduleDate(window.start, true)} – {scheduleDate(window.end - 1, true)}
            </p>
          </div>
        )}
        <button type="button" className={selected(false) + ' ml-auto border border-gray-200'}
          onClick={() => setExpanded(allExpanded ? [] : parentCodes)}>{allExpanded ? 'Contraer fases' : 'Expandir fases'}</button>
      </div>
      {view === 'timeline' && (
        <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-700" aria-label="Leyenda del cronograma">
          {(Object.keys(labels) as ScheduleKind[]).map(kind => (
            <li key={kind} className="flex items-center gap-2"><span aria-hidden="true" className={`size-2.5 ${colors[kind]}`} />{labels[kind]}</li>
          ))}
          <li className="flex items-center gap-2"><span aria-hidden="true" className="w-4 border-t border-dashed border-slate-500" />Dependencia visible</li>
        </ul>
      )}
      <div id={contentId} tabIndex={0} role="region" aria-label={view === 'timeline' ? 'Diagrama de Gantt' : 'Tabla del cronograma'}
        className="overflow-x-auto rounded-lg border border-gray-200 focus-visible:outline-2 focus-visible:outline-indigo-600">
        {view === 'timeline' ? (
          <Timeline rows={rows} window={window} rowName={rowName} names={chart.names} rowActions={rowActions}
            onEdit={editing && !pending ? editor.open : undefined} onMove={editor.move} />
        ) : (
          <table className="w-full min-w-[54rem] border-collapse text-left text-sm">
            <thead className="bg-indigo-50 text-xs text-indigo-950">
              <tr>{['Estructura del plan', 'Inicio', 'Fin', 'Días', 'Depende de', ...(editing ? ['Acciones'] : [])]
                .map(label => <th scope="col" key={label} className="p-3">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(row => (
                <tr key={row.code} data-schedule-code={row.code} className={row.kind === 'phase' ? 'bg-gray-50 text-gray-900' : 'text-gray-800'}>
                  <th scope="row" className="max-w-0 w-2/5 p-2">{rowName(row)}</th>
                  <td className="whitespace-nowrap p-3">{row.days === undefined ? '—' : scheduleDate(row.start, true)}</td>
                  <td className="whitespace-nowrap p-3">{scheduleDate(row.end, true)}</td>
                  <td className="p-3">{row.days ?? '—'}</td>
                  <td className="p-3 text-xs">{row.dependencies?.map(code => chart.names.get(code) ?? code).join(' · ') || '—'}</td>
                  {editing && <td className="p-2">{rowActions(row)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {form && editing && (
        <ActivityEditor values={form.values} existing={form.existing} error={form.error}
          parent={form.values.parentCode ? chart.names.get(form.values.parentCode) : undefined}
          phases={original.phases.map(phase => phase.row)}
          options={[...editing.current.items, ...editor.fixed]}
          onChange={editor.changeForm} onPhaseChange={editor.changeFormPhase} onClose={editor.closeForm}
          onApply={() => {
            const item = editor.applyForm();
            if (item) setExpanded(current => [...new Set([...current, item.phaseCode, ...(item.parentCode ? [item.parentCode] : [])])]);
          }} />
      )}
      <AdminModal open={confirming && Boolean(draft)} onClose={() => { if (!pending) setConfirming(false); }}
        closedBy={pending ? 'none' : 'closerequest'} title="Confirmar planificación" error={editor.error}>
        <p className="text-sm text-gray-700">Confirmar la revisión guardada como versión {(confirmed?.version ?? 0) + 1} de la planificación.</p>
        <p className="text-sm text-gray-600">El asistente marcará la planificación como completada. La aprobación final queda pendiente.</p>
        <div className="flex justify-end gap-2">
          <button type="button" data-autofocus="true" disabled={Boolean(pending)} className={selected(false)}
            onClick={() => setConfirming(false)}>Cancelar</button>
          <button type="button" disabled={Boolean(pending)} className={toggle + ' bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50'}
            onClick={async () => { if (await editor.confirm()) setConfirming(false); }}>
            {pending === 'confirmed' ? 'Confirmando…' : 'Confirmar versión'}
          </button>
        </div>
      </AdminModal>
    </section>
  );
}

interface TimelineProps {
  rows: ScheduleRow[];
  window: ReturnType<typeof timelineWindow>;
  rowName: (row: ScheduleRow) => ReactNode;
  rowActions: (row: ScheduleRow) => ReactNode;
  names: Map<string, string>;
  onEdit?: (code: string) => void;
  onMove: (code: string, delta: number, resize: boolean) => void;
}

function Timeline({ rows, window, rowName, names, rowActions, onEdit, onMove }: TimelineProps) {
  const { periods, start, end, length } = window;
  const columns = periods.map(period => `${period.to - period.from}fr`).join(' ');
  const grid = 'grid grid-cols-[minmax(16rem,29%)_1fr]';
  const positions = new Map(rows.map((row, index) => [row.code, { row, y: (index + 0.5) * rowHeight }]));
  const links = rows.flatMap((target, index) => (target.dependencies ?? []).flatMap(code => {
    const source = positions.get(code);
    if (!source || source.row.end < start || source.row.end >= end || target.start < start || target.start >= end) return [];
    const point = source.row.days === undefined;
    const x1 = source.row.end - start + (point ? 0.5 : 0.88);
    const x2 = target.start - start + (target.days === undefined ? 0.5 : 0.12);
    const bend = Math.min(x1, x2) - 0.12 + (x2 > x1 ? (x2 - x1) / 2 : 0);
    const y2 = (index + 0.5) * rowHeight;
    return [{ key: code + '>' + target.code, path: `M ${x1} ${source.y} H ${bend} V ${y2} H ${x2}` }];
  }));

  return (
    <div className="min-w-[53rem]">
      <div className={`${grid} bg-indigo-50 text-xs font-semibold text-indigo-950`}>
        <div className="px-3 py-2.5">Estructura del plan</div>
        <div className="grid" style={{ gridTemplateColumns: columns }}>
          {periods.map(period => <div key={period.from} className="border-l border-indigo-100 px-2 py-2.5 first-letter:uppercase">{period.label}</div>)}
        </div>
      </div>
      <div className="relative">
        <div className={`pointer-events-none absolute inset-0 ${grid}`} aria-hidden="true">
          <div />
          <div className="relative">
            <div className="absolute inset-0 grid" style={{ gridTemplateColumns: columns }}>
              {periods.map(period => <div key={period.from} className="border-l border-gray-200 even:bg-indigo-50/30" />)}
            </div>
            <svg className="absolute inset-0 z-10 size-full overflow-hidden text-slate-500"
              viewBox={`0 0 ${length} ${rows.length * rowHeight}`} preserveAspectRatio="none">
              {links.map(link => <path key={link.key} d={link.path} stroke="currentColor" strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke" fill="none" />)}
            </svg>
          </div>
        </div>
        {rows.map(row => {
          const point = row.days === undefined;
          const inWindow = row.start < end && row.end >= start;
          const left = Math.max(0, row.start - start + (point ? 0.5 : 0.12));
          const right = Math.min(length, row.end - start + 0.88);
          const refs = row.dependencies?.map(code => names.get(code) ?? code);
          const detail = [row.name, rowDates(row, true), refs?.length ? 'Depende de ' + refs.join(' · ') : ''].filter(Boolean).join(' · ');
          return (
            <div key={row.code} className={`${grid} relative border-t border-gray-100`} style={{ height: rowHeight }}>
              <div className={`flex min-w-0 items-center justify-between gap-1 px-2 text-sm font-semibold text-gray-900 ${row.kind === 'phase' ? 'bg-indigo-50/85' : ''}`}>
                <div className="min-w-0 flex-1">{rowName(row)}</div>
                {rowActions(row)}
                {refs?.length ? <span className="sr-only">Depende de {refs.join(' · ')}</span> : null}
              </div>
              <div className={`relative ${row.kind === 'phase' ? 'bg-indigo-50/45' : ''}`}>
                {inWindow && (row.kind === 'activity' && onEdit ? (
                  <ScheduleActivityBar row={row} start={start} length={length} detail={detail}
                    onEdit={() => onEdit(row.code)} onMove={(delta, resize) => onMove(row.code, delta, resize)} />
                ) : (
                  <span title={detail} aria-hidden="true"
                    className={`absolute top-1/2 z-20 -translate-y-1/2 ${point ? 'size-3 -translate-x-1/2' : 'h-3 rounded-sm'} ${colors[row.kind]}`}
                    style={{ left: `${100 * left / length}%`, width: point ? undefined : `${100 * (right - left) / length}%` }} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
