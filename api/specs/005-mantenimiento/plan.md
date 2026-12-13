# Plan 005 — Mantenimiento operativo

Spec: `spec.md` (RF-1 a RF-31, RNF-1 a RNF-12). Reglas: `AGENTS.md` y
`docs/constitution.md`. Orden de trabajo: **cierre QA (T0) → documentación →
lógica pura + tests → backup/restore → monitoreo → update/rollback → logs →
evidencias**.

> Nota sobre la plantilla: la plantilla de referencia pide «funciones puras con
> `hoy`», «algoritmo del mapa» y «cómo se pinta en la interfaz». Esta spec **no
> maneja un mapa ni pantallas nuevas**; los equivalentes son: las funciones puras
> de fechas/retención (§2), el diagrama de estados de monitoreo y actualización
> (§3) y lo que perciben recepción y proveedor (correos, logs, códigos de salida,
> `docker compose ps`) en §4.

## 0. Tensión con la constitución (resuelta)

| Punto | Cómo se cumple | RF |
|---|---|---|
| 1. Stack mínimo | No se agregan dependencias a la aplicación. 7-Zip es una **herramienta del sistema**, no un paquete del proyecto: se registra en `ops/README.md` y en el runbook | 3 · RNF-7 |
| 2. La spec manda | La spec fija contadores, umbrales, retenciones y formatos. El plan solo concreta nombres de archivo, estructura JSON y orden de pasos | todos |
| 3. Negocio separado de la interfaz | No hay código Java nuevo; los scripts son infraestructura y no tocan el dominio | todos |
| 4. Tests sin paquetes externos | `node --test` ya se usa en `desktop/`; la lógica pura está en PowerShell y los tests la invocan desde Node. No se instala Pester. Node y `pwsh` son herramientas de desarrollo/CI, no del servidor | RNF-9, 12 |
| 5. Protección de datos | Contraseñas por variable de entorno; `.env` y `operacion.json` fuera de Git; USB cifrado; backup local con ACL restringida, **excepción registrada en RNF-6**; logs sin credenciales ni datos personales | 3, 4, 26 · RNF-6 |
| 6. Nombres | Dominio y documentos en español; scripts, módulos y claves JSON en inglés (`backup.ps1`, `health-logic.psm1`) | todos |
| 7. La spec manda | Si aparece una decisión nueva se para y se pregunta (§8) | todos |

## 1. Archivos nuevos/modificados y responsabilidad

### Scripts de operación (`ops/`)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `ops/backup.ps1` | Backup diario: dump desde `db`, copia de compose/`.env` y logs de 24 h, verificación, cifrado 7-Zip, copia al USB, SHA-256, retención y log. Crea el backup previo a un update (`-Motivo update`) | 1-6, 9 · RNF-1, 6, 9 |
| `ops/restore.ps1` | Detiene `api`/`web`, deja `db`, verifica hash y `7z t`, importa solo la base, arranca, espera health y verifica login. `-Confirm` y backup de seguridad si hay datos | 7, 8 · RNF-1, 6, 9 |
| `ops/health-check.ps1` | Cada 5 min: health dentro de la red, disco del host, contenedores; estado de alertas, correo de alerta/recuperación y resumen diario | 10-16 · RNF-2, 10 |
| `ops/update.ps1` | Valida semver e imágenes locales, backup previo, `up -d --no-build` con `APP_VERSION`, espera health, smoke, rollback y registro | 17-22 · RNF-9, 10 |
| `ops/log-rotate.ps1` | Archiva por servicio y día en `logs/servicios/`, comprime una sola vez y aplica retención de 90 días | 23-26 · RNF-6 |
| `ops/install-tasks.ps1` | Registra/actualiza en el Programador de tareas: backup diario, health cada 5 min, rotación diaria y resumen. Idempotente (`schtasks /Create /F`) | 1, 10, 14, 23 · RNF-9 |
| `ops/lib/backup-logic.psm1` | Funciones puras: nombre, validación, retención por cubos, frescura | 1, 2, 5, 25 · RNF-9 |
| `ops/lib/health-logic.psm1` | Funciones puras: umbral de disco, parseo de health, máquina de alertas, horario del resumen | 10-14 · RNF-9 |
| `ops/lib/logs-logic.psm1` | Funciones puras: plan de rotación y borrado | 23, 24 · RNF-9 |
| `ops/lib/version-logic.psm1` | Semver, etiqueta válida, decisión de update/rollback | 17-19 · RNF-9 |
| `ops/lib/common.psm1` | Rutas, lectura de config, escritura atómica de JSON, lock con vencimiento | 3, 9, 26 · RNF-6, 9 |
| `ops/operacion.example.json` | Plantilla versionada (rutas, horarios, destinatarios, SMTP); la real se ignora en Git | 1, 10, 14, 16, 17, 23 · RNF-6 |
| `ops/README.md` | Requisitos (Docker, 7-Zip, PowerShell), variables `OPS_*`, instalación de tareas y ejecución manual | todos · RNF-7 |
| `ops/tests/*.test.js` + `harness.mjs` + `eval.ps1` | Suites `node --test` y puente Node→PowerShell (ver §6) | RNF-9, 12 |

