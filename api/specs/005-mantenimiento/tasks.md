# Tasks 005 — Mantenimiento operativo

Orden de ejecución derivado de `spec.md` y `plan.md` (RF-1 a RF-31, RNF-1 a
RNF-12). Cada tarea se ejecuta una por una, termina verificada, se marca como
`[x]` y actualiza `api/MEMORY.md` al cerrar el bloque; no se empieza la siguiente
sin la orden explícita del usuario.

Dependencias clave: T0→todo, T8→T9-T17, T18→T19-T25, T27→T28-T30,
T19-T30→T34-T39. Las tareas T34-T39 requieren la VM Windows con Docker.
Los scripts corren en PowerShell 5.1; los tests con `node --test` y `pwsh` 7.

## Fase 0 — Cierre QA

- [x] **T0 — Resolver hallazgos de la revisión QA**
  Spec: RF-2 (verificación real del dump), RF-5 (cubos disjuntos, local y USB),
  RF-7/8 (restore solo BD, `db` arriba, criterio de “base con datos”), RF-10
  (disco del host, health por `exec`, Redis excluido), RF-11/12/13 (un correo por
  ciclo, 6 h desde el último correo), RF-14 (fuentes de 5xx y cola), RF-16
  (umbrales fijos), RF-17 (imágenes locales), RF-19 (rollback fallido → restore),
  RF-20 (evidencia en `evidencias/update.md`), RF-22 (`-Responsable`), RF-23
  (logging + archivo), RF-31 (ruta del postmortem), RNF-2/3 (horario y fuera de
  horario), RNF-6 (excepción del backup local), RNF-7 (Node/pwsh no van al
  servidor) y RNF-12 (CI). Plan y tasks alineados; no se toca la constitución.
  **RF: 1-31 · RNF-1 a RNF-12.**
  **Hecho cuando:** `spec.md`, `plan.md` y `tasks.md` no se contradicen, los 31
  RF siguen cubiertos y el plan ya no propone editar `docs/constitution.md`.

## Fase 1 — Base y documentación

- [x] **T1 — Estructura de carpetas y `.gitignore`**
  Crear `ops/`, `ops/lib/`, `ops/tests/`, `docs/operacion/` y
  `docs/operacion/incidentes/`. Agregar a `.gitignore`: `/ops/operacion.json`,
  `/ops/estado*.json`, `/ops/.lock`, `/backups/` y `/logs/`.
  **RF: 9, 26.**
  **Hecho cuando:** las carpetas existen, un `operacion.json` de prueba no
  aparece en `git status` y `git check-ignore` confirma las cinco rutas.

- [x] **T2 — `docs/operacion/plan-mantenimiento.md`**
  Calendario diario, semanal, mensual, trimestral y anual; ventana mensual de 2 h
  fuera de horario; responsables L1/L2/L3.
  **RF: 27 · RNF-2, RNF-5.**
  **Hecho cuando:** el documento cubre las cinco frecuencias con tarea, duración
  y responsable, y la ventana coincide con RNF-5.

- [x] **T3 — `docs/operacion/sla.md`**
  Tabla S1-S4, horario 08:00-18:00 de lunes a viernes, atención fuera de horario
  de mejor esfuerzo, canales y escalamiento.
  **RF: 28 · RNF-3.**
  **Hecho cuando:** la tabla reproduce RNF-3 y aclara qué pasa fuera de horario.

- [x] **T4 — `docs/operacion/runbook.md`**
  Diez procedimientos: caída, puerto ocupado, base corrupta, disco lleno, login
  bloqueado, SMTP caído, restauración, update fallido (incluye rollback fallido),
  ransomware y rotación de secretos; incluye instalar 7-Zip.
  **RF: 29 · RNF-7.**
  **Hecho cuando:** cada procedimiento tiene síntoma, pasos, comando y criterio
  de éxito.

- [x] **T5 — `docs/operacion/backup-restore.md`**
  RPO/RTO, ubicaciones local y USB, cifrado solo del USB, retención 7/4/12,
  verificación y drill trimestral paso a paso.
  **RF: 7, 8, 25, 30 · RNF-1, RNF-6.**
  **Hecho cuando:** el drill se ejecuta solo con el documento y nombra RPO 24 h
  y RTO 4 h.

- [x] **T6 — `checklist-release.md` y `registro-versiones.md`**
  Checklist pre-release, backup, update, smoke, rollback y cierre con checksums;
  bitácora con versión anterior, nueva, resultado, hora y responsable.
  **RF: 20, 22, 30 · RNF-10.**
  **Hecho cuando:** el checklist tiene casillas verificables y el registro una
  fila de ejemplo.

