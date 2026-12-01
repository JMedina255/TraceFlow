import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  FolderGit2,
  ArrowLeft,
  ShieldAlert,
  ShieldCheck,
  Save,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import {
  projectsApi,
  organizationsApi,
  type OrganizationRecord,
} from '../../services/api/apiClient';

export const ProjectCreateWizard: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser, activeRoleId } = useAuthStore();

  // Verificación estricta de autorización (SoD: PU-09 + canCreateProjects)
  const isAuthorized = useMemo(() => {
    return activeRoleId === 'PU-09' && Boolean(currentUser?.canCreateProjects);
  }, [activeRoleId, currentUser]);

  // Estado del formulario
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [loadingOrgs, setLoadingOrgs] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<any | null>(null);

  const [form, setForm] = useState({
    organizationId: '',
    code: '',
    projectKey: '',
    name: '',
    clientName: '',
    description: '',
  });

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Cargar organizaciones disponibles para el usuario
  useEffect(() => {
    let isMounted = true;
    const loadOrgs = async () => {
      setLoadingOrgs(true);
      try {
        const res = await organizationsApi.getOrganizations();
        if (isMounted) {
          const orgList = res.data || [];
          setOrganizations(orgList);
          // Seleccionar por defecto la primera organización activa
          const defaultOrg = orgList.find((o) => o.status === 'ACTIVE') || orgList[0];
          if (defaultOrg) {
            setForm((prev) => ({ ...prev, organizationId: defaultOrg.id }));
          }
        }
      } catch (err: any) {
        console.error('Error al cargar organizaciones:', err);
        if (isMounted) {
          setSubmitError(
            'No fue posible obtener el listado de organizaciones institucionales. Asegúrese de que el backend esté conectado a PostgreSQL.'
          );
        }
      } finally {
        if (isMounted) setLoadingOrgs(false);
      }
    };

    if (isAuthorized) {
      loadOrgs();
    }
    return () => {
      isMounted = false;
    };
  }, [isAuthorized]);

  // Validaciones en cliente
  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!form.organizationId) {
      errors.organizationId = 'Debe seleccionar una organización propietaria.';
    }

    const codeRegex = /^[A-Z0-9_-]+$/;
    if (!form.code.trim()) {
      errors.code = 'El código del proyecto es obligatorio.';
    } else if (form.code.trim().length < 3) {
      errors.code = 'El código debe tener al menos 3 caracteres.';
    } else if (form.code.trim().length > 30) {
      errors.code = 'El código no puede exceder 30 caracteres.';
    } else if (!codeRegex.test(form.code.trim())) {
      errors.code = 'Solo se admiten mayúsculas, números, guiones y guiones bajos (ej. PRJ-004).';
    }

    if (!form.projectKey.trim()) {
      errors.projectKey = 'La clave nemotécnica es obligatoria.';
    } else if (form.projectKey.trim().length < 2) {
      errors.projectKey = 'La clave debe tener al menos 2 caracteres.';
    } else if (form.projectKey.trim().length > 30) {
      errors.projectKey = 'La clave no puede exceder 30 caracteres.';
    } else if (!codeRegex.test(form.projectKey.trim())) {
      errors.projectKey = 'Solo se admiten mayúsculas, números y guiones (ej. CORE).';
    }

    if (!form.name.trim()) {
      errors.name = 'El nombre del proyecto es obligatorio.';
    } else if (form.name.trim().length < 3) {
      errors.name = 'El nombre debe tener al menos 3 caracteres.';
    } else if (form.name.trim().length > 120) {
      errors.name = 'El nombre no puede exceder 120 caracteres.';
    }

    if (!form.clientName.trim()) {
      errors.clientName = 'El cliente o entidad destinataria es obligatorio.';
    } else if (form.clientName.trim().length > 120) {
      errors.clientName = 'El nombre del cliente no puede exceder 120 caracteres.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!validateForm()) {
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        organizationId: form.organizationId,
        code: form.code.trim().toUpperCase(),
        projectKey: form.projectKey.trim().toUpperCase(),
        name: form.name.trim(),
        clientName: form.clientName.trim(),
        description: form.description.trim() || undefined,
      };

      const res = await projectsApi.createProject(payload);
      setSuccessData(res.data);
    } catch (err: any) {
      console.error('Error al registrar proyecto:', err);
      // Extraer mensaje descriptivo
      if (err.statusCode === 409 || err.status === 409) {
        setSubmitError(
          `Conflicto de unicidad: ${err.message || 'Ya existe un proyecto con ese código o clave nemotécnica. Modifique los identificadores.'}`
        );
      } else if (err.statusCode === 403 || err.status === 403) {
        setSubmitError(
          `Acceso denegado (SoD): ${err.message || 'No posee permisos para registrar proyectos en esta organización.'}`
        );
      } else {
        setSubmitError(err.message || 'Error inesperado al crear el proyecto en el servidor.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Vista cuando el usuario no está formalmente autorizado
  if (!isAuthorized) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4 space-y-6">
        <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-center shadow-sm">
          <ShieldAlert className="w-12 h-12 text-red-500 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-red-900 tracking-tight">
            Acceso Restringido por Política de Segregación de Funciones (SoD)
          </h2>
          <p className="text-sm text-red-700 mt-2 max-w-lg mx-auto">
            La creación e inicialización metodológica de proyectos está reservada exclusivamente para usuarios operando con el rol canónico <strong>Jefe de Proyecto (PU-09)</strong> y con autorización formal expresa (<code>can_create_projects = true</code>).
          </p>

          <div className="mt-4 p-3 bg-white/70 border border-red-200 rounded-md text-xs text-left max-w-md mx-auto space-y-1">
            <p><strong>Rol activo:</strong> {activeRoleId || 'Ninguno'}</p>
            <p><strong>Usuario:</strong> {currentUser?.fullName} ({currentUser?.code})</p>
            <p><strong>Autorización PU-09:</strong> {currentUser?.canCreateProjects ? 'Sí' : 'No concedida'}</p>
          </div>

          <div className="mt-6">
            <Link
              to="/projects"
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-md shadow-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> Volver al Directorio de Proyectos
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Vista de éxito tras la creación
  if (successData) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4 space-y-6">
        <div className="p-8 bg-emerald-50 border border-emerald-200 rounded-xl text-center shadow-sm space-y-4">
          <CheckCircle2 className="w-16 h-16 text-emerald-600 mx-auto" />
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
              ESTADO BORRADOR REGISTRADO
            </span>
            <h2 className="text-2xl font-bold text-emerald-900 mt-2 tracking-tight">
              ¡Proyecto Inicializado Exitosamente!
            </h2>
            <p className="text-sm text-emerald-700 mt-1 max-w-lg mx-auto">
              El proyecto <strong>{successData.code}</strong> — <em>{successData.name}</em> ha sido persistido en la base de datos PostgreSQL en estado <strong>BORRADOR</strong>.
            </p>
          </div>

          <div className="p-4 bg-white border border-emerald-200 rounded-lg text-xs text-left max-w-md mx-auto space-y-2">
            <div className="flex justify-between border-b border-gray-100 pb-1">
              <span className="text-gray-500">Código Oficial:</span>
              <span className="font-mono font-bold text-indigo-700">{successData.code}</span>
            </div>
            <div className="flex justify-between border-b border-gray-100 pb-1">
              <span className="text-gray-500">Clave Nemotécnica:</span>
              <span className="font-mono text-gray-800">{successData.project_key || successData.projectKey}</span>
            </div>
            <div className="flex justify-between border-b border-gray-100 pb-1">
              <span className="text-gray-500">Cliente:</span>
              <span className="font-medium text-gray-800">{successData.client_name || successData.clientName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Auditoría SHA-256:</span>
              <span className="font-mono text-emerald-700">PRJ_CREATED_DRAFT (Registrado)</span>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              to={`/projects/${successData.id}`}
              data-testid="btn-go-to-project"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md shadow-sm transition-colors"
            >
              <span>Ver Ficha del Proyecto</span>
            </Link>
            <Link
              to="/projects"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-md shadow-sm transition-colors"
            >
              <span>Volver al Directorio</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Navegación y Encabezado */}
      <div>
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-indigo-600 font-medium mb-3 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al Directorio de Proyectos
        </Link>

        <div className="flex items-center gap-3 border-b border-gray-200 pb-4">
          <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-indigo-700">
            <FolderGit2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
              Inicialización de Proyecto — MIMCP
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              Paso 1: Registro formal de datos generales y persistencia en estado BORRADOR.
            </p>
          </div>
        </div>
      </div>

      {/* Barra de Pasos de Inicialización Metodológica */}
      <div className="bg-white border border-gray-200 rounded-lg p-4 shadow-sm">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-bold text-indigo-700">
            <span className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xs">
              1
            </span>
            <span>Datos Generales (Borrador)</span>
          </div>

          <div className="h-0.5 flex-1 bg-gray-200 mx-3"></div>

          <div className="flex items-center gap-2 font-medium text-gray-400">
            <span className="w-6 h-6 rounded-full bg-gray-200 text-gray-600 flex items-center justify-center text-xs">
              2
            </span>
            <span>Equipo SCM (H02-B)</span>
          </div>

          <div className="h-0.5 flex-1 bg-gray-200 mx-3"></div>

          <div className="flex items-center gap-2 font-medium text-gray-400">
            <span className="w-6 h-6 rounded-full bg-gray-200 text-gray-600 flex items-center justify-center text-xs">
              3
            </span>
            <span>Metodología y WBS (H02-B)</span>
          </div>

          <div className="h-0.5 flex-1 bg-gray-200 mx-3"></div>

          <div className="flex items-center gap-2 font-medium text-gray-400">
            <span className="w-6 h-6 rounded-full bg-gray-200 text-gray-600 flex items-center justify-center text-xs">
              4
            </span>
            <span>Aprobación Final</span>
          </div>
        </div>
      </div>

      {/* Alerta de Error de Envío */}
      {submitError && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <h3 className="text-sm font-bold text-red-800">No fue posible registrar el proyecto</h3>
            <p className="text-xs text-red-700 mt-0.5">{submitError}</p>
          </div>
        </div>
      )}

      {/* Formulario Paso 1 */}
      <form onSubmit={handleSubmit} className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm space-y-6">
        <div className="border-b border-gray-100 pb-4">
          <h2 className="text-base font-bold text-gray-900">
            Paso 1: Identificación y Datos Generales del Proyecto
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Ingrese los identificadores unívocos, la organización de pertenencia y los detalles del cliente destinatario.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Organización Propietaria (DA-02) */}
          <div className="md:col-span-2">
            <label htmlFor="organizationId" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Organización Propietaria (DA-02) <span className="text-red-500">*</span>
            </label>
            {loadingOrgs ? (
              <div className="text-xs text-gray-400 py-2">Cargando organizaciones...</div>
            ) : (
              <select
                id="organizationId"
                data-testid="select-organization"
                value={form.organizationId}
                onChange={(e) => setForm({ ...form, organizationId: e.target.value })}
                className={`w-full text-sm border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  fieldErrors.organizationId ? 'border-red-400 bg-red-50' : 'border-gray-300'
                }`}
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.code}) — {org.status}
                  </option>
                ))}
              </select>
            )}
            {fieldErrors.organizationId && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.organizationId}</p>
            )}
          </div>

          {/* Código del Proyecto */}
          <div>
            <label htmlFor="code" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Código del Proyecto <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              id="code"
              data-testid="input-project-code"
              placeholder="Ej. PRJ-004 o PRJ-SISTEMA"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              className={`w-full font-mono text-sm border rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 uppercase ${
                fieldErrors.code ? 'border-red-400 bg-red-50' : 'border-gray-300'
              }`}
            />
            <p className="text-[11px] text-gray-400 mt-1">
              3 a 30 caracteres. Letras mayúsculas, números y guiones. Debe ser unívoco.
            </p>
            {fieldErrors.code && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.code}</p>
            )}
          </div>

          {/* Clave Nemotécnica */}
          <div>
            <label htmlFor="projectKey" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Clave Nemotécnica <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              id="projectKey"
              data-testid="input-project-key"
              placeholder="Ej. CORE, PAGO, CRM"
              value={form.projectKey}
              onChange={(e) => setForm({ ...form, projectKey: e.target.value.toUpperCase() })}
              className={`w-full font-mono text-sm border rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 uppercase ${
                fieldErrors.projectKey ? 'border-red-400 bg-red-50' : 'border-gray-300'
              }`}
            />
            <p className="text-[11px] text-gray-400 mt-1">
              2 a 30 caracteres. Se utilizará como prefijo para elementos de configuración e ítems de trabajo.
            </p>
            {fieldErrors.projectKey && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.projectKey}</p>
            )}
          </div>

          {/* Nombre del Proyecto */}
          <div className="md:col-span-2">
            <label htmlFor="name" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Nombre Oficial del Proyecto <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              id="name"
              data-testid="input-project-name"
              placeholder="Ej. Sistema Integral de Trazabilidad y Gestión de Cambios SCM"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={`w-full text-sm border rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                fieldErrors.name ? 'border-red-400 bg-red-50' : 'border-gray-300'
              }`}
            />
            {fieldErrors.name && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.name}</p>
            )}
          </div>

          {/* Cliente / Entidad Destinataria */}
          <div className="md:col-span-2">
            <label htmlFor="clientName" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Cliente o Entidad Destinataria <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              id="clientName"
              data-testid="input-project-client"
              placeholder="Ej. Banco Nacional de Crédito o Gerencia de Operaciones"
              value={form.clientName}
              onChange={(e) => setForm({ ...form, clientName: e.target.value })}
              className={`w-full text-sm border rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                fieldErrors.clientName ? 'border-red-400 bg-red-50' : 'border-gray-300'
              }`}
            />
            {fieldErrors.clientName && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.clientName}</p>
            )}
          </div>

          {/* Descripción */}
          <div className="md:col-span-2">
            <label htmlFor="description" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Descripción y Alcance Preliminar (Opcional)
            </label>
            <textarea
              id="description"
              data-testid="textarea-project-description"
              rows={3}
              placeholder="Describa brevemente los objetivos, límites del sistema y expectativas del proyecto..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full text-sm border border-gray-300 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Nota informativa de SoD y Auditoría */}
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-800">
              Gobernanza y Trazabilidad Inmutable (SHA-256)
            </p>
            <p className="text-[11px] mt-0.5">
              Al guardar, se emitirá un evento inmutable en el libro mayor de auditoría (<code>PRJ_CREATED_DRAFT</code>). El proyecto quedará vinculado automáticamente al Jefe de Proyecto creador con aislamiento multitenant.
            </p>
          </div>
        </div>

        {/* Botones de Acción */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
          <button
            type="button"
            onClick={() => navigate('/projects')}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-md transition-colors"
          >
            Cancelar
          </button>

          <button
            type="submit"
            data-testid="btn-submit-create-project"
            disabled={submitting || loadingOrgs}
            className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md shadow-sm transition-colors disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{submitting ? 'Guardando en PostgreSQL...' : 'Guardar como Borrador (Paso 1)'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
