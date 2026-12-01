import type { buildSchedule, ScheduleRow } from './methodologyScheduleModel';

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