### Documentación operativa (`docs/operacion/`)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `plan-mantenimiento.md` | Calendario diario/semanal/mensual/trimestral/anual, ventana de 2 h y responsables | 27 · RNF-2, 5 |
| `sla.md` | Severidades S1-S4, tiempos, horario, canales y escalamiento L1/L2/L3 | 28 · RNF-3 |
| `runbook.md` | Diez procedimientos: caída, puerto, base corrupta, disco lleno, login, SMTP, restore, update fallido, ransomware y rotación de secretos; alta de 7-Zip | 29 · RNF-7 |
| `backup-restore.md` | RPO/RTO, ubicaciones, cifrado, retención y drill trimestral | 7, 8, 25, 30 · RNF-1, 6 |
| `checklist-release.md` | Pre-release, backup, update, smoke, rollback y cierre con checksums | 20, 22, 30 · RNF-10 |
| `registro-versiones.md` | Bitácora de versión anterior/nueva, resultado, hora y responsable | 22 · RNF-10 |
| `incidentes/` | Un archivo por postmortem S1/S2 | 31 · RNF-10 |

### Cambios en infraestructura existente

| Fichero | Cambio | RF |
|---|---|---|
| `docker-compose.yml` | `image: vollmed/api:${APP_VERSION:?}` y `vollmed/web:${APP_VERSION:?}`; `logging` `json-file` con `max-size: 10m` y `max-file: 3` en `api`, `db`, `redis` y `web` | 17-19, 23 |
| `.env.example` | `APP_VERSION=0.4.0` (valor de ejemplo; la versión real la decide el usuario) | 17 · RNF-6 |
| `.github/workflows/ci.yml` | El job `desktop` ejecuta `node --test ops/tests`; el `.env` efímero del job `docker` incluye `APP_VERSION` para que `docker compose config/build` siga funcionando | 17 · RNF-12 |
| `.gitignore` | `/ops/operacion.json`, `/ops/estado*.json`, `/ops/.lock`, `/backups/`, `/logs/` | 9, 26 · RNF-6 |
| `README.md` (raíz) | Sección breve «Operación y mantenimiento» con enlaces a `docs/operacion/` y `ops/README.md` | 27-30 |
| `api/MEMORY.md` | Estado y decisiones al cerrar | — |

No se modifica `docs/constitution.md`: la excepción del backup local queda
registrada en la propia spec (RNF-6), como exige el punto 5.

### Evidencias (`api/specs/005-mantenimiento/evidencias/`)

| Fichero | Contenido | RF |
|---|---|---|
| `backup.md` | Ejecución real, hash, USB, retención, USB desconectado y corte a mitad | 1-6 |
| `restore.md` | Drill completo, restore sobre datos, clave incorrecta y hash distinto | 7, 8 |
| `monitor.md` | Alerta a los 3 fallos, no repetición, reenvío, recuperación, resumen y SMTP caído | 10-16 |
| `update.md` | Update feliz, no-op, rollback forzado, rollback fallido y registro | 17-22 |
| `logs.md` | Rotación, compresión y purga a 90 días | 23-26 |
| `docs.md` | Revisión de `docs/operacion/`, runbook y ejemplo de postmortem | 27-31 |

## 2. Funciones puras de lógica (con `hoy`/`ahora` como parámetro)

Todas reciben el instante explícito (`[datetime]$Ahora`); ninguna llama a
`Get-Date` por dentro.

