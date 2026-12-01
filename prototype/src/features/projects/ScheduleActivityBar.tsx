import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { ScheduleRow } from './methodologyScheduleModel';

interface Props {
  row: ScheduleRow;
  start: number;
  length: number;
  detail: string;
  onEdit: () => void;
  onMove: (delta: number, resize: boolean) => void;
}

interface Drag {
  pointerId: number;
  x: number;
  width: number;
  resize: boolean;
  delta: number;
}

export function ScheduleActivityBar({ row, start, length, detail, onEdit, onMove }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const swallowClick = useRef(false);
  const [offset, setOffset] = useState({ delta: 0, resize: false });
  const left = Math.max(0, Math.min(length, row.start - start + 0.12 + (offset.resize ? 0 : offset.delta)));
  const right = Math.max(left, Math.min(length, row.end - start + 0.88 + offset.delta));

  function startDrag(event: PointerEvent<HTMLButtonElement>, resize: boolean) {
    const width = bar.current?.parentElement?.getBoundingClientRect().width;
    if (event.button !== 0 || !width) return;
    swallowClick.current = false;
    drag.current = { pointerId: event.pointerId, x: event.clientX, width, resize, delta: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const pixels = event.clientX - active.x;
    active.delta = Math.abs(pixels) < 4 ? 0 : Math.round(pixels * length / active.width);
    setOffset({ delta: active.delta, resize: active.resize });
  }

  function finishDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    clearDrag();
    swallowClick.current = active.delta !== 0;
    if (active.delta) onMove(active.delta, active.resize);
  }

  function clearDrag() {
    drag.current = null;
    setOffset({ delta: 0, resize: false });
  }

  function click() {
    if (!swallowClick.current) onEdit();
    swallowClick.current = false;
  }

  const common = { onPointerMove: moveDrag, onPointerUp: finishDrag, onPointerCancel: clearDrag, onClick: click };
  return (
    <div ref={bar} className="absolute top-1/2 z-20 h-5 min-w-1 -translate-y-1/2"
      style={{ left: `${100 * left / length}%`, width: `${100 * (right - left) / length}%` }}>
      <button type="button" className="size-full touch-none cursor-grab rounded border border-sky-800 bg-sky-600 hover:bg-sky-700 active:cursor-grabbing"
        aria-label={`Editar en Gantt ${row.name}`} title={detail} {...common} onPointerDown={event => startDrag(event, false)} />
      {row.end < start + length && (
        <button type="button" className="absolute inset-y-0 right-0 w-[min(0.625rem,38%)] touch-none cursor-ew-resize rounded-r border-l border-sky-300 bg-sky-800 hover:bg-sky-950"
          aria-label={`Cambiar duración de ${row.name}`} title="Arrastra el extremo para cambiar la duración"
          {...common} onPointerDown={event => startDrag(event, true)} />
      )}
    </div>
  );
}
