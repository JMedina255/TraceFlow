import type { buildSchedule, ScheduleRow } from './methodologyScheduleModel';
import type { PlacedActivity, ProposedActivity } from '../../../../backend/src/modules/projects/planning/shared/schedule.ts';

export { activityIntent, fixedScheduleRows, originalActivities, placeActivities } from '../../../../backend/src/modules/projects/planning/shared/schedule.ts';
export type { PlacedActivity, ProposedActivity } from '../../../../backend/src/modules/projects/planning/shared/schedule.ts';

type Schedule = ReturnType<typeof buildSchedule>;

export function removeActivity(items: ProposedActivity[], code: string) {
  const removed = new Set([code]);
  const children = new Map<string, string[]>();
  for (const item of items) {
    if (item.parentCode) children.set(item.parentCode, [...(children.get(item.parentCode) ?? []), item.code]);
  }
  for (const id of removed) {
    for (const child of children.get(id) ?? []) removed.add(child);
  }
  return items.filter(item => !removed.has(item.code)).map(item => ({
    ...item, dependencies: item.dependencies.filter(dependency => !removed.has(dependency)),
  }));
}

export function projectWorkingSchedule(schedule: Schedule, activities: Map<string, PlacedActivity>, expanded: string[]) {
  const children = new Map<string, PlacedActivity[]>();
  for (const item of activities.values()) {
    const parent = item.parentCode ?? item.phaseCode;
    children.set(parent, [...(children.get(parent) ?? []), item]);
  }
  const workRow = (item: PlacedActivity, depth: number): ScheduleRow => ({
    code: item.code, name: item.name, start: item.start, end: item.end, days: item.duration, depth,
    kind: 'activity', dependencies: item.dependencies,
    note: item.parentCode ? 'Subtarea' : undefined,
  });
  const names = new Map(schedule.names);
  for (const item of activities.values()) names.set(item.code, item.name);
  const phases = schedule.phases.map(({ row, children: original }) => {
    const ordered: ScheduleRow[] = [];
    const pending: { item: PlacedActivity; depth: number }[] = [];
    const roots = children.get(row.code) ?? [];
    // Conserva el orden de las referencias metodológicas y coloca cada subtarea junto a su actividad superior.
    for (const entry of original) {
      if (entry.kind === 'activity') {
        const root = activities.get(entry.code);
        if (root) ordered.push(workRow(root, 0));
      } else ordered.push(entry);
    }
    for (const root of roots) {
      if (!original.some(entry => entry.code === root.code)) ordered.push(workRow(root, 0));
    }
    const rows: ScheduleRow[] = [];
    for (const entry of ordered) {
      rows.push(entry);
      if (entry.kind !== 'activity' || !expanded.includes(entry.code)) continue;
      for (const item of [...(children.get(entry.code) ?? [])].reverse()) pending.push({ item, depth: 1 });
      while (pending.length) {
        const { item, depth } = pending.pop()!;
        rows.push(workRow(item, depth));
        if (expanded.includes(item.code)) {
          for (const child of [...(children.get(item.code) ?? [])].reverse()) pending.push({ item: child, depth: depth + 1 });
        }
      }
    }
    return { row, children: rows };
  });
  return { ...schedule, phases, names, activities: activities.size, parents: [...children.keys()] };
}
