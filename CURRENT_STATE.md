# TraceFlow SCM — Estado de H02-B1.5-R4C

- Fecha: 2026-11-27
- Modo: CERT
- Rama: `feat/mvp-integral-traceflow`

## Certificación consolidada

- MIMCP 23/23, incluidas MIMCP-03 (sin elevación por asignación metodológica) y MIMCP-17 (DA-06 ante membresía suspendida o acceso externo).
- Resultados acreditados: backend no físico 299/299, PostgreSQL 160/160, HTTP posterior 31/31, frontend 9/9 suites y 97 escenarios. Lint, build y ciclo DDL aprobados.

## Desarrollo

- Destino verificado: PostgreSQL 17.12, `127.0.0.1:5433/traceflow_mvp_dev`. Respaldo privado de 217077 bytes, restaurado y contrastado con 34 tablas, ACL y secuencias. SHA-256: `df3db7ba4424048cd5bc4b19a28a3d7c71b0973f3f7fc8e463ad3a61e9fb7fe5`. El [HANDOFF](docs/evidence/mvp-h01/HANDOFF.md#27-mvp-h02-b15--cierre-y-migración-controlada-a-desarrollo-2026-11-27) contiene el archivo y procedimiento de recuperación.
- Migraciones 202611270001→202611270003 confirmadas en una transacción. Cinco plantillas activas, segunda siembra 0 nuevas y 5 preservadas. Cero snapshots y cero referencias asignadas a proyectos históricos.
- Usuarios 20→20, proyectos 5→5, RFC 0→0, ECS 6→6 y versiones de ECS 0→0. Datos históricos y ACL íntegros. Auditoría 155→157 exclusivamente por login y logout de la verificación, con una sesión nueva ya revocada y cadena íntegra.
- HTTP en backend temporal de loopback: health, login, perfil, catálogo, detalle y logout 200. Catálogo anónimo y sesión cerrada 401. Instancia temporal finalizada. Sin listener de desarrollo observado en 3001 ni frontend activo en 5173. La verificación frontend se apoya en las suites y el build acreditados.

**APTO PARA H02-B2.** Su inicio requiere una instrucción explícita.

## SESSION-02 — Cierre de jornada en modo ECO (2026-11-27)

- HEAD certificado: `1bc2ace7`. Rama adelantada siete commits respecto a su upstream local.
- Pendientes de publicación, de más antiguo a más reciente: `7be786a`, `268ed93`, `045078b`, `1a725f2`, `2f5da81`, `d28b4e4`, `1bc2ace`.
- Los cinco JSON de evidencia difieren únicamente en `metadata.generatedAt`. Se conservaron los cambios locales.
- La inspección de procesos y la consulta de solo lectura a PostgreSQL 17 no detectaron procesos temporales, sesiones de certificación o desarrollo, bases de restauración, roles efímeros ni bloqueos de certificación o migración.
- Respaldo privado de 217077 bytes en `..\backup-r4c-20261127105038840-2f45fa\traceflow_mvp_dev.dump`, relativo a la raíz del repositorio. Su SHA-256 coincide con el registro de la restauración verificada.
- Siguiente incremento registrado: **ECO-02**, pendiente de instrucción. Las configuraciones locales y los respaldos se preservaron.

### Recuperación (referencia para una sesión futura)

Ejecutar solo con autorización en PostgreSQL 17 local. La restauración apunta a una base nueva. Comparar los datos, ACL y auditoría con `verificacion.json` antes de considerar cualquier sustitución.

~~~powershell
$archive = 'C:\Users\Admin\Desktop\Proyectos\TraceFlowSCM\backup-r4c-20261127105038840-2f45fa\traceflow_mvp_dev.dump'
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne 'df3db7ba4424048cd5bc4b19a28a3d7c71b0973f3f7fc8e463ad3a61e9fb7fe5') {
    throw 'Respaldo incorrecto'
}
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$recoveryDb = 'traceflow_recovery_r4c_' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$pgArgs = @('-h','127.0.0.1','-p','5433','-U','postgres','-W')
$env:PGHOSTADDR = '127.0.0.1'
$env:PGSSLMODE = 'disable'
$guard = @'
DO $$ BEGIN
  IF inet_server_addr() <> inet '127.0.0.1' OR inet_server_port() <> 5433
     OR current_database() <> 'postgres' OR current_setting('server_version_num')::integer / 10000 <> 17
  THEN RAISE EXCEPTION 'Destino no autorizado'; END IF;
END $$;
'@
& (Join-Path $pgBin 'psql.exe') -X @pgArgs -d postgres -v ON_ERROR_STOP=1 -c $guard -c "CREATE DATABASE $recoveryDb TEMPLATE template0"
if ($LASTEXITCODE) { throw 'No se creó la base de recuperación' }
& (Join-Path $pgBin 'pg_restore.exe') @pgArgs -d $recoveryDb --single-transaction --exit-on-error $archive
if ($LASTEXITCODE) { throw 'Restauración fallida' }
~~~

## SEC-01 — Saneamiento local en modo CERT (2026-11-27)

