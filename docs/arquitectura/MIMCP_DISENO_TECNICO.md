# TraceFlow SCM — MIMCP: Motor de Inicialización Metodológica y Configuración de Proyectos
## Documento de Diseño Técnico de Arquitectura (MVP-H02)

**Código Documental:** `DOC-ARCH-MIMCP-01`  
**Versión:** `1.0.0-draft`  
**Estado:** `AUTORIZADO PARA H02-A`  
**Fecha:** 2026-11-27  
**Autor:** Equipo de Arquitectura e Ingeniería TraceFlow SCM  

---

## 1. Visión y Objetivo Estratégico

El **Motor de Inicialización Metodológica y Configuración de Proyectos (MIMCP)** es el componente central de TraceFlow SCM encargado de automatizar, estandarizar y gobernar el arranque operativo de nuevos proyectos de software. 

### 1.1 Problema que Resuelve
Hasta la versión MVP-H01, el registro de proyectos dependía exclusivamente de captura manual de formularios secuenciales extensos. Esto incrementaba el esfuerzo administrativo del Jefe de Proyecto (`PU-09`), aumentaba el riesgo de configuraciones SCM incompletas y forzaba una estructura secuencial rígida independientemente del ciclo de vida del software.

### 1.2 Objetivo
Permitir que el Jefe de Proyecto seleccione una **plantilla metodológica declarativa** que genere automáticamente una propuesta coherente, personalizable y auditable de:
- Estructura de equipo y responsabilidades metodológicas mapeadas a perfiles canónicos SCM (`PU-01..PU-07`).
- Fases, ciclos o flujos temporales adaptados al paradigma de desarrollo.
- Hitos de control de calidad y puntos de corte formal.
- Entregables contractuales y Elementos de Configuración de Software (ECS) candidatos.
- Estructura de directorios y ramas Git recomendada.
- Políticas de líneas base y controles de cambio compatibles.

---

## 2. Arquitectura General del Motor

El MIMCP se basa en un **diseño declarativo desacoplado**, donde el backend es la fuente única de verdad de las plantillas y el frontend actúa como consola visual de exploración, parametrización y previsualización.

```mermaid
flowchart TD
    subgraph Frontend["Frontend SPA (React + Vite)"]
        UI_Cat["Catálogo Visual de Plantillas"]
        UI_Wiz["Asistente de Inicialización (6 Pasos)"]
        UI_Prev["Previsualizador Dinámico de Propuesta"]
    end

    subgraph MIMCP["Motor MIMCP (Backend NestJS)"]
        CatSvc["TemplateCatalogService<br/>(Catálogo Declarativo)"]
        GenEngine["TemplateGenerationEngine<br/>(Generador Determinista)"]
        DiffEngine["TemplateDiffEngine<br/>(Comparador de Cambios)"]
    end

    subgraph CoreServices["Servicios Core Existentes"]
        PrjSvc["ProjectsService<br/>(Ciclo de Vida DRAFT / ACTIVE)"]
        PlanSvc["ProjectPlanningService<br/>(Fases, Hitos, Entregables, Equipo)"]
        GitSvc["GitHubService<br/>(Vinculación y Ramas)"]
        AuditSvc["AuditService<br/>(Trazabilidad SHA-256)"]
    end

    subgraph Persistence["Almacenamiento Físico (PostgreSQL 17)"]
        DB_Prj[("traceflow.project")]
        DB_Snap[("traceflow.project_methodology_snapshot")]
        DB_Plan[("traceflow.project_phase / milestone / deliverable")]
        DB_Team[("traceflow.project_team_role")]
        DB_Audit[("traceflow.audit_log")]
    end

    UI_Cat -->|Consulta plantillas| CatSvc
    UI_Wiz -->|Previsualiza configuración| GenEngine
    UI_Wiz -->|Aplica borrador/configuración| PrjSvc
    GenEngine -->|Instancia propuesta| PlanSvc
    GenEngine -->|Copia independiente (Snapshot)| DB_Snap
    PlanSvc --> DB_Plan
    PlanSvc --> DB_Team
    PrjSvc --> DB_Prj
    PrjSvc --> AuditSvc
    AuditSvc --> DB_Audit
```

