/**
 * Adaptador Unificado de Servicios: Mock Local vs API Backend Real NestJS
 * Controlado mediante la variable VITE_SERVICE_MODE ('mock' | 'api')
 */
import {
  SERVICE_MODE,
  authApi,
  projectsApi,
  rfcsApi,
  adminApi,
  organizationsApi,
} from './apiClient';
import { authService } from '../auth.service';
import { projectService } from '../project.service';
import { rfcService } from '../rfc.service';
import type { User, UserAccount, CanonicalRoleId, RFC, CreateRfcDTO } from '../../types';
import { mapRfcWorkflowDetail } from './rfcWorkflowMapper';

export const serviceMode = SERVICE_MODE;

export const traceFlowAdapter = {
  getMode(): 'mock' | 'api' {
    return SERVICE_MODE;
  },

  isApiMode(): boolean {
    return SERVICE_MODE === 'api';
  },

  // Flujo 1: Autenticación
  auth: {
    async login(email: string, password: string, requestedRoleId?: CanonicalRoleId) {
      if (SERVICE_MODE === 'api') {
        const res = await authApi.login(email, password, requestedRoleId);
        return res.user;
      }
      // Modo Mock local
      const res = await authService.authenticate(email, password, requestedRoleId);
      return res.sessionUser;
    },

    async getMe() {
      if (SERVICE_MODE === 'api') {
        const res = await authApi.getMe();
        return res.user;
      }
      const session = authService.validatePersistedSession();
      return session ? session.user : null;
    },

    async logout() {
      if (SERVICE_MODE === 'api') {
        await authApi.logout();
      }
      authService.logout();
    },
  },

  // Flujo 2: Proyectos (Multitenant)
  projects: {
    async getAll(user?: UserAccount | User): Promise<any[]> {
      if (SERVICE_MODE === 'api') {
        const res = await projectsApi.getProjects();
        return res.data;
      }
      return projectService.getAll(user);
    },

    async getById(id: string, user?: UserAccount | User): Promise<any | undefined> {
      if (SERVICE_MODE === 'api') {
        const res = await projectsApi.getProjectById(id);
        return res.data;
      }
      return projectService.getById(id, user);
    },

    async create(dto: any): Promise<any> {
      if (SERVICE_MODE === 'api') {
        const res = await projectsApi.createProject(dto);
        return res.data;
      }
      throw new Error('Creación no soportada en modo offline.');
    },

    async getSetup(id: string): Promise<any> {
      if (SERVICE_MODE === 'api') {
        const res = await projectsApi.getProjectSetup(id);
        return res.data;
      }
      return null;
    },
  },

  // Flujo 3: Solicitudes de Cambio (RFCs)
  rfcs: {
    async getRfcs(projectId?: string): Promise<RFC[]> {
      if (SERVICE_MODE === 'api') {
        const res = await rfcsApi.getRfcs(projectId);
        return (res.data || []).map((r: any) => ({
          id: r.id,
          code: r.code,
          projectId: r.project_id || r.projectId || '',
          projectName: r.project_name || r.project_code || r.project_id || '',
          title: r.title,
          description: r.description,
          justification: r.justification,
          proposedSolution: r.proposed_solution || undefined,
          priority: r.priority || 'MEDIA',
          category: r.category || 'CORRECTIVO',
          classification: r.classification === 'PENDIENTE' ? undefined : r.classification,
          affectedEcsId: r.target_ecs_id || r.affectedEcsId || '',
          affectedEcsName: r.target_ecs_name || r.target_ecs_code || r.target_ecs_id || '',
          status: r.status || 'REGISTRADA',
          requesterId: r.requested_by || r.requesterId || '',
          requesterName: r.requester_name || r.requesterName || r.requester_code || 'Solicitante',
          impactAnalysisId: r.impact_assessment_id || r.impact_assessment?.id || undefined,
          observations: r.observations || undefined,
          rejectionReason: r.rejection_reason || undefined,
          createdAt: r.created_at || r.createdAt || new Date().toISOString(),
          updatedAt: r.updated_at || r.updatedAt || new Date().toISOString(),
          attachments: r.attachments || [],
        }));
      }
      return rfcService.getAll(projectId);
    },

    async getRfcById(id: string): Promise<RFC | undefined> {
      if (SERVICE_MODE === 'api') {
        const res = await rfcsApi.getRfcById(id);
        return mapRfcWorkflowDetail(res.data).rfc;
      }
      return rfcService.getById(id);
    },

    async createRfc(dto: CreateRfcDTO, user: User): Promise<RFC> {
      if (SERVICE_MODE === 'api') {
        const res = await rfcsApi.createRfc({
          projectId: dto.projectId,
          targetEcsId: dto.affectedEcsId,
          title: dto.title,
          description: dto.description,
          justification: dto.justification,
          priority: dto.priority,
        });
        const serverRfc = res.data;
        const hydrated: RFC = {
          id: serverRfc.id,
          code: serverRfc.code,
          projectId: serverRfc.project_id || serverRfc.project_code || dto.projectId,
          projectName: serverRfc.project_name || dto.projectId,
          title: serverRfc.title,
          description: serverRfc.description,
          justification: serverRfc.justification,
          proposedSolution: dto.proposedSolution,
          priority: serverRfc.priority,
          category: dto.category || 'CORRECTIVO',
          affectedEcsId: serverRfc.target_ecs_id,
          affectedEcsName: serverRfc.target_ecs_name || serverRfc.target_ecs_code || dto.affectedEcsId,
          status: serverRfc.status || 'REGISTRADA',
          requesterId: user.id,
          requesterName: user.fullName,
          createdAt: serverRfc.created_at || new Date().toISOString(),
          updatedAt: serverRfc.updated_at || new Date().toISOString(),
          attachments: dto.attachments || [],
        };
        return hydrated;
      }
      return rfcService.create(dto, user);
    },
  },

  // Flujo 4: Administración del Sistema (PU-08)
  admin: adminApi,
  organizations: organizationsApi,
};