- Base remota verificada: `c76120a`. HEAD saneado: `5105299`. Se reconstruyeron los ocho commits conservando orden, autoría, fechas y mensajes.
- Respaldo con ACL privada en `..\backup-sec01-20261127-061002-e1299071\`. Bundle completo y parche de los cinco JSON verificados con SHA-256. Las huellas de los JSON se conservaron byte a byte.
- El escaneo del historial saliente cubrió blobs de texto e imágenes (OCR de 17 capturas). Se retiraron los valores activos de HANDOFF y del arnés H02-A. Los literales de fixtures sintéticos se conservaron. `.gitignore` protege configuraciones y respaldos.

| Original | Saneado |
|---|---|
| `7be786a` | `f4d5b8d` |
| `268ed93` | `0a1d70c` |
| `045078b` | `e6619df` |
| `1a725f2` | `7bdfc0c` |
| `2f5da81` | `694dabb` |
| `d28b4e4` | `244640e` |
| `1bc2ace` | `b3e0599` |
| `6f9f79f` | `5105299` |

### Rotación y validación focalizada

- DEMO-01: coordinar con el responsable la sustitución de la contraseña compartida por credenciales individuales y la revocación de las sesiones demo.
- PostgreSQL 17 local: coordinar la rotación de `traceflow_app` y la actualización de `DATABASE_URL`, `TEST_DATABASE_URL` y `TEST_DB_APP_PASSWORD` donde correspondan. Requiere autorización específica para PostgreSQL. Los runners actuales de CERT usan roles efímeros.
- Sintaxis y configuración del arnés verificadas de forma local, incluyendo la falta de variables. Tras la rotación, comprobar conexión y login/catálogo MIMCP con las credenciales nuevas en una ventana autorizada. La equivalencia del resto del árbol preserva las certificaciones de las 160 pruebas y de DDL.
- **NO APTO PARA PUBLICACIÓN** hasta confirmar la rotación y las verificaciones focalizadas. La correspondencia queda registrada como cambio documental local.

## SEC-02 — Rotación de credenciales en modo CERT (2026-12-01)

- PostgreSQL 17.12 local en `127.0.0.1:5433`, base `traceflow_mvp_dev`. Respaldo previo privado, de 247525 bytes y 36 tablas, verificado mediante lectura completa. SHA-256 `b819d99b94ff5343dd7a68a4df3c587e72b3faff19cbb1866d8e31022ed2364a`.
- Rotación transaccional de las nueve cuentas DEMO-01 y `traceflow_app`, con 41 sesiones previas revocadas. El contraste de las 36 tablas y las ACL verificó la preservación de usuarios, roles, permisos, asignaciones y registros históricos fuera de los cambios autorizados. La auditoría conservó su encadenamiento.
- Configuraciones privadas actualizadas con acceso exclusivo del titular. `TRACEFLOW_DEMO_CREDENTIALS_FILE` apunta al archivo externo de custodia. H02-A usa credenciales individuales de PU-01 y PU-09. CERT obtiene su rol efímero a partir del destino aislado `traceflow_cert`.
- PostgreSQL rechazó la credencial anterior con `28P01` y aceptó la nueva. La API rechazó los nueve logins anteriores con `401` y aceptó los nueve nuevos con `200`. Health confirmó PostgreSQL conectado. Catálogo y detalle MIMCP respondieron `200` con sesión y el catálogo anónimo respondió `401`. Cinco plantillas contrastadas con PostgreSQL. Nueve sesiones de verificación cerradas, con cero sesiones DEMO-01 sin revocar.
- Build y lint aprobados. H02-A aceptó la configuración local y rechazó un destino remoto. Las 16 pruebas de salvaguarda CERT y el modo de recuperación pasaron. La invocación inicial del arnés inició accidentalmente las pruebas físicas y se interrumpió. Se retiró su rol efímero y se comprobó que CERT quedó sin roles de ejecución, bloqueos ni sesiones.
- Escaneo saliente desde `c76120a` sobre texto, mensajes de commit e imágenes mediante OCR, sin hallazgos de credenciales publicables en el rango.

**APTO PARA PUBLICACIÓN en el alcance de SEC-02.**

## ECO-02 — Automatización operativa (2026-12-01)

- Punto de partida `46a06d9`, sincronizado con su upstream local. El CLI [operar.ps1](scripts/ops/operar.ps1) centraliza ocho acciones. La [guía de comandos](scripts/ops/README.md) describe perfiles, autorizaciones y códigos de salida.
- Se reutilizan npm, Vitest, Vite, el backend NestJS, el runner CERT, `pg_dump`, `pg_restore`, Git y Tesseract. `Validar` separa las pruebas no físicas de las comprobaciones de lectura. `Certificar` delega al runner aislado de PostgreSQL 17.
- Las acciones sensibles requieren autorización expresa. El arranque operativo se limita a loopback y usa PostgreSQL de solo lectura. La verificación de respaldos comprueba SHA-256 y lectura completa. `Seguridad` revisa el rango saliente y el índice local.
- Comprobados la sintaxis, los planes de ejecución, las guardas de autorización, el estado local y el destino PostgreSQL 17 de solo lectura. El respaldo de SEC-02 pasó la verificación íntegra y se rechazó una huella incorrecta. Build, lint y 16 salvaguardas no físicas aprobados. La prueba del escáner confirmó OCR, detección en el índice y salida sin valores de credenciales. El backend y el frontend quedaron detenidos y la certificación física quedó fuera de la ejecución ECO.

## H02-B2.2 — Catálogo metodológico (2026-12-01)

- Modo STD sobre `328909e`. El Paso 3 se abre desde el alta o la ficha de proyecto. Integra las cinco plantillas activas, búsqueda y filtros, detalle por versión, comparación y parámetros según el modelo metodológico.
- `PATCH /projects/:id/setup/progress` usa `wizardStep/draftPayload`. El borrador se recupera desde el servidor al recargar. Su escritura exige PU-09 efectivo, responsabilidad sobre el proyecto y membresía activa, con autorización vigente para alta metodológica. Se preservaron los indicadores de avance y el estado `BORRADOR`.
- Validación focalizada con 97 pruebas de backend, 8 escenarios de navegación y flujo E2E con NestJS y datos sintéticos en memoria. Verificadas en solo lectura las cinco fichas relacionales de PostgreSQL 17. Build y lint de backend y frontend aprobados, con dos avisos de hooks y un aviso de tamaño de bundle en frontend.
- Cinco [capturas de interfaz](docs/evidence/mvp-h02/h02-b2.2) para revisión visual. La confirmación del plan se reserva a una etapa posterior.

**APTO PARA REVISIÓN VISUAL.** H02-B2.3 queda pendiente de aprobación.

## H02-B2.3 — Vista previa y confirmación metodológica (2026-12-01)

- Modo STD sobre `8a9f815`. El Paso 3 genera y regenera la vista previa por API. Presenta fases y WBS, trabajo previsto, ciclos, hitos, dependencias, duraciones, entregables, RACI y ECS candidatos. El asistente recupera el borrador y el snapshot vigente desde el servidor.
- La confirmación explícita usa `PUT /projects/:id/setup/step-3` con `confirmation`. La huella cubre el contenido del plan y los parámetros efectivos. El servidor controla la versión bajo bloqueo y devuelve la misma versión para una propuesta equivalente, incluidos snapshots históricos con otra huella.
- Las propuestas se guardan en un snapshot. Las comprobaciones conservaron el estado `BORRADOR`, el avance del asistente y las asignaciones, y verificaron cero altas de fases, hitos, entregables, ECS y líneas base operativas.
- ECO-02 ejecutó el perfil `B23` con 8 casos en `traceflow_cert`, incluidas las cinco plantillas, idempotencia concurrente, conflictos, accesos negativos y Chromium con datos sintéticos. Pasaron otras 95 pruebas focalizadas de backend. Lint y build aprobados, con avisos de hooks y tamaño de bundle en frontend.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b2.3) de vista previa, RACI, ECS, confirmación y recuperación del snapshot.

**APTO PARA H02-B3.** Su inicio requiere instrucción expresa.

## H02-B3.1 — Cronograma visual (2026-12-01)

- Modo STD sobre `385bcb9`. El Paso 3 y la ficha muestran el snapshot vigente de `GET /projects/:id/methodology`. El Gantt permite navegar por semanas o meses y expandir las fases. La tabla presenta las fechas y las dependencias completas.
- Los indicadores muestran duración calendario, actividades propuestas y entregables. La representación de actividades toma el intervalo WBS de cada entregable asociado. Se distinguen los ciclos, los hitos y las fases concurrentes a partir del propio snapshot.
- En Scrum el total incluye el Sprint 0 y, si hay dos o más ciclos, el sprint de cierre. Con uno hay preparación, con dos hay preparación y cierre, y con cinco hay tres sprints de desarrollo. El cronograma lee la asignación guardada y muestra las fechas originales incluso en fases sin ciclos.
- ECO-02 `B31` aprobó 8 casos aislados en `traceflow_cert`, incluida la consulta de las cinco metodologías en Chromium, el rechazo de accesos externos, el historial y la ausencia de escrituras al consultar. Los proyectos conservaron el estado borrador y los indicadores del asistente. Pasaron 16 salvaguardas no físicas, lint y build, con avisos preexistentes de frontend.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b3.1) del asistente semanal, la vista tabular y el cronograma mensual desde la ficha.

**APTO PARA REVISIÓN VISUAL.** H02-B3.2 queda pendiente de aprobación.

## H02-B3.2 — Editor interactivo de planificación (2026-12-01)

- Modo STD sobre `6ee941a`. El responsable PU-09 puede editar una copia temporal del snapshot vigente desde el Paso 3 o la ficha. La consulta sigue disponible según los permisos de la API.
- Alta, edición y eliminación de actividades y subtareas desde la tabla y el Gantt. Las barras permiten mover el trabajo y ajustar su duración por días. Las tres vistas comparten los mismos cambios y fechas.
- Las dependencias de fin a inicio recalculan las tareas en cadena. Se rechazan ciclos y fechas que exceden la fase, la actividad superior o la entrega asociada. Los hitos, las entregas, los ciclos y las fases, incluidas las concurrentes, son referencias fijas de la propuesta.
- Deshacer revierte la última operación. Restaurar recupera la propuesta original dentro del editor y descartar cierra la copia. La edición vive en memoria y avisa al navegar, recargar o cerrar la sesión con cambios pendientes. La persistencia corresponde a H02-B3.3.
- ECO-02 `B32` aprobó 7 pruebas de planificación, 8 de navegación y un recorrido en Chromium con PostgreSQL 17 aislado. La prueba verificó la edición en ambas entradas, el aislamiento, la conservación del snapshot y del estado borrador y la ausencia de escrituras del editor. Pasaron lint y build de backend y frontend, con avisos preexistentes de frontend.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b3.2) de edición tabular, Gantt interactivo y validación de ciclos.

**APTO PARA REVISIÓN VISUAL.** H02-B3.3 queda pendiente de aprobación.

## H02-B3.3 — Persistencia y confirmación de planificación (2026-12-01)

- Modo CERT sobre `f511e17`. El asistente y la ficha recuperan el borrador y la última versión confirmada del snapshot vigente. La interfaz distingue cambios pendientes, borrador guardado y confirmación.
- `PATCH /projects/:id/setup/progress` guarda `planningDraft` con revisión esperada y versión base. `PUT /projects/:id/setup/step-3` confirma la revisión indicada en `planningConfirmation`. `GET /projects/:id/setup` devuelve la planificación y reserva el borrador al responsable autorizado.
- La migración incremental `202612010001` añade una tabla para las actividades editadas, sus fechas calculadas y sus versiones. Las compuertas y demás referencias se obtienen del snapshot MIMCP inmutable. La misma validación de calendario y dependencias se ejecuta en el editor y en NestJS.
- El bloqueo del proyecto serializa cambios de metodología, guardados y confirmaciones. Solo una confirmación vigente completa el Paso 3. La operación confirma revisión, indicadores y auditoría en una transacción. La validación final, el estado del proyecto y las líneas base conservan sus flujos.
- ECO-02 `B33` aprobó 10 casos en `traceflow_cert`. Se verificaron las cinco plantillas, la concurrencia, los reintentos, los accesos negativos, la inmutabilidad, el rollback de la migración y el rollback transaccional al fallar la auditoría. Chromium verificó las tres etapas y la recuperación del borrador y la confirmación tras recargar.
- Pasaron 94 pruebas focalizadas no físicas, lint y build. El frontend conserva los avisos de hooks y tamaño del bundle. La migración se ejecutó exclusivamente en `traceflow_cert`.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b3.3) de cambios pendientes, restauración tras recarga y planificación confirmada.

**APTO PARA H02-B4.** Su inicio requiere instrucción expresa.

## H02-B3.3-R — Migración controlada a desarrollo (2026-12-01)

- Modo CERT sobre `78f59a1`. Se aplicó la migración certificada `202612010001` en una transacción con exclusividad, sobre PostgreSQL 17.12 en `127.0.0.1:5433/traceflow_mvp_dev`.
- ECO-02 generó un respaldo privado de 251319 bytes. `pg_restore` verificó el índice y la lectura completa. SHA-256 `9299343c4a27b7e90d0ffed15d88be876fbfecd0ed4eae85574562db1f021ea3`.
- Las huellas de las 36 tablas anteriores, sus ACL y funciones coincidieron antes y después. Se conservaron 5 proyectos y 187 filas de auditoría. La nueva tabla quedó vacía, con dos claves foráneas válidas, índice único de borrador y disparador de inmutabilidad. `traceflow_app` tiene `SELECT`, `INSERT` y `UPDATE` sobre ella.
- Health, catálogo MIMCP y consultas históricas de setup y metodología respondieron `200`. El catálogo coincidió con las cinco plantillas persistidas. La planificación devolvió `null` conforme al inventario. Se usó NestJS local con PostgreSQL de solo lectura y una sesión efímera en memoria.
- ECO-02 escaneó los siete commits de entrada desde `46a06d9`, con OCR de 19 capturas y cero hallazgos. El alcance de publicación incluye el commit documental de cierre.

**APTO PARA PUBLICACIÓN.** El inicio de H02-B4 requiere instrucción expresa.

## H02-B4.1 — Directorio y selección de integrantes (2026-12-01)

- Modo STD sobre `c6893b7`. `origin/master` en `103a1cc` añade tres commits de fusión con el mismo árbol que `46a06d9`. Su árbol carece de las pantallas de H02-B2 y la persistencia de H02-B3, incluida `202612010001`. No hay cambios de contenido exclusivos de master que requieran adaptación.
- El Paso 2 y la ficha consultan `GET /projects/:id/team-directory`. El responsable PU-09 puede revisar integrantes registrados, candidatos activos con perfiles operativos de la organización e invitaciones vigentes del proyecto. La selección múltiple y los retiros viven en memoria.
- El directorio utiliza el cargo y los perfiles registrados, y las responsabilidades sugeridas del snapshot MIMCP. La API indica que el esquema carece de competencias individuales registradas.
- Recuperación H02-B4.1-R: respaldados los 18 archivos en `..\backup-h02-b41-interrumpido-20261201-0610` y corregida la asociación `htmlFor`/`id` del filtro `Perfil` en `ProjectTeamDirectory.tsx`. ECO-02 `B41` aprobó 3/3 pruebas físicas en `traceflow_cert` y Chromium (búsqueda, filtros, selección temporal, retiro de candidatos, permisos, aislamiento y cero escrituras). Pasaron 83 pruebas focalizadas de backend, 9 suites de frontend, lint y build de backend y frontend (con los 2 avisos preexistentes de hooks y tamaño de bundle).
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b4.1) del Paso 2, las invitaciones y los integrantes de la ficha.

**APTO PARA REVISIÓN VISUAL.** H02-B4.2 queda pendiente de aprobación.

## H02-B4.2 — Roles y responsabilidades del equipo (2026-12-01)

- Modo STD sobre `cf61bb3`. El configurador temporal (`Roles y RACI`) en el Paso 2 y la ficha permite proponer roles de proyecto (`PU-01..PU-07`), funciones, responsabilidades metodológicas, actividades y vínculos RACI en memoria, sin persistir asignaciones, enviar invitaciones ni conceder perfiles globales.
- `GET /projects/:id/team-directory` entrega de solo lectura el snapshot vigente (`methodology`, `responsibilities`, `deliverables`, `activities`). Permite configurar el equipo sin metodología confirmada y muestra sugerencias MIMCP cuando está disponible.
- Valida perfiles elegibles (`PU-01..PU-07` efectivos), duplicidades (roles, responsabilidades únicas `canBeShared: false`, múltiples `A` en RACI), cobertura pendiente y segregación de funciones (`PU-06`/`PU-07`, `PU-01` vs `PU-02..PU-04`, `PU-05`/`PU-06`, `PU-08`). Preserva la selección entre pestañas internas y advierte antes de descartar cambios.
- ECO-02 `Validar -Perfil B42` (3/3 pruebas unitarias de reglas y 8/8 de navegación) y `Certificar -Perfil B42` (`3/3` en `traceflow_cert` y Chromium sin escrituras ni concesión de privilegios), más 83 pruebas focalizadas de backend, 9 suites de frontend, lint y build aprobados.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b4.2) de sugerencias RACI, validación SoD/pendientes y equipo sin metodología.

**APTO PARA REVISIÓN VISUAL.** H02-B4.3 queda pendiente de aprobación.

## H02-B4.3 — Persistencia y confirmación del equipo (2026-12-01)

- Migración incremental y reversible (`202612010002_mimcp_team_versions.sql` / rollback) para `traceflow.project_team_revision`, vinculada a `snapshot_id` y `planning_revision_id`, borrador único parcial, trigger inmutable para revisiones confirmadas y privilegios mínimos (`SELECT`, `INSERT`, `UPDATE`).
- Borrador (`PATCH /projects/:id/setup/progress` `{ teamDraft }`), recuperación (`GET /setup` y `GET /team-directory`) y confirmación transaccional (`PUT /projects/:id/setup/step-2` `{ teamConfirmation }`) con auditoría SHA-256 (`PROJECT_TEAM_DRAFT_SAVED`, `PROJECT_TEAM_CONFIRMED`), idempotencia, bloqueo `FOR UPDATE`, conciliación de `project_team_role` + `user_project_assignment` e invitaciones H01 `PENDING` sin envío real ni concesión de perfiles.
- Validador backend (`validate-team.ts`) para perfiles efectivos (`PU-01..PU-07`), responsabilidad `PU-09`, SoD, duplicidades, referencias, cobertura pendiente vs no evaluable sin metodología, bloqueo de bypass en rutas históricas y revalidación ante cambios de metodología, planificación o permisos.
- ECO-02 `Validar -Perfil B43` (`4/4` y `8/8`) y `Certificar -Perfil B43 -Autorizado` (`4/4` en `traceflow_cert` PG 17 y Chromium), más `5` archivos / `83` pruebas focalizadas de backend, batería de frontend, lint y build aprobados.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b4.3) de borrador recuperado, confirmación Paso 2 y vista confirmada en ficha.

**APTO PARA H02-B5.** H02-B4 queda certificado sin activar proyectos, sin push ni merge.

## H02-B4.3-R — Migración controlada a desarrollo (2026-12-01)

- Cierre controlado sobre `04498f0`. En `traceflow_cert` se completaron sin repetir H02-B4.3 las comprobaciones DDL faltantes de `202612010002_mimcp_team_versions.sql`: rollback doble (`project_planning_revision` intacta), reaplicación doble, 4 FK `ON DELETE RESTRICT`, 4 `CHECK`, índice parcial `uq_team_one_draft`, inmutabilidad de filas confirmadas ante `UPDATE` y `DELETE` (`23514`) y privilegios mínimos de `traceflow_app` (`SELECT`, `INSERT`, `UPDATE`; denegados `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`).
- Con autorización expresa, ECO-02 generó y verificó un respaldo privado de 256266 bytes (`pg_restore --list`, lectura completa y SHA-256 `b3d7540e3d47ae28e359a9ff41a89fc83603f450f31b9936a436700a91be701c`) y se aplicó exclusivamente `202612010002_mimcp_team_versions.sql` en una transacción sobre PostgreSQL 17.12 en `127.0.0.1:5433/traceflow_mvp_dev`.
- Las huellas SHA-256 y ACL de las 37 tablas previas y 20 funciones históricas coincidieron antes y después (`5` proyectos, `20` usuarios, `36` asignaciones de rol, `12` membresías, `13` `user_project_assignment`, `0` `project_team_role`, `0` invitaciones y `187` filas en `audit_log` con cadena intacta). `traceflow.project_team_revision` quedó vacía con 4 FK `RESTRICT`, `uq_team_one_draft`, `trg_preserve_confirmed_team` y permisos mínimos para `traceflow_app`.
- Una instancia efímera de NestJS en loopback con PostgreSQL en solo lectura (`default_transaction_read_only=on`) confirmó HTTP `200` en `health`, `methodologies` (`5`), `setup` y `team-directory` (`PRJ-H02A-OI44A`, `teamConfig` vacío), rechazo `401` anónimo y `187` eventos de auditoría sin cambios.

**APTO PARA PUBLICACIÓN.** H02-B5 queda pendiente de instrucción expresa (sin push ni merge).

## H02-B5.1 — Directorio de entregables (2026-12-01)

- Revisión de `origin/master` (`1334ce5`, fusión previa de `c6893b7`) sin fusionar ramas; base operativa `8679b1a`.
- API de solo lectura `GET /projects/:id/deliverables-directory` (`build-deliverables-directory.ts`, `project-planning.service.ts`) que consolida snapshot MIMCP, actividades y fechas de planificación, responsables RACI del equipo y registros oficiales existentes (`project_deliverable`). Conserva RBAC, SoD, ocultamiento de borradores a no responsables, rechazo a `PU-08` y aislamiento multitenant.
- Vista visual de solo lectura en el asistente (`?paso=4` en `MethodologySetupView.tsx`) y la ficha (`ProjectDetailView.tsx`, componente `ProjectDeliverablesDirectory.tsx`), con indicadores KPI, búsqueda, filtros (fase, origen, obligatoriedad, tipo y estado), panel de detalle, diferenciación de propuestas/obligatorios/opcionales/oficiales, inconsistencias y estados sin metodología, planificación o equipo confirmado.
- ECO-02 `Validar -Perfil B51` (`6/6` backend unitario, `1/1` filtros y `8/8` navegación SSOT) y `Certificar -Perfil B51 -Autorizado` (`7/7` en `traceflow_cert` PG 17 validando `CASCADA`, `SCRUM`, `SCRUMBAN`, `DEVSECOPS`, `SDD`, accesos negativos y Chromium sin escrituras), más `5` suites focalizadas de backend, batería de frontend, lint y build aprobados.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b5.1) del asistente Paso 4, filtro/detalle de inconsistencias y ficha sin metodología.

**APTO PARA REVISIÓN VISUAL.** H02-B5.1 aprobado; base de continuidad H02-B5.2 (`fe5943f`).

## H02-B5.2 — Edición temporal de entregables y vinculación ECS (2026-12-01)

- Revisión de `origin/master` (`1965d6c`, fusión de `8679b1a`) sin fusionar ramas; base operativa `fe5943f`.
- `GET /projects/:id/deliverables-directory` (`build-deliverables-directory.ts`, `project-planning.service.ts`) ampliado en solo lectura con `canConfigure`, `suggestedEcs`, `officialEcs`, `milestonesCatalog`, `activitiesCatalog` y `teamParticipants`, preservando MIMCP, RBAC, SoD y aislamiento multitenant.
- Configurador temporal en memoria (`ProjectDeliverablesConfigurator.tsx`, `deliverablesEditor.ts`) integrado mediante pestaña (`Catálogo y detalle` / `Configurar entregables y ECS`) en `ProjectDeliverablesDirectory.tsx` y conectado al bloqueo por cambios sin guardar en `ProjectDetailView.tsx` y `MethodologySetupView.tsx` (`PendingEditContext`, `useBlocker`, `beforeunload`, `AdminModal`).
- Incluye alta/edición/eliminación en memoria, sugerencias ECS desde el snapshot MIMCP (`Aplicar sugerencias ECS MIMCP`, `Sugerir ECS`), vinculación con ECS oficial o candidato temporal, actividades/hitos/RACI, validación de duplicidades de código/ruta, bloqueo ante degradación de compuertas formales, advertencia ante pérdida de cambios y soporte sin metodología confirmada, reservando la persistencia para H02-B5.3.
- ECO-02 `Validar -Perfil B52` (`6/6` backend `deliverables-directory.spec.ts`, `2/2` `deliverablesEditor.spec.mjs`, `1/1` `deliverablesDirectory.spec.mjs`, `8/8` `navigation.spec.mjs`), `Certificar -Perfil B52 -Autorizado` (`2/2` en `traceflow_cert` PG 17 y Chromium sin escrituras), `5` suites focalizadas de backend (`70/70`), batería de frontend (`prototype test`), `lint` y `build` aprobados.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b5.2) de sugerencias ECS en Paso 4, errores de compuerta/duplicidad y ficha sin metodología confirmada.

**APTO PARA REVISIÓN VISUAL.** H02-B5.2 aprobado; base de continuidad H02-B5.3 (`79d9385`).

## H02-B5.3 — Persistencia, confirmación y trazabilidad de entregables (2026-12-01)

- Base `79d9385`. Migración incremental y reversible `202612010003_mimcp_deliverables_versions.sql` (`traceflow.project_deliverables_revision`, índice parcial de borrador único, disparador de inmutabilidad en versiones confirmadas y privilegios mínimos para `traceflow_app`: `SELECT, INSERT, UPDATE`), ejecutada únicamente en `traceflow_cert`.
- API de guardado y confirmación (`PATCH /projects/:id/setup/progress` con `deliverablesDraft`, `PUT /projects/:id/setup/step-4` con `deliverablesConfirmation`, recuperación en `GET /projects/:id/deliverables-directory` y `GET /projects/:id/setup` ocultando borradores a no responsables) respaldada por validación backend (`validate-deliverables.ts`), control de concurrencia (`FOR UPDATE` + `expectedRevision`), idempotencia, rollback transaccional, auditoría SHA-256 (`PROJECT_DELIV_DRAFT_SAVED`, `PROJECT_DELIV_CONFIRMED`) y bloqueo de bypass en endpoints históricos.
- Revalidación automática ante cambios metodológicos, de planificación o de equipo (`evaluateDeliverablesRevalidation` e `invalidateDeliverablesProgress`), preservando `config_item` oficiales, `project_deliverable`, líneas base y estado `BORRADOR` del proyecto.
- Interfaz conectada (`ProjectDeliverablesDirectory.tsx`, `ProjectDeliverablesConfigurator.tsx`, `ProjectDetailView.tsx`) diferenciando cambios pendientes, borrador guardado, configuración confirmada y referencias desactualizadas, además de trazabilidad confirmada en catálogo y modal sin metodología.
- ECO-02 `Validar -Perfil B53` (`9/9` backend deliverables, `3/3` editor, `1/1` directorio, `8/8` navegación SSOT), `Certificar -Perfil B53 -Autorizado` (`4/4` en `traceflow_cert` PG 17 incluyendo DDL rollback/reaplicación, concurrencia, rollback de auditoría, revalidación y Chromium), `6` suites focalizadas backend (`73/73`), `prototype` lint/build/test en verde.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-b5.3) de borrador recuperado, confirmación versionada con trazabilidad ECS y ficha sin metodología confirmada.

**APTO PARA REVISIÓN VISUAL Y AUTORIZACIÓN DE MIGRACIÓN (`202612010003_mimcp_deliverables_versions.sql`).** H02-B5.3 aprobado (`d6124c4`).

## H02-B5.3-R — Migración controlada a desarrollo (2026-12-01)

- Cierre controlado sobre `d6124c4`. Tras inspección visual sin defectos de las capturas H02-B5.3, se completaron en `traceflow_cert` sin repetir H02-B5.3 las comprobaciones DDL faltantes de `202612010003_mimcp_deliverables_versions.sql`: 5 FK `ON DELETE RESTRICT`, 4 `CHECK`, índice parcial único `uq_deliverables_one_draft` (`23505`), bloqueo de `DELETE` y `UPDATE` sobre versiones confirmadas (`23514`), privilegios mínimos de `traceflow_app` (`SELECT, INSERT, UPDATE`; denegados `DELETE, TRUNCATE, REFERENCES, TRIGGER`), rollback doble e idempotente (`project_team_revision` y `project_planning_revision` preservadas) y reaplicación doble.
- Con autorización expresa, ECO-02 generó y verificó un respaldo privado de `262183` bytes (`pg_restore --list`, lectura completa y SHA-256 `9eadc3551056f9745d2a0c3e8f1cd4149ed7a5f038e959d8b619926d17c4ca6f`) y aplicó exclusivamente `202612010003_mimcp_deliverables_versions.sql` en transacción única sobre PostgreSQL 17.12 en `127.0.0.1:5433/traceflow_mvp_dev`.
- Las huellas SHA-256 y ACL de las 38 tablas previas y funciones históricas coincidieron antes y después (`5` proyectos, `20` usuarios, `36` asignaciones de rol, `12` membresías, `13` `user_project_assignment`, `0` `project_team_revision`, `0` `project_deliverable`, `6` `config_item` y `187` filas en `audit_log` con cadena SHA-256 íntegra). La nueva `traceflow.project_deliverables_revision` quedó vacía con 5 FK `RESTRICT`, 4 `CHECK`, `uq_deliverables_one_draft`, `trg_preserve_confirmed_deliverables` y permisos mínimos para `traceflow_app` (`22` funciones totales en esquema `traceflow`).
- Instancia efímera de NestJS en loopback con PostgreSQL en solo lectura (`default_transaction_read_only=on`) confirmó HTTP `200` en `health`, `methodologies` (`5`), `setup`, `team-directory` y `deliverables-directory` (`PRJ-H02A-OLSNL`, `deliverablesConfig` vacío), rechazo `401` anónimo y `187` eventos de auditoría sin cambios.

**APTO PARA PUBLICACIÓN.** H02-B5 cerrado; base operativa `bbf7a1e`.

## H02-C.1 — Configuración segura de GitHub App (2026-12-01)

- Revisión de `origin/master` (`1965d6c`, ancestro de `bbf7a1e`) sin fusionar ramas; cero cambios pendientes en remoto e inspección completa de INIT-H04 (`github-api.client.ts`, `github.service.ts`, `github.controller.ts`, `github.module.ts`, `github.repository.ts`, webhooks). Sin migraciones SQL ni modificaciones en `traceflow_mvp_dev`, Supabase o PostgreSQL 16, y sin creación de apps/repositorios/webhooks reales.
- Diagnóstico seguro y control estricto sin fallback silencioso (`github-diagnostics.ts`, `github-api.client.ts`, `github.module.ts`, `github.service.ts`, `github.controller.ts`): `GET /api/v1/projects/:id/github/diagnostics` de solo lectura (`0` escrituras en BD), bloqueo explícito a `PU-08`, aislamiento organizacional/proyecto (`DA-06`), redacción de claves PEM/tokens/rutas y rechazo estricto de `GITHUB_CLIENT_MODE` inválido o combinado con `ALLOW_MOCK_GITHUB=true`.
- Interfaz de diagnóstico en la ficha (`ProjectDetailView.tsx`) y vista dedicada del asistente (`?paso=github` en `MethodologySetupView.tsx`, componentes `ProjectGitHubDiagnostics.tsx` y `githubDiagnostics.ts`) diferenciando los 6 estados (`NOT_CONFIGURED`, `MOCK`, `AUTHENTICATED`, `INSTALLATION_AVAILABLE`, `INSUFFICIENT_PERMISSIONS`, `CONNECTION_ERROR`), permisos mínimos (`metadata:read`, `contents:write`, `pull_requests:write`, `issues:write`) y checklist redactado. Documentación sin secretos en `backend/.env.example` y `docs/guias/GUIA_GITHUB_APP_MINIMA.md`.
- ECO-02 `Validar -Perfil C1` (`77/77` backend GitHub: `42` integración, `32` webhooks, `3` diagnóstico; `2/2` `githubDiagnostics.spec.mjs`; `8/8` `navigation.spec.mjs`), `Certificar -Perfil C1 -Autorizado` (`2/2` en `traceflow_cert` PG 17 y Chromium sin escrituras; `81` restantes omitidas por filtro `--c1-only`), `backend` lint/build y `prototype` lint/build/test aprobados.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-c1) de la tarjeta de diagnóstico en la ficha y del asistente seguro (`?paso=github`) con guía y estados.

**LISTO PARA REVISIÓN Y CONFIGURACIÓN SEGURA DE GITHUB APP REAL (cuando se autorice).** Sin push, merge ni inicio de H02-C.2.

## H02-C.1-R — Conexión real GitHub en solo lectura (2026-12-01)

- Base `60a7605`. Verificada ACL exclusiva del titular (`ownerOk=True`, `nonOwnerRules=0`) en `backend/.env` y en el archivo `.pem` configurado por ruta, junto con `GITHUB_CLIENT_MODE=live`, `ALLOW_MOCK_GITHUB=false`, `GITHUB_APP_ID=6014041` y `GITHUB_APP_SLUG=traceflow-scm-dev` (sin webhook secret ni secretos impresos).
- Autenticación real con GitHub API en solo lectura (`GET /app` -> `TraceFlow-SCM-Dev`, `GET /app/installations` -> instalación `187993171` en `JMedina255`, `selected`, `GET /installation/repositories` -> `JMedina255/TraceFlow_SCM_Sandbox` `id=1479802079`, rama `master`, `permissions.push=false`). Permisos efectivos detectados: `contents:read`, `metadata:read`, `pull_requests:read`.
- Ampliado `GitHubService.getDiagnostics` (`github.service.ts`) para reportar brechas de permisos propios de la GitHub App aun sin fila activa en `organization_github_installation`. En `traceflow_mvp_dev` (`default_transaction_read_only=on`), `getDiagnostics('PRJ-001')` devolvió `state='INSUFFICIENT_PERMISSIONS'`, `mode='live'`, `silentFallbackAllowed=false`, `app.verified=true`, brechas `contents:write`, `pull_requests:write`, `issues:write`, `0` fugas de secretos y `audit_log` intacto (`187` filas, `0` vínculos en `github_integration`).
- Actualizado ECO-02 (`operar.ps1`, `postgres.cjs`, `scripts/ops/README.md`) con el modificador explícito `-Iniciar -GitHubLive -Autorizado` (validado arranque `/api/v1/health` + detención limpia con PG 17 en solo lectura), preservando `mock` por defecto en `Iniciar`, `Validar` y `Certificar`.
- Validación post-cambio sin repetir C1: `backend` `lint`/`build`, `github-diagnostics.spec.ts` (`3/3`), `cert-runner-safeguards.spec.ts` (`16/16`) y `Validar -Perfil Rapido` aprobados.

**NO APTO PARA H02-C.2.** La App `6014041` y la instalación `187993171` solo tienen permisos de lectura (`push: false`, faltan `contents:write`, `pull_requests:write`, `issues:write` y `GITHUB_WEBHOOK_SECRET`). Sin push, merge ni H02-C.2.

## H02-C.1-R2 — Separación de permisos y capacidades operativas (2026-12-01)

- Revisión de `github-diagnostics.ts`, `github-api.client.ts`, `github.service.ts` y `webhooks/` sobre `645287a` (sin repetir C1/C1-R ni modificar GitHub ni `traceflow_mvp_dev`):
  - **Consulta/catálogo (solo lectura):** `metadata:read` + `contents:read` (`probeAppConnection`, `getInstallation`, `listInstallationRepositories`, `getRepository`, `getBranch`, `getCommit`).
  - **Vinculación formal y escritura SCM:** `contents:write` (`repoDetails.permissions.push === true` exigido por `linkExistingRepository` y `validateIntegrationAccess`).
  - **Webhooks:** `GITHUB_WEBHOOK_SECRET` (HMAC-SHA256) + eventos suscritos; el procesador solo invoca `getCommit` (`contents:read`).
  - **Activación integral:** `github_completed=true` tras vinculación `VALIDATED` con `push`; `pull_requests`/`issues` en escritura carecen de operaciones en el cliente actual.
- Refinado el diagnóstico y su UI (`github-diagnostics.ts`, `github.service.ts`, `types/github.ts`, `githubDiagnostics.ts`, `ProjectGitHubDiagnostics.tsx`, `GUIA_GITHUB_APP_MINIMA.md`) para exponer `capabilities` (`readCatalog`, `linkRepository`, `writeOperations`, `webhooks`, `projectActivation`) distinguiendo conexión válida en lectura (`readCatalog`) de capacidades operativas pendientes, preservando intactas las guardas de escritura/vinculación y activación.
- Validación focalizada (`backend`/`prototype` lint/build/test, `Validar -Perfil C1`: `77/77` backend GitHub, `2/2` `githubDiagnostics.spec.mjs`, `8/8` `navigation.spec.mjs`; `Validar -Perfil Rapido`: `16/16`) aprobada.

**APTO PARA H02-C.2 EN SOLO LECTURA (`readCatalog`); BLOQUEADAS VINCULACIÓN/ESCRITURA (`contents:write`), WEBHOOKS (`GITHUB_WEBHOOK_SECRET`) Y ACTIVACIÓN INTEGRAL.** Sin push, merge ni inicio de C2.

## H02-C.2.1 — Directorio de repositorios reales (2026-12-02)

- Base `fb8b1b3`. Implementados endpoints de solo lectura (`0` escrituras en BD, RBAC `PU-08` bloqueado, aislamiento `DA-06`, validación `SEC-04` y redacción de secretos) en `github.controller.ts`, `github.service.ts`, `github.repository.ts` y `github-api.client.ts`: `GET /projects/:id/github/directory` (instalaciones, indicadores, búsqueda, filtros de visibilidad/permisos/vinculación y paginación), `GET /projects/:id/github/repositories/:owner/:repo/branches` (ramas paginadas) y `GET /projects/:id/github/repositories/:owner/:repo/last-commit` (último commit).
- UI integrada en asistente (`?paso=github&vista=directorio` en `ProjectGitHubDiagnostics.tsx`) y ficha (`AdminModal` `"Directorio de repositorios GitHub"`, componente `ProjectGitHubDirectory.tsx` + `githubDirectory.ts`), cubriendo propietario, visibilidad, rama predeterminada, permisos efectivos, vinculación, ramas, último commit y estados vacíos/carga/error/permisos insuficientes (incluidos repositorios sin ramas iniciales).
- Consultas reales en solo lectura acreditadas sobre instalación `187993171` (`JMedina255`) y `JMedina255/TraceFlow_SCM_Sandbox` (`id=1479802079`, `master`, `public`, `push=false`, `0` ramas iniciales), manteniendo `traceflow_mvp_dev` intacta (`187` eventos `audit_log`, `0` vínculos).
- Validación post-cambio (`backend` lint/build, `prototype` lint/build/test, `Validar -Perfil C21`: `6/6` backend `github-directory`+`github-diagnostics`, `2/2` `githubDirectory.spec.mjs`, `2/2` `githubDiagnostics.spec.mjs`, `8/8` `navigation.spec.mjs`; `Certificar -Perfil C21 -Autorizado`: `2/2` en `traceflow_cert` y Chromium, `83` omitidas por `--c21-only`) aprobada.
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-c2.1) del modal en la ficha y del directorio con búsqueda, detalle, ramas y último commit en el asistente.

**APTO PARA REVISIÓN VISUAL.** Detenido sin push, merge ni H02-C.2.2.

## H02-C.2.2 — Configuración Git temporal (2026-12-02)

- Base `39b6b87`. Implementado endpoint en solo lectura `GET /api/v1/projects/:id/github/config-context` (`github.controller.ts`, `github.service.ts`, `github.repository.ts`, `github-config-context.ts`) para exponer snapshot MIMCP vigente, contratos de estrategias (`GIT_FLOW`, `GITHUB_FLOW`, `TRUNK_BASED`, `SPEC_BRANCH`), referencias ECS oficiales y entregables confirmados, con RBAC (`PU-08` bloqueado), aislamiento `DA-06` y `0` escrituras en BD.
- Interfaz temporal en memoria `ProjectGitHubConfig.tsx` (`githubConfig.ts`, `ProjectGitHubDiagnostics.tsx`) en el asistente (`?paso=github&vista=config`) y modal `"Configuración Git temporal"` desde la ficha: selección de instalación y repositorio autorizado, estrategia sugerida MIMCP personalizable (y soporte sin metodología confirmada), rama principal y ramas propuestas diferenciadas de las existentes en GitHub, validaciones (sintaxis Git, duplicidades, `push=false`, repositorio vacío, rutas ECS y cambio de versión/estrategia MIMCP), árbol de vista previa y confirmación de descarte (`PendingEditContext`, `useBlocker`, `beforeunload`, cambio de pestaña o cierre de modal).
- Manteniendo GitHub real y `traceflow_mvp_dev` sin escrituras ni vinculaciones persistentes. Validación aprobada: `backend` lint/build, `prototype` lint/build/test, `Validar -Perfil C22` (`3/3` `github-config.spec.ts`, `3/3` `githubConfig.spec.mjs`, `8/8` `navigation.spec.mjs`) y `Certificar -Perfil C22 -Autorizado` (`2/2` en `traceflow_cert` y Chromium, `85` omitidas por `--c22-only`).
- [Capturas sintéticas](docs/evidence/mvp-h02/h02-c2.2) en asistente (`01`), modal con validación `push=false` (`02`) y proyecto sin metodología (`03`).

**APTO PARA REVISIÓN VISUAL.** Detenido sin push, merge ni H02-C.2.3.

## H02-C.2.3 — Persistencia y vinculación Git (2026-12-02)

- Base `e5852fb`. Creada migración incremental y reversible (`202612020001_github_config_versions.sql` + `_rollback.sql`) con tabla `traceflow.project_github_config_revision`, borrador único por proyecto, inmutabilidad en versiones confirmadas (`23514`), privilegios mínimos `SELECT, INSERT, UPDATE` para `traceflow_app` (`REVOKE DELETE`) y enlace al snapshot MIMCP y revisión de entregables vigentes cuando existan.
- Backend ([github.repository.ts](backend/src/modules/github/github.repository.ts), [github.service.ts](backend/src/modules/github/github.service.ts), [github.controller.ts](backend/src/modules/github/github.controller.ts), [github-config-context.ts](backend/src/modules/github/github-config-context.ts), [git-config.dto.ts](backend/src/modules/github/dtos/git-config.dto.ts)) y [project-planning.service.ts](backend/src/modules/projects/project-planning.service.ts): `PATCH /github/config/draft`, `PUT /github/config/confirm` y `POST /github/config/revalidate` con guardado en solo lectura/vacío, concurrencia, idempotencia, auditoría SHA-256, rollback transaccional, vinculación mediante `github_integration` preservando guarda `contents:write`/`push=false`/repos vacíos, revalidación automática ante cambios y bloqueo de bypass en `/setup/progress`.
- Frontend ([githubConfig.ts](prototype/src/features/projects/githubConfig.ts), [ProjectGitHubConfig.tsx](prototype/src/features/projects/ProjectGitHubConfig.tsx), [ProjectGitHubDiagnostics.tsx](prototype/src/features/projects/ProjectGitHubDiagnostics.tsx)): corregidas referencias residuales `main`/`master` con `rebaseTempGitConfigPrimary`, diferenciadas validez estructural, compatibilidad metodológica y disponibilidad operativa, y añadida gestión de borrador guardado, confirmación y revalidación.
- Validación en `traceflow_cert` con fixtures sintéticos (`backend`/`prototype` lint/build/test, `Validar -Perfil C23`: `5/5` `github-config.spec.ts`, `16/16` `cert-runner-safeguards.spec.ts`, `4/4` `githubConfig.spec.mjs`, `8/8` `navigation.spec.mjs`; `Certificar -Perfil C23 -Autorizado`: `4/4` en PostgreSQL/Chromium, `87` omitidas por `--c23-only`) y [capturas sintéticas](docs/evidence/mvp-h02/h02-c2.3).

**APTO PARA REVISIÓN Y AUTORIZACIÓN DE CONEXIÓN OPERATIVA REAL.** Sin ampliación de permisos, webhooks, ramas remotas ni escritura en desarrollo. Detenido sin push, merge ni H02-C.3.

## H02-C.2.3-R — Cierre controlado y migración a desarrollo (2026-12-02)

- Correcciones sobre `5d4f634`: [ProjectGitHubConfig.tsx](prototype/src/features/projects/ProjectGitHubConfig.tsx), [ProjectGitHubDiagnostics.tsx](prototype/src/features/projects/ProjectGitHubDiagnostics.tsx) y [githubConfig.ts](prototype/src/features/projects/githubConfig.ts) actualizan el título del modal (`Configuración y vinculación Git`), diferencian visualmente versión confirmada de borrador en otro repositorio, distinguen confirmación simulada (`mock`) de vinculación real (`live`) y eliminan flechas de ascendencia Git no verificada en ramas remotas existentes (`baseBranch` indefinido en `EXISTING_REMOTE`).
- [github.service.ts](backend/src/modules/github/github.service.ts) y [github-config-context.ts](backend/src/modules/github/github-config-context.ts) garantizan que `isMock` nunca habilite `linkRepository`, `writeOperations`, `webhooks`, `projectActivation` ni `realLinkAccredited`, ni marque `github_completed=true` en desarrollo mock.
- Completadas en `traceflow_cert` (`Certificar -Perfil C23R -Autorizado`: `2/2`, `91` omitidas; `24/24` backend unitario; `prototype` lint/build/test con `4/4` `githubConfig.spec.mjs`) las comprobaciones DDL de `202612020001_github_config_versions.sql`: rollback doble, reaplicación doble, 4 FK `RESTRICT` (`23503`), 6 `CHECK` (`23514`), unicidad de borrador/versión (`23505`), inmutabilidad `UPDATE`/`DELETE` (`23514`) y privilegios mínimos para `traceflow_app`.
- Tras respaldo privado ECO-02 verificado (`269240` bytes, SHA-256 `0a420ba6261f754d84f237cc8cfb6465ba92f7d8e54a95154ce1d16c7a508252`), aplicada exclusivamente `202612020001_github_config_versions.sql` sobre PostgreSQL 17.12 `127.0.0.1:5433/traceflow_mvp_dev`: 39 tablas y 22 funciones históricas idénticas por SHA-256/ACL (`187` `audit_log`, `0` `github_integration`), nueva `traceflow.project_github_config_revision` vacía (`0` filas) y verificación HTTP/servicio en solo lectura (`default_transaction_read_only=on`).

**APTO PARA VINCULACIÓN REAL** (requiere `contents:write` y rama publicada al ejecutar la vinculación en GitHub real). Sin push, merge ni H02-C.3.

## QA-MVP-DEF-001 — Validación UUID de equipo para cuentas históricas (2026-12-02)

- **Causa raíz y corrección:** El frontend ya enviaba `person.id` (UUID) y no `USR-XXX`, pero `@IsUUID()` (`validator.isUUID` `'all'`) en [team-draft.dto.ts](backend/src/modules/projects/dtos/team-draft.dto.ts) rechazaba los UUID deterministas históricos de `USR-001..USR-004` (`a0000001-0000-0000-0000-000000000001..4`) por sus nibbles `0`. Se incorporó `@IsPostgresUuid()` ([is-postgres-uuid.validator.ts](backend/src/common/validators/is-postgres-uuid.validator.ts)) en `TeamAssignmentItemDto.userId` conservando formato estricto 8-4-4-4-12, rechazo de `USR-XXX`, RBAC y SoD.
- **Verificación:** `Validar -Perfil B43` (`5/5` `teamRoleConfig.spec.mjs`, `8/8` `navigation.spec.mjs`), `team-draft-validation.spec.ts` (`2/2`), `backend`/`prototype` lint y build, y reproducción completa (selección múltiple, borrador, recuperación y confirmación con y sin metodología) en `traceflow_cert` preservando datos existentes y `traceflow_mvp_dev`.

## QA-MVP-DEMO-02 — Simplificación de credenciales DEMO locales (2026-12-02)

- **Implementación:** Incorporada opción `--reset-passwords` y guarda `assertSafeDisposableDemoResetDatabase` en [provision-demo.ts](backend/src/scripts/provision-demo.ts) (`updatePasswordHash` en [users.repository.ts](backend/src/modules/users/users.repository.ts), Argon2id por cuenta, revocación de sesiones previas y auditoría `DEMO_PASSWORDS_RESET`), restringida a bases locales descartables (`traceflow_cert`).
- **Custodia y documentación:** Actualizados `credenciales.env` externo y `DEMO_ACCOUNTS.local.md` (excluidos por `.gitignore`), y actualizadas [DEMO_PROVISIONING_GUIDE.md](docs/evidence/mvp-h01/DEMO_PROVISIONING_GUIDE.md) y [ENV03_POSTGRES_LOCAL_GUIDE.md](docs/evidence/mvp-h01/ENV03_POSTGRES_LOCAL_GUIDE.md) sin secretos versionados.
- **Verificación:** `demo-provisioning.spec.ts` (`4/4`), restablecimiento en `traceflow_cert` (`9/9` `PASSWORD_RESET`, `9` hashes Argon2id únicos, sesiones revocadas, `9/9` logins/logouts `200`), preservación de `USR-001..004`, `USR-014`, `PRJ123` y `traceflow_mvp_dev`.

## PORT-01 — Instalación reproducible desde GitHub (2026-12-02)

- **Orquestación y separación de BD:** Creados [instalar-mvp.ps1](scripts/ops/instalar-mvp.ps1), [init-local-mvp-db.ts](backend/src/scripts/init-local-mvp-db.ts) y [package.json](package.json) (`npm run mvp:*`) separando `traceflow_demo` (`Demo`, GitHub `mock`), `traceflow_mvp_dev` (`Desarrollo`, recuperación opcional desde `.dump`) y `traceflow_cert` (`CERT`), bloqueando puerto `5432` y preservando bases/servicios existentes.
- **Documentación y plantillas:** Actualizados [README.md](README.md), [backend/.env.example](backend/.env.example), [prototype/.env.example](prototype/.env.example) y creado [README_INSTALACION_MVP.md](README_INSTALACION_MVP.md) sin secretos ni contraseñas versionadas.
- **Certificación:** `mvp:diagnostico`, instalación limpia (`19` migraciones, `5` MIMCP, `9/9` DEMO-01), segunda ejecución idempotente (`0` migraciones, `SKIPPED_EXISTING`) y reinicio (`Detener`/`Iniciar`) con persistencia íntegra de `PRJ-PORT01-CERT` en `traceflow_isolated_test`, preservando `PRJ123`, `traceflow_cert`, `traceflow_mvp_dev` y bases legacy.

## PORT-02 — Guía de distribución del MVP (2026-12-02)

- **Documentación autónoma:** Creado [GUIA_MVP_TRACEFLOW.md](GUIA_MVP_TRACEFLOW.md) y enlazado en [README.md](README.md) cubriendo requisitos, instalación `npm run mvp:instalar`, comandos cortos, separación `traceflow_demo`/`traceflow_mvp_dev`/`traceflow_cert`, perfiles `PU-01..PU-09`, guion `PU-08 -> PU-09`, matriz `CU-01..CU-35` contrastada con SRS/SAD/código, alcance MIMCP/GitHub `mock`, checklist QA, solución de problemas y plantilla de incidencias.
- **Verificación:** Validación de enlaces Markdown, cero secretos ni cambios en código/BD y `npm run ops:seguridad` (`0` hallazgos).

## SESSION-04 — Cierre y continuidad (2026-12-02)

- **Publicación (`PUB-MVP-01`):** Publicados en `origin/feat/mvp-integral-traceflow` los incrementos hasta `PORT-02` (`2bb2b56bb12d9e64548f1281b49f85ee7883ae6e`), verificado por `Seguridad` (`0` hallazgos) y sincronización `0/0`.
- **Detención y estado operativo:** Backend (`3001`) y frontend (`5173`) detenidos limpiamente; `operar.ps1 -Accion Estado` confirma `Backend3001=false`, `Frontend5173=false`, PostgreSQL 17 (`127.0.0.1:5433`) activo y puerto `5432` aislado.
- **Respaldo privado y custodia:** Generado en `%USERPROFILE%\Desktop\TraceFlow_SESSION04_2026-12-02` (`10` archivos, `561945` bytes, ACL exclusiva del titular, `0` fallos en `MANIFEST_SHA256.csv`, sin duplicar repositorio, `node_modules` ni scripts):
  - `traceflow_mvp_dev.dump` (`285348` bytes, SHA-256 `4cb97e675201e783b1eac09ca348ac3aae958a2c9b0090914a7640606eafd525`; `40` tablas, `20` usuarios, `6` proyectos, `214` eventos `audit_log`).
  - `traceflow_cert.dump` (`266810` bytes, SHA-256 `b6bdf8b10dababdc4b4f165d1348c07d5e1c827ea42f7cbaed3bd070bf23e9ee`; `40` tablas, `14` usuarios, `8` proyectos incluido `PRJ123`, `90` eventos `audit_log`).
  - `traceflow_demo`: inexistente en `127.0.0.1:5433` al cierre (no aplica dump).
  - Configuraciones privadas preservadas (`backend.env`, `backend.env.cert`, `prototype.env.local`, `credenciales.env`, `traceflow-app.pem`, `DEMO_ACCOUNTS.local.md`) y `GUIA_RECUPERACION.md`.
- **Incidencias resueltas y pendientes:** Corregidos rechazo UUID histórico (`QA-MVP-DEF-001`) y homogeneización local DEMO (`QA-MVP-DEMO-02`). Permanece pendiente en GitHub App `6014041` la ampliación de `contents:write` (`push=false`) y `GITHUB_WEBHOOK_SECRET` para vinculación real.
- **Próxima etapa:** `H02-C.2.4` (o ampliación controlada de permisos GitHub App), sin merge a `master`.

## SESSION-05 — REC-07 | Recuperación y cierre operativo (2026-12-03)

- **Recuperación en estación personal (`b23649f`):** Verificado `MANIFEST_SHA256.csv` (`9/9`), respaldado estado local previo en `..\backup-local-pre-session05-20261203` y restauradas custodia privada (`%LOCALAPPDATA%\TraceFlow\privado\`, rutas actualizadas en `backend/.env`), `traceflow_mvp_dev` (`40` tablas, `20` usuarios, `6` proyectos, `215` `audit_log`) y `traceflow_cert` (`40` tablas, `14` usuarios, `8` proyectos, `113` `audit_log`).
- **Entorno Demo (`traceflow_demo`):** Inicializado mediante `instalar-mvp.ps1 -Accion Instalar -Modo Demo` (`19/19` migraciones, `5` plantillas MIMCP, `9/9` cuentas `DEMO-01`, GitHub `mock`), preservando íntegramente `traceflow_mvp_dev` y `traceflow_cert`.
- **Corrección operativa ECO-02/PORT-01:** Actualizado `Test-Port` en [operar.ps1](scripts/ops/operar.ps1) para comprobar loopback IPv4 (`127.0.0.1`) e IPv6 (`::1`) y evitar interferencia de proxy en loopback (`Get-LoopbackNoProxyValue` en `operar.ps1` y `-NoProxy` en [instalar-mvp.ps1](scripts/ops/instalar-mvp.ps1)). Documentada la alternancia entre Demostración y Desarrollo en [README_INSTALACION_MVP.md](README_INSTALACION_MVP.md) y [GUIA_MVP_TRACEFLOW.md](GUIA_MVP_TRACEFLOW.md).
- **Verificación en Demostración (`http://localhost:5173` / `http://127.0.0.1:3001/api/v1`):** `operar.ps1 -Accion Estado` (`Backend3001=true`, `Frontend5173=true`, `PostgreSQL5433=true`), `Validar -Perfil Salud`, renderizado UI `/login` sin errores en navegador headless, `9/9` logins/me/logout (`PU-01..PU-09`) con `credenciales.env` y flujo principal `PU-09` (`PRJ-DEMO-01`, setup, metodología, equipo, entregables, diagnóstico GitHub `mock`) + `PU-08` (`/admin/users`).

