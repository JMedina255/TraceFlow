/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: PLANTILLA DEVSECOPS CONTINUO
 * Archivo: backend/src/modules/projects/mimcp/templates/devsecops.template.ts
 * ============================================================================
 */
import type { MethodologyTemplateContract } from '../contracts/methodology-template.contract.js';

export const DEVSECOPS_TEMPLATE: MethodologyTemplateContract = {
  id: 'tpl-devsecops-continuous-v1',
  code: 'DEVSECOPS',
  name: 'DevSecOps Continuo (Seguridad y Cumplimiento Automatizado en CI/CD)',
  version: '1.0.0',
  category: 'MODERNA',
  planningModel: 'CONTINUOUS_FLOW',
  description:
    'Integración continua de seguridad y gobernanza en cada commit del pipeline. Incluye análisis estático (SAST), dinámico (DAST), escaneo de dependencias (SCA) y trazabilidad inmutable hacia ECS.',
  recommendedFor: [
    'Sistemas en la nube con despliegue frecuente y microservicios',
    'Entornos bancarios, fintech o de pagos electrónicos con cumplimiento PCI-DSS',
    'Proyectos con arquitectura de ramas Trunk-Based y releases automatizados',
  ],
  historicalMapping: 'HIBRIDA',
  defaultParameters: {
    requiresFormalCCB: true,
    defaultBranchingStrategy: 'TRUNK_BASED',
    minTeamSize: 3,
    maxTeamSize: 12,
  },
  roles: [
    {
      roleIdentifier: 'DEVSECOPS_LEAD',
      roleName: 'Líder DevSecOps / Gestor',
      description: 'Lidera la estrategia de automatización, cumplimiento de políticas y gobernanza del proyecto.',
      isMandatory: true,
      suggestedScmProfile: 'PU-09',
      canBeShared: false,
      raciDefault: 'ACCOUNTABLE',
    },
    {
      roleIdentifier: 'SECURITY_CHAMPION',
      roleName: 'Security Champion / Arquitecto de Seguridad',
      description: 'Modela amenazas (STRIDE), define reglas de escaneo y autoriza excepciones de seguridad.',
      isMandatory: true,
      suggestedScmProfile: 'PU-03',
      canBeShared: false,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'PLATFORM_ENGINEER',
      roleName: 'Ingeniero de Plataforma y CI/CD',
      description: 'Construye y mantiene los pipelines, infraestructura como código (IaC) y custodia de artefactos.',
      isMandatory: true,
      suggestedScmProfile: 'PU-05',
      canBeShared: false,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'SECURE_DEVELOPER',
      roleName: 'Ingeniero de Software Seguro',
      description: 'Implementa características de software aplicando prácticas de codificación segura (OWASP Top 10).',
      isMandatory: true,
      suggestedScmProfile: 'PU-06',
      canBeShared: true,
      raciDefault: 'RESPONSIBLE',
    },
    {
      roleIdentifier: 'COMPLIANCE_ANALYST',
      roleName: 'Analista de Cumplimiento y Calidad',
      description: 'Audita los informes de vulnerabilidades, inventario SBOM y emite el dictamen de cumplimiento.',
      isMandatory: true,
      suggestedScmProfile: 'PU-07',
      canBeShared: true,
      raciDefault: 'CONSULTED',
    },
  ],
  phases: [
    {
      phaseCode: 'FASE-SEC-MOD',
      phaseName: 'Modelado de Amenazas y Pipeline Base de Seguridad',
      description: 'Identificación de vectores de ataque, definición del modelo STRIDE y configuración de herramientas SAST/SCA.',
      relativeOrder: 1,
      durationPercentage: 25,
      milestones: [
        {
          milestoneCode: 'M-PIPELINE-READY',
          milestoneName: 'Pipeline CI/CD con Puertas de Seguridad Habilitadas',
          description: 'Infraestructura de build lista con escaneo automatizado en cada Pull Request.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-THREAT-MODEL', 'DEL-PIPELINE-CFG'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-THREAT-MODEL',
          deliverableName: 'Documento de Modelado de Amenazas (Threat Model)',
          description: 'Análisis de vectores de ataque, superficies expuestas y controles mitigantes.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/seguridad/THREAT_MODEL.md',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-PIPELINE-CFG',
          deliverableName: 'Configuración del Pipeline de Seguridad CI/CD',
          description: 'Workflows de GitHub Actions / GitLab CI con pasos de SAST, SCA y linting estricto.',
          candidateEcsType: 'CONFIGURACION_INFRA',
          suggestedPath: '.github/workflows/devsecops-pipeline.yml',
          isBaselineItem: true,
        },
      ],
    },
    {
      phaseCode: 'FASE-SEC-AUT',
      phaseName: 'Construcción con Seguridad Continua e Inspección Automatizada',
      description: 'Desarrollo de módulos con verificación continua en cada commit: SAST, cobertura de pruebas y análisis de dependencias.',
      relativeOrder: 2,
      durationPercentage: 50,
      milestones: [
        {
          milestoneCode: 'M-QUALITY-GATE-PASS',
          milestoneName: 'Aprobación de Puertas de Calidad (Quality Gate Zero-Vulnerability)',
          description: 'Código libre de vulnerabilidades críticas y altas con cobertura >80%.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-SEC-SRC', 'DEL-SAST-REPORT'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-SEC-SRC',
          deliverableName: 'Código Fuente Auditado del Sistema',
          description: 'Componentes backend, frontend y contratos API seguros.',
          candidateEcsType: 'CODIGO_FUENTE',
          suggestedPath: 'src/',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-SAST-REPORT',
          deliverableName: 'Reporte de Análisis Estático de Seguridad (SAST)',
          description: 'Evidencia automatizada de escaneo de código y análisis de dependencias.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/seguridad/REPORTE_SAST.md',
          isBaselineItem: true,
        },
      ],
    },
    {
      phaseCode: 'FASE-SEC-OPS',
      phaseName: 'Entrega Continua, SBOM y Gobernanza en Producción',
      description: 'Generación del Software Bill of Materials (SBOM), despliegue automatizado y monitoreo de seguridad en ejecución.',
      relativeOrder: 3,
      durationPercentage: 25,
      milestones: [
        {
          milestoneCode: 'M-SEC-RELEASE-SIGN',
          milestoneName: 'Certificación de Seguridad y Publicación a Producción',
          description: 'Firma de artefactos criptográficos y verificación del inventario SBOM.',
          isFormalGate: true,
          suggestedOffsetPercent: 100,
          requiredDeliverableCodes: ['DEL-SBOM-SPEC', 'DEL-COMPLIANCE-CERT'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-SBOM-SPEC',
          deliverableName: 'Inventario de Componentes de Software (SBOM - CycloneDX)',
          description: 'Listado formal de dependencias directas y transitivas con sus hashes criptográficos.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/seguridad/SBOM_CYCLONEDX.json',
          isBaselineItem: true,
        },
        {
          deliverableCode: 'DEL-COMPLIANCE-CERT',
          deliverableName: 'Certificado de Conformidad y Seguridad DevSecOps',
          description: 'Dictamen colegiado que avala el pase a producción con firma del Security Champion.',
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/seguridad/CERTIFICADO_CONFORMIDAD_SEGURIDAD.md',
          isBaselineItem: true,
        },
      ],
    },
  ],
  suggestedDirectoryStructure: [
    'docs/seguridad/',
    '.github/workflows/',
    'backend/src/',
    'prototype/src/',
    'infra/',
  ],
  suggestedEcs: [
    {
      ecsCode: 'ECS-SEC-PIPELINE',
      name: 'Definición de Pipeline Seguro y Reglas CI/CD',
      type: 'CONFIGURACION_INFRA',
      defaultPath: '.github/workflows/',
      description: 'Automatización de compilación, escaneo y despliegue.',
    },
    {
      ecsCode: 'ECS-SBOM',
      name: 'Software Bill of Materials (SBOM)',
      type: 'DOCUMENTO',
      defaultPath: 'docs/seguridad/SBOM_CYCLONEDX.json',
      description: 'Inventario formal de dependencias para trazabilidad de vulnerabilidades.',
    },
    {
      ecsCode: 'ECS-SRC-BACKEND',
      name: 'Backend Core Seguro',
      type: 'CODIGO_FUENTE',
      defaultPath: 'backend/src/',
      description: 'Módulos de backend conformes con lineamientos de seguridad.',
    },
  ],
  baselineRules: [
    {
      baselineAtMilestone: true,
      autoTagPattern: 'v{major}.{minor}.{patch}-sec',
      strictLocking: true,
      requiresQaPassForRelease: true,
    },
  ],
};