| Función | Firma / comportamiento | RF |
|---|---|---|
| `Get-BackupStamp($Ahora, $sufijo)` | `yyyy-MM-dd_HHmm` local; si el nombre existe agrega `-2`, `-3`… | 1 |
| `Test-BackupName($nombre)` | `true` solo si cumple `^\d{4}-\d{2}-\d{2}_\d{4}(-\d+)?$` y es fecha válida | 5, 7 |
| `Get-RetentionPlan($items, $Ahora)` | `{ conservar, borrar }`; cubos disjuntos 7 diarios / 4 semanas ISO / 12 meses; ignora inválidos; nunca borra el último válido | 5, 25 |
| `Test-DiskSpace($libreBytes, $totalBytes, $minimoPorcentaje)` | `false` si `total<=0` o `libre<0`; si no, `libre*100 >= total*minimo`. El borde exacto (15 %) **cumple** | 10 |
| `ConvertFrom-Health($codigo, $cuerpo)` | `UP` si `200` y `{"status":"UP"}`; `DOWN` si `503`/`DOWN`; `UNKNOWN` (cuenta como fallo) en el resto | 10 |
| `Get-NextAlertState($estado, $todoOk, $ahora)` | `{ accion: "ninguna"|"alertar"|"reenviar"|"recuperar", nuevoEstado }`; umbral 3 ciclos, reenvío 6 h desde el último correo | 11-13 |
| `Test-SummaryDue($ahora, $horaResumen, $yaEnviado)` | `true` si `$ahora >= hoy $horaResumen` y no se envió hoy | 14 |
| `Test-BackupFresh($ultimoExito, $ahora, $maxHoras=24)` | `false` si no hay éxito o supera 24 h | 14 |
| `Get-RotationPlan($archivos, $ahora, $maxBytes, $diasRetencion)` | `{ rotar, borrar }`; nunca incluye el archivo del día; no re-comprime | 23, 24 |
| `Compare-AppVersion($actual, $nueva)` | `-1/0/1` semántico (`0.10.0 > 0.9.0`); error si no es `X.Y.Z` | 17, 19 |
| `Get-RollbackTarget($anterior, $actual)` | etiqueta anterior válida y distinta, o `$null` | 19 |
| `Test-LockStale($contenidoLock, $ahora, $maxMinutos)` | `true` si supera el máximo (2 h por defecto) | 9 |

## 3. Algoritmo en pseudocódigo

> No hay mapa. El equivalente estructural son la **selección por retención** y
> la **máquina de estados** de alertas y actualización.