**APTO PARA `H02-C.2.4`.** Sin push, merge ni inicio de `H02-C.2.4` hasta autorización expresa.

## H02-C.2.4 — Ciclo de vida de vinculación, desvinculación lógica e historial Git (2026-12-03)

- **Backend ([github.repository.ts](backend/src/modules/github/github.repository.ts), [github-config-context.ts](backend/src/modules/github/github-config-context.ts), [github.service.ts](backend/src/modules/github/github.service.ts)):**
  - Incorporado historial de revisiones confirmadas (`findGitConfigHistory`, orden descendente por `version`) en `persistence.history` y resumen de sincronización de ramas en solo lectura (`buildBranchSyncSummary` -> `persistence.branchSyncSummary`: rama principal y ramas propuestas existentes vs pendientes de creación, sin escrituras remotas).
  - Corregida la coherencia tras desvinculación lógica (`UNLINKED`): `evaluateGitConfigRevalidation` marca `checks.unlinkedIntegration = true` (`OPERATIONAL_BLOCKED`) y `assembleConfigContext` diferencia `UNLINKED` en `readOnlyNotice`, permitiendo guardar nuevo borrador y confirmar `v2+` en el mismo u otro repositorio.
  - Alineado `validateIntegrationAccess` con la guarda `mock` (`!isMock || NODE_ENV === 'test'`) para no acreditar `github_completed=true` en modo simulado.