- [x] **T7 — Plantilla de postmortem y `README.md`**
  `docs/operacion/incidentes/_plantilla.md` con causa, impacto, acciones y fecha;
  sección «Operación y mantenimiento» en el README que enlaza a
  `docs/operacion/` y `ops/README.md`.
  **RF: 27-31.**
  **Hecho cuando:** existe la plantilla y el README enlaza ambos directorios.

## Fase 2 — Lógica pura y tests

- [x] **T8 — Puente de tests `node --test`**
  `ops/tests/harness.mjs` (spawn de `pwsh` con fallback a `powershell`) y
  `ops/tests/eval.ps1` (recibe módulo/función/args en JSON y devuelve JSON).
  **RNF-9, RNF-12.**
  **Hecho cuando:** un test trivial pasa con `cd ops; node --test tests/`.

- [x] **T9 — `ops/lib/common.psm1`: lock y JSON atómico**
  `Test-LockStale` con vencimiento de 2 h, lectura/escritura atómica de estado y
  resolución de rutas.
  **RF: 9, 11.**
  **Hecho cuando:** `common.test.js` cubre lock vigente, vencido y JSON corrupto,
  y los tres pasan.

- [x] **T10 — `ops/lib/backup-logic.psm1`: nombre y validación**
  `Get-BackupStamp($Ahora, $sufijo)` y `Test-BackupName($nombre)`, sin `Get-Date`
  interno.
  **RF: 1, 2.**
  **Hecho cuando:** con fecha fija produce `2026-12-09_2000`, agrega `-2` si
  existe y rechaza `2026-13-40_9999`, `basura` y nombres con segundos.

- [x] **T11 — `ops/lib/backup-logic.psm1`: retención**
  `Get-RetentionPlan($items, $Ahora)` con cubos disjuntos 7/4/12, semanas ISO,
  borde de año y “nunca borrar el último válido”.
  **RF: 5, 25.**
  **Hecho cuando:** con 30 backups de fechas fijas devuelve exactamente 7/4/12,
  ignora inválidos y un test de fin de año pasa.

- [x] **T12 — `ops/lib/backup-logic.psm1`: frescura**
  `Test-BackupFresh($ultimoExito, $Ahora, 24)`.
  **RF: 14.**
  **Hecho cuando:** 23 h → `true`, 25 h → `false` y sin éxito → `false`.

- [x] **T13 — `ops/lib/health-logic.psm1`: disco y health**
  `Test-DiskSpace` con borde exacto y `ConvertFrom-Health` donde `UNKNOWN` cuenta
  como fallo.
  **RF: 10.**
  **Hecho cuando:** 15 % exacto → `true`, 14,99 % → `false`, total 0 y libre
  negativo → `false`, y los tres estados se distinguen.

- [x] **T14 — `ops/lib/health-logic.psm1`: máquina de alertas**
  `Get-NextAlertState($estado, $todoOk, $Ahora)`: alerta al 3.er ciclo, silencio
  en el 4.º, reenvío a las 6 h, recuperación con reset.
  **RF: 11-13.**
  **Hecho cuando:** `health-logic.test.js` cubre los seis estados y pasa.

- [x] **T15 — `ops/lib/health-logic.psm1`: resumen diario**
  `Test-SummaryDue($Ahora, $horaResumen, $yaEnviado)`.
  **RF: 14.**
  **Hecho cuando:** antes de la hora → `false`, después y sin enviar → `true`,
  después y enviado → `false`.

- [x] **T16 — `ops/lib/logs-logic.psm1`: rotación**
  `Get-RotationPlan($archivos, $Ahora, 10MB, 90)` con archivo del día blindado y
  sin re-comprimir.
  **RF: 23, 24.**
  **Hecho cuando:** 11 MB rota, 9 MB no, 91 días borra, 90 no, y el archivo de
  hoy nunca aparece en `borrar`.

- [x] **T17 — `ops/lib/version-logic.psm1`: versiones y rollback**
  `Compare-AppVersion` semántico y `Get-RollbackTarget`.
  **RF: 17-19.**
  **Hecho cuando:** `0.9.0 < 0.10.0`, iguales → `0`, formato inválido lanza error
  y sin anterior devuelve `$null`.