### 2.1 Principios Arquitectónicos
1. **Determinismo e Idempotencia:** Para los mismos parámetros de entrada (fechas, tamaño de equipo, sprint length), el motor genera exactamente la misma estructura base.
2. **Snapshot Inmutable por Proyecto:** Al aplicar una plantilla a un proyecto, se almacena una copia congelada (`project_methodology_snapshot`). Modificaciones futuras al catálogo global de plantillas **nunca alteran retroactivamente** proyectos existentes.
3. **Segregación de Roles Metodológicos vs. SCM:** Los roles propios del método (e.g. *Scrum Master*, *Security Champion*, *Agent Architect*) representan responsabilidades operativas en el equipo (`project_team_role`), pero los permisos criptográficos y transaccionales se rigen invariablemente por el catálogo canónico de perfiles SCM (`PU-01` a `PU-09`).
4. **Gobernanza Fail-Closed:** Ninguna plantilla puede omitir ni debilitar los controles SCM obligatorios (SoD, doble llave, aprobación previa de RFC para Check-In, trazabilidad de auditoría append-only).

---

## 3. Flujo Funcional de Inicialización (6 Etapas)

```mermaid
sequenceDiagram
    autonumber
    actor PM as Jefe de Proyecto (PU-09)
    participant WIZ as Asistente UI (6 Etapas)
    participant API as ProjectsController / MIMCP
    participant DB as PostgreSQL 17

    PM->>WIZ: Etapa 1: Ingresa Información General (Código, Nombre, Cliente, Fechas)
    WIZ->>API: POST /projects (Valida unicidad, membrecía y crea BORRADOR)
    API->>DB: INSERT traceflow.project (status: BORRADOR)
    API-->>WIZ: 201 Created (projectId, status: BORRADOR)

    PM->>WIZ: Etapa 2: Selecciona Plantilla Metodológica (ej. Scrum / SDD)
    WIZ->>API: POST /projects/:id/methodology/preview (parámetros)
    API-->>WIZ: Propuesta calculada (fases, hitos, entregables, equipo sugerido)

    PM->>WIZ: Etapa 3: Asigna Integrantes al Equipo (Búsqueda local / invitaciones)
    WIZ->>API: PUT /projects/:id/setup/step-2 (team members)
    API->>DB: Persiste project_team_role

    PM->>WIZ: Etapa 4: Ajusta Cronograma y Planificación
    WIZ->>API: PUT /projects/:id/setup/step-3 (fases, hitos, entregables)
    API->>DB: Persiste project_phase, milestone, deliverable

    PM->>WIZ: Etapa 5: Vinculación GitHub y ECS Candidatos
    WIZ->>API: POST /projects/:id/github/link (modo local / validación)
    API->>DB: Persiste github_integration

    PM->>WIZ: Etapa 6: Resumen y Activación Formal
    WIZ->>API: POST /projects/:id/activate (Validación estricta de completitud)
    API->>DB: UPDATE project status = ACTIVO + Audit PRJ_ACTIVATED
    API-->>WIZ: 200 OK (Proyecto Oficialmente Operativo)
```

---

## 4. Contrato Declarativo de Plantilla Metodológica

Cada plantilla se define mediante un esquema tipado estricto en TypeScript / JSON:

```typescript
export type MethodologyCategory = 
  | 'TRADICIONAL' 
  | 'AGIL' 
  | 'HIBRIDA' 
  | 'MODERNA' 
  | 'AI_DEVELOPMENT';

export type PlanningModelType = 
  | 'SEQUENTIAL_PHASES' 
  | 'TIMEBOXED_SPRINTS' 
  | 'CONTINUOUS_FLOW' 
  | 'HYBRID_GATES' 
  | 'SPEC_CYCLE';

export interface MethodologicalRoleSpec {
  roleIdentifier: string;
  roleName: string;
  description: string;
  isMandatory: boolean;
  suggestedScmProfile: 'PU-01' | 'PU-02' | 'PU-03' | 'PU-04' | 'PU-05' | 'PU-06' | 'PU-07' | 'PU-09';
  canBeShared: boolean;
}

export interface PhaseTemplateSpec {
  phaseCode: string;
  phaseName: string;
  relativeOrder: number;
  durationPercentage: number; // Porcentaje de tiempo sugerido
  milestones: {
    milestoneCode: string;
    milestoneName: string;
    isFormalGate: boolean;
    requiredDeliverables: string[];
  }[];
  deliverables: {
    deliverableCode: string;
    deliverableName: string;
    candidateEcsType?: 'DOCUMENTO' | 'CODIGO_FUENTE' | 'SCRIPT_BD' | 'DISENO' | 'CONTRATO_API';
    suggestedPath?: string;
  }[];
}

export interface MethodologyTemplateContract {
  id: string; // ej. 'tpl-scrum-standard-v1'
  code: string; // ej. 'SCRUM_STANDARD'
  name: string; // 'Scrum Framework (Sprints Fijos)'
  version: string; // '1.0.0'
  category: MethodologyCategory;
  planningModel: PlanningModelType;
  description: string;
  recommendedFor: string[];
  defaultParameters: {
    sprintDurationWeeks?: number;
    totalCyclesEstimated?: number;
    requiresFormalCCB: boolean;
    defaultBranchingStrategy: 'GIT_FLOW' | 'GITHUB_FLOW' | 'TRUNK_BASED';
  };
  roles: MethodologicalRoleSpec[];
  phases: PhaseTemplateSpec[];
  suggestedDirectoryStructure: string[];
  baselineRules: {
    baselineAtMilestone: boolean;
    autoTagPattern?: string;
  };
}
```

---

## 5. Las Cinco Plantillas Prioritarias para el MVP

| Categoría | Plantilla Prioritaria | Modelo de Planificación | Fases / Ciclos Sugeridos | Estrategia de Ramas |
|---|---|---|---|---|
| **A. Tradicional** | **Cascada (Waterfall)** | `SEQUENTIAL_PHASES` | 1. Requerimientos<br/>2. Análisis y Diseño<br/>3. Implementación<br/>4. Integración y Pruebas<br/>5. Despliegue y Aceptación | GitFlow (`develop`, `release/*`, `main`) |
| **B. Ágil** | **Scrum Standard** | `TIMEBOXED_SPRINTS` | 1. Sprint 0 (Inception/Backlog)<br/>2. Sprints de Desarrollo (Iterativos)<br/>3. Hardening & Release | GitHub Flow (`feature/*` -> `main`) |
| **C. Híbrida** | **Scrumban Enterprise** | `HYBRID_GATES` | 1. Definición y Arquitectura<br/>2. Flujo Continuo con Puertas SCM<br/>3. Consolidación de Versión | GitFlow simplificado |
| **D. Moderna** | **DevSecOps Continuo** | `CONTINUOUS_FLOW` | 1. Modelado de Amenazas y CI/CD<br/>2. Entrega Continua Segura<br/>3. Monitoreo y Gobernanza | Trunk-Based con Short-Lived Branches |
| **E. Asistida por IA** | **Spec-Driven Dev (SDD)** | `SPEC_CYCLE` | 1. Especificación y Contratos Formales<br/>2. Generación Agéntica y Verificación<br/>3. Certificación SCM Humana | Branch por Especificación (`spec/*`) |

Las restantes 10 metodologías (Modelo en V, Espiral, Kanban, XP, RUP, Water-Scrum-Fall, DevOps, Shape Up, AI-DLC, Agentic SDLC) se incorporarán en incrementos posteriores (`H02-E`) reutilizando exactamente el mismo contrato.

---

## 6. Gobernanza, Seguridad y Segregación de Funciones (SoD)