- **Frontend ([types/github.ts](prototype/src/types/github.ts), [apiClient.ts](prototype/src/services/api/apiClient.ts), [githubConfig.ts](prototype/src/features/projects/githubConfig.ts), [ProjectGitHubConfig.tsx](prototype/src/features/projects/ProjectGitHubConfig.tsx), [ProjectGitHubDiagnostics.tsx](prototype/src/features/projects/ProjectGitHubDiagnostics.tsx)):**
  - Integrados `validateGitHubIntegration` (`Verificar acceso remoto`), `unlinkGitHubRepo` (`Desvincular repositorio` con confirmación), resumen de sincronización de ramas en solo lectura, historial de revisiones confirmadas y actualización del mensaje del asistente en `ProjectGitHubDiagnostics.tsx`.
- **Verificación focalizada (sin mutaciones en GitHub real, `traceflow_mvp_dev` ni `traceflow_demo`):**
  - `backend` `build`/`lint`, `Validar -Perfil C23R` (`6/6` `github-config.spec.ts`, `16/16` `cert-runner-safeguards.spec.ts`, `5/5` `githubConfig.spec.mjs`, `8/8` `navigation.spec.mjs`), `51/51` Vitest GitHub (`github-integration.spec.ts` `42/42`, `github-diagnostics.spec.ts` `3/3`, `github-config.spec.ts` `6/6`), `prototype` `build`/`lint`/`test` aprobados.
  - Comprobación física en `127.0.0.1:5433/traceflow_cert` (rol efímero sin privilegios, proyecto sintético `PRJ-C24-1471C0` con `MockGitHubApiClient`): confirmar `v1`, `branchSyncSummary`, `unlinkRepository` (`UNLINKED` + `unlinkedIntegration=true`) y re-vinculación `v2` con `history=[2,1]` aprobados.

**APTO PARA REVISIÓN.** Detenido sin push, merge ni inicio de `H02-C.3`.

## H02-C.2.4-QA — Certificación visual y funcional E2E (2026-12-03)

- **Ejecución E2E en Chromium sobre `127.0.0.1:5433/traceflow_cert` (`NODE_ENV=development`, `GITHUB_CLIENT_MODE=mock`, rol efímero sin privilegios, proyecto sintético `PRJ-C24QA-8867AB`):**
  - Verificados en navegador real: borrador y confirmación simulada `v1`, verificación de acceso remoto (`VALIDATED` manteniendo `github_completed=false` y `realLinkAccredited=false`), resumen de sincronización de ramas en solo lectura, desvinculación lógica (`UNLINKED` + bloqueo `OPERATIONAL_BLOCKED`), revinculación `v2` en segundo repositorio e historial descendente `[v2, v1]`.
  - Verificados controles RBAC: `PU-08`, `PU-06` y `PU-09` externo denegados (`403`); `PU-06` bloqueado en `/setup` (`AccessDeniedView`); `PU-03` limitado a solo lectura en el modal sin botones de guardado, confirmación, verificación, desvinculación ni revalidación.
