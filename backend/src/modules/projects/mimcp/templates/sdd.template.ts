/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: PLANTILLA SPEC-DRIVEN DEVELOPMENT (SDD)
 * Archivo: backend/src/modules/projects/mimcp/templates/sdd.template.ts
 * ============================================================================
 */
import type { MethodologyTemplateContract } from '../contracts/methodology-template.contract.js';

export const SDD_TEMPLATE: MethodologyTemplateContract = {
  id: 'tpl-sdd-v1',
  code: 'SDD',
  name: 'Spec-Driven Development (Desarrollo Guiado por Especificaciones y Contratos)',
  version: '1.0.0',
  category: 'AI_DEVELOPMENT',
  planningModel: 'SPEC_CYCLE',
  description:
    'Paradigma moderno donde la especificación formal (OpenAPI, JSON-Schema, Gherkin) es la fuente unívoca de verdad. El código fuente se genera o implementa como derivado del contrato y se valida mediante pruebas de conformidad automatizadas con supervisión y certificación humana.',
  recommendedFor: [
    'Proyectos con asistencia de agentes de IA y generación automatizada de código',
    'Arquitecturas orientadas a APIs, contratos de integración y microservicios',
    'Equipos con enfoque en rigor formal de especificación previa a la construcción',
  ],
  historicalMapping: 'UPT_ACADEMICA',
  defaultParameters: {
    requiresFormalCCB: true,
    defaultBranchingStrategy: 'SPEC_BRANCH',
    minTeamSize: 2,
    maxTeamSize: 8,
  },
  roles: [
    {
      roleIdentifier: 'SPECIFICATION_ARCHITECT',
      roleName: 'Arquitecto de Especificaciones y Contratos',
      description: 'Define y valida los esquemas formales, contratos de datos y reglas de negocio ejecutables.',
      isMandatory: true,
      suggestedScmProfile: 'PU-03',
      canBeShared: false,
      raciDefault: 'ACCOUNTABLE',
    },
    {
      roleIdentifier: 'AGENT_SUPERVISOR_PM',
      roleName: 'Supervisor de Flujo / Jefe de Proyecto',
      description: 'Coordina los ciclos de generación, verificación de límites del sistema y gobernanza del proyecto.',
      isMandatory: true,
      suggestedScmProfile: 'PU-09',
      canBeShared: false,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'VERIFICATION_ENGINEER',
      roleName: 'Ingeniero de Verificación y Pruebas de Contrato',
      description: 'Diseña suites de prueba basadas en contratos y valida la conformidad estricta del código generado.',
      isMandatory: true,
      suggestedScmProfile: 'PU-07',
      canBeShared: true,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'SCM_GATEKEEPER',
      roleName: 'Custodio SCM / Gatekeeper',
      description: 'Garantiza la inmutabilidad de la especificación congelada y supervisa el paso a la rama principal.',
      isMandatory: true,
      suggestedScmProfile: 'PU-05',
      canBeShared: false,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'DOMAIN_SPECIALIST',
      roleName: 'Especialista del Dominio de Negocio',
      description: 'Valida que las especificaciones formalicen con fidelidad las reglas y requerimientos del cliente.',
      isMandatory: false,
      suggestedScmProfile: 'PU-02',
      canBeShared: true,
      raciDefault: 'CONSULTED',
    },
  ],
  phases: [
    {
      phaseCode: 'FASE-SDD-SPEC',
      phaseName: 'Especificación Formal y Contratos Ejecutables',
      description: 'Formalización rigurosa de esquemas OpenAPI, JSON-Schema y escenarios Gherkin antes de codificar.',
      relativeOrder: 1,
      durationPercentage: 30,
      milestones: [
        {
          milestoneCode: 'M-SPEC-FREEZE',
          milestoneName: 'Congelamiento de la Especificación Formal (Spec Freeze)',
          description: 'Aprobación del pliego de contratos. Ninguna implementación inicia sin especificación aprobada.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-OPENAPI-SPEC', 'DEL-GHERKIN-FEATURES'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-OPENAPI-SPEC',
          deliverableName: 'Contrato de Interfaz OpenAPI / JSON-Schema',
          description: 'Definición formal e interactiva de endpoints, tipos y respuestas de la API.',
          candidateEcsType: 'CONTRATO_API',
          suggestedPath: 'docs/especificaciones/api-contract.yaml',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-GHERKIN-FEATURES',
          deliverableName: 'Escenarios de Aceptación Ejecutables (Gherkin/BDD)',
          description: 'Historias expresadas formalmente en sintaxis Given-When-Then para testing automatizado.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/especificaciones/features/',
          isBaselineItem: true,
        },
      ],
    },
    {
      phaseCode: 'FASE-SDD-GEN',
      phaseName: 'Generación, Implementación y Pruebas de Contrato',
      description: 'Derivación e implementación de componentes respetando estrictamente los contratos, con pruebas automáticas inmediatas.',
      relativeOrder: 2,
      durationPercentage: 45,
      milestones: [
        {
          milestoneCode: 'M-SPEC-VERIFIED',
          milestoneName: 'Verificación de Conformidad de Contratos al 100%',
          description: 'El código implementado cumple sin discrepancias todas las especificaciones y pruebas de contrato.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-DERIVED-SRC', 'DEL-CONTRACT-TESTS'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-DERIVED-SRC',
          deliverableName: 'Código Fuente Derivado de la Especificación',
          description: 'Módulos y servicios construidos en concordancia con los contratos formales.',
          candidateEcsType: 'CODIGO_FUENTE',
          suggestedPath: 'src/',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-CONTRACT-TESTS',
          deliverableName: 'Batería de Pruebas de Contrato Automatizadas',
          description: 'Suites de verificación de invariantes, validación de payloads y pruebas de integración.',
          candidateEcsType: 'CODIGO_FUENTE',
          suggestedPath: 'test/contract/',
          isBaselineItem: false,
        },
      ],
    },
    {
      phaseCode: 'FASE-SDD-AUD',
      phaseName: 'Auditoría Humana, Certificación SCM y Release',
      description: 'Revisión final experta por pares, verificación de no regresión y emisión de la línea base operativa certificada.',
      relativeOrder: 3,
      durationPercentage: 25,
      milestones: [
        {
          milestoneCode: 'M-SDD-RELEASE-PASS',
          milestoneName: 'Certificación Formal de Especificación y Entrega',
          description: 'Firma colegiada del informe de conformidad y etiquetado oficial de la versión.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-CONFORMANCE-REPORT', 'DEL-CERT-RELEASE'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-CONFORMANCE-REPORT',
          deliverableName: 'Informe de Conformidad de Especificaciones SCM',
          description: 'Trazabilidad matemática e inmutable entre contratos aprobados y código entregado.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/auditoria/INFORME_CONFORMIDAD_SDD.md',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-CERT-RELEASE',
          deliverableName: 'Paquete de Release Certificado',
          description: 'Línea base final empaquetada lista para puesta en producción.',
          candidateEcsType: 'CODIGO_FUENTE',
          suggestedPath: 'dist/',
          isBaselineItem: true,
        },
      ],
    },
  ],
  suggestedDirectoryStructure: [
    'docs/especificaciones/',
    'docs/especificaciones/features/',
    'docs/auditoria/',
    'backend/src/',
    'prototype/src/',
    'test/contract/',
  ],
  suggestedEcs: [
    {
      ecsCode: 'ECS-API-SPEC',
      name: 'Especificación y Contrato OpenAPI Oficial',
      type: 'CONTRATO_API',
      defaultPath: 'docs/especificaciones/api-contract.yaml',
      description: 'Contrato de datos de interfaz maestro e inmutable.',
    },
    {
      ecsCode: 'ECS-SPEC-SRC',
      name: 'Implementación Derivada Conforme',
      type: 'CODIGO_FUENTE',
      defaultPath: 'src/',
      description: 'Código ejecutable verificado contra la especificación.',
    },
  ],
  baselineRules: [
    {
      baselineAtMilestone: true,
      autoTagPattern: 'v{major}.{minor}.{patch}-sdd',
      strictLocking: true,
      requiresQaPassForRelease: true,
    },
  ],
};
