import type { GeneratedProjectPlan } from '../../types/methodology';

export type SchedulePlan = Omit<GeneratedProjectPlan, 'metadata'>;
export type ScheduleScale = 'week' | 'month';
export { buildSchedule, calendarDay } from '../../../../backend/src/modules/projects/planning/shared/schedule.ts';
export type { ScheduleKind, ScheduleRow } from '../../../../backend/src/modules/projects/planning/shared/schedule.ts';

const millisecondsPerDay = 86_400_000;
const shortDate = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthDate = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function scheduleDate(day: number, full = false) {
  return (full ? fullDate : shortDate).format(day * millisecondsPerDay);
}

export function scheduleInputDate(day: number) {
  const date = new Date(day * millisecondsPerDay);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : '';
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