- **Defectos corregidos en [ProjectGitHubConfig.tsx](prototype/src/features/projects/ProjectGitHubConfig.tsx):**
  - `setBranchesLoading` solo se activa cuando cambia `repoId` al seleccionar repositorio (evita estado `consultando…` persistente).
  - Botón `Revalidar configuración` restringido a `readyContext.canConfigure` para evitar llamadas `403` desde vistas de solo lectura.
- **Evidencias y regresión posterior:** `5` [capturas sintéticas](docs/evidence/mvp-h02/h02-c2.4), `prototype` `build`/`lint`/`test` y E2E Chromium con `0` errores de consola/página y `traceflow_mvp_dev`/`traceflow_demo` preservadas.

**APTO PARA `H02-C.3` (cuando se autorice).** Sin push, merge ni inicio de `H02-C.3`.

## H02-C.3.2 — Instalaciones organizacionales y observabilidad GitHub (2026-12-03)

- **Backend ([github-api.client.ts](backend/src/modules/github/github-api.client.ts), [github.entity.ts](backend/src/modules/github/github.entity.ts), [register-installation.dto.ts](backend/src/modules/github/dtos/register-installation.dto.ts), [github-diagnostics.ts](backend/src/modules/github/github-diagnostics.ts), [github.repository.ts](backend/src/modules/github/github.repository.ts), [github.service.ts](backend/src/modules/github/github.service.ts), [github.controller.ts](backend/src/modules/github/github.controller.ts), [github.module.ts](backend/src/modules/github/github.module.ts)):**
  - Expuestos `GET/POST /projects/:id/github/installations`, `GET/POST /organizations/:orgId/github-installations` y `GET /projects/:id/github/events` (solo lectura).
  - Endurecido el registro/sincronización idempotente de instalaciones: bloqueo explícito de `PU-08`, aislamiento organizacional `DA-06` (`403` fuera de organización y `409 Conflict` ante intento de asociar un `installationId` ya registrado en otra organización), validación contra GitHub App (`getInstallation`, rechazo `404` si no existe, `400` si `suspended_at` o `expectedAccountLogin` distinto, `403` si falta `contents:read`), auditoría SHA-256 sin duplicar registros idempotentes y banderas explícitas `simulatedMode` / `realInstallationAccredited`.
  - Añadido `findEventsByProject` en `GitHubRepository` (`postgres` y `mock`) con conteos por estado, paginación, filtro por `status`/`eventType`, resumen de payload redactado mediante `sanitizeGitHubDiagnosticText` y diagnóstico de webhooks en solo lectura (`endpointPath`, `webhookSecretConfigured`, `webhookReadinessState`, sin activación de webhooks).
- **Frontend ([types/github.ts](prototype/src/types/github.ts), [apiClient.ts](prototype/src/services/api/apiClient.ts), [githubDiagnostics.ts](prototype/src/features/projects/githubDiagnostics.ts), [ProjectGitHubEvents.tsx](prototype/src/features/projects/ProjectGitHubEvents.tsx), [ProjectGitHubDiagnostics.tsx](prototype/src/features/projects/ProjectGitHubDiagnostics.tsx)):**
  - Integrados listado/registro validado de instalaciones organizacionales (distinción visual `Simulado (mock — no acredita real)` vs `Acreditada en vivo`, formulario visible solo a `OWNER`/`ADMIN`) y pestaña `Eventos y Webhooks` (`?paso=github&vista=eventos`) con diagnóstico solo lectura y filtro por estado.
- **Verificación focalizada y QA E2E (`127.0.0.1:5433/traceflow_cert`, fixtures sintéticos y `GITHUB_CLIENT_MODE=mock`):**
  - Backend: `tsc --noEmit`, `npm run build` y `81/81` pruebas Vitest en `4` suites (`github-installations-observability.spec.ts` `4/4`, `github-integration.spec.ts` `42/42`, `github-webhooks.spec.ts` `32/32`, `github-diagnostics.spec.ts` `3/3`).
  - Frontend: `githubDiagnostics.spec.mjs` `4/4`, `oxlint` `0` errores, `tsc -b` y `vite build` aprobados.
  - E2E Chromium (`PRJ-C32-693123`): validados puertas HTTP RBAC/DA-06 (`PU-08` `403`, externo `403`, miembro `403`, cross-org `409`, login esperado `400`, suspendida `400`), registro UI + repetición idempotente sin duplicar `audit_log` y manteniendo `github_completed=false`, observabilidad de eventos con redacción `[TOKEN_REDACTADO]` y aislamiento interproyecto, y vista de solo lectura para miembro no administrador; `5` [capturas sintéticas](docs/evidence/mvp-h02/h02-c3.2) con `0` errores de consola/página.
  - Preservación: `traceflow_mvp_dev` (`6` proyectos, `1` instalación, `0` eventos, `215` `audit_log`) y `traceflow_demo` (`4` proyectos, `1` instalación, `0` eventos, `35` `audit_log`) intactas; instalación real `187993171` no registrada (`real_inst=0`).

**APTO PARA REVISIÓN Y SIGUIENTE INCREMENTO (`H02-C.3.3` cuando se autorice).** Commit local sin push ni merge.


## SESSION-05 — Cierre controlado (2026-12-03)

- **Base certificada y publicada:** H02-C.3.2 en 111bb73, rama feat/mvp-integral-traceflow. La divergencia previa era 0 remotos y 1 local respecto a 64e9c79. El escaneo del rango, incluido OCR de 5 imágenes, dio 0 hallazgos. GitHub confirmó 111bb73 tras el avance rápido.
- **H02-C.3.3 suspendido:** árbol e índice limpios en la revisión inicial, sin cambios parciales recuperables ni rama WIP. La consulta de solo lectura de traceflow_cert no encontró proyectos ni tablas con los marcadores del incremento, ni sesiones de cliente ajenas.
- **Continuidad al autorizarse:** implementar elegibilidad, endpoint e interfaz de activación, con validación de equipo, metodología, entregables e integración GitHub real. Resolver la atribución de roles de CU-35 entre el SRS y la matriz de perfiles. Contrastar las dependencias de ramas y exigir webhook validado según RN-12. Persistir DA-04 para habilitar RFC, con RBAC, aislamiento organizacional, idempotencia, transacciones, auditoría, protección contra simulación y bloqueo al desvincular. Ejecutar pruebas focalizadas y E2E en traceflow_cert.
- **Respaldo privado:** TraceFlow_SESSION05_2026-12-03 junto al repositorio. Contiene los tres dumps, seis archivos de configuración y custodia, una guía y el manifiesto. Se comprobó la lectura completa de los tres archivos con pg_restore, la integridad SHA-256 de las 10 entradas y el acceso exclusivo en los 14 elementos, incluidas las carpetas. SHA-256 del manifiesto B06165B8C6804AE5E0002ACE4332D550F3B6653E0160B803C3F25347A416FFFE.
- **Servicios:** backend y frontend detenidos, sin procesos temporales de TraceFlow identificados. PostgreSQL 17 conserva su listener en 127.0.0.1:5433. El cierre documental queda local.

**APTO PARA CIERRE DE SESSION-05.** El próximo incremento es H02-C.3.3, pendiente de autorización.

## SESSION-06 — GIT-02 (2026-12-13)

- **CERT · PASS.** Instalación `187993171` acreditada `live` para `ORG-EXODO`, con idempotencia, RBAC 403, DA-06 409, cadena SHA-256 íntegra y filas preexistentes preservadas en 40 tablas.
- **DEV · Acceso recuperado.** GIT-02-R2 restableció la contraseña de `USR-001` en una sola transacción, revocó una sesión y preservó identidad, perfiles, membresías y proyectos. El acceso manual con la nueva credencial pasó y permitió confirmar `PU-09` en la sesión del mismo `OWNER`. [HANDOFF §§67–68](docs/evidence/mvp-h01/HANDOFF.md).
- **DEV · PASS.** Instalación `187993171` de `JMedina255` en `ORG-EXODO`, `ACTIVE` y acreditada en modo `live`. La repetición fue idempotente. Una fila y un evento `GITHUB_INSTALLATION_REGISTERED`, con 222 entradas de auditoría SHA-256 íntegras. La UI conserva la acreditación tras recargar. No se vinculó un repositorio. [HANDOFF §68](docs/evidence/mvp-h01/HANDOFF.md).

## SESSION-06 — GIT-03 / GIT-04 parcial / GIT-05-PRE (2026-12-13)

- **GIT-03 · PASS.** El catálogo `live` de `PRJ-001` en API y UI mostró solo el sandbox de la instalación `187993171` (`selected`). Filtros comprobados e instalación suspendida rechazada con 403. DA-06 contrastado con H02-C.2.1.
- **GIT-04 · Parcial.** Cero ramas, rama base declarada `master` sin publicar y sin commits. GitHub devolvió un colaborador. TraceFlow carece de endpoint e interfaz de colaboradores.
- **GIT-05-PRE · PASS.** `metadata:read`, `contents:read`, `pull_requests:read` y `push=false`. Preparada la elevación mínima a `contents:write` con aceptación de la instalación y verificación por token nuevo. GIT-05 sigue abierto. DEV conservó 222 entradas de auditoría, la asociación activa y cero vínculos para esa instalación. [HANDOFF §69](docs/evidence/mvp-h01/HANDOFF.md).

## SESSION-06 — GIT-04-R / GIT-05 (2026-12-13)

- **GIT-04-R · PASS de ramas y último commit.** GitHub y la API de TraceFlow devolvieron `master` y `d8a2e143d7dd781ebf46e9bf8a142ff69afd8176` con el mismo SHA, autor, fecha y mensaje. La UI corroboró los datos después de renovar la sesión `PU-09`. Falta la consulta de colaboradores en TraceFlow.
- **GIT-05 · FAIL para escritura.** El token nuevo mantiene `contents:read`, GitHub reporta `push=false` y el catálogo live clasifica el sandbox como `NO_ACCESS`. `selected` conserva solo ese repositorio. Las huellas de 39 tablas, incluida la auditoría previa a la renovación, permanecen iguales. La cadena SHA-256 sigue íntegra con 224 entradas, incluidas dos de inicio de sesión. [HANDOFF §70](docs/evidence/mvp-h01/HANDOFF.md).

## SESSION-06-R — S06-REC-02 / SEC-03 (2026-12-14)

- **Recuperación · Respaldo PASS.** Respaldo privado actualizado de `traceflow_mvp_dev` verificado por SHA-256, ACL exclusiva y lectura completa. PostgreSQL 17 permanece activo en `5433`; backend y frontend quedan detenidos.
- **SEC-03 · Preparada, pendiente de autorización.** `traceflow_app` sirve a DEV y DEMO en el mismo PostgreSQL 17. Las copias activas de la credencial están en los `DATABASE_URL` de `backend/.env` y `credenciales.env` en custodia. CERT conserva su rol efímero. El plan valida la credencial nueva en ambas bases y el rechazo `28P01` de la anterior, con recuperación mediante otra credencial nueva si fuera necesario. [HANDOFF §71](docs/evidence/mvp-h01/HANDOFF.md).

## SESSION-06-R — SEC-03 (2026-12-14)

- **Rotación · PASS.** Solo cambió la credencial de `traceflow_app` en PostgreSQL 17 local `5433`. Se actualizaron los `DATABASE_URL` de `backend/.env` y la custodia privada. DEV y DEMO aceptaron la credencial nueva y rechazaron la anterior con `28P01`. Se conservaron las huellas de las 40 tablas de cada base, los privilegios del rol y las cadenas SHA-256 de 224 y 35 entradas, respectivamente.
- **DEV · Operativo.** ECO-02 restableció backend `3001` y frontend `5173` en loopback, con GitHub `live` sin fallback. Health pasó, frontend HTTP 200 en modo API y se verificó la sesión PostgreSQL efectiva del backend en `traceflow_mvp_dev:5433`, con cero conexiones ajenas de `traceflow_app`. [HANDOFF §72](docs/evidence/mvp-h01/HANDOFF.md).

## SESSION-06-R — GIT-04-C (2026-12-14)

