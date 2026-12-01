import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ProjectMethodologySnapshotEntity } from '../mimcp/persistence/methodology-persistence.types.js';
import { activityIntent, buildSchedule, fixedScheduleRows, originalActivities, placeActivities } from './shared/schedule.js';
import type { ProposedActivity } from './shared/schedule.js';

const newActivity = /^ACT-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function validatePlanning(snapshot: ProjectMethodologySnapshotEntity, proposed: ProposedActivity[]) {
  const schedule = buildSchedule({
    parameters: snapshot.parameters, phases: snapshot.phasesSnapshot,
    cycles: snapshot.cyclesSnapshot ?? undefined, wbs: snapshot.wbsSnapshot,
  });
  const original = new Map(originalActivities(schedule).map(item => [item.code, item]));
  const fixed = new Map(fixedScheduleRows(schedule).map(item => [item.code, item]));
  for (const row of fixed.values()) {
    if (row.requiredDeliverables?.some(code => {
      const deliverable = fixed.get(code);
      return deliverable?.kind !== 'deliverable' || deliverable.end > row.start;
    })) {
      throw new BadRequestException(`La compuerta «${row.name}» requiere entregables válidos a la fecha del hito.`);
    }
  }
  const items = proposed.map(item => {
    const source = original.get(item.code);
    if (source ? item.phaseCode !== source.phaseCode || item.deliverableCode !== source.deliverableCode || item.parentCode !== undefined
      : !newActivity.test(item.code) || item.deliverableCode !== undefined) {
      throw new BadRequestException('La actividad no pertenece al snapshot o intenta cambiar una referencia metodológica.');
    }
    return activityIntent(item);
  });
  const placement = placeActivities(schedule, items);
  if (!placement.ok) throw new BadRequestException(placement.error);
  const activities = [...placement.placed.values()];
  const hash = createHash('sha256').update(JSON.stringify([snapshot.id, activities])).digest('hex');
  return { activities, hash };
}
