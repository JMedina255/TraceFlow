/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: PLANTILLA SCRUM STANDARD
 * Archivo: backend/src/modules/projects/mimcp/templates/scrum.template.ts
 * ============================================================================
 */
import type { MethodologyTemplateContract } from '../contracts/methodology-template.contract.js';

export const SCRUM_TEMPLATE: MethodologyTemplateContract = {
  id: 'tpl-scrum-standard-v1',
  code: 'SCRUM',
  name: 'Scrum Framework (Sprints de Tiempo Fijo y Entrega Incremental)',
  version: '1.0.0',
  category: 'AGIL',
  planningModel: 'TIMEBOXED_SPRINTS',
  description:
    'Marco de trabajo ágil iterativo e incremental basado en sprints de duración fija (1 a 4 semanas). Prioriza la entrega continua de valor, retrospectivas frecuentes y adaptación ágil ante cambios.',
  recommendedFor: [
    'Proyectos con requerimientos dinámicos o cambiantes',
    'Desarrollo de productos digitales e interfaces de usuario reactivas',
    'Equipos multidisciplinarios pequeños y medianos con alta cadencia de entrega',
  ],
  historicalMapping: 'SCRUM',
  defaultParameters: {
    sprintDurationWeeks: 2,
    totalCyclesEstimated: 6,
    requiresFormalCCB: false,
    defaultBranchingStrategy: 'GITHUB_FLOW',
    minTeamSize: 3,
    maxTeamSize: 9,
  },
  roles: [
    {
      roleIdentifier: 'PRODUCT_OWNER',
      roleName: 'Product Owner (Dueño del Producto)',
      description: 'Maximiza el valor del producto, gestiona y prioriza el Product Backlog y define criterios de aceptación.',
      isMandatory: true,
      suggestedScmProfile: 'PU-01',
      canBeShared: false,
      raciDefault: 'ACCOUNTABLE',
    },
    {
      roleIdentifier: 'SCRUM_MASTER',
      roleName: 'Scrum Master / Facilitador',
      description: 'Garantiza la adopción de Scrum, remueve impedimentos y vela por la cadencia de los eventos.',
      isMandatory: true,
      suggestedScmProfile: 'PU-09',
      canBeShared: false,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'TECH_LEAD',
      roleName: 'Líder Técnico / Arquitecto Ágil',
      description: 'Supervisa la arquitectura evolutiva, estándares de código y revisión técnica de Pull Requests.',
      isMandatory: true,
      suggestedScmProfile: 'PU-03',
      canBeShared: false,
      raciDefault: 'CONSULTED',
    },
    {
      roleIdentifier: 'DEVELOPER',
      roleName: 'Desarrollador de Software',
      description: 'Construye los incrementos de software terminados según la Definición de Hecho (DoD).',
      isMandatory: true,
      suggestedScmProfile: 'PU-06',
      canBeShared: true,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'QA_AUTOMATION',
      roleName: 'Especialista en Automatización QA',
      description: 'Diseña pruebas automatizadas de regresión y verifica la conformidad en cada Sprint.',
      isMandatory: false,
      suggestedScmProfile: 'PU-07',
      canBeShared: true,
      raciDefault: 'RESPONSIBLE',
    },
  ],
  phases: [
    {
      phaseCode: 'FASE-S0-INC',
      phaseName: 'Sprint 0: Inception y Arquitectura Base',
      description: 'Alineamiento inicial del equipo, creación del backlog prioritario, DoD y entorno CI/CD.',
      relativeOrder: 1,
      durationPercentage: 15,
      milestones: [
        {
          milestoneCode: 'M-DOD-READY',
          milestoneName: 'Definición de Hecho (DoD) y Backlog Inicial Aprobado',
          description: 'Hito de inicio formal: criterios de aceptación y entorno de desarrollo listos.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-PROD-BACKLOG', 'DEL-DOD-DOC'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-PROD-BACKLOG',
          deliverableName: 'Product Backlog Inicial Priorizado',
          description: 'Historias de usuario con criterios de aceptación e historias épicas.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/scrum/PRODUCT_BACKLOG.md',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-DOD-DOC',
          deliverableName: 'Acuerdo de Trabajo y Definición de Hecho (DoD)',
          description: 'Estándares de calidad y requisitos para considerar una historia completada.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/scrum/DEFINITION_OF_DONE.md',
          isBaselineItem: true,
        },
      ],
    },
    {
      phaseCode: 'FASE-DEV-SPR',
      phaseName: 'Sprints de Desarrollo e Incremento Continuo',
      description: 'Ciclos iterativos de 2 semanas donde se construyen y prueban incrementos de producto potencialmente desplegables.',
      relativeOrder: 2,
      durationPercentage: 70,
      milestones: [
        {
          milestoneCode: 'M-MID-RELEASE',
          milestoneName: 'Revisión Intermedia de Producto (Mid-Release)',
          description: 'Evaluación funcional del MVP ante los stakeholders al completar la mitad de los sprints.',
          isFormalGate: false,
          suggestedOffsetPercent: 50,
          requiredDeliverableCodes: ['DEL-SPRINT-INCR'],
        },
        {
          milestoneCode: 'M-SPRINTS-DONE',
          milestoneName: 'Conclusión de Sprints de Desarrollo',
          description: 'Todas las historias del alcance planificado construidas y probadas.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-SPRINT-INCR', 'DEL-SPRINT-TESTS'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-SPRINT-INCR',
          deliverableName: 'Incremento Funcional de Software',
          description: 'Código ejecutable verificado y desplegado en ambiente de pruebas.',
          candidateEcsType: 'CODIGO_FUENTE',
          suggestedPath: 'src/',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-SPRINT-TESTS',
          deliverableName: 'Batería de Pruebas Automatizadas de Regresión',
          description: 'Pruebas E2E y de integración asociadas al incremento.',
          candidateEcsType: 'CODIGO_FUENTE',
          suggestedPath: 'test/',
          isBaselineItem: false,
        },
      ],
    },
    {
      phaseCode: 'FASE-REL-HAR',
      phaseName: 'Hardening, Auditoría SCM y Cierre de Release',
      description: 'Estabilización final de la versión, verificación de seguridad, auditoría de configuración y despliegue a producción.',
      relativeOrder: 3,
      durationPercentage: 15,
      milestones: [
        {
          milestoneCode: 'M-RELEASE-TAG',
          milestoneName: 'Publicación Oficial de la Versión (Release Tag)',
          description: 'Línea base etiquetada y paquete desplegable transferido a producción.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-REL-NOTES', 'DEL-RETRO-REPORT'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-REL-NOTES',
          deliverableName: 'Notas de la Versión (Release Notes)',
          description: 'Resumen de características, correcciones y cambios respecto a la versión previa.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/releases/RELEASE_NOTES.md',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-RETRO-REPORT',
          deliverableName: 'Informe de Retrospectiva y Métricas Ágiles',
          description: 'Velocidad del equipo, lead time y oportunidades de mejora continua.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/scrum/RETROSPECTIVA_FINAL.md',
          isBaselineItem: false,
        },
      ],
    },
  ],
  suggestedDirectoryStructure: [
    'docs/scrum/',
    'docs/releases/',
    'backend/src/',
    'prototype/src/',
    'test/',
  ],
  suggestedEcs: [
    {
      ecsCode: 'ECS-APP-CORE',
      name: 'Código Aplicativo del Producto',
      type: 'CODIGO_FUENTE',
      defaultPath: 'src/',
      description: 'Módulos y componentes del software.',
    },
    {
      ecsCode: 'ECS-BACKLOG',
      name: 'Especificación y Backlog de Producto',
      type: 'DOCUMENTO',
      defaultPath: 'docs/scrum/PRODUCT_BACKLOG.md',
      description: 'Registro de alcance e historias de usuario.',
    },
  ],
  baselineRules: [
    {
      baselineAtMilestone: true,
      autoTagPattern: 'v{major}.{minor}.{patch}-sprint{cycle}',
      strictLocking: false,
      requiresQaPassForRelease: true,
    },
  ],
};