- **GIT-04 · PASS, cerrado.** El directorio expone colaboradores paginados en solo lectura. Pruebas focalizadas de backend y frontend, E2E aislado y contraste live de la API y la UI con el sandbox aprobados. DEV quedó fuera del entorno de prueba. `GIT-05` sigue bloqueado por la ampliación de Contents. [HANDOFF §73](docs/evidence/mvp-h01/HANDOFF.md#73-session-06-r--git-04-c-2026-12-14).

## SESSION-06-R — GIT-05-C (2026-12-14)

- **GIT-05 · PASS, cerrado.** El permiso concedido, la evidencia por referencia y operación, y las reglas de rama se evalúan por separado de los flags de GitHub. Backend, frontend y E2E aislado aprobaron los casos positivos y las denegaciones. La evidencia live de R3 acredita únicamente crear y borrar la referencia temporal. GIT-06 queda pendiente. [HANDOFF §§74–75](docs/evidence/mvp-h01/HANDOFF.md#74-session-06-r--git-05-r3-2026-12-14).

## SESSION-06-R — GIT-LINK-REC (2026-12-14)

- **GIT-LINK · PASS funcional en CERT.** El fast-forward sobre `traceflow-mvp` sigue acreditado hasta el 15/12/2026 a las 07:34:10 (Lima). La revisión v1 del proyecto aislado quedó `VALIDATED` tras confirmar y revalidar en Chromium live y probar la caducidad. DEV, DEMO y `master` se preservaron. El texto «Confirmación simulada» mostrado al vencer evidencia live queda registrado como defecto visual. [HANDOFF §76](docs/evidence/mvp-h01/HANDOFF.md#76-session-06-r--git-link-rec-2026-12-14).

## SESSION-06-R — GIT-LINK-DEV (2026-12-14)

- **Corrección visual · PASS.** La cabecera y el resumen distinguen simulación, vínculo live acreditado, vínculo live degradado y revisión desvinculada. Siete pruebas focalizadas y build de frontend aprobados.
- **DEV · PASS, cerrado.** `USR-001` (`PU-09`) vinculó y revalidó desde la UI `PRJ-H02A-OI44A` de `ORG-EXODO` con `TraceFlow_SCM_Sandbox` en `traceflow-mvp`. PostgreSQL confirmó un vínculo `VALIDATED`, una revisión confirmada v1 y el proyecto en `BORRADOR`. El borrador coincide con v1 y la cadena SHA-256 de 241 eventos está íntegra. [HANDOFF §78](docs/evidence/mvp-h01/HANDOFF.md#78-session-06-r--git-link-dev-final-2026-12-14).
- **QA visual.** La UI conserva el texto «Permiso push». Seguimiento registrado en [HANDOFF §78](docs/evidence/mvp-h01/HANDOFF.md#78-session-06-r--git-link-dev-final-2026-12-14).

## SESSION-06-R — GIT-06 (2026-12-15)

- **GIT-06-PRE · Completo.** Se revisaron RN-12, el receptor y H02-C.3.2. La consulta con JWT de la App devolvió 404 y el titular confirmó que el webhook estaba desactivado, con URL y secreto vacíos. [HANDOFF §79](docs/evidence/mvp-h01/HANDOFF.md#79-session-07--git-06-pre).
- **GIT-06 · Seguridad previa aprobada.** La recepción valida el alcance antes de insertar y confirma la entrega y su auditoría juntas. Pasaron 36 pruebas en memoria y 3 pruebas HTTP con PostgreSQL 17 en `traceflow_cert`. El proxy temporal limita el acceso público al POST del webhook. [HANDOFF §80](docs/evidence/mvp-h01/HANDOFF.md#80-session-06-r--git-06-2026-12-15).

## SESSION-07 — GIT-06-R (2026-12-15)

- **R4, observabilidad y restauración · PASS.** Entrega y reentrega reales HTTP 202 con un único procesamiento y recepción auditada en DEV. La sesión `PU-09` verificó por API y Chromium el evento histórico `PROCESSED` / `OUT_OF_BAND` y el estado operativo actual `MISSING_SECRET`. GitHub confirmó por JWT el webhook desactivado, las suscripciones retiradas y la instalación vigente con los mismos permisos. [HANDOFF §81](docs/evidence/mvp-h01/HANDOFF.md#81-session-07--git-06-r-2026-12-15).
- **Rotación y escritura Git.** Una prueba local con claves sintéticas comprobó el 401 tras sustituir la clave. El titular aceptó para desarrollo la ausencia de una prueba directa con el secreto operativo retirado y GIT-06 quedó cerrado. `UPDATE_REF` caducó a las 07:34:10 de Lima. El vínculo v1 permanece `VALIDATED` y el proyecto en `BORRADOR`. [HANDOFF §82](docs/evidence/mvp-h01/HANDOFF.md#82-session-07--git-07-2026-12-15).

## SESSION-07 — GIT-07 (2026-12-15)

- **CERT sintético · PASS.** El procesador valida pares RFC/ECN, rechaza referencias ambiguas o incompatibles, conserva el resultado de mayor gravedad en un push mixto y correlaciona pull requests. Pasaron 10 pruebas focalizadas en memoria y 4 pruebas físicas, incluida la correspondencia de PostgreSQL, API autenticada y Chromium. [HANDOFF §82](docs/evidence/mvp-h01/HANDOFF.md#82-session-07--git-07-2026-12-15).
- **Alcance de la evidencia live.** R4 aporta recepción, reentrega y detección fuera de banda en vivo. Quedaron programados un push autorizado con transición ECS y un pull request correlacionado en el sandbox con un proyecto CERT aislado. [HANDOFF §82](docs/evidence/mvp-h01/HANDOFF.md#82-session-07--git-07-2026-12-15).

## SESSION-07 — GIT-07-LIVE (2026-12-15)

- **Preparación y retiro · PASS.** Respaldo actualizado de CERT verificado. El token de la App confirmó alcance exclusivo al sandbox y el avance se acreditó en una referencia temporal. El receptor de ensayo se conectó a CERT. Se retiraron las referencias, el rol y los secretos temporales. GitHub confirmó la App desactivada con las suscripciones vacías y los permisos originales. [HANDOFF §83](docs/evidence/mvp-h01/HANDOFF.md#83-session-07--git-07-live-2026-12-15).
- **Certificación live · PENDIENTE.** Las dos primeras URL de Quick Tunnel quedaron inaccesibles, con NXDOMAIN confirmado en la segunda ventana. La tercera apertura devolvió HTTP 429. El push del cambio ECS y el pull request quedaron sin ejecutar. Se verificó la preservación de DEV, DEMO y los registros previos de CERT. [HANDOFF §83](docs/evidence/mvp-h01/HANDOFF.md#83-session-07--git-07-live-2026-12-15).

## SESSION-08 — GIT-07-LIVE-R (2026-12-16)

- **Sincronización live en CERT · PASS.** GitHub devolvió HTTP 202 para el push y la apertura del PR #1. PostgreSQL, API y Chromium con PU-09 confirmaron `PROCESSED` y `AUTORIZADO` para el mismo SHA y expediente, con una única transición ECS. Los 60 registros de auditoría pasaron SHA-256. [HANDOFF §84](docs/evidence/mvp-h01/HANDOFF.md#84-session-08--git-07-live-r-2026-12-16).
- **Incidencia al cierre de la ventana.** El PR #1 se fusionó en su rama temporal y el PR #2 incorporó esa rama a `master` del sandbox. Al expirar el túnel se retiraron los procesos, el secreto y el acceso de CERT. La recuperación remota se completó en GIT-07-CLOSE. [HANDOFF §84](docs/evidence/mvp-h01/HANDOFF.md#84-session-08--git-07-live-r-2026-12-16).

## SESSION-08 — GIT-07-CLOSE (2026-12-16)

- **GIT-07 · CERRADO.** GitHub confirmó por JWT el webhook desactivado, suscripciones vacías y permisos originales. El commit `3f9f6a14765c` del sandbox retiró el único archivo de prueba y produjo el mismo árbol que `d8a2e143d7dd`. Los dos PR conservaron su historial, las ramas temporales quedaron ausentes y `traceflow-mvp` conservó su SHA. Las huellas de DEV y DEMO y los registros históricos de CERT coincidieron con el respaldo. [HANDOFF §85](docs/evidence/mvp-h01/HANDOFF.md#85-session-08--git-07-close-2026-12-16).

## SESSION-08 — GIT-08 (2026-12-16)

- **Preverificación · PASS.** Se verificaron PostgreSQL 17 local y `traceflow_cert:5433` en solo lectura, la ACL y el SHA-256 del respaldo de §84 y su lectura completa. DEV, DEMO y las filas históricas de CERT coincidieron con la línea base. Los 60 registros de auditoría siguen íntegros y el rol efímero anterior sigue retirado. `master` y `traceflow-mvp` conservaron los SHA de §85.
- **Bloqueo inicial.** El evaluador devolvió `NOT_VERIFIED` y `canLink=false` para `traceflow-mvp`. La acreditación anterior venció el 15/12/2026 a las 07:34:10 de Lima. La autorización posterior permitió acreditar exclusivamente una rama temporal en GIT-08-R. [HANDOFF §86](docs/evidence/mvp-h01/HANDOFF.md#86-session-08--git-08-2026-12-16).

## SESSION-08 — GIT-08-R (2026-12-16)

- **GIT-08 y Fase I · CERRADOS.** En `PRJ-G8LIVE-98EA9811F4`, PU-09 confirmó v1 live, desvinculó y comprobó `OPERATIONAL_BLOCKED` y pérdida de elegibilidad. La revalidación conservó el bloqueo. La revinculación formal confirmó v2 y el historial inmutable `[v2, v1]`. Las repeticiones no duplicaron revisiones ni auditoría. PU-08 y PU-09 ajeno a la organización recibieron 403. [HANDOFF §87](docs/evidence/mvp-h01/HANDOFF.md#87-session-08--git-08-r-2026-12-16).
- **Preservación y retiro · PASS.** Respaldo de CERT con 60 entradas previas y las tres entregas de GIT-07. La cadena final contiene 73 entradas íntegras. Se conservaron DEV, DEMO, las filas históricas de CERT y los SHA permanentes del sandbox. El expediente sintético quedó en `BORRADOR`, con vínculo `UNLINKED` e historial `[v2, v1]`. La rama, la acreditación, las sesiones y el rol de prueba quedaron retirados. [HANDOFF §87](docs/evidence/mvp-h01/HANDOFF.md#87-session-08--git-08-r-2026-12-16).

## SESSION-08 — ACT-01 y ACT-02 (2026-12-16)

- **ACT-01 · APROBADO.** Se homologó CU-35 en SRS, SAD, matriz RBAC, plan y diagramas de ciclo de vida. `PU-09` responsable crea en `BORRADOR`, valida, activa, suspende, reactiva y cierra. `PU-05` asignado archiva desde `CERRADO`. Autorización 403, precondiciones 412 y auditoría de transición en la misma transacción. [HANDOFF §88](docs/evidence/mvp-h01/HANDOFF.md#88-session-08--act-01-2026-12-16).
- **ACT-02 · PASS.** `GET /api/v1/projects/:id/setup/team-eligibility` evalúa solo las revisiones confirmadas, las asignaciones y membresías vigentes, SoD, invitaciones abiertas y RACI exigible. Pasaron 13 casos físicos en CERT sin reinicio y 7 pruebas focalizadas de autenticación y equipo. Las solicitudes conservaron la sesión, el estado funcional y la auditoría. Se verificaron 81 registros SHA-256, incluidos los 73 previos, y la preservación de DEV y DEMO. Sigue pendiente la activación integral. [HANDOFF §89](docs/evidence/mvp-h01/HANDOFF.md#89-session-08--act-02-2026-12-16).

## SESSION-08 — ACT-03 (2026-12-16)

- **ACT-03 · PASS.** `GET /api/v1/projects/:id/setup/methodology-eligibility` exige `PU-09` responsable y comprueba el snapshot, la planificación, el equipo y los entregables confirmados bajo una misma lectura. Revalida las dependencias, las referencias a hitos y actividades, los entregables obligatorios de compuerta y línea base, la vigencia de ECS y el RACI exigible. Pasaron 16 casos físicos en CERT, lint y build. Se verificaron 85 registros SHA-256 íntegros, incluidos 81 previos. DEV, DEMO, las tres entregas de GIT-07 y las filas históricas de CERT se preservaron. [HANDOFF §90](docs/evidence/mvp-h01/HANDOFF.md#90-session-08--act-03-2026-12-16).

## SESSION-08 — ACT-04 (2026-12-16)

- **ACT-04 · PASS del contrato.** `GET /api/v1/projects/:id/setup/github-eligibility` exige `PU-09` responsable y verifica la confirmación live auditada, la instalación y el acceso actual al repositorio vinculado, la vigencia de revisión y la evidencia `UPDATE_REF` de su rama exacta. La consulta devuelve 412 ante pérdida de elegibilidad e indisponibilidad y 403 ante rol o ámbito indebidos. Pasaron 22 casos en CERT con cliente HTTP real y transporte GitHub controlado, además de lint y build. La verificación directa de GitHub confirmó acceso al sandbox y `NOT_VERIFIED` por evidencia vencida. [HANDOFF §91](docs/evidence/mvp-h01/HANDOFF.md#91-session-08--act-04-2026-12-16).
- **Preservación · PASS.** Se conservaron proyectos, vínculos, revisiones, sesiones y auditoría durante las consultas. CERT conserva 95 registros SHA-256, incluidos los 85 anteriores. DEV y DEMO, el historial de CERT, la instalación y las ramas permanentes se preservaron. ACT-05 y ACT-06 quedan pendientes. [HANDOFF §91](docs/evidence/mvp-h01/HANDOFF.md#91-session-08--act-04-2026-12-16).

## SESSION-08 — ACT-05 (2026-12-16)

- **Publicación previa `PUB-MVP` y contrato `ACT-05` · PASS.** Publicada `feat/mvp-integral-traceflow` en `ee3e18a` (`58eea0f..ee3e18a`, 17 commits, `0/0` y `master` intacto). `GET /api/v1/projects/:id/setup/branches-eligibility` ([github.controller.ts](backend/src/modules/github/github.controller.ts), [github.service.ts](backend/src/modules/github/github.service.ts), [github-config-context.ts](backend/src/modules/github/github-config-context.ts), [github-diagnostics.ts](backend/src/modules/github/github-diagnostics.ts), [github-capabilities.ts](backend/src/modules/github/github-capabilities.ts)) reutiliza `ACT-04` en transacción `REPEATABLE READ READ ONLY` para `PU-09` responsable, exige permisos efectivos (`metadata:read`, `contents:write`, `pull_requests:read`) en instalación y token, valida `contentHash`, grafo acíclico de `baseBranch`, existencia remota de dependencias, conflicto con reglas/protección y prefijos ECS vigentes.
- **Certificación y preservación · PASS.** Pasaron 6/6 casos físicos en `traceflow_cert` (`--act05-only`), 78/78 pruebas unitarias en 7 suites GitHub/salvaguardas, `tsc --noEmit` y `tsc -p tsconfig.build.json`. Tras restaurar `traceflow_cert` desde el respaldo verificado de 272633 bytes (`e638e4f5`) debido a una ejecución por defecto previa sin argumentos de `run-real-postgres.ts`, CERT quedó con 105 registros SHA-256 íntegros, las 22 entregas previas (incluidas las 3 de GIT-07), `0` roles efímeros residuales y `traceflow_mvp_dev` (`250` auditorías) / `traceflow_demo` (`35` auditorías) intactas. Sigue pendiente `ACT-06` (`RN-12`). [HANDOFF §92](docs/evidence/mvp-h01/HANDOFF.md#92-session-08--act-05-2026-12-16).

## SESSION-08 — ACT-06 (2026-12-16)

- **Salvaguarda del runner CERT y contraste histórico · PASS de protección / BLOQUEO histórico `#86..#95`.** Se eliminó el perfil por defecto vacío en [run-real-postgres.ts](backend/test/scripts/run-real-postgres.ts): `resolveRealPostgresPlan` rechaza argumentos vacíos o desconocidos antes de abrir conexiones o crear roles efímeros, y exige `--full-reset --confirm-destructive-reset` para reinicialización. Certificada la salvaguarda en [cert-runner-safeguards.spec.ts](backend/test/cert-runner-safeguards.spec.ts) (`17/17`, incluidos subprocesos reales). El contraste de identidad y hash en `traceflow_cert` acreditó preservación exacta de `#1` (`a2e99258...`) a `#85` (`cd49eb0c...`, `ACT-03` y las `22` entregas de `github_event`), pero las `10` entradas efímeras `#86..#95` de `ACT-04` (posteriores al volcado `05:53:46`) no tienen respaldo y fueron sustituidas por las `20` de `ACT-05` (`#86 4afbbdcb...` a `#105 6cc3ed77...`), bloqueando nuevas pruebas físicas hasta autorización.
- **Implementación `ACT-06` · PASS sintético / BLOQUEADO operativo `RN-12`.** Implementado `GET /api/v1/projects/:id/setup/webhook-eligibility` ([github.controller.ts](backend/src/modules/github/github.controller.ts), [github.service.ts](backend/src/modules/github/github.service.ts), [github-api.client.ts](backend/src/modules/github/github-api.client.ts), [github.repository.ts](backend/src/modules/github/github.repository.ts)) reutilizando `withScmEligibilityContext` (`PU-09`, `DA-06`, `REPEATABLE READ READ ONLY`) y `ACT-04`. Valida modo `live`, `GITHUB_WEBHOOK_SECRET` sin exponer su valor, `GET /app` y `GET /app/hook/config` (disponibilidad, HTTPS/TLS sin `insecure_ssl`, suscripciones `push` y `pull_request` en App e instalación) y entregas reales `PROCESSED` no simuladas en `github_event`, separando `historicalCertification` de `operationalState`. Aprobadas `5/5` pruebas en [github-webhook-eligibility.spec.ts](backend/test/github-webhook-eligibility.spec.ts) (`116/116` en `9` suites), `tsc --noEmit` y `tsc -p tsconfig.build.json`. `ACT-06` permanece abierto hasta autorización de prueba física CERT y habilitación operativa del webhook `RN-12`. [HANDOFF §93](docs/evidence/mvp-h01/HANDOFF.md#93-session-08--act-06-2026-12-16).

## SESSION-08 — ACT-06-R (2026-12-16)

- **CERT físico `ACT-06` · PASS con transporte controlado.** Respaldo privado previo de `traceflow_cert` verificado (`287959` bytes, SHA-256 `d8a91fb0cd1022ef24b9374e33bf4a71c147ac993946ac2f69bd03663e40b282`, ACL exclusiva, `423` entradas en `pg_restore -l`). `resolveScmLinkedContext` permite evaluar `ACT-06` sin exigir `UPDATE_REF` vigente en la rama y `findWebhookEvidenceForActivation` reutiliza entregas reales `PROCESSED` de la misma organización/instalación/repositorio. `--act06-only --plan` confirmó `resetAllowed=false`; [real-postgres-act06-webhook-eligibility.spec.ts](backend/test/real-postgres-act06-webhook-eligibility.spec.ts) aprobó `4/4` casos en `traceflow_cert` (`200 OPERATIONAL_LIVE` idempotente, bloqueos `412` por secreto/webhook/TLS/suscripciones/evidencia/simulación, RBAC/SoD/`DA-06` `403`/`401` y cadena SHA-256 íntegra), además de `22/22` pruebas no físicas (`cert-runner-safeguards` + `github-webhook-eligibility`), `lint` y `build`.
- **Ventana HTTPS/TLS y restauración · BLOQUEADO por DNS público (`NXDOMAIN`).** Se aisló receptor (`127.0.0.1:3208`, `traceflow_cert:5433`), proxy (`127.0.0.1:3228`, `404,404,401` verificados) y secreto efímero en custodia privada; el Quick Tunnel de `cloudflared` (`2026.12.0`, `vegetation-filename-exist-watch.trycloudflare.com`) presentó `NXDOMAIN` persistente en `1.1.1.1` y DNS local durante toda la ventana de 87s. Se detuvo el ensayo y se retiraron túnel, proxy, procesos, secreto y rol efímero. `traceflow_cert` conserva `114` entradas SHA-256 íntegras y `24` eventos; `traceflow_mvp_dev` (`250`) y `traceflow_demo` (`35`) intactas; `TraceFlow-SCM-Dev` sigue desactivada y `master`/`traceflow-mvp` conservan `3f9f6a14765c`/`f75a7915dccd`. `ACT-06` permanece abierto hasta completar la ventana HTTPS/TLS operativa. [HANDOFF §94](docs/evidence/mvp-h01/HANDOFF.md#94-session-08--act-06-r-2026-12-16).

## SESSION-08 — ACT-06-LIVE-NGROK (2026-12-16)

- **Certificación live y cierre de `ACT-06` · PASS.** Con `ngrok` `3.39.15` (plan gratuito, sin servicio permanente, ACL exclusiva en `ngrok.yml`, inspección deshabilitada `--inspect=false`/`web_addr: false`/`inspect_db_size: -1`), respaldo previo de `traceflow_cert` (`294976` bytes, SHA-256 `9f2b5fc0...`, ACL exclusiva), proxy `127.0.0.1:3228` y receptor CERT `127.0.0.1:3208`: se verificaron DNS (`1.1.1.1`), HTTPS `404`/`404`/`401` y estado base `412`; tras configurar `TraceFlow-SCM-Dev`, GitHub entregó `ping` live (`67a8077e-f969-11f1-82c3-d0c1393d8679`, `PROCESSED` / `AUTORIZADO`) y `GET /api/v1/projects/PRJ-A06LIVE-B453041559/setup/webhook-eligibility` devolvió **`HTTP 200 OPERATIONAL_LIVE`** idempotente reutilizando las `3` entregas reales `GIT-07` (`baa8310e`, `310ca9ba`, `3946d736`).
- **Restauración y preservación · PASS.** Tras desactivar el webhook en GitHub, `GET /app/hook/config` volvió a `configured=false` con suscripciones vacías y el endpoint devolvió **`HTTP 412`**. Retirados túnel, proxy, receptor, secreto efímero, sesiones y rol (`0` procesos/puertos `3208`/`3228`/`4040`, `0` roles `traceflow_cert_run_*`, `0` vínculos activos del sandbox en CERT; `ngrok` conservado sin endpoint activo). `traceflow_cert` conserva `120` entradas SHA-256 íntegras y `25` eventos; `traceflow_mvp_dev` (`250`) y `traceflow_demo` (`35`) intactas; `master` (`3f9f6a14765c`) y `traceflow-mvp` (`f75a7915dccd`) preservadas. `ACT-06` queda cerrado; sigue `ACT-07`. [HANDOFF §95](docs/evidence/mvp-h01/HANDOFF.md#95-session-08--act-06-live-ngrok-2026-12-16).

## SESSION-08 — ECO-MVP-01 (ACT-07, ACT-08, ACT-09 · 2026-12-16)

- **Backend `ACT-07` y `ACT-09` · IMPLEMENTADO Y VERIFICADO EN CERT (transporte controlado).** Implementado [ProjectActivationService](backend/src/modules/github/project-activation.service.ts) con `GET /api/v1/projects/:id/setup/activation-eligibility` y `POST /api/v1/projects/:id/activate` ([github.controller.ts](backend/src/modules/github/github.controller.ts), [project-planning.service.ts](backend/src/modules/projects/project-planning.service.ts)), preservación segura de códigos/impedimentos `412` en [HttpExceptionFilter](backend/src/common/filters/http-exception.filter.ts) y transición transaccional a `ACTIVO` con persistencia `DA-04` (`project_setup`) y evento SHA-256 `EVT-PRJ-SCM-ACTIVATED` e idempotencia. [RfcsService](backend/src/modules/rfcs/rfcs.service.ts) verifica estado `ACTIVO`, `DA-04` persistido, vínculo GitHub `VALIDATED`, confirmación live e instalación `ACTIVE` (limitando `ALLOW_MOCK_GITHUB_ACTIVATION` únicamente a `NODE_ENV=test`), bloqueando inmediatamente ante desvinculación (`403 DA04_GITHUB_UNLINKED_OR_INVALID`).
- **Frontend `ACT-08` y flujo RFC · VERIFICADO EN CHROMIUM (CERT).** Incorporado [ProjectActivationPanel.tsx](prototype/src/features/projects/ProjectActivationPanel.tsx) en `?paso=activar` ([MethodologySetupView.tsx](prototype/src/features/projects/MethodologySetupView.tsx)) y [ProjectDetailView.tsx](prototype/src/features/projects/ProjectDetailView.tsx), alineado [ProjectsDirectoryView.tsx](prototype/src/features/projects/ProjectsDirectoryView.tsx), y actualizada la carga real de ECS PostgreSQL en [RfcCreateView.tsx](prototype/src/features/rfcs/RfcCreateView.tsx), [RfcListView.tsx](prototype/src/features/rfcs/RfcListView.tsx), [useProjectStore.ts](prototype/src/store/useProjectStore.ts) y [apiAdapter.ts](prototype/src/services/api/apiAdapter.ts).
- **Verificación y preservación.** Aprobadas: `backend` build/lint (`0` errores), `4/4` suites unitarias focalizadas (`35/35`), `--act0709-only` en `traceflow_cert` (`2/2`, respaldo previo `2ED808ACFBA208FF...`, transporte GitHub controlado), `prototype` `oxlint` (`0` errores), `tsc -b`, `vite build`, `9` suites unitarias y recorrido Playwright Chromium completo (`5` capturas en [h02-c3.3](docs/evidence/mvp-h02/h02-c3.3)). `0` roles `traceflow_cert_run_*` residuales, `traceflow_mvp_dev` (`250` auditorías) y `traceflow_demo` (`35`) intactas; `ngrok` sigue sin endpoint activo y `TraceFlow-SCM-Dev` mantiene el webhook desactivado. Sigue `ACT-10` (certificación formal de Fase II). [HANDOFF §96](docs/evidence/mvp-h01/HANDOFF.md#96-session-08--eco-mvp-01-act-07-a-act-09-2026-12-16).

## SESSION-08 — ECO-MVP-02 / ACT-10 · Cierre de Fase II (2026-12-16)

- **Certificación `ACT-10` · PASS EN CERT.** Con respaldo previo de `traceflow_cert` (`traceflow_cert_pre_act10_20261216_120059.dump`, `423` líneas `pg_restore -l`, SHA-256 `A4B4E1F6...`), `--act10-only` ([real-postgres-act10-phase2-closure.spec.ts](backend/test/real-postgres-act10-phase2-closure.spec.ts)) aprobó `3/3` pruebas físicas en `1451ms`: (1) rollback transaccional íntegro ante fallo de auditoría sin mutar `project` (`BORRADOR`) ni persistir `DA-04`; (2) concurrencia simultánea `POST /activate` serializada vía `FOR UPDATE` con una transición, una respuesta idempotente y exactamente un evento `EVT-PRJ-SCM-ACTIVATED` SHA-256; (3) degradación operativa ante evidencia `UPDATE_REF` vencida (`412`), revocación dinámica `DA-06` (`403`), columna de metodología confirmada en `GET /projects` y cadena SHA-256 íntegra (`180` entradas CERT, `0` roles `traceflow_cert_run_*`; `DEV` `250` y `DEMO` `35` intactas).
- **Corrección de presentación y operación DEV.** Actualizado [ProjectsRepository](backend/src/modules/projects/projects.repository.ts) para devolver `methodology_type` desde `project_methodology`/`project_methodology_snapshot` únicamente cuando `current_snapshot_id IS NOT NULL`, ajustado [ProjectsDirectoryView.tsx](prototype/src/features/projects/ProjectsDirectoryView.tsx) sin recorte horizontal a `1280px` (re-capturado en Chromium) y creado [webhook-proxy.cjs](scripts/ops/webhook-proxy.cjs) (`127.0.0.1:3228 -> 127.0.0.1:3001`, limitado exclusivamente a `POST /api/v1/github/webhook`, `404`/`405` verificados) junto con el procedimiento mínimo de renovación `UPDATE_REF` para DEV. **Fase II cerrada; sigue Fase III (`GCS-01`..`GCS-05`).** [HANDOFF §97](docs/evidence/mvp-h01/HANDOFF.md#97-session-08--eco-mvp-02--act-10-cierre-fase-ii-2026-12-16).

## SESSION-08 — ECO-MVP-03 / GCS-01..GCS-05 · Gestión de Configuración (2026-12-16)

- **Backend y Frontend `GCS-01`..`GCS-05` · IMPLEMENTADO Y CERTIFICADO EN CERT.** Implementado [EcsModule](backend/src/modules/ecs/ecs.module.ts) (`GET /projects/:id/ecs`, `/ecs/github-resources`, `/ecs/governance`, `/ecs/:ecsId`, `POST /ecs`, `PATCH /ecs/:ecsId`) reutilizando `config_item`, `ecs_version`, `config_item_path_history`, `change_request` y lectura GitHub (`listRepositoryPaths`, `listCommits` en [HttpGitHubApiClient](backend/src/modules/github/github-api.client.ts) sin fallback silencioso). Exige `DA-04` (`ACTIVO` + `VALIDATED` + instalación `ACTIVE` + confirmación live) en escrituras (`PU-05`/`PU-09`), bloquea mutación directa de versión/librería (`403`) y ECS con `sync_lock` (`409`), separa permisos internos SCM (`!PU-08`, `!PU-01`, `DA-06`) de permisos GitHub y registra auditoría SHA-256 (`EVT-ECS-REGISTERED`, `EVT-ECS-GITHUB-LINKED`, `EVT-ECS-UPDATED`). En frontend, implementado el espacio completo `/projects/:projectId/ecs` ([ProjectEcsWorkspaceView.tsx](prototype/src/features/ecs/ProjectEcsWorkspaceView.tsx), [EcsFormModal.tsx](prototype/src/features/ecs/EcsFormModal.tsx), [EcsGitHubResourcePicker.tsx](prototype/src/features/ecs/EcsGitHubResourcePicker.tsx), [EcsDetailPanel.tsx](prototype/src/features/ecs/EcsDetailPanel.tsx)) conectado desde [ProjectDetailView.tsx](prototype/src/features/projects/ProjectDetailView.tsx) y sin `localStorage` en modo API.
- **Verificación y preservación.** Aprobadas: `prototype` `oxlint` (`0` errores), `tsc -b`, `vite build`, `9` suites unitarias; `backend` `npm run build`, `npm run lint`, [ecs-gcs0105.spec.ts](backend/test/ecs-gcs0105.spec.ts) + [project-activation-da04.spec.ts](backend/test/project-activation-da04.spec.ts) (`8/8`); respaldo privado previo de `traceflow_cert` (`cert-pre-gcs0105-20261216.dump`, `423` entradas, SHA-256 `3EBEC58F...`); `--gcs0105-only` (`resetAllowed=false`, `4/4` PASS); recorrido Chromium E2E `verify-eco-mvp-03-gcs-chromium.mts` PASS (`5` capturas a `1280px` sin desborde en [gcs-01-05](docs/evidence/mvp-h03/gcs-01-05)). `traceflow_cert` conserva cadena SHA-256 íntegra (`205` auditorías, `37` eventos, `6` RFCs históricas, `0` roles efímeros), `DEV` (`250`) y `DEMO` (`35`) intactas. Avance formal: **`33/69 (47.8%)`**. Sigue **`ECO-MVP-04 / GCS-06..GCS-09`**. [HANDOFF §98](docs/evidence/mvp-h01/HANDOFF.md#98-session-08--eco-mvp-03--gcs-01-a-gcs-05-2026-12-16).

## SESSION-08 — ECO-MVP-04 / GCS-06..GCS-09 · Cierre de Fase III (2026-12-16)

- **Backend y Frontend `GCS-06`..`GCS-09` · CERRADO Y CERTIFICADO EN CERT.** Implementadas líneas base congeladas CU-20 (`GET/POST /projects/:id/baselines`, `PATCH /baselines/:id/obsolete`), comparación de referencias/commits en solo lectura GitHub (`GET /projects/:id/ecs/compare` diferenciando `added`, `modified`, `removed`, `renamed` sin auto-autorización de versiones) y trazabilidad bidireccional `ECS ↔ Línea Base ↔ RFC ↔ ECN ↔ GitHub ↔ Auditoría` (`GET /projects/:id/ecs/traceability`). En frontend, integrados [ProjectBaselinesPanel.tsx](prototype/src/features/ecs/ProjectBaselinesPanel.tsx), [VersionComparePanel.tsx](prototype/src/features/ecs/VersionComparePanel.tsx), [TraceabilityMatrixPanel.tsx](prototype/src/features/ecs/TraceabilityMatrixPanel.tsx), ruta real `/baselines` en [AppRouter.tsx](prototype/src/routes/AppRouter.tsx) y enlace bidireccional + carga API en [RfcDetailView.tsx](prototype/src/features/rfcs/RfcDetailView.tsx).
- **Verificación y preservación.** Aprobadas: `prototype` `oxlint` (`0` errores), `tsc -b`, `vite build`, `9` suites unitarias; `backend` `npm run build`, `npm run lint`, `10/10` unitarias (`ecs-gcs0105` + `ecs-gcs0609`); respaldo privado previo de `traceflow_cert` (`cert-pre-gcs0609-20261216.dump`, `423` entradas, SHA-256 `251F39A8...`); `--gcs0609-only` (`resetAllowed=false`, `4/4` PASS incluyendo triggers PostgreSQL `trg_baseline_frozen_guard`/`trg_baseline_item_frozen_guard`); Chromium E2E `verify-eco-mvp-04-gcs-chromium.mts` PASS (`5` capturas a `1280px` sin desborde en [gcs-06-09](docs/evidence/mvp-h03/gcs-06-09)). **Fase III cerrada (`37/69 = 53.6%`)**. `traceflow_cert` (`217` auditorías SHA-256 íntegras, `37` eventos, `6` RFCs históricas, `0` roles efímeros), `DEV` (`250`) y `DEMO` (`35`) preservadas. Sigue **Fase IV (`RFC-01`..`RFC-06`)**. [HANDOFF §99](docs/evidence/mvp-h01/HANDOFF.md#99-session-08--eco-mvp-04--gcs-06-a-gcs-09-cierre-fase-iii-2026-12-16).

## SESSION-08 — ECO-MVP-05 / RFC-01..RFC-03 · Control de Cambios Parte 1 (2026-12-16)

- **Backend y Frontend `RFC-01`..`RFC-03` · IMPLEMENTADO Y CERTIFICADO EN CERT.** Implementados en [RfcsController](backend/src/modules/rfcs/rfcs.controller.ts), [RfcsService](backend/src/modules/rfcs/rfcs.service.ts) y [RfcsRepository](backend/src/modules/rfcs/rfcs.repository.ts): `POST /rfcs/:id/review` (`CU-05`: `ADMIT -> CLASIFICADA`, `OBSERVE -> EN_SUBSANACION`, `DISMISS -> DESESTIMADA`), `PATCH /rfcs/:id/resubmit` (`CU-04.1`: `RESUBMIT -> REGISTRADA`, `WITHDRAW -> DESESTIMADA`), `POST /rfcs/:id/impact-assessment` (`CU-06`: `impact_assessment`, SoD-01, `CAMBIO_MENOR`/`CAMBIO_MAYOR` -> `EN_EVALUACION`), `POST /rfcs/:id/minor-authorization` (`CU-30`: doble llave `PU-02` + `PU-03` física distinta en `change_authorization`, `REESCALADO_CCB`) y `POST /rfcs/:id/ccb/votes` + `POST /rfcs/:id/ccb/resolve` (`CU-07`: `ccb_resolution` + `ccb_vote` inmutables con privilegio mínimo `SELECT, INSERT`), todos con auditoría SHA-256 y `DA-02`/`DA-04`/`DA-06`. En frontend, conectados a PostgreSQL sin mocks ([rfcWorkflowMapper.ts](prototype/src/services/api/rfcWorkflowMapper.ts), [apiClient.ts](prototype/src/services/api/apiClient.ts), [apiAdapter.ts](prototype/src/services/api/apiAdapter.ts), [useRfcStore.ts](prototype/src/store/useRfcStore.ts), [RfcDetailView.tsx](prototype/src/features/rfcs/RfcDetailView.tsx), [RfcEditView.tsx](prototype/src/features/rfcs/RfcEditView.tsx), [RfcImpactAnalysisView.tsx](prototype/src/features/rfcs/RfcImpactAnalysisView.tsx), [RfcMinorApprovalView.tsx](prototype/src/features/rfcs/RfcMinorApprovalView.tsx), [RfcCcbDeliberationView.tsx](prototype/src/features/rfcs/RfcCcbDeliberationView.tsx)). Preparada sin aplicar en DEV/DEMO la migración [202612160001_gcs_baseline_app_grants.sql](supabase/migrations/202612160001_gcs_baseline_app_grants.sql) (y rollback).
- **Verificación y preservación.** Aprobadas: `backend` `npm run build`, `npm run lint` (`0` errores), `16/16` pruebas unitarias en `4` suites (`rfcs-rfc0103`, `project-activation-da04`, `ecs-gcs0105`, `ecs-gcs0609`); `prototype` `oxlint` (`0` errores), `tsc -b`, `vite build`, `9` suites unitarias; respaldo privado previo de `traceflow_cert` (`cert-pre-rfc0103-20261216.dump`, `381061` bytes, `423` líneas `pg_restore -l`, ACL exclusiva, SHA-256 `F807D7C8AEF1F048D87EA7BA346179219AF36BFD9DFD7E00DAD131AD2FCBDD58`); `--rfc0103-only --plan` (`resetAllowed=false`) y `--rfc0103-only` (`real-postgres-rfc0103-change-control.spec.ts`) **`3/3` PASS** en `traceflow_cert`; Chromium E2E [verify-eco-mvp-05-rfc-chromium.mts](backend/test/scripts/verify-eco-mvp-05-rfc-chromium.mts) **PASS** (`5` capturas a `1280px` sin desborde en [rfc-01-03](docs/evidence/mvp-h04/rfc-01-03), flujo menor y mayor completos con recargas persistentes y denegación de roles incompatibles). `traceflow_cert` conserva las `217` auditorías históricas previas intactas (`345` totales con cadena SHA-256 íntegra, `0` roles efímeros, `0` sesiones activas residuales), `DEV` (`250`) y `DEMO` (`35`) preservadas. Avance formal: **`40/69 (58.0%)`**. Sigue **`RFC-04`..`RFC-06`**. [HANDOFF §100](docs/evidence/mvp-h01/HANDOFF.md#100-session-08--eco-mvp-05--rfc-01-a-rfc-03-control-de-cambios-parte-1-2026-12-16).

## SESSION-08 — ECO-MVP-06 / RFC-04..RFC-07 · Cierre de Fase IV (2026-12-16)

- **Backend y Frontend `RFC-04`..`RFC-06` · IMPLEMENTADO Y CERRADO EN CERT.** Implementado [EcnsModule](backend/src/modules/ecns/ecns.module.ts) (`GET /ecns`, `/ecns/eligible-developers`, `/ecns/:id`, `/ecns/:id/github-evidence`, `POST /ecns`, `/check-out`, `/submit-implementation`, `/qa`, `/uat`, `/check-in`, `/rollback`) reutilizando `change_order`, `sync_lock` (`uq_active_sync_lock_per_ecs`, sin `DELETE` sobre `sync_lock`), `config_item`, `ecs_version`, `qa_certification`, `uat_acceptance` y correlación `GIT-07` (`github_event` + commits GitHub en solo lectura sin auto-autorizar ECS). En frontend, eliminados todos los placeholders de Fase IV reemplazando `/ecns`, `/ecns/:ecnId`, `/scm/operations`, `/qa/validation/:rfcId` y `/rfcs/:rfcId/uat` con [EcnsDirectoryView.tsx](prototype/src/features/ecns/EcnsDirectoryView.tsx), [EcnDetailView.tsx](prototype/src/features/ecns/EcnDetailView.tsx), [RfcDetailView.tsx](prototype/src/features/rfcs/RfcDetailView.tsx) y [ecnsApi](prototype/src/services/api/apiClient.ts), además de integración hacia líneas base `CU-20`.
- **Certificación `RFC-07` y preservación.** Aprobadas: `backend` `npm run build`, `npm run lint` (`0` errores) y `10/10` unitarias (`ecns-rfc0406`, `rfcs-rfc0103`, `ecs-gcs0609`); `prototype` `oxlint` (`0`), `tsc -b`, `vite build`, `9` suites; respaldo previo de `traceflow_cert` (`cert-pre-rfc0407-20261216.dump`, `438110` bytes, `423` líneas `pg_restore -l`, ACL exclusiva, SHA-256 `7451858D6DFB271384BF603C7F47167EEA22F001E5E1D793A97FBCFF29A0466F`); `--rfc0407-only --plan` (`resetAllowed=false`) y `--rfc0407-only` ([real-postgres-rfc0407-closure.spec.ts](backend/test/real-postgres-rfc0407-closure.spec.ts)) **`3/3` PASS** (concurrencia `FOR UPDATE`, `RN-06`, `SoD-01`/`SoD-02`, `DA-04`, `DA-06`, retorno QA, Check-In `MAESTRA`, `CU-20`, Rollback `RN-08`); Chromium E2E [verify-eco-mvp-06-ecn-chromium.mts](backend/test/scripts/verify-eco-mvp-06-ecn-chromium.mts) **PASS** (`5` capturas a `1280px` sin desborde en [rfc-04-07](docs/evidence/mvp-h04/rfc-04-07)). **Fase IV cerrada (`44/69 = 63.8%`)**. `traceflow_cert` (`403` auditorías SHA-256 continuas íntegras conservando las `345` previas, `0` roles efímeros, `0` sesiones activas residuales), `DEV` (`250`) y `DEMO` (`35`) preservadas. Sigue **Fase V (`QA-01`..`QA-07`)**. [HANDOFF §101](docs/evidence/mvp-h01/HANDOFF.md#101-session-08--eco-mvp-06--rfc-04-a-rfc-07-cierre-fase-iv-2026-12-16).

## SESSION-08 — ECO-MVP-07-B · Preparación DEV para Pruebas Manuales (2026-12-16)

- **Migración `CU-20` y servicios DEV · OPERATIVOS.** Previo respaldo privado verificado de `traceflow_mvp_dev` (`traceflow_mvp_dev-e59b460a8c2a4748be7d025ef7b506ae.dump`, `296386` bytes, SHA-256 `ac6fd86d815794b647c4fea549ba82c2e6617bddd5402b68a237dd17ce2f46ae`), aplicada [202612160001_gcs_baseline_app_grants.sql](supabase/migrations/202612160001_gcs_baseline_app_grants.sql) en `127.0.0.1:5433/traceflow_mvp_dev` (`baseline`: `INSERT, SELECT, UPDATE`; `baseline_item`: `INSERT, SELECT`; triggers `trg_baseline_frozen_guard` y `trg_baseline_item_frozen_guard` activos `O`). Reiniciados backend (`3001`) y frontend (`5173`) en `-Modo Desarrollo -GitHubLive` con `GITHUB_WEBHOOK_SECRET` en custodia privada (`backend/.env` + `dev-webhook-secret.txt`), confirmando `traceflow_mvp_dev` en lectura/escritura (`audit_log` `259`, `CERT` `403` y `DEMO` `35` intactas), rutas API `/ecns`, `/ecs`, `/baselines`, `/rfcs`, `/setup/activation-eligibility` activas (`401` sin sesión) y vistas SPA `200`.
- **Túnel ngrok, guía QA y hallazgos pendientes · DOCUMENTADOS.** Activo [dev-webhook-tunnel.ps1](scripts/ops/dev-webhook-tunnel.ps1) sobre `stool-stubborn-backer.ngrok-free.dev` + [webhook-proxy.cjs](scripts/ops/webhook-proxy.cjs) (`127.0.0.1:3228 -> 3001`, `--inspect=false`, `Inspect4040=false`, HTTPS externo `404`/`405`/`401` verificado). Creada [GUIA_PRUEBAS_MANUALES_MVP.md](GUIA_PRUEBAS_MANUALES_MVP.md) (manteniendo avance formal **`44/69 = 63.8%`** sin cerrar Fase V). Impedimentos pendientes antes de activar proyectos en DEV live: (1) configurar webhook en GitHub App con el secreto en custodia privada; (2) proporcionar credenciales `SEC-02` de `traceflow_mvp_dev` o autorizar sincronización de `DEMO-01` (necesario además con `USR-001` `OWNER` para revalidar permisos de `187993171` en DEV); (3) autorizar renovación `UPDATE_REF` en rama temporal `dev-update-ref-20261216` o `traceflow-mvp` del sandbox (`master` `3f9f6a14765c` y `traceflow-mvp` `f75a7915dccd` intactas). [HANDOFF §102](docs/evidence/mvp-h01/HANDOFF.md#102-session-08--eco-mvp-07-b--preparación-dev-y-guía-qa-2026-12-16).

## SESSION-08 — DEF-MVP-03 y Consolidación de Inicialización/Activación SCM (2026-12-16)

- **Diagnóstico y resiliencia `DEF-MVP-03` · RESUELTO.** Confirmada equivalencia exacta en `GET /setup/activation-eligibility` entre código (`PRJ-INV-001`) y UUID (`71f585ad-a99c-4b60-aa19-9665dce581e8`) bajo la misma sesión `PU-09` (`7/7`, `overallEligible: true`, `da04Confirmed: true`), sin divergencia en [findByIdOrCode](backend/src/modules/projects/projects.repository.ts). La degradación inmediata post-activación se originó por timeouts transitorios de `5000 ms` sin reintento en [HttpGitHubApiClient](backend/src/modules/github/github-api.client.ts) combinados con ráfagas repetidas y un banner incondicional de bloqueo en [ProjectActivationPanel.tsx](prototype/src/features/projects/ProjectActivationPanel.tsx), mientras las guardas reales del backend ([ecs.service.ts](backend/src/modules/ecs/ecs.service.ts), [rfcs.service.ts](backend/src/modules/rfcs/rfcs.service.ts)) operan conforme al SRS (`RN-12`/`RN-13`, `DA-04` persistido + vínculo `VALIDATED` + instalación `ACTIVE` + confirmación live). Implementado `fetchGitHubRead(..., 8000)` con reintento único ante timeout/red/`502..504`.
- **Optimización intra-petición y mejoras UX de inicialización/activación.** Eliminada la triple invocación redundante de `resolveScmGitHubEligibility` dentro de una misma evaluación en [ProjectActivationService](backend/src/modules/github/project-activation.service.ts) y [GitHubService](backend/src/modules/github/github.service.ts) (sin cachés entre peticiones ni reutilización de acreditaciones vencidas), diferenciando `TIMEOUT` (`PENDING`), `REMOTE_REJECTION` (`BLOCKED`) y pérdida de precondiciones (`GITHUB_WEBHOOK_DELIVERY_EVIDENCE_REQUIRED` con detalle de entregas `NONE`/`ping`). En frontend: actualización de catálogo de ramas y vista previa al reverificar sin `Ctrl+F5` (`branchRefreshTick` en [ProjectGitHubConfig.tsx](prototype/src/features/projects/ProjectGitHubConfig.tsx)), criterios y badges `Acredita RN-12` vs `Solo auditoría` ([ProjectGitHubEvents.tsx](prototype/src/features/projects/ProjectGitHubEvents.tsx)), diferenciación de acciones Admin GitHub vs `PU-09` ([ProjectGitHubDiagnostics.tsx](prototype/src/features/projects/ProjectGitHubDiagnostics.tsx)), flujo visual de 6 pasos diferenciados (`Entregables` Paso 4, `GitHub` Paso 5, `Activación DA-04` Paso 6 en [ProjectWizardSteps.tsx](prototype/src/features/projects/ProjectWizardSteps.tsx) y [ProjectDetailView.tsx](prototype/src/features/projects/ProjectDetailView.tsx)), propuesta automática de rol único elegible sujeta a confirmación manual ([teamRoleConfig.ts](prototype/src/features/projects/teamRoleConfig.ts)) y limpieza de mensajes/contadores obsoletos.
- **Verificación y preservación.** Reutilizadas `52` pruebas backend y `12` suites frontend de `DEF-MVP-03`; aprobadas pruebas focalizadas adicionales (`backend`: `8/8` Vitest en `project-activation-da04` + `github-webhook-eligibility`, `tsc --noEmit`, `npm run build`; `prototype`: `oxlint` `0` errores / `21` avisos, `tsc -b && vite build`, `6/6` en `teamRoleConfig.spec.mjs`) y verificación DEV viva sobre `PRJ-INV-001` (`ACTIVO`, `DA-04`, `7/7`, API `8021 ms` / `4364 ms` y Chromium OK). `CERT`, `DEMO` y GitHub preservados sin modificaciones. Avance formal mantenido en **`44/69 (63.8%)`**. [HANDOFF §103](docs/evidence/mvp-h01/HANDOFF.md#103-session-08--def-mvp-03-y-consolidación-de-inicializaciónactivación-scm-2026-12-16).


## SESSION-08 — DOC-MVP-01..04 · Cierre Documental del MVP (2026-12-16)

- **Homologación documental completa (`fe87552`):** Ejecutada en cuatro etapas sin modificar código fuente, base de datos, GitHub App ni `ROADMAP_MVP.md` (avance mantenido en **`44/69 = 63.8%`**, Fases V–VII pendientes):
  - `DOC-MVP-01` / `DOC-MVP-02` (`05e01ee`): [DIAGNOSTICO_DOCUMENTAL_MVP.md](DIAGNOSTICO_DOCUMENTAL_MVP.md) y [FD03-EPIS-Informe_SRS.md](docs/FD03-EPIS-Informe_SRS.md) **v2.1** (`PU-01..PU-09`, `Owner/Admin` Org, `RF-01..RF-25`, `RNF-01..RNF-09`, `RN-01..RN-17`, `CU-01..CU-35` + `CU-04.1`).
  - `DOC-MVP-03` (`ea7caa3`): [SAD_FINAL.md](docs/SAD_FINAL.md) **v2.1** (`11` módulos NestJS, `25+4` rutas SPA, despliegue DEV/CERT/DEMO/Laboratorio planificado, resiliencia `DEF-MVP-03`, `§39`, `§40`), [DICCIONARIO_DATOS.md](docs/DICCIONARIO_DATOS.md) **v2.1** (`40` tablas físicas, `23` triggers, `202612160001`) y [MATRIZ_TRAZABILIDAD.md](docs/MATRIZ_TRAZABILIDAD.md) **v2.1** (`CU-20` pendiente de aceptación manual).
  - `DOC-MVP-04`: Homologación de **23 diagramas `.puml`**, reparación UTF-8 en **29 renders heredados**, conservación de **82** diagramas válidos (`134/134` SVG+PNG conformes en [DIAGRAMS.md](docs/DIAGRAMS.md) y [MANIFEST.md](docs/assets/diagramas/MANIFEST.md)) y emisión de [INFORME_CIERRE_DOCUMENTAL_MVP.md](INFORME_CIERRE_DOCUMENTAL_MVP.md) (**APTO CON OBSERVACIONES**, registrando independientemente `H-DOC-01`: `wizard_step CHECK (1..5)` en `202611260002` frente a 6 etapas funcionales). [HANDOFF §104](docs/evidence/mvp-h01/HANDOFF.md#104-session-08--doc-mvp-01-a-doc-mvp-04--cierre-documental-mvp-2026-12-16).

## SESSION-08 — OPS-MVP-LAB-01 · Despliegue Rápido en Laboratorio Windows (2026-12-16)

- **Automatización limpia para PCs Windows del laboratorio · APTO:** Implementado soporte nativo de modo `-Modo Lab` sobre base independiente sanitizada `traceflow_lab` en `127.0.0.1:5433` ([instalar-mvp.ps1](scripts/ops/instalar-mvp.ps1), [init-local-mvp-db.ts](backend/src/scripts/init-local-mvp-db.ts), [postgres.cjs](scripts/ops/postgres.cjs), [operar.ps1](scripts/ops/operar.ps1), [package.json](package.json), [backend/.env.example](backend/.env.example)), importación segura desde carpeta externa (`-PrivateSourceDir` fuera de Git con ACL exclusiva), validación estricta `.env` (`ValidacionEnv`), corrección de 4 probes DDL en `Actualizar` (`202611260006`..`0008`, `202611270003` + `202612160001`) y respaldos SHA-256 por base (`-BaseDatos traceflow_lab`).
- **Guía operativa y validación aislada en clon limpio:** Creada [GUIA_DESPLIEGUE_LABORATORIO.md](GUIA_DESPLIEGUE_LABORATORIO.md). Verificada end-to-end mediante `git clone` aislado (`npm ci`, compilación backend/frontend, importación `.env` externa, `traceflow_lab` `20/20` migraciones + `0` en re-actualización, inicio `3101`/`5273`, health, frontend `200`, login/me/projects/methodologies/logout `PU-09`, respaldo `248614` bytes SHA-256 verificado y detención limpia). `DEV` (`494` auditorías), `CERT` (`403`) y `DEMO` (`35`) intactas; avance formal mantenido en **`44/69 (63.8%)`**. [HANDOFF §105](docs/evidence/mvp-h01/HANDOFF.md#105-session-08--ops-mvp-lab-01--despliegue-rápido-en-laboratorio-windows-2026-12-16).
