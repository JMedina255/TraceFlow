import React, { useState, useEffect, useMemo, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  GitBranch,
  Bell,
  LogOut,
  FolderGit2,
  Menu,
  X,
  ChevronDown,
  Check,
  Shield,
  Briefcase,
  Layers
} from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useRfcStore } from '../../store/useRfcStore';
import { CANONICAL_ROLES } from '../../types';
import { confirmPendingEditExit, PendingEditContext } from './PendingEditContext';

interface TopbarProps {
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export const Topbar: React.FC<TopbarProps> = ({ onToggleSidebar, isSidebarOpen }) => {
  const navigate = useNavigate();
  const pendingEdit = useContext(PendingEditContext);
  const {
    currentUser,
    activeRoleId,
    logout
  } = useAuthStore();

  const { projects, activeProject, setActiveProject } = useProjectStore();
  const { getRfcsByProject } = useRfcStore();

  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showProjectMenu, setShowProjectMenu] = useState(false);

  // Filtrar proyectos según los asignados a la cuenta del usuario actual (Aislamiento de acceso)
  const isSystemAdmin = activeRoleId === 'PU-08';
  const authorizedProjects = useMemo(() => {
    if (isSystemAdmin) return [];
    const assigned = currentUser?.assignedProjectIds || [];
    return projects.filter((p) =>
      assigned.length === 0 || assigned.includes(p.id) || assigned.includes(p.code)
    );
  }, [isSystemAdmin, projects, currentUser?.assignedProjectIds]);

  // Asegurar que el proyecto activo pertenezca a los proyectos autorizados del usuario
  useEffect(() => {
    if (!isSystemAdmin && authorizedProjects.length > 0 && activeProject && !authorizedProjects.some((p) => p.id === activeProject.id)) {
      setActiveProject(authorizedProjects[0].id);
    }
  }, [isSystemAdmin, authorizedProjects, activeProject, setActiveProject]);