1. **Autorización PU-09 Exclusiva:** Solo usuarios con `activeRoleId = 'PU-09'` y `can_create_projects = true` pueden invocar la creación o modificación de configuración metodológica.
2. **Aislamiento Multitenant:** Un Jefe de Proyecto únicamente puede operar sobre proyectos de organizaciones de las cuales sea miembro activo.
3. **Asignación de Roles sin Escalada:** Asignar un integrante a un rol metodológico (e.g. *Security Lead*) no modifica su perfil de seguridad general ni sus privilegios en la base de datos.
4. **Invitaciones Pendientes:** Se admiten candidatos con invitaciones en estado `PENDING` (por email o GitHub) en la planificación, pero sus responsabilidades de Check-In permanecen bloqueadas hasta que completen el registro formal institucional.

---

## 7. Plan de Convergencia con el Modelo de Datos Existente

### 7.1 Estado Actual (H02-A)
La base de datos actual (`traceflow_mvp_dev` / `traceflow_cert`) posee:
- `traceflow.project`: almacena código, nombre, cliente, estado (`BORRADOR`, `ACTIVO`), fechas y responsable.
- `traceflow.project_methodology`: almacena tipo (`SCRUM`, `KANBAN`, `CASCADA`, `HIBRIDA`, `UPT_ACADEMICA`).
- `traceflow.project_phase`, `project_milestone`, `project_deliverable`: almacenamiento de planificación física.
- `traceflow.project_setup`: almacena estado de avance del asistente (pasos 1 a 5).

### 7.2 Migración Incrementable para H02-B (Planificada)
Para soportar el MIMCP completo en H02-B sin alterar las 12 migraciones históricas:
- Migración `202611270001_mimcp_template_engine.sql`:
  - Creación de tabla `traceflow.methodology_template` (catálogo persistido/sembrado).
  - Creación de tabla `traceflow.project_methodology_snapshot` (snapshot JSONB inmutable del proyecto).
  - Extensión controlada del enum de metodología o sustitución por clave foránea a plantilla.
  - Rollback reversible asociado.

---

## 8. Roadmap Consolidado y Criterios de Aceptación del MIMCP

### 8.1 Desglose de Incrementos y Fases

| Incremento | Denominación | Alcance y Entregables Clave | Estado |
|---|---|---|:---:|
| **MVP-H02-A** | Directorio, Ficha y Registro Inicial | API real `/projects`, `/projects/:id`, asistente `/projects/new` (Paso 1, estado `BORRADOR`), SoD `PU-09`, 14 pruebas certificadas. | ✅ **COMPLETADO** |
| **MVP-H02-B1** | Motor y Catálogo Backend del MIMCP | Descompuesto en 5 microincrementos secuenciales (**B1.1** a **B1.5**). | 🔄 **EN EJECUCIÓN** |
| — **B1.1** | *Contratos y Catálogo* | Esquemas tipados `MethodologyTemplateContract`, 5 plantillas prioritarias versionadas, desacople de roles metodológicos vs. SCM, validación de integridad. | ✅ **COMPLETADO** |
| — **B1.2** | *Motor de Generación* | Algoritmo determinista de cálculo de cronograma, fases, hitos, entregables y ECS sugeridos a partir de parámetros. | ✅ **COMPLETADO** |
| — **B1.3** | *Persistencia y Migraciones* | Migración incremental `traceflow.methodology_template` y `project_methodology_snapshot` sin tocar migraciones históricas. | ✅ **COMPLETADO** |
| — **B1.4** | *Endpoints y Seguridad* | Endpoints `GET /methodologies`, `POST /projects/:id/methodology/preview`, `PUT /projects/:id/methodology` con guardas SoD `PU-09`, idempotencia y versionado. | ✅ **COMPLETADO** |
| — **B1.5** | *Certificación Integral* | Suites unitarias y físicas PostgreSQL 17 (:5433), pruebas de no regresión y dictamen de cierre H02-B1. | ⏳ *Pendiente* |
| **MVP-H02-B2** | Catálogo Visual y Previsualizador UI | Selector visual en asistente (Etapa 2), vista comparativa y previsualizador dinámico de parámetros. | ⏳ *Planificado* |
| **MVP-H02-B3** | Generador y Editor de Cronogramas UI | Editor interactivo de fases, hitos y fechas (Etapa 4), validación de precedencias temporales. | ⏳ *Planificado* |
| **MVP-H02-B4** | Conformación Visual de Equipo UI | Asignación de roles de proyecto (Etapa 3), invitaciones pendientes (Email/GitHub) y matriz SoD. | ⏳ *Planificado* |
| **MVP-H02-B5** | Catálogo de Entregables y ECS | Vinculación de artefactos sugeridos a Elementos de Configuración de Software (ECS). | ⏳ *Planificado* |
| **MVP-H02-C** | Integración GitHub Real | Vinculación con repositorios remotos/locales, webhook, verificación de commits y sincronización. | ⏳ *Planificado* |
| **MVP-H02-D** | Activación y Certificación Integral | Transición atómica de `BORRADOR` a `ACTIVO`, candados de completitud y suite E2E final. | ⏳ *Planificado* |
| **MVP-H02-E** | Plantillas Complementarias | Incorporación de las 10 metodologías adicionales sobre el contrato declarativo. | ⏳ *Planificado* |

