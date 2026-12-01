import { useEffect, useState } from 'react';
import { AdminModal } from '../../components/common/AdminModal';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type { ProjectSetupProgress } from '../../services/api/apiClient';
import type { PlanningState, ProjectMethodologySnapshot } from '../../types/methodology';
import { MethodologyPlanView } from './MethodologyPlanView';
import { planFromSnapshot } from './methodologyDraft';
import { confirmPendingEditExit } from '../../components/layout/PendingEditContext';

type SnapshotState = { kind: 'loading' | 'legacy' | 'denied' | 'error' }
  | { kind: 'ready'; snapshot: ProjectMethodologySnapshot; planning: PlanningState | null };

export function ProjectMethodologyDialog({ projectId, close, timeline, canEditSchedule, onPlanningUpdate }: {
  projectId: string; close: () => void; timeline: boolean; canEditSchedule: boolean;
  onPlanningUpdate: (planning: PlanningState, setup?: ProjectSetupProgress | null) => void;
}) {
  const [state, setState] = useState<SnapshotState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    Promise.all([projectsApi.getProjectMethodology(projectId, signal), projectsApi.getProjectSetup(projectId, signal)]).then(([method, setup]) => {
      if (signal.aborted) return;
      const snapshot = method.data?.snapshot;
      if (snapshot && snapshot.projectId !== projectId) throw new Error('Snapshot fuera del proyecto');
      const planning = setup.data.planning;
      if (planning && planning.snapshotId !== snapshot?.id) throw new Error('Snapshot obsoleto.');
      setState(snapshot ? { kind: 'ready', snapshot, planning } : { kind: 'legacy' });
    }).catch(error => {
      if (signal.aborted) return;
      setState({ kind: error instanceof TraceFlowApiError && [401, 403].includes(error.statusCode) ? 'denied' : 'error' });
    });
    return () => controller.abort();
  }, [projectId, attempt]);

  return (
    <AdminModal open onClose={() => { if (!dirty || confirmPendingEditExit()) close(); }}
      title={timeline ? 'Cronograma del proyecto' : 'Metodología del proyecto'} maxWidthClass="max-w-6xl">
      {state.kind === 'loading' && <p role="status" className="p-3 text-sm">Cargando snapshot confirmado…</p>}
      {state.kind === 'legacy' && <p className="p-3 text-sm">El proyecto tiene una configuración anterior pendiente de versionado.</p>}
      {state.kind === 'denied' && <p role="alert" className="p-3 text-sm text-red-800">Acceso denegado a la metodología del proyecto.</p>}
      {state.kind === 'error' && (
        <div role="alert" className="p-3 text-sm text-red-800">
          No fue posible consultar el snapshot.{' '}
          <button type="button" className="font-semibold underline" onClick={() => {
            setState({ kind: 'loading' });
            setAttempt(value => value + 1);
          }}>Reintentar</button>
        </div>
      )}
      {state.kind === 'ready' && (
        <MethodologyPlanView plan={planFromSnapshot(state.snapshot)} version={state.snapshot.snapshotVersion} showTimelineFirst={timeline}
          projectCode={state.snapshot.projectCode} templateName={state.snapshot.methodologyCode}
          canEditSchedule={canEditSchedule} onScheduleDirtyChange={setDirty}
          planningPersistence={state.planning ? { projectId, state: state.planning, onUpdate: (planning, setup) => {
            setState({ ...state, planning });
            onPlanningUpdate(planning, setup);
          } } : undefined} />
      )}
    </AdminModal>
  );
}
