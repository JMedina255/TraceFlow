import { useState } from 'react';
import type { FormEvent } from 'react';
import { Lock, Save, ShieldAlert } from 'lucide-react';
import { AdminModal } from '../../components/common/AdminModal';
import {
  ecsApi,
  TraceFlowApiError,
  type EcsGovernanceMember,
  type EcsInventoryItem,
} from '../../services/api/apiClient';
import type { CanonicalRoleId } from '../../types';
import { EcsGitHubResourcePicker } from './EcsGitHubResourcePicker';

interface EcsFormModalProps {
  open: boolean;
  projectId: string;
  activeRoleId: CanonicalRoleId | null;
  primaryBranch: string | null;
  members: EcsGovernanceMember[];
  editingItem: EcsInventoryItem | null;
  onClose: () => void;
  onSaved: (saved: EcsInventoryItem) => void;
}

const ITEM_TYPE_OPTIONS = [
  { value: 'CODIGO_FUENTE', label: 'Código Fuente' },
  { value: 'DOCUMENTO_TECNICO', label: 'Documento Técnico' },
  { value: 'ESQUEMA_BD', label: 'Esquema de Base de Datos' },
  { value: 'SCRIPT_DESPLIEGUE', label: 'Script de Despliegue / CI' },
] as const;

export function EcsFormModal({
  open,
  projectId,
  activeRoleId,
  primaryBranch,
  members,
  editingItem,
  onClose,
  onSaved,
}: EcsFormModalProps) {
  const isEdit = Boolean(editingItem);
  const [code, setCode] = useState(editingItem?.code ?? '');
  const [name, setName] = useState(editingItem?.name ?? '');
  const [description, setDescription] = useState(editingItem?.description ?? '');
  const [itemType, setItemType] = useState(editingItem?.item_type ?? 'CODIGO_FUENTE');
  const [currentLibrary, setCurrentLibrary] = useState<'TRABAJO' | 'SOPORTE' | 'MAESTRA'>(
    editingItem?.current_library ?? 'TRABAJO',
  );
  const [filePath, setFilePath] = useState(editingItem?.file_path ?? '');
  const [targetBranch, setTargetBranch] = useState(editingItem?.target_branch ?? primaryBranch ?? 'main');
  const [resourceKind, setResourceKind] = useState<'FILE' | 'DIRECTORY'>(
    editingItem?.resource_kind ?? 'FILE',
  );
  const [authorId, setAuthorId] = useState<string>(editingItem?.author_id ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isEdit && code.trim().length < 3) {
      setError('El código del ECS debe tener al menos 3 caracteres.');
      return;
    }
    if (name.trim().length < 3) {
      setError('El nombre descriptivo del ECS debe tener al menos 3 caracteres.');
      return;
    }
    if (!filePath.trim()) {
      setError('Selecciona o ingresa una ruta válida del repositorio GitHub.');
      return;
    }

    try {
      setSubmitting(true);
      const saved = isEdit
        ? (
            await ecsApi.update(projectId, editingItem!.id, {
              name: name.trim(),
              description: description.trim(),
              itemType,
              filePath: filePath.trim(),
              targetBranch: targetBranch.trim() || undefined,
              resourceKind,
              authorId: authorId || null,
            })
          ).data
        : (
            await ecsApi.create(projectId, {
              code: code.trim(),
              name: name.trim(),
              description: description.trim() || undefined,
              itemType,
              currentLibrary,
              filePath: filePath.trim(),
              targetBranch: targetBranch.trim() || undefined,
              resourceKind,
              authorId: authorId || undefined,
            })
          ).data;
      onSaved(saved);
    } catch (err) {
      setError(
        err instanceof TraceFlowApiError
          ? err.message
          : 'No fue posible guardar el Elemento de Configuración en PostgreSQL.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminModal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={isEdit ? `Editar y vincular ECS · ${editingItem?.code}` : 'Registrar Elemento de Configuración (ECS)'}
      subtitle="Gestión controlada con auditoría SHA-256 y protección de versiones ECN"
      error={error}
      maxWidthClass="max-w-3xl"
      closedBy={submitting ? 'none' : 'closerequest'}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {isEdit && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2">
            <Lock className="size-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Versión registrada: {editingItem?.registered_version} · Biblioteca: {editingItem?.current_library}
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Las versiones controladas y promociones entre librerías están protegidas; solo evolucionan mediante RFC/ECN y Check-In formal.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="ecs-code-input" className="block text-xs font-semibold text-gray-700 mb-1">
              Código único de ECS <span className="text-red-600">*</span>
            </label>
            <input
              id="ecs-code-input"
              data-testid="input-ecs-code"
              type="text"
              value={code}
              disabled={isEdit || submitting}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Ej. SRC-AUTH-JWT.ts"
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-xs font-mono disabled:bg-gray-100"
            />
          </div>

          <div>
            <label htmlFor="ecs-type-select" className="block text-xs font-semibold text-gray-700 mb-1">
              Tipo de Elemento <span className="text-red-600">*</span>
            </label>
            <select
              id="ecs-type-select"
              data-testid="select-ecs-type"
              value={itemType}
              disabled={submitting}
              onChange={(e) => setItemType(e.target.value)}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs"
            >
              {ITEM_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
              {!ITEM_TYPE_OPTIONS.some((o) => o.value === itemType) && (
                <option value={itemType}>{itemType}</option>
              )}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="ecs-name-input" className="block text-xs font-semibold text-gray-700 mb-1">
            Nombre descriptivo <span className="text-red-600">*</span>
          </label>
          <input
            id="ecs-name-input"
            data-testid="input-ecs-name"
            type="text"
            value={name}
            disabled={submitting}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. Servicio de autenticación JWT y rotación de llaves"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="ecs-library-select" className="block text-xs font-semibold text-gray-700 mb-1">
              Biblioteca SCM {isEdit ? '(Inmutable sin ECN)' : '(Inicial)'}
            </label>
            <select
              id="ecs-library-select"
              value={currentLibrary}
              disabled={isEdit || activeRoleId !== 'PU-05' || submitting}
              onChange={(e) => setCurrentLibrary(e.target.value as 'TRABAJO' | 'SOPORTE' | 'MAESTRA')}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs disabled:bg-gray-100"
            >
              <option value="TRABAJO">TRABAJO (Trabajo / Desarrollo)</option>
              <option value="SOPORTE">SOPORTE (Soporte / QA · solo PU-05)</option>
              <option value="MAESTRA">MAESTRA (Maestra / Producción · solo PU-05)</option>
            </select>
          </div>

          <div>
            <label htmlFor="ecs-author-select" className="block text-xs font-semibold text-gray-700 mb-1">
              Responsable interno del ECS
            </label>
            <select
              id="ecs-author-select"
              data-testid="select-ecs-author"
              value={authorId}
              disabled={submitting}
              onChange={(e) => setAuthorId(e.target.value)}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">Asignar automáticamente / Actual</option>
              {members
                .filter((m) => m.accountActive && m.membershipActive)
                .map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name} ({m.code} · {m.profiles.join(', ')})
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="ecs-desc-input" className="block text-xs font-semibold text-gray-700 mb-1">
            Descripción técnica
          </label>
          <textarea
            id="ecs-desc-input"
            rows={2}
            value={description}
            disabled={submitting}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Alcance funcional del archivo o componente bajo control..."
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-xs"
          />
        </div>

        <EcsGitHubResourcePicker
          projectId={projectId}
          selectedBranch={targetBranch}
          selectedPath={filePath}
          onSelect={(sel) => {
            setFilePath(sel.filePath);
            setTargetBranch(sel.targetBranch);
            setResourceKind(sel.resourceKind);
          }}
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="ecs-filepath-input" className="block text-xs font-semibold text-gray-700 mb-1">
              Ruta GitHub vinculada <span className="text-red-600">*</span>
            </label>
            <input
              id="ecs-filepath-input"
              data-testid="input-ecs-filepath"
              type="text"
              value={filePath}
              disabled={submitting}
              onChange={(e) => setFilePath(e.target.value)}
              placeholder="src/auth/jwt.service.ts"
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-xs font-mono"
            />
          </div>

          <div>
            <label htmlFor="ecs-kind-select" className="block text-xs font-semibold text-gray-700 mb-1">
              Tipo de recurso ({targetBranch})
            </label>
            <select
              id="ecs-kind-select"
              value={resourceKind}
              disabled={submitting}
              onChange={(e) => setResourceKind(e.target.value as 'FILE' | 'DIRECTORY')}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs"
            >
              <option value="FILE">Archivo (FILE)</option>
              <option value="DIRECTORY">Directorio (DIRECTORY)</option>
            </select>
          </div>
        </div>

        <div className="rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex items-center gap-2">
          <ShieldAlert className="size-4 text-indigo-600 shrink-0" />
          <span>
            Rama asociada: <strong className="font-mono text-slate-900">{targetBranch || '—'}</strong>. Si cambias la ruta de un ECS existente, se archivará un evento MOVE en <code className="font-mono">config_item_path_history</code>.
          </span>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting}
            data-testid="btn-submit-ecs"
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="size-3.5" />
            {submitting ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Registrar ECS'}
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