### 8.2 Criterios de Aceptación para B1.1 (Contratos y Catálogo)
1. **Contrato Tipado Inmutable:** Definición de `MethodologyTemplateContract` y subtipos en TypeScript estricto.
2. **Cinco Plantillas Completas:** Cascada, Scrum, Scrumban, DevSecOps y SDD con identificadores, versiones, fases, hitos, entregables, roles y ECS sugeridos.
3. **Segregación SoD:** Todo rol metodológico especifica explícitamente su perfil canónico SCM sugerido (`PU-01..PU-07`, `PU-09`).
4. **Compatibilidad Histórica:** Mapeo bidireccional y transparente con los valores históricos `methodologyType` (`SCRUM`, `CASCADA`, `KANBAN`, `HIBRIDA`, `UPT_ACADEMICA`).
5. **Verificación Automatizada:** Suite de pruebas unitarias que valida ausencia de duplicados, completitud de campos obligatorios y consistencia de orden relativo de fases.

### 8.3 Criterios de Aceptación para B1.4 (Endpoints y Seguridad MIMCP)
1. **Catálogo REST Expuesto:** `GET /api/v1/methodologies` (listado y filtros `category`, `activeOnly`) y `GET /api/v1/methodologies/:idOrCode` (recuperación por ID o código, soporte de versiones y 404 estricto).
2. **Previsualización Pura:** `POST /api/v1/projects/:id/methodology/preview` genera el plan determinista sin persistir ninguna fila en PostgreSQL (0 escrituras certificadas).
3. **Aplicación Transaccional e Idempotencia:** `PUT /api/v1/projects/:id/methodology` genera snapshots incrementales inmutables; reenvíos idénticos devuelven `wasIdempotent = true` sin duplicar versiones.
4. **Historial Versionado:** `GET /api/v1/projects/:id/methodology/history` y `GET /api/v1/projects/:id/methodology/snapshots/:version` permiten auditoría y recuperación histórica completa.
5. **Seguridad RBAC, SoD y Multitenant:** Exige rol `PU-09` con `can_create_projects = true` y membresía activa en la organización propietaria. Rechaza roles no autorizados (PU-01) y accesos interorganizacionales con 403 Forbidden.
6. **Inmutabilidad Estricta (Migración 202611270002):** Bloqueo a nivel de trigger de cualquier mutación de especificaciones de plantillas o eliminación física (`DELETE`) en `traceflow.methodology_template`.
7. **Preservación de Gobernanza SCM:** El estado del proyecto permanece en `BORRADOR` sin auto-activación prematura a `ACTIVO` ni auto-aprobación de entregables.
