# Operación local de TraceFlow SCM

Ejecuta estos comandos desde la raíz del repositorio con PowerShell 7.4+, Node.js y las dependencias locales instaladas. El CLI también funciona mediante su ruta absoluta desde otro directorio.

| Operación | Argumentos para `pwsh -File scripts/ops/operar.ps1` |
| --- | --- |
| Estado de Git, PostgreSQL 17 y puertos de frontend/backend | `-Accion Estado` |
| Estado, HEAD y commits salientes | `-Accion Resumen` |
| Preparar el arranque de frontend y backend en loopback (GitHub simulado por defecto) | `-Accion Iniciar -Plan` |
| Preparar el arranque local controlado con GitHub App en modo live | `-Accion Iniciar -GitHubLive -Plan` |
| Preparar la detención de los procesos registrados por este CLI | `-Accion Detener -Plan` |
| Consultar health por HTTP | `-Accion Validar -Perfil Salud` |
| Comprobar destino PostgreSQL 17 con una sesión de solo lectura | `-Accion Validar -Perfil Destino` |
| Ejecutar lint y salvaguardas de aislamiento sin conexión física | `-Accion Validar -Perfil Rapido` |
| Ejecutar las pruebas no físicas de backend y frontend | `-Accion Validar -Perfil Pruebas` |
| Preparar la certificación física aislada | `-Accion Certificar -Perfil Http -Plan` |
| Preparar las pruebas enfocadas de H02-B2.3 y sus capturas | `-Accion Certificar -Perfil B23 -Plan` |
| Preparar las pruebas del cronograma H02-B3.1 y sus capturas | `-Accion Certificar -Perfil B31 -Plan` |
| Validar restricciones y navegación del editor sin conexión física | `-Accion Validar -Perfil B32` |
| Preparar las pruebas del editor H02-B3.2 y sus capturas | `-Accion Certificar -Perfil B32 -Plan` |
| Validar planificación y navegación sin conexión física | `-Accion Validar -Perfil B33` |
| Preparar migración, confirmación, concurrencia y capturas H02-B3.3 en CERT | `-Accion Certificar -Perfil B33 -Plan` |
| Preparar las pruebas del directorio H02-B4.1 y sus capturas | `-Accion Certificar -Perfil B41 -Plan` |
| Validar roles, SoD y RACI H02-B4.2 sin conexión física | `-Accion Validar -Perfil B42` |
| Preparar las pruebas de roles y RACI H02-B4.2 y sus capturas | `-Accion Certificar -Perfil B42 -Plan` |
| Validar reglas y persistencia de equipo H02-B4.3 sin conexión física | `-Accion Validar -Perfil B43` |
| Preparar migración, confirmación y capturas de equipo H02-B4.3 en CERT | `-Accion Certificar -Perfil B43 -Plan` |
| Validar directorio de entregables H02-B5.1 sin conexión física | `-Accion Validar -Perfil B51` |
| Preparar certificación de directorio de entregables H02-B5.1 en CERT | `-Accion Certificar -Perfil B51 -Plan` |
| Validar configurador temporal de entregables y ECS H02-B5.2 | `-Accion Validar -Perfil B52` |
| Preparar certificación temporal de entregables y ECS H02-B5.2 en CERT | `-Accion Certificar -Perfil B52 -Plan` |
| Validar persistencia y trazabilidad de entregables H02-B5.3 | `-Accion Validar -Perfil B53` |
| Preparar migración, confirmación y capturas de entregables H02-B5.3 en CERT | `-Accion Certificar -Perfil B53 -Plan` |
| Validar diagnóstico y guardas de GitHub App H02-C.1 sin conexión externa | `-Accion Validar -Perfil C1` |
| Preparar diagnóstico HTTP y capturas de GitHub App H02-C.1 en CERT | `-Accion Certificar -Perfil C1 -Plan` |
| Validar directorio de repositorios GitHub H02-C.2.1 sin conexión externa | `-Accion Validar -Perfil C21` |
| Preparar directorio HTTP y capturas de repositorios GitHub H02-C.2.1 en CERT | `-Accion Certificar -Perfil C21 -Plan` |
| Validar configuración Git temporal H02-C.2.2 sin conexión externa | `-Accion Validar -Perfil C22` |
| Preparar configuración Git temporal H02-C.2.2 y capturas en CERT | `-Accion Certificar -Perfil C22 -Plan` |
| Validar persistencia y vinculación Git H02-C.2.3 sin conexión externa | `-Accion Validar -Perfil C23` |
| Preparar persistencia, vinculación Git y capturas H02-C.2.3 en CERT | `-Accion Certificar -Perfil C23 -Plan` |
| Preparar un respaldo privado (`traceflow_mvp_dev`, `traceflow_lab` o `traceflow_demo`) | `-Accion Respaldo [-BaseDatos traceflow_lab] -Plan` |
| Verificar un respaldo por SHA-256 y lectura completa | `-Accion Respaldo -Archivo <ruta-absoluta-local> -Sha256 <huella>` |
| Revisar el historial saliente y el índice por secretos | `-Accion Seguridad` |

## Operaciones con autorización

Tras la autorización expresa del responsable, sustituye `-Plan` por `-Autorizado` para ejecutar la operación prevista. Los perfiles de CERT son `Http`, `Mimcp`, `H03`, `B23`, `B31`, `B32`, `B33`, `B41`, `B42`, `B43`, `B51`, `B52`, `B53`, `C1`, `C21`, `C22`, `C23` e `Integral`. El runner conserva sus guardas de PostgreSQL 17 en `127.0.0.1:5433/traceflow_cert`, su rol efímero y su bloqueo consultivo.

`Iniciar` usa PostgreSQL en modo de solo lectura y GitHub simulado por defecto; añade `-GitHubLive` junto con `-Autorizado` para habilitar `GITHUB_CLIENT_MODE=live` verificando ACL privada de `.env` y de la clave `.pem`. El registro de procesos, sus logs y los respaldos nuevos se guardan en `.traceflow-ops-<identificador>`, junto al repositorio, con acceso exclusivo del titular. Conserva la huella SHA-256 emitida por `Respaldo` para verificar el archivo.

## Control previo a publicar

Ejecuta `Seguridad` para comparar con el upstream local, o añade `-Base <hash-ancestro>` para un rango explícito. Git inspecciona los objetos locales y Tesseract aplica OCR a las imágenes relevantes. El escaneo coteja patrones de credenciales, rutas privadas y valores de la configuración local disponible. La salida contiene reglas, identificadores de objetos y recuentos.

`0` indica éxito, `1` señala un error de configuración o ejecución y `2` indica hallazgos de seguridad. Los comandos delegados conservan su código de salida.
