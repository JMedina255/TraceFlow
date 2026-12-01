import type { GeneratedProjectPlan } from '../../mimcp/contracts/plan-generation.contract.js';

export type ScheduleSource = Pick<GeneratedProjectPlan, 'parameters' | 'phases' | 'cycles' | 'wbs'>;
export type ScheduleKind = 'phase' | 'activity' | 'cycle' | 'milestone' | 'deliverable';

export interface ScheduleRow {
  code: string;
  name: string;
  kind: ScheduleKind;
  start: number;
  end: number;
  days?: number;
  dependencies?: string[];
  note?: string;
  deliverableCode?: string;
  requiredDeliverables?: string[];
  depth?: number;
}

const millisecondsPerDay = 86_400_000;

export function calendarDay(date: string) {
  return Date.parse(date + 'T00:00:00Z') / millisecondsPerDay;
}

export function buildSchedule(plan: ScheduleSource) {
  const phases = plan.phases.map(phase => {
    const node = plan.wbs.find(item => item.type === 'PHASE' && item.name === phase.phaseName
      && item.startDate === phase.startDate && item.endDate === phase.endDate);
    const row: ScheduleRow = {
      code: phase.phaseCode, name: phase.phaseName, kind: 'phase', days: phase.durationDays,
      start: calendarDay(phase.startDate), end: calendarDay(phase.endDate), dependencies: phase.dependencies,
      note: phase.isConcurrent ? 'Fase concurrente' : undefined,
    };
    const children: ScheduleRow[] = [];
    for (const cycle of plan.cycles ?? []) {
      if (cycle.associatedPhaseCode === phase.phaseCode) {
        children.push({
          code: cycle.cycleCode, name: cycle.name, kind: 'cycle', days: cycle.durationDays,
          start: calendarDay(cycle.startDate), end: calendarDay(cycle.endDate), dependencies: cycle.dependencies,
        });
      }
    }
    for (const item of phase.deliverables) {
      const due = calendarDay(item.estimatedDueDate);
      // El generador asigna un intervalo WBS al trabajo de cada entregable.
      const work = node && plan.wbs.find(child => child.type === 'DELIVERABLE' && child.parentCode === node.code
        && child.name === item.deliverableName && child.endDate === item.estimatedDueDate);
      if (work) {
        children.push({
          code: work.code, name: 'Preparar ' + item.deliverableName, kind: 'activity', days: work.durationDays,
          start: calendarDay(work.startDate), end: calendarDay(work.endDate),
          deliverableCode: item.deliverableCode,
        });
      }
      children.push({ code: item.deliverableCode, name: item.deliverableName, kind: 'deliverable', start: due, end: due });
    }
    for (const item of phase.milestones) {
      const day = calendarDay(item.targetDate);
      children.push({
        code: item.milestoneCode, name: item.milestoneName, kind: 'milestone', start: day, end: day,
        dependencies: item.dependencies, note: item.isFormalGate ? 'Compuerta formal' : undefined,
        requiredDeliverables: item.isFormalGate ? item.requiredDeliverables : undefined,
      });
    }
    return { row, children };
  });
  const rows = phases.flatMap(({ row, children }) => [row, ...children]);
  let start = calendarDay(plan.parameters.startDate);
  let end = calendarDay(plan.parameters.endDate);
  for (const row of rows) {
    start = Math.min(start, row.start);
    end = Math.max(end, row.end);
  }
  const scrum = plan.parameters.sprintDurationWeeks !== undefined;
  const cycles = plan.cycles ?? [];
  return {
    phases,
    names: new Map(rows.map(row => [row.code, row.name])),
    start,
    end,
    activities: rows.filter(row => row.kind === 'activity').length,
    sprints: scrum ? {
      total: cycles.length,
      preparation: cycles.filter(cycle => cycle.associatedPhaseCode === 'FASE-S0-INC').length,
      development: cycles.filter(cycle => cycle.associatedPhaseCode === 'FASE-DEV-SPR').length,
      closure: cycles.filter(cycle => cycle.associatedPhaseCode === 'FASE-REL-HAR').length,
    } : null,
  };
}

type Schedule = ReturnType<typeof buildSchedule>;

export interface ProposedActivity {
  code: string;
  name: string;
  phaseCode: string;
  parentCode?: string;
  deliverableCode?: string;
  requestedStart: number;
  duration: number;
  dependencies: string[];
}

export interface PlacedActivity extends ProposedActivity {
  start: number;
  end: number;
}

