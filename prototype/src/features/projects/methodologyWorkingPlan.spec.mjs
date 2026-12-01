import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDay } from './methodologyScheduleModel.ts';
import { originalActivities, placeActivities, projectWorkingSchedule, removeActivity } from './methodologyWorkingPlan.ts';

const begin = calendarDay('2027-01-04');
const row = (code, kind, left, right, extra = {}) => ({
  code, kind, name: code, start: begin + left, end: begin + right, ...extra,
});
const fixedPhase = row('CONCURRENTE', 'phase', 0, 29, { note: 'Fase concurrente' });
const fixture = () => ({
  phases: [
    { row: row('BASE', 'phase', 0, 29), children: [
      row('ORIGINAL', 'activity', 0, 12, { deliverableCode: 'D1' }), row('D1', 'deliverable', 12, 12),
      row('GATE', 'milestone', 12, 12, { note: 'Compuerta formal' }), row('SPRINT-00', 'cycle', 0, 6),
    ] },
    { row: fixedPhase, children: [] },
  ],
  names: new Map(), start: begin, end: begin + 29, activities: 1, sprints: null,
});
const activity = (code, offset, duration, extra = {}) => ({
  code, name: code, phaseCode: 'BASE', requestedStart: begin + offset, duration, dependencies: [], ...extra,
});
const place = (schedule, items) => {
  const result = placeActivities(schedule, items);
  assert.equal(result.ok, true, result.error);
  return result.placed;
};

test('copia el trabajo WBS y preserva referencias, compuertas y fases concurrentes', () => {
  const schedule = fixture();
  const first = originalActivities(schedule);
  first[0].name = 'Copia editada';
  first[0].dependencies.push('GATE');
  assert.equal(originalActivities(schedule)[0].name, 'ORIGINAL');
  assert.deepEqual(originalActivities(schedule)[0].dependencies, []);
  const copy = projectWorkingSchedule(schedule, place(schedule, []), []);
  assert.deepEqual(copy.phases[0].children.map(item => item.code), ['D1', 'GATE', 'SPRINT-00']);
  assert.equal(copy.phases[1].row, fixedPhase);
  assert.equal(copy.activities, 0);
});

test('recalcula una cadena en ambos sentidos sin alterar la duración ni la fecha solicitada', () => {
  const schedule = fixture();
  const b = activity('B', 0, 3, { dependencies: ['A'] });
  const c = activity('C', 0, 1, { dependencies: ['B'], phaseCode: 'CONCURRENTE' });
  const delayed = place(schedule, [c, b, activity('A', 8, 2)]);
  assert.equal(delayed.get('C').start, begin + 13);
  const earlier = place(schedule, [c, b, activity('A', 2, 2)]);
  assert.equal(earlier.get('C').start, begin + 7);
  assert.deepEqual([earlier.get('B').requestedStart, earlier.get('B').duration], [begin, 3]);
});

test('subtareas siguen el inicio del padre y deben terminar dentro de su intervalo', () => {
  const schedule = fixture();
  const child = activity('HIJA', 0, 2, { parentCode: 'PADRE' });
  assert.equal(place(schedule, [activity('PADRE', 8, 4), child]).get(child.code).start, begin + 8);
  const result = placeActivities(schedule, [activity('PADRE', 8, 1), child]);
  assert.match(result.error, /excede.*actividad superior/);
});

test('rechaza ciclos explícitos y ciclos que pasan por la jerarquía', () => {
  const schedule = fixture();
  const a = activity('A', 0, 3, { dependencies: ['B'] });
  const b = activity('B', 0, 3, { dependencies: ['A'] });
  assert.match(placeActivities(schedule, [a, b]).error, /ciclo/);
  assert.match(placeActivities(schedule, [a, { ...b, dependencies: [], parentCode: 'A' }]).error, /ciclo/);
});

test('rechaza inicio fuera de fase, duración inválida, referencia ausente y entrega tardía', () => {
  const schedule = fixture();
  assert.match(placeActivities(schedule, [activity('A', -1, 1)]).error, /dentro de su fase/);
  assert.match(placeActivities(schedule, [activity('A', 0, 1.5)]).error, /duración entera/);
  assert.match(placeActivities(schedule, [activity('A', 0, 1, { dependencies: ['OTRO PROYECTO'] })]).error, /ya no existe/);
  assert.match(placeActivities(schedule, [activity('A', 9, 5, { deliverableCode: 'D1' })]).error, /excede/);
  assert.equal(place(schedule, [activity('A', 0, 1, { dependencies: ['GATE'] })]).get('A').start, begin + 13);
});

test('elimina ramas y dependencias entrantes y devuelve a las sucesoras a su inicio previsto', () => {
  const schedule = fixture();
  const before = [
    activity('A', 6, 10), activity('B', 7, 3, { parentCode: 'A' }),
    activity('C', 8, 1, { parentCode: 'B' }), activity('D', 0, 2, { dependencies: ['C'] }),
  ];
  assert.equal(place(schedule, before).get('D').start, begin + 9);
  const remaining = removeActivity(before, 'A');
  assert.deepEqual(remaining.map(item => item.code), ['D']);
  assert.equal(place(schedule, remaining).get('D').start, begin);
  assert.deepEqual(before[3].dependencies, ['C']);
});

test('la proyección expande solo la rama solicitada y mantiene el total de subtareas', () => {
  const schedule = fixture();
  const placed = place(schedule, [
    activity('A', 0, 10), activity('B', 1, 6, { parentCode: 'A' }), activity('C', 2, 1, { parentCode: 'B' }),
  ]);
  const shallow = projectWorkingSchedule(schedule, placed, ['A']);
  assert.equal(shallow.activities, 3);
  assert.deepEqual(shallow.phases[0].children.filter(item => item.kind === 'activity').map(item => [item.code, item.depth]),
    [['A', 0], ['B', 1]]);
  const deep = projectWorkingSchedule(schedule, placed, ['A', 'B']);
  assert.equal(deep.phases[0].children.at(-1).depth, 2);
});
