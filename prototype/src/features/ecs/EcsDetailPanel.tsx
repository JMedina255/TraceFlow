import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Edit3,
  ExternalLink,
  FileCode2,
  GitBranch,
  GitCommit,
  History,
  Lock,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  ecsApi,
  TraceFlowApiError,
  type EcsDetailData,
  type EcsInventoryItem,
} from '../../services/api/apiClient';

interface EcsDetailPanelProps {
  projectId: string;
  ecsIdOrCode: string;
  canEdit: boolean;
  refreshToken?: number;
  onEditRequest: (item: EcsInventoryItem) => void;
}

export function EcsDetailPanel({
  projectId,
  ecsIdOrCode,
  canEdit,
  refreshToken = 0,
  onEditRequest,
}: EcsDetailPanelProps) {
  const [detail, setDetail] = useState<EcsDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await ecsApi.getDetail(projectId, ecsIdOrCode, controller.signal);
        if (!controller.signal.aborted) {
          setDetail(res.data);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(
          err instanceof TraceFlowApiError
            ? err.message
            : 'No fue posible cargar la ficha del Elemento de Configuración.',
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [projectId, ecsIdOrCode, refreshToken]);

  if (loading) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-xs text-gray-500">
        <RefreshCw className="size-6 animate-spin text-indigo-600 mx-auto mb-2" />
        Cargando ficha, historial de versiones y commits de GitHub...
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-5 text-xs text-red-900">
        <p className="font-bold">No se pudo recuperar el ECS</p>
        <p className="mt-1">{error}</p>
      </div>
    );
  }

  const { item, versionSummary, versions, pathHistory, relatedRfcs, remoteStatus, remoteError, remoteCommits, branchContext } =
    detail;

  return (
    <div data-testid="ecs-detail-panel" className="space-y-4">
      {/* Cabecera de la Ficha ECS */}
      <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded">
                {item.code}
              </span>
              <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                {item.current_library}
              </span>
              <span className="rounded-full px-2.5 py-0.5 text-[11px] font-mono bg-gray-100 text-gray-700">
                {item.item_type}
              </span>
              {item.is_locked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800 border border-rose-200">
                  <Lock className="size-3" /> Bloqueado (Check-Out activo)
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-gray-950">{item.name}</h2>
            {item.description && <p className="text-xs text-gray-600">{item.description}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {item.github_url && (
              <a
                href={item.github_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                <ExternalLink className="size-3.5" />
                Abrir en GitHub
              </a>
            )}
            {canEdit && (
              <button
                type="button"
                disabled={item.is_locked}
                data-testid="btn-edit-ecs-detail"
                onClick={() => onEditRequest(item)}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-gray-300 disabled:text-gray-600"
              >
                <Edit3 className="size-3.5" />
                Editar metadatos / GitHub
              </button>
            )}
          </div>
        </div>

        {/* Tres versiones claramente diferenciadas */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3">
            <span className="text-[11px] font-semibold text-indigo-800 uppercase">Versión registrada (Catálogo)</span>
            <p data-testid="ecs-registered-version" className="text-base font-bold font-mono text-indigo-950 mt-1">
              v{versionSummary.registeredVersion}
            </p>
            <p className="text-[10px] font-mono text-indigo-700 truncate mt-1" title={versionSummary.registeredChecksum}>
              SHA-256: {versionSummary.registeredChecksum.slice(0, 16)}…
            </p>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
            <span className="text-[11px] font-semibold text-emerald-800 uppercase">Versión autorizada (ECN / Check-In)</span>
            <p data-testid="ecs-authorized-version" className="text-base font-bold font-mono text-emerald-950 mt-1">
              {versionSummary.authorizedVersion ? `v${versionSummary.authorizedVersion}` : 'Pendiente Check-In'}
            </p>
            <p className="text-[10px] text-emerald-800 mt-1">
              {versionSummary.authorizedAt
                ? `Custodia: ${new Date(versionSummary.authorizedAt).toLocaleDateString('es-PE')}`
                : 'Sin promoción por orden ECN todavía'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <span className="text-[11px] font-semibold text-slate-700 uppercase">Último commit remoto GitHub</span>
            <p data-testid="ecs-remote-commit-sha" className="text-base font-bold font-mono text-slate-900 mt-1">
              {versionSummary.latestRemoteCommitShortSha ?? 'Sin lectura remota'}
            </p>
            <p className="text-[11px] text-slate-600 truncate mt-1">
              {versionSummary.latestRemoteCommitMessage || remoteError || 'Sin commits observados para la ruta'}
            </p>
          </div>
        </div>

        {/* Ruta, Rama y Responsable interno */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
          <div className="rounded-md border border-gray-200 p-3">
            <span className="text-gray-500 flex items-center gap-1 text-[11px]">
              <FileCode2 className="size-3.5 text-indigo-500" /> Recurso vinculado ({item.resource_kind})
            </span>
            <p data-testid="ecs-detail-filepath" className="font-mono font-semibold text-gray-900 mt-1 break-all">
              {item.file_path}
            </p>
          </div>
          <div className="rounded-md border border-gray-200 p-3">
            <span className="text-gray-500 flex items-center gap-1 text-[11px]">
              <GitBranch className="size-3.5 text-indigo-500" /> Rama asociada ({branchContext.strategy || 'GitHub'})
            </span>
            <p data-testid="ecs-detail-branch" className="font-mono font-semibold text-gray-900 mt-1">
              {branchContext.targetBranch || 'Sin rama'}
              {branchContext.branchState?.sha ? ` · ${branchContext.branchState.sha.slice(0, 7)}` : ''}
            </p>
          </div>
          <div className="rounded-md border border-gray-200 p-3">
            <span className="text-gray-500 flex items-center gap-1 text-[11px]">
              <UserCheck className="size-3.5 text-indigo-500" /> Responsable interno SCM
            </span>
            <p data-testid="ecs-detail-author" className="font-semibold text-gray-900 mt-1">
              {item.author_name ? `${item.author_name} (${item.author_code})` : 'Sin asignar explícitamente'}
            </p>
          </div>
        </div>
      </div>

      {/* Commits Remotos GitHub (Solo lectura) */}
      <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between border-b border-gray-100 pb-2">
          <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
            <GitCommit className="size-4 text-indigo-600" />
            Commits remotos observados en GitHub ({remoteCommits.length})
          </h3>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              remoteStatus === 'AVAILABLE'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {remoteStatus === 'AVAILABLE' ? 'Lectura GitHub en vivo' : remoteStatus}
          </span>
        </div>

        {remoteError && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="size-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{remoteError}</span>
          </div>
        )}

        {remoteCommits.length === 0 ? (
          <p className="text-xs text-gray-500 py-2">
            No se registran commits recientes para la ruta y rama consultadas.
          </p>
        ) : (
          <div className="divide-y divide-gray-100 text-xs">
            {remoteCommits.map((commit) => (
              <div key={commit.sha} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                      {commit.shortSha}
                    </span>
                    <span className="font-medium text-gray-900 truncate">{commit.message}</span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    {commit.authorName}
                    {commit.authorLogin ? ` (@${commit.authorLogin})` : ''} ·{' '}
                    {new Date(commit.date).toLocaleString('es-PE')}
                  </p>
                </div>
                {commit.htmlUrl && (
                  <a
                    href={commit.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline shrink-0"
                  >
                    Ver commit <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Versiones Inmutables PostgreSQL + RFC Relacionadas + Historial de Rutas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2 border-b border-gray-100 pb-2">
            <ShieldCheck className="size-4 text-emerald-600" />
            Versiones controladas PostgreSQL ({versions.length})
          </h3>
          {versions.length === 0 ? (
            <p className="text-xs text-gray-500">
              Aún no existen versiones inmutables en <code className="font-mono">ecs_version</code> para este ECS.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {versions.map((v) => (
                <div key={v.id} className="rounded border border-gray-200 p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-emerald-800">v{v.version_number}</span>
                    <span className="text-[10px] font-mono bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded">
                      {v.storage_status}
                    </span>
                  </div>
                  <p className="text-gray-700">{v.commit_message}</p>
                  <p className="text-[11px] text-gray-500">
                    Por {v.check_in_by_name || v.check_in_by_code} ·{' '}
                    {v.change_order_code ? `ECN: ${v.change_order_code} · ` : ''}
                    SHA-256: {v.sha256_checksum.slice(0, 12)}…
                  </p>
                </div>
              ))}
            </div>
          )}

          {pathHistory.length > 0 && (
            <div className="pt-2 border-t border-gray-100 space-y-2">
              <h4 className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                <History className="size-3.5 text-indigo-600" />
                Historial de rutas ({pathHistory.length})
              </h4>
              <div className="space-y-1.5 text-[11px]">
                {pathHistory.map((ph) => (
                  <div key={ph.id} className="rounded bg-gray-50 border border-gray-200 px-2.5 py-1.5 font-mono">
                    <span className="text-indigo-700 font-bold">{ph.change_type}</span>: {ph.old_path} → {ph.new_path}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-gray-900 border-b border-gray-100 pb-2">
            Solicitudes de Cambio (RFC) relacionadas ({relatedRfcs.length})
          </h3>
          {relatedRfcs.length === 0 ? (
            <p className="text-xs text-gray-500">
              No existen RFC asociadas a este Elemento de Configuración todavía.
            </p>
          ) : (
            <div className="divide-y divide-gray-100 text-xs">
              {relatedRfcs.map((rfc) => (
                <div key={rfc.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to={`/rfcs/${encodeURIComponent(rfc.code)}`}
                      className="font-mono font-bold text-indigo-700 hover:underline"
                    >
                      {rfc.code}
                    </Link>
                    <p className="text-gray-800 truncate">{rfc.title}</p>
                    <p className="text-[11px] text-gray-500">
                      Estado: {rfc.status} · Prioridad: {rfc.priority}
                    </p>
                  </div>
                  <Link
                    to={`/rfcs/${encodeURIComponent(rfc.code)}`}
                    className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 shrink-0"
                  >
                    Ver RFC
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
