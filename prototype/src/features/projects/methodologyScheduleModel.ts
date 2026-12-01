import type { GeneratedProjectPlan } from '../../types/methodology';

export type SchedulePlan = Omit<GeneratedProjectPlan, 'metadata'>;
export type ScheduleScale = 'week' | 'month';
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
  depth?: number;
}

const millisecondsPerDay = 86_400_000;
const shortDate = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthDate = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function calendarDay(date: string) {
  return Date.parse(date + 'T00:00:00Z') / millisecondsPerDay;
}

export function scheduleDate(day: number, full = false) {
  return (full ? fullDate : shortDate).format(day * millisecondsPerDay);
}

export function scheduleInputDate(day: number) {
  const date = new Date(day * millisecondsPerDay);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : '';
}

export function buildSchedule(plan: SchedulePlan) {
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

function periodStart(day: number, scale: ScheduleScale) {
  const date = new Date(day * millisecondsPerDay);
  if (scale === 'week') return day - (date.getUTCDay() + 6) % 7;
  return date.setUTCDate(1) / millisecondsPerDay;
}

function shiftPeriod(start: number, scale: ScheduleScale, offset: number) {
  if (scale === 'week') return start + 7 * offset;
  const date = new Date(start * millisecondsPerDay);
  return date.setUTCMonth(date.getUTCMonth() + offset) / millisecondsPerDay;
}

export function timelineWindow(anchor: number, scale: ScheduleScale, firstDay: number, lastDay: number) {
  const firstPeriod = periodStart(firstDay, scale);
  const start = Math.max(firstPeriod, periodStart(anchor, scale));
  const periods = Array.from({ length: scale === 'week' ? 4 : 3 }, (_, index) => {
    const from = shiftPeriod(start, scale, index);
    const to = shiftPeriod(start, scale, index + 1);
    const label = scale === 'week' ? scheduleDate(from) : monthDate.format(from * millisecondsPerDay);
    return { from, to, label };
  });
  const end = periods[periods.length - 1].to;
  return {
    periods, start, end, length: end - start,
    previous: start > firstPeriod ? shiftPeriod(start, scale, -1) : null,
    next: end <= lastDay ? periods[0].to : null,
  };
}