```
// ---------- Backup (RF-1..6, 9) ----------
funcion backup(motivo):
    si lock vigente: abortar "ya hay una operación en curso"
    crear lock
    leer credenciales de .env (sin exportarlas ni loguearlas)
    stamp = Get-BackupStamp(ahora, sufijo si existe)
    dir = backups/stamp ; mkdir
    docker compose exec -T -e MYSQL_PWD=$MYSQL_ROOT_PASSWORD db \
        mysqldump -u root --single-transaction --databases $MYSQL_DATABASE > dir/db.sql
    copiar docker-compose.yml y .env -> dir/
    para servicio en api, db, web:
        docker compose logs --no-color --since 24h $servicio > dir/$servicio.log
    si exit != 0 o db.sql vacio o sin cabecera "-- MySQL dump":
        marcar dir/INVALIDO ; alertar ; borrar lock ; salir 1
    sha256(db.sql) -> dir/db.sql.sha256
    7z a -p"$OPS_BACKUP_PASSWORD" -mhe=on dir.7z dir/*
    si 7z fallo o falta 7z: alertar ; borrar lock ; salir 1
    si USB no disponible: alertar ; conservar local ; borrar lock ; salir 1
    copiar dir.7z -> USB/backups/ (si falla a mitad: borrar parcial del USB)
    verificar 7z t y SHA-256 en el USB ; si falla: borrar parcial ; alertar ; salir 1
    aplicar retención en backups/ y USB/backups/
    registrar exito en ops/estado-backup.json y logs/ops.log
    borrar lock ; salir 0

// ---------- Retención (RF-5, 25) ----------
funcion planRetencion(items, ahora):
    validos = items con Test-BackupName y no INVALIDO reciente, orden desc
    diarios  = primera copia de cada uno de los 7 dias mas recientes
    resto    = validos - diarios
    semanales= primera copia de cada una de las 4 semanas ISO mas recientes de resto
    resto    = resto - semanales
    mensuales= primera copia de cada uno de los 12 meses mas recientes de resto
    conservar = diarios ∪ semanales ∪ mensuales
    borrar    = validos - conservar
    si borrar == validos: conservar el mas reciente

// ---------- Restore (RF-7, 8) ----------
funcion restore(dir, confirmar):
    si lock vigente: abortar
    crear lock
    verificar SHA-256 y 7z t ; si falla: abortar sin tocar la base
    si hay tablas con datos:
        si no confirmar: abortar pidiendo -Confirm
        backup("pre-restore") ; si falla: abortar
    docker compose stop api web          // db sigue arriba
    7z x con OPS_BACKUP_PASSWORD -> db.sql
    docker compose exec -T -e MYSQL_PWD db mysql -u root < db.sql
    docker compose up -d --no-build
    si health != UP en 5 min: alertar ; salir 1
    login de smoke ; registrar en logs/ops.log
    borrar lock ; salir 0

// ---------- Monitoreo (RF-10..16) ----------
funcion healthCheck(ahora):
    codigo, cuerpo = docker compose exec -T api \
        wget -qO- http://localhost:8080/actuator/health
    estadoHealth = ConvertFrom-Health(codigo, cuerpo)
    libre, total = disco del host (volúmenes y backups)
    discoOk = Test-DiskSpace(libre, total, 15)
    contenedores = docker compose ps --format json   // db, api, web
    todoOk = estadoHealth=="UP" y discoOk y db/api/web running+healthy
    estado = leer ops/estado-salud.json (si corrupto: inicial)
    decision = Get-NextAlertState(estado, todoOk, ahora)
    segun decision.accion:
        "alertar"  -> mail(asunto S1, componentes y ultimo error)
        "reenviar" -> mail recordatorio
        "recuperar"-> mail de recuperacion
        "ninguna"  -> nada
    guardar decision.nuevoEstado de forma atomica
    si Test-SummaryDue(ahora, horaResumen, yaEnviado):
        mail resumen (Test-BackupFresh, disco, 5xx del log, cola por SQL)
    si el mail falla: logs/ops.log y seguir (no bloquear)

// ---------- Update y rollback (RF-17..22) ----------
funcion update(destino, responsable):
    actual = APP_VERSION desplegada (compose config)
    cmp = Compare-AppVersion(actual, destino)
    si cmp == 0: informar "ya esta en esa version" ; salir 0
    si cmp > 0: abortar "downgrade no soportado; usar restore"
    si faltan imagenes vollmed/api:destino o vollmed/web:destino: abortar
    si no hay etiqueta anterior valida: abortar
    backup("pre-update") ; si falla: abortar
    APP_VERSION=destino docker compose up -d --no-build
    esperar health UP hasta 5 min
    si no llega:
        APP_VERSION=anterior docker compose up -d --no-build
        si tampoco llega: registrar, alertar, derivar a restore ; salir 1
    smoke: health + login + GET /consultas
    si smoke falla: rollback como arriba
    registrar en registro-versiones.md (actual, destino, resultado, hora, responsable)
    actualizar ops/estado-deploy.json

// ---------- Logs (RF-23..26) ----------
funcion rotarLogs(ahora):
    para servicio en api, db, redis, web:
        si ya existe logs/servicios/AAAA-MM-DD-$servicio.log.gz: saltar
        docker compose logs --no-color --since 24h $servicio | gzip > archivo
    plan = Get-RotationPlan(archivos, ahora, 10MB, 90 dias)
    borrar plan.borrar ; nunca el archivo de hoy
```

## 4. Cómo se percibe (equivalente a «interfaz»)

- **Recepción**: no ve pantallas nuevas. Si algo falla, llama al proveedor y, si
  se le indica, reinicia el servidor o la app. No ejecuta scripts.
- **Proveedor**: recibe correos de alerta/recuperación/resumen, ejecuta
  `ops\*.ps1` en PowerShell, ve códigos de salida (`0` éxito, `1` fallo),
  `logs/ops.log` y `docker compose ps`.
- **Administrador**: consulta `docs/operacion/sla.md` y el calendario.
- **Auditoría**: `docs/operacion/registro-versiones.md`, `incidentes/` y las evidencias.

## 5. Decisiones técnicas justificadas