export function activityIntent(item: ProposedActivity): ProposedActivity {
  return {
    code: item.code, name: item.name.trim(), phaseCode: item.phaseCode, parentCode: item.parentCode,
    deliverableCode: item.deliverableCode, requestedStart: item.requestedStart, duration: item.duration,
    dependencies: [...item.dependencies].sort(),
  };
}

export function originalActivities(schedule: Schedule): ProposedActivity[] {
  return schedule.phases.flatMap(({ row, children }) => children.flatMap(child => child.kind === 'activity' ? [{
    code: child.code, name: child.name, phaseCode: row.code, deliverableCode: child.deliverableCode,
    requestedStart: child.start, duration: child.end - child.start + 1, dependencies: [...(child.dependencies ?? [])],
  }] : []));
}

export function fixedScheduleRows(schedule: Schedule) {
  return schedule.phases.flatMap(({ row, children }) => [row, ...children.filter(child => child.kind !== 'activity')]);
}

export function placeActivities(schedule: Schedule, items: ProposedActivity[]):
  { ok: true; placed: Map<string, PlacedActivity> } | { ok: false; error: string } {
  const fixed = new Map(fixedScheduleRows(schedule).map(row => [row.code, row]));
  const byCode = new Map(items.map(item => [item.code, item]));
  if (byCode.size !== items.length || items.some(item => fixed.has(item.code))) {
    return { ok: false, error: 'Los códigos de actividad deben ser únicos y distintos de las referencias metodológicas.' };
  }
  const waiting = new Map<string, number>();
  const followers = new Map<string, string[]>();
  const ready: ProposedActivity[] = [];
  const placed = new Map<string, PlacedActivity>();

  for (const item of items) {
    const phase = fixed.get(item.phaseCode);
    const parent = item.parentCode ? byCode.get(item.parentCode) : undefined;
    const deliverable = item.deliverableCode ? fixed.get(item.deliverableCode) : undefined;
    if (phase?.kind !== 'phase' || (item.parentCode && parent?.phaseCode !== item.phaseCode)
      || (item.deliverableCode && deliverable?.kind !== 'deliverable')) {
      return { ok: false, error: `La actividad «${item.name}» tiene una fase, actividad superior o entrega inválida.` };
    }
    if (!item.name.trim() || !Number.isInteger(item.duration) || item.duration < 1) {
      return { ok: false, error: 'Indica un nombre y una duración entera de al menos un día.' };
    }
    if (!Number.isInteger(item.requestedStart) || item.requestedStart < phase.start || item.requestedStart > phase.end) {
      return { ok: false, error: `El inicio previsto de «${item.name}» debe estar dentro de su fase.` };
    }
    const predecessors = new Set(item.dependencies);
    if (item.parentCode) predecessors.add(item.parentCode);
    let pending = 0;
    for (const code of predecessors) {
      if (byCode.has(code)) {
        const next = followers.get(code) ?? [];
        next.push(item.code);
        followers.set(code, next);
        pending++;
      } else if (!fixed.has(code)) {
        return { ok: false, error: `«${item.name}» tiene una dependencia que ya no existe.` };
      }
    }
    waiting.set(item.code, pending);
    if (pending === 0) ready.push(item);
  }

  for (let index = 0; index < ready.length; index++) {
    const item = ready[index];
    const phase = fixed.get(item.phaseCode)!;
    const parent = item.parentCode ? placed.get(item.parentCode) : undefined;
    const deliverable = item.deliverableCode ? fixed.get(item.deliverableCode) : undefined;
    const start = item.dependencies.reduce((earliest, code) =>
      Math.max(earliest, (placed.get(code) ?? fixed.get(code))!.end + 1),
    Math.max(item.requestedStart, parent?.start ?? phase.start));
    const end = start + item.duration - 1;
    if (end > Math.min(phase.end, parent?.end ?? phase.end, deliverable?.end ?? phase.end)) {
      return { ok: false, error: `«${item.name}» excede las fechas de su fase, su actividad superior o su entrega. Revisa la duración y las dependencias.` };
    }
    placed.set(item.code, { ...item, start, end });
    for (const follower of followers.get(item.code) ?? []) {
      const pending = waiting.get(follower)! - 1;
      waiting.set(follower, pending);
      if (pending === 0) ready.push(byCode.get(follower)!);
    }
  }
  return placed.size === items.length
    ? { ok: true, placed: new Map(items.map(item => [item.code, placed.get(item.code)!])) }
    : { ok: false, error: 'La dependencia genera un ciclo entre actividades o subtareas.' };
}