- [x] **T18 — `ops/operacion.example.json` y `ops/README.md`**
  Plantilla con rutas, horarios, destinatarios, SMTP y rutas de backup (sin
  contraseñas ni umbrales); README con requisitos (Docker, 7-Zip, PowerShell
  5.1), variables `OPS_*`, tareas y ejecución manual.
  **RF: 1, 10, 14, 16, 17, 23 · RNF-6, RNF-7.**
  **Hecho cuando:** el JSON valida con `ConvertFrom-Json` y el README nombra las
  tres variables secretas sin exponer valores.

## Fase 3 — Backup y restauración

- [x] **T19 — `ops/backup.ps1`: dump y verificación**
  Credenciales leídas del `.env` (sin exponerlas), dump con `--single-transaction`,
  copia de compose/`.env` y logs de 24 h de `api`/`db`/`web`; verificación por
  código de salida, tamaño y cabecera.
  **RF: 1, 2.**
  **Hecho cuando:** en la VM genera `backups/<stamp>/db.sql` válido y, si se corta
  el dump, lo marca `INVALIDO` y sale con código 1.

- [x] **T20 — `ops/backup.ps1`: cifrado, USB y hash**
  `7z a -p -mhe=on`, SHA-256, copia al USB, `7z t` en destino, borrado del archivo
  parcial y manejo de USB ausente sin borrar copias previas.
  **RF: 3, 4, 6.**
  **Hecho cuando:** el `.7z` se abre en el USB con la clave, el hash coincide y
  desconectar el USB a mitad deja el local intacto y dispara alerta.

- [x] **T21 — `ops/backup.ps1`: retención, estado y lock**
  Aplicar `Get-RetentionPlan` en local y USB, escribir `estado-backup.json` y usar
  el lock con vencimiento.
  **RF: 5, 9, 25.**
  **Hecho cuando:** una segunda ejecución simultánea falla por lock y la
  retención deja exactamente 7/4/12 en ambos destinos.

- [x] **T22 - `ops/restore.ps1`**
  Verificar hash y `7z t`, detener `api`/`web` dejando `db`, importar solo la base,
  arrancar, esperar health y verificar login; detectar tablas con datos y exigir
  `-Confirm` con backup de seguridad.
  **RF: 7, 8.**
  **Hecho cuando:** restaura en la VM y permite login y consultas; con clave
  incorrecta o hash distinto aborta sin tocar la base; `.env` no cambia.

## Fase 4 — Monitoreo

- [x] **T23 - `ops/health-check.ps1`: comprobaciones**
  Health con `docker compose exec api` (sin publicar puerto), disco del host al
  15 % y estado de `db`/`api`/`web`.
  **RF: 10.**
  **Hecho cuando:** con todo arriba sale 0; apagando `api` detecta el fallo y
  registra el componente.

- [x] **T24 - `ops/health-check.ps1`: alertas por correo**
  Un correo por ciclo con componentes y último error al 3.er fallo, no repetición,
  reenvío a las 6 h, recuperación y fallo SMTP que no bloquea.
  **RF: 11-13, 15.**
  **Hecho cuando:** apagar `api` produce un solo correo, el reenvío llega a las
  6 h y al recuperar llega el correo de recuperación.

- [x] **T25 - `ops/health-check.ps1`: resumen diario y SMTP**
  Resumen con health, último backup (fecha y resultado), disco, 5xx del log de
  `api` y cola por SQL; si la base no responde, “no disponible”. SMTP en
  `operacion.json` y contraseña en `OPS_SMTP_PASSWORD`.
  **RF: 14, 16.**
  **Hecho cuando:** a la hora configurada llega un único resumen, con la base
  caída informa “no disponible” y la contraseña no aparece en JSON ni en logs.

- [x] **T26 - `ops/install-tasks.ps1`**
  Registrar backup diario, health cada 5 min, rotación diaria y resumen con
  `schtasks /Create /F`, idempotente.
  **RF: 1, 10, 14, 23 · RNF-9.**
  **Hecho cuando:** ejecutarlo dos veces no duplica tareas y `schtasks /Query`
  muestra las cuatro con el horario correcto.

## Fase 5 — Actualizaciones

- [x] **T27 - `APP_VERSION` en compose, `.env.example` y CI**
  `vollmed/api:${APP_VERSION:?}` y `vollmed/web:${APP_VERSION:?}`; valor de
  ejemplo en `.env.example`; el `.env` efímero del job `docker` de CI incluye
  `APP_VERSION` para que `config` y `build` sigan funcionando.
  **RF: 17-19 · RNF-12.**
  **Hecho cuando:** `docker compose config` falla sin `APP_VERSION`, muestra la
  etiqueta con ella y el job `docker` sigue en verde.