| # | Decisión | Alternativa descartada y porqué | RF |
|---|---|---|---|
| 1 | Lógica pura en `.psm1` y tests con `node --test` que invocan PowerShell | Pester: módulo externo y versión variable; reescribir en Node: exige Node en el servidor y rompe RNF-7 | RNF-9, 12 |
| 2 | Backup local en claro con ACL restringida; USB cifrado con 7-Zip (excepción en RNF-6) | Cifrar también el local: obliga a descifrar en cada restore y no aporta si el disco está bajo custodia | 3, 7 · RNF-6 |
| 3 | `mysqldump --single-transaction` con `MYSQL_PWD` desde el contenedor `db` | Copiar el volumen en caliente: inconsistente; pasar la clave por línea de comandos: visible en el proceso | 1, 2, 26 |
| 4 | Retención por cubos disjuntos sobre nombres de carpeta, en local y USB | Borrar por “más viejo que N días”: no garantiza 7/4/12; dejar el USB sin política: crece sin límite | 5, 25 |
| 5 | `APP_VERSION` en compose + imágenes precargadas + `up -d --no-build` | `latest` mutable o build en el servidor: sin código fuente ni toolchain allí | 17-19 |
| 6 | Estado de alertas en JSON con escritura atómica | Variables en memoria: cada ejecución es un proceso nuevo | 11-13 |
| 7 | Lock por archivo con vencimiento de 2 h | Mutex de Windows: difícil de inspeccionar y limpiar | 9 |
| 8 | SMTP propio de operación (`operacion.json` + `OPS_SMTP_PASSWORD`) | Reutilizar el SMTP de la app: el perfil Docker no lo configura (`app.email.enabled=false`) | 11-16 |
| 9 | Health consultado con `docker compose exec api`, sin publicar el puerto | Publicar `api` en el host: rompe el aislamiento de 004; proxy en Nginx: expone `/actuator` | 10 |
| 10 | Rotación: archivo diario a host + `logging` acotado en compose | Solo `max-size`: no permite retención de 90 días | 23, 24 |
| 11 | Tests de lógica en el job `desktop` (ubuntu con `pwsh`) | Job nuevo: más tiempo de CI sin beneficio | RNF-12 |
| 12 | Instalación de tareas con `schtasks /Create /F` | Documentar clics manuales: no reproducible | 1, 10, 14, 23 |

## 6. Estrategia de tests con `node --test`

`ops/tests/harness.mjs` ejecuta `pwsh -NoProfile -File ops/tests/eval.ps1`
(con fallback a `powershell` en Windows), le pasa `{modulo, funcion, args}` por
JSON y devuelve JSON. Cada suite usa fechas fijas (p. ej. `2026-12-09T20:00:00`).

| Suite | Casos | RF |
|---|---|---|
| `backup-logic.test.js` | stamp con hora fija y sufijo por duplicado; nombres inválidos; retención con 30 backups → 7/4/12 exactos; semanas ISO en el borde de año; duplicados del mismo día; nunca borra el último válido; >12 meses se borra | 1, 2, 5, 25 |
| `health-logic.test.js` | disco 15 % exacto / 14,99 % / total 0 / libre negativo; health `200`/`503`/cuerpo raro/timeout (UNKNOWN = fallo); alerta al 3.er ciclo, silencio en el 4.º, reenvío a las 6 h, recuperación y reset; resumen antes/después y ya enviado; backup de 23 h vs 25 h | 10-14 |
| `logs-logic.test.js` | 11 MB → rotar; 9 MB → no; 90 días exactos vs 91; el archivo de hoy nunca se borra; no re-comprime dos veces el mismo día | 23, 24 |
| `version-logic.test.js` | `0.9.0 < 0.10.0`; iguales → no-op; formato inválido → error; rollback sin anterior → aborta; `v0.4.0` normalizado | 17-19 |
| `common.test.js` | lock vigente vs vencido (2 h); JSON de estado corrupto → estado inicial; escritura atómica | 9, 11 |

Lo que **no** cubre `node --test` (Docker, USB, SMTP, tareas) se valida en la VM
del proveedor y queda en `evidencias/` (RNF-11). Comando:

```
cd ops && node --test tests/
```

## 7. Orden de trabajo

1. **T0** — cierre de hallazgos QA (spec, plan y tasks coherentes).
2. `docs/operacion/` completa (27-31).
3. `ops/lib/*.psm1` + `ops/tests/` en verde.
4. `ops/operacion.example.json`, `ops/README.md`, `.gitignore`, `common.psm1`.
5. `backup.ps1` + `restore.ps1` y evidencia en VM (1-9).
6. `health-check.ps1` + `install-tasks.ps1` y evidencia de alertas (10-16).
7. `APP_VERSION` en compose + `update.ps1` y prueba de rollback (17-22).
8. `log-rotate.ps1` + `logging` en compose (23-26).
9. CI con `node --test ops/tests`, revisión final, `MEMORY.md` (RNF-12).

## 8. Riesgos y bloqueos

- **Rollback con migraciones**: si la versión nueva aplicó una migración
  destructiva, volver a la anterior puede fallar; RF-19 deriva a restore (RTO 4 h).
- **Etiqueta mutable**: el update compara etiquetas, no digests; se documenta
  como limitación (caso límite de la spec).
- **PowerShell 5.1 vs 7**: los módulos se escriben compatibles con 5.1; los
  tests corren con `pwsh` 7 en CI.
- **La VM de validación no está disponible en este host** (sin Docker): las
  evidencias 1-26 se producen en la VM del proveedor.
- **Correo definitivo y horario real**: quedan como duda abierta con valores por
  defecto; no bloquean la implementación.