  // Cerrar menús emergentes de barra superior con Escape
  useEffect(() => {
    if (!showNotifications && !showUserMenu && !showProjectMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNotifications(false);
        setShowUserMenu(false);
        setShowProjectMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showNotifications, showUserMenu, showProjectMenu]);

  // Derivar notificaciones contextuales del proyecto activo
  const projectRfcs = !isSystemAdmin && activeProject ? getRfcsByProject(activeProject.id) : [];
  const pendingRfcs = projectRfcs.filter((r) =>
    ['REGISTRADA', 'EN_ANALISIS_TECNICO', 'EN_EVALUACION', 'EN_PRUEBAS'].includes(r.status)
  );

  const handleLogout = () => {
    if (pendingEdit?.hasPending() && !confirmPendingEditExit()) return;
    pendingEdit?.setPending(false);
    logout();
    navigate('/login');
  };

  const activeRoleDef = activeRoleId ? CANONICAL_ROLES[activeRoleId] : null;

  return (
    <header className="h-16 bg-upt-institutional border-b border-upt-primary/60 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 select-none shadow-sm">
      {/* Lado Izquierdo: Menú Hamburguesa + Marca + Selector de Proyecto */}
      <div className="flex items-center space-x-3 sm:space-x-4">
        {/* Botón Toggle Sidebar */}
        <button
          onClick={onToggleSidebar}
          className="p-2 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-upt-bright cursor-pointer"
          title={isSidebarOpen ? 'Colapsar menú lateral' : 'Expandir menú lateral'}
          aria-label="Toggle navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Identidad Institucional */}
        <div className="flex items-center gap-2.5">
          <div className="bg-upt-bright text-white p-1.5 rounded-lg shadow-sm">
            <GitBranch className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-tight text-white">TraceFlow SCM</span>
              <span className="hidden md:inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded bg-upt-primary text-blue-100 border border-white/20">
                ÉXODO S.A.C.
              </span>
            </div>
            <p className="text-[10px] text-blue-200 hidden sm:block">Control de Configuración de Software</p>
          </div>
        </div>

        {/* Separador */}
        <div className="hidden lg:block h-6 w-px bg-white/20 mx-1" />

        {/* Selector Interactivo de Proyecto Activo (o Contexto Global para PU-08) */}
        {isSystemAdmin ? (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-upt-primary/70 border border-white/15 text-xs text-white">
            <Shield className="w-3.5 h-3.5 text-upt-yellow shrink-0" />
            <span className="font-medium">Ámbito Global de Plataforma</span>
          </div>
        ) : (
        <div className="relative">
          <button
            onClick={() => setShowProjectMenu(!showProjectMenu)}
            className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-upt-primary/70 border border-white/15 hover:border-white/30 text-xs transition-colors cursor-pointer text-left focus:outline-none focus:ring-2 focus:ring-upt-bright text-white"
            title="Cambiar proyecto activo (restringido a proyectos autorizados)"
          >
            <FolderGit2 className="w-3.5 h-3.5 text-upt-yellow shrink-0" />
            <div className="hidden sm:block">
              <span className="text-blue-200 text-[11px] mr-1">Proyecto:</span>
              <span className="font-medium text-white truncate max-w-[140px] inline-block align-bottom">
                {activeProject?.name || 'Sin proyecto'}
              </span>
            </div>
            <span className="font-mono text-[10px] text-blue-100 bg-upt-institutional px-1 py-0.5 rounded border border-white/10">
              {activeProject?.code || 'N/A'}
            </span>
            <ChevronDown className="w-3 h-3 text-blue-200" />
          </button>

          {/* Menú Desplegable de Selección de Proyecto */}
          {showProjectMenu && (
            <div className="absolute left-0 mt-2 w-72 bg-upt-surface border border-upt-border rounded-xl shadow-xl p-2 z-50 text-upt-text">
              <div className="px-2 py-1.5 border-b border-upt-border mb-1 text-[11px] font-semibold text-upt-text-secondary uppercase tracking-wider flex items-center justify-between">
                <span>Proyectos Autorizados</span>
                <span className="font-mono text-[10px] bg-upt-bg px-1.5 py-0.5 rounded">
                  {authorizedProjects.length} asignados
                </span>
              </div>
              <div className="space-y-1">
                {authorizedProjects.map((proj) => {
                  const isSelected = proj.id === activeProject?.id;
                  return (
                    <button
                      key={proj.id}
                      onClick={() => {
                        setActiveProject(proj.id);
                        setShowProjectMenu(false);
                      }}
                      className={`w-full flex items-center justify-between p-2 rounded-lg text-xs transition-colors text-left cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 text-upt-primary border border-upt-bright/40 font-medium'
                          : 'text-upt-text hover:bg-upt-bg'
                      }`}
                    >
                      <div className="truncate">
                        <div className="font-medium text-upt-text flex items-center gap-1.5">
                          <span>{proj.name}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-upt-bright" />}
                        </div>
                        <div className="text-[10px] text-upt-muted mt-0.5 truncate">
                          Cliente: {proj.client}
                        </div>
                      </div>
                      <span className="font-mono text-[10px] text-upt-text-secondary bg-upt-bg px-1.5 py-0.5 rounded shrink-0 ml-2">
                        {proj.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        )}
      </div>

      {/* Lado Derecho: Notificaciones + Perfil de Sesión */}
      <div className="flex items-center space-x-2 sm:space-x-3">
        {/* Notificaciones Reales del Proyecto */}
        <div className="relative">
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="relative p-2 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-upt-bright cursor-pointer"
            title="Alertas de flujo del proyecto activo"
            aria-label="Abrir panel de notificaciones"
          >
            <Bell className="w-4 h-4" />
            {pendingRfcs.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-upt-yellow ring-2 ring-upt-institutional" />
            )}
          </button>

          {/* Popover de Notificaciones */}
          {showNotifications && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-upt-surface border border-upt-border rounded-xl shadow-xl p-4 z-50 text-upt-text">
              <div className="flex items-center justify-between pb-3 border-b border-upt-border mb-3">
                <div className="flex items-center gap-2">
                  <h4 className="font-semibold text-sm text-upt-text">Alertas del Proyecto</h4>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                    {pendingRfcs.length} pendientes
                  </span>
                </div>
                <button
                  onClick={() => setShowNotifications(false)}
                  className="text-upt-muted hover:text-upt-text text-xs cursor-pointer p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {pendingRfcs.length > 0 ? (
                  pendingRfcs.map((r) => (
                    <div
                      key={r.id}
                      className="p-2.5 rounded-lg border bg-upt-bg/50 border-upt-border text-upt-text text-xs"
                    >
                      <div className="flex items-center justify-between font-medium">
                        <span className="text-upt-primary font-mono text-[11px] font-bold">{r.code}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-upt-secondary border border-blue-200">
                          {r.status}
                        </span>
                      </div>
                      <p className="mt-1 text-upt-text-secondary leading-snug line-clamp-2">{r.title}</p>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-upt-muted py-4 text-center">
                    No hay solicitudes pendientes de atención en este proyecto.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Separador */}
        <div className="h-6 w-px bg-white/20" />

        {/* Perfil de Usuario y Sesión Activa */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowUserMenu(!showUserMenu)}
            className="flex items-center gap-2.5 p-1.5 sm:px-2.5 rounded-lg hover:bg-white/10 transition-colors text-left focus:outline-none focus:ring-2 focus:ring-upt-bright cursor-pointer"
            aria-label="Menú de perfil y sesión de usuario"
            aria-expanded={showUserMenu}
          >
            <div className="w-8 h-8 rounded-full bg-upt-bright border border-white/30 flex items-center justify-center font-bold text-xs text-white shrink-0">
              {currentUser?.fullName.charAt(0) || 'U'}
            </div>

            <div className="hidden md:block">
              <p className="text-xs font-semibold text-white leading-tight">
                {currentUser?.fullName || 'Sesión no iniciada'}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10px] text-blue-200 truncate max-w-[150px]">
                  {activeRoleDef?.label || currentUser?.roleLabel || 'Sin rol activo'}
                </span>
              </div>
            </div>

            <ChevronDown className="w-3.5 h-3.5 text-blue-200 hidden sm:block" />
          </button>

          {/* Menú Desplegable Informativo de Cuenta y Cierre de Sesión */}
          {showUserMenu && currentUser && (
            <div className="absolute right-0 mt-2 w-80 bg-upt-surface border border-upt-border rounded-xl shadow-xl p-3 z-50 text-upt-text">
              {/* Información de Identidad */}
              <div className="pb-3 border-b border-upt-border mb-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold text-upt-muted tracking-wider">
                    Identidad Corporativa
                  </span>
                  <span className="text-[10px] text-upt-primary font-mono font-semibold">
                    {currentUser.organization || 'ÉXODO S.A.C.'}
                  </span>
                </div>
                <p className="text-xs font-bold text-upt-text mt-1">{currentUser.fullName}</p>
                <p className="text-[11px] text-upt-muted font-mono">{currentUser.email}</p>
                {(currentUser.cargo || currentUser.position) && (
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-upt-text-secondary">
                    <Briefcase className="w-3 h-3 text-upt-muted shrink-0" />
                    <span>{currentUser.cargo || currentUser.position}</span>
                  </div>
                )}
              </div>

              {/* Rol Efectivo en Sesión Actual */}
              <div className="py-2 px-2.5 bg-blue-50/60 rounded-lg border border-blue-200/70 mb-2.5 text-xs">
                <div className="flex items-center gap-1 text-[10px] font-bold text-upt-primary uppercase tracking-wider mb-1">
                  <Shield className="w-3 h-3 text-upt-bright shrink-0" />
                  <span>Perfil Activo en Sesión</span>
                </div>
                <div className="font-semibold text-upt-text text-xs">
                  {activeRoleDef?.label}
                </div>
                <p className="text-[10px] text-upt-muted mt-1 leading-snug">
                  Operando bajo la política de Segregación de Funciones (SoD).
                </p>
              </div>

              {/* Roles Asignados a la Cuenta */}
              <div className="pb-2.5 border-b border-upt-border mb-2.5">
                <div className="flex items-center justify-between mb-1 text-[10px] font-semibold text-upt-text-secondary">
                  <span className="flex items-center gap-1">
                    <Layers className="w-3 h-3 text-upt-muted" />
                    Roles autorizados en su cuenta:
                  </span>
                  <span className="font-mono text-upt-muted">
                    {currentUser.allowedRoleIds.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {currentUser.allowedRoleIds.map((rId) => {
                    const rDef = CANONICAL_ROLES[rId];
                    const isCurrent = rId === activeRoleId;
                    return (
                      <span
                        key={rId}
                        className={`text-[10px] px-2 py-0.5 rounded font-medium ${
                          isCurrent
                            ? 'bg-upt-institutional text-white font-bold'
                            : 'bg-upt-bg text-upt-text-secondary border border-upt-border'
                        }`}
                        title={rDef?.label}
                      >
                        {rDef?.label || rId}
                      </span>
                    );
                  })}
                </div>
                <p className="text-[10px] text-upt-muted mt-1.5 italic">
                  Para operar con otro de sus roles asignados, cierre sesión e inicie seleccionando dicho perfil.
                </p>
              </div>

              {/* Cerrar Sesión */}
              <div>
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs bg-red-50 text-red-700 hover:bg-red-100 transition-colors cursor-pointer font-medium border border-red-200"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Cerrar Sesión</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