- [x] **T28 - `ops/update.ps1`: validación y despliegue**
  `-Version` y `-Responsable`, comparar versiones, verificar imágenes locales,
  backup previo, `up -d --no-build` con `APP_VERSION` y espera de health (5 min).
  **RF: 17, 18.**
  **Hecho cuando:** actualiza a una versión con imágenes locales, la misma
  versión no hace nada y una etiqueta sin imagen aborta antes de tocar contenedores.

- [x] **T29 - `ops/update.ps1`: rollback y smoke test**
  Volver a la etiqueta anterior si health o smoke fallan; si el rollback también
  falla, alertar y derivar a restore; smoke de health, login y listado de consultas.
  **RF: 19-21.**
  **Hecho cuando:** forzando una imagen con health roto, el script vuelve a la
  versión anterior; si ambas fallan, informa y alerta.

- [x] **T30 - `ops/update.ps1`: registro**
  Agregar versión anterior, nueva, resultado, hora y responsable a
  `docs/operacion/registro-versiones.md`.
  **RF: 22.**
  **Hecho cuando:** tras un update y un rollback quedan dos filas correctas y
  ningún secreto en el archivo.

## Fase 6 — Logs

- [x] **T31 - `docker-compose.yml`: logging acotado**
  `logging: json-file` con `max-size: 10m` y `max-file: 3` en `api`, `db`, `redis`
  y `web`.
  **RF: 23.**
  **Hecho cuando:** `docker compose config` muestra el bloque en los cuatro
  servicios.

- [x] **T32 - `ops/log-rotate.ps1`**
  Archivar por servicio y día en `logs/servicios/AAAA-MM-DD-<servicio>.log.gz`,
  no re-comprimir el mismo día y aplicar retención de 90 días sin tocar el día
  en curso.
  **RF: 23-26.**
  **Hecho cuando:** dos ejecuciones seguidas no duplican archivos, el `.gz` se
  abre y un archivo de 91 días desaparece.

## Fase 7 — CI y evidencias

> **T34–T39 requieren validación manual en el servidor de la clínica** (Docker,
> 7-Zip, USB y SMTP reales; RNF-11). No se pueden cerrar en el host de
> desarrollo. El procedimiento está en
> [`docs/operacion/pendientes-validacion.md`](../../../docs/operacion/pendientes-validacion.md).

- [x] **T33 - CI ejecuta los tests de `ops/`**
  Agregar `node --test ops/tests` al job `desktop` de `ci.yml` (ubuntu trae
  `pwsh`), sin jobs nuevos.
  **RNF-12.**
  **Hecho cuando:** un PR de prueba corre las suites de `ops/` en verde y un
  fallo deliberado pone el job en rojo.

- [ ] **T34 — Evidencia de backup**
  `evidencias/backup.md`: ejecución real, hash, USB, retención, USB desconectado
  y corte a mitad de copia.
  **RF: 1-6 · RNF-10, RNF-11.**
  **Hecho cuando:** el documento tiene comandos, salidas y fecha de cada escenario.

- [ ] **T35 — Evidencia de restore**
  `evidencias/restore.md`: drill completo con login y consultas, restore sobre
  datos con `-Confirm`, clave incorrecta y hash distinto.
  **RF: 7, 8 · RNF-10, RNF-11.**
  **Hecho cuando:** se reproducen los cuatro escenarios y queda registrado.

- [ ] **T36 — Evidencia de monitoreo**
  `evidencias/monitor.md`: alerta, no repetición, reenvío, recuperación, resumen
  diario y SMTP caído.
  **RF: 10-16 · RNF-10, RNF-11.**
  **Hecho cuando:** se reproduce cada escenario con su correo o log.

- [ ] **T37 — Evidencia de update**
  `evidencias/update.md`: update feliz, no-op, rollback forzado, rollback fallido
  y asiento en el registro.
  **RF: 17-22 · RNF-10, RNF-11.**
  **Hecho cuando:** los cinco escenarios quedan registrados con salida.

- [ ] **T38 — Evidencia de logs**
  `evidencias/logs.md`: rotación, compresión única y purga a 90 días.
  **RF: 23-26 · RNF-10, RNF-11.**
  **Hecho cuando:** el documento muestra un archivo de 91 días eliminado y el del
  día intacto.

- [ ] **T39 — Evidencia documental y cierre**
  `evidencias/docs.md` con la revisión de `docs/operacion/`, runbook y plantilla
  de postmortem; actualización de `api/MEMORY.md`.
  **RF: 27-31 · RNF-10.**
  **Hecho cuando:** toda la spec tiene evidencia, `MEMORY.md` está actualizado y
  `node --test ops/tests` sigue en verde.
