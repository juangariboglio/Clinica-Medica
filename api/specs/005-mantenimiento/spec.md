# Spec 005 — Mantenimiento operativo

## Contexto y objetivo
La aplicación se entrega a una clínica real en Docker Compose sobre un servidor de la clínica, pero hoy no existe mantenimiento operativo: no hay backups, rotación de logs, monitoreo, runbooks ni proceso de actualización. Esta spec define cómo se opera el sistema en producción y entrega la documentación y los scripts mínimos para que el proveedor pueda respaldar, vigilar, actualizar y restaurar la aplicación sin improvisar.

## Usuarios / actores
- **Recepción (L1)**: reporta fallos y reinicia la aplicación si se le indica.
- **Proveedor / soporte (L2)**: ejecuta backups, monitoreo, actualizaciones, restauración y diagnóstico remoto.
- **Desarrollo (L3)**: corrige código y publica releases.
- **Administrador de la clínica**: aprueba ventanas de mantenimiento y accesos.
- **Responsable de datos/seguridad**: define retención y controla accesos.

Horario de soporte por defecto: lunes a viernes de 08:00 a 18:00 (hora local). S1 tiene guardia dentro de ese horario.

## Historias de usuario
- H1: Como proveedor quiero backups automáticos y verificables para recuperar el sistema ante pérdida de datos.
- H2: Como proveedor quiero detectar caídas sin que la clínica llame para reaccionar dentro del SLA.
- H3: Como proveedor quiero actualizar la versión con rollback automático para no dejar la clínica sin servicio si algo falla.
- H4: Como recepción quiero saber a quién reportar y qué hacer primero para no perder tiempo en un incidente.
- H5: Como responsable de datos quiero retención y cifrado definidos para cumplir con protección de datos de pacientes.
- H6: Como administrador quiero ventanas de mantenimiento acordadas para no interrumpir la atención.

## Requisitos funcionales (criterios de aceptación en EARS)

### Backups y restauración
- RF-1: CUANDO la Tarea programada dispara el backup diario en el horario configurado (por defecto 20:00), EL SISTEMA DEBE generar un dump consistente de `MYSQL_DATABASE` con `mysqldump --single-transaction` desde el contenedor `db`, junto con el `docker-compose.yml`, el `.env` y los logs de `api`, `db` y `web` de las últimas 24 h, en `backups/AAAA-MM-DD_HHmm/` (hora local).
- RF-2: CUANDO termina el dump local, EL SISTEMA DEBE verificarlo por código de salida, archivo no vacío y presencia de la cabecera `-- MySQL dump`; SI falla, ENTONCES DEBE marcarlo `INVALIDO`, enviar alerta por el canal de RF-11 y salir con código 1 sin borrar backups previos.
- RF-3: CUANDO el backup local es válido, EL SISTEMA DEBE cifrarlo con 7-Zip en AES-256 con cabeceras cifradas (`-mhe=on`), copiarlo al disco USB externo, recalcular su SHA-256 y verificarlo con `7z t` en destino; DEBE registrar ruta, tamaño, fecha y resultado en `logs/ops.log`.
- RF-4: SI el disco USB no está disponible, se llena o falla durante la copia, ENTONCES EL SISTEMA DEBE conservar el backup local, borrar el archivo parcial del USB, enviar alerta y no borrar copias anteriores.
- RF-5: CUANDO se ejecuta la retención, EL SISTEMA DEBE conservar 7 backups diarios, 4 semanales y 12 mensuales como una unión de cubos disjuntos (un backup conservado por día, semana ISO y mes), aplicar la misma política en `backups/` y en el USB, y borrar el resto; los backups marcados `INVALIDO` se borran solo después de 24 h.
- RF-6: CUANDO se inicia una actualización, EL SISTEMA DEBE crear un backup completo antes de tocar contenedores y abortar si el backup falla.
- RF-7: CUANDO el proveedor ejecuta `ops/restore.ps1` con un backup válido, EL SISTEMA DEBE detener `api` y `web` dejando `db` en ejecución, verificar el hash y `7z t`, importar solo la base de datos (sin sobrescribir `.env` ni `docker-compose.yml`), arrancar los servicios, esperar `health` en `UP` y verificar login antes de declarar éxito.
- RF-8: SI la base tiene tablas con datos, ENTONCES EL SISTEMA DEBE exigir `-Confirm`, crear un backup de seguridad previo y abortar si ese backup falla.
- RF-9: MIENTRAS hay un backup, restore o update en curso, EL SISTEMA DEBE impedir una segunda ejecución de esas operaciones mediante un archivo de bloqueo; un lock con más de 2 h se considera abandonado. `health-check` y `log-rotate` son de solo lectura y no toman lock.

### Monitoreo y alertas
- RF-10: CUANDO la verificación programada se ejecuta cada 5 minutos, EL SISTEMA DEBE comprobar que `/actuator/health` responde `200` con `{"status":"UP"}` (consultado dentro de la red de Compose, sin publicar el puerto), que el disco del host donde viven los volúmenes y los backups tiene al menos 15 % libre y que `db`, `api` y `web` están en ejecución y saludables. Redis queda excluido porque la aplicación degrada sin él (spec 004).
- RF-11: SI tres comprobaciones consecutivas tienen al menos un componente en fallo, ENTONCES EL SISTEMA DEBE enviar un único correo de alerta por ciclo con la hora, los componentes afectados y el último error de cada uno.
- RF-12: MIENTRAS una alerta siga activa, EL SISTEMA NO DEBE repetir el correo en cada ciclo, pero DEBE reenviarlo cada 6 h contadas desde el último correo de alerta.
- RF-13: CUANDO una comprobación vuelve a estar OK después de una alerta, EL SISTEMA DEBE enviar un correo de recuperación y reiniciar el contador.
- RF-14: CUANDO llega la hora del resumen diario (por defecto 08:00), EL SISTEMA DEBE enviar un correo con estado de salud, fecha y resultado del último backup, espacio libre, cantidad de respuestas 5xx del día extraídas del log de `api` y correos pendientes consultados a la base. Si la base no responde, DEBE informarlo como “no disponible” y enviar igual el resto.
- RF-15: SI el envío de correo falla, ENTONCES EL SISTEMA DEBE registrarlo en `logs/ops.log` y reintentar en la siguiente ejecución sin bloquear el chequeo.
- RF-16: EL SISTEMA DEBE tomar de `ops/operacion.json` (versionado como `ops/operacion.example.json`) destinatarios, remitente, servidor SMTP, horarios, rutas y destinatario de alertas; la contraseña SMTP DEBE venir de `OPS_SMTP_PASSWORD`. Los umbrales (15 %, 5 min, 3 fallos, 6 h) son fijos según esta spec y no se configuran.

### Actualizaciones y rollback
- RF-17: CUANDO el proveedor ejecuta `ops/update.ps1 -Version <x.y.z> -Responsable <nombre>`, EL SISTEMA DEBE validar el formato semántico, comprobar que existen localmente las imágenes `vollmed/api:<v>` y `vollmed/web:<v>` (cargadas antes por el proveedor), conservar la etiqueta desplegada como anterior y crear el backup previo de RF-6.
- RF-18: CUANDO el backup previo es válido, EL SISTEMA DEBE levantar la nueva versión con `APP_VERSION=<v> docker compose up -d --no-build` y esperar `health` en `UP` con un máximo de 5 minutos.
- RF-19: SI la nueva versión no alcanza `health` en `UP`, ENTONCES EL SISTEMA DEBE volver a la etiqueta anterior con el mismo procedimiento; SI tampoco alcanza `health`, DEBE dejar constancia, alertar y derivar al restore del runbook.
- RF-20: CUANDO la nueva versión está saludable, EL SISTEMA DEBE ejecutar un smoke test (health, login y listado de consultas) y registrar la evidencia en `api/specs/005-mantenimiento/evidencias/update.md`.
- RF-21: EL SISTEMA NO DEBE actualizarse por sí solo: toda actualización la inicia el proveedor dentro de la ventana mensual; como excepción, un parche crítico de seguridad puede aplicarse fuera de ventana con aprobación del administrador.
- RF-22: CUANDO termina un update, EL SISTEMA DEBE agregar una fila a `docs/operacion/registro-versiones.md` con versión anterior, versión nueva, resultado, hora y responsable.

### Logs y retención
- RF-23: EL SISTEMA DEBE limitar el log vivo de cada servicio con el driver `json-file` (`max-size: 10m`, `max-file: 3`) y archivar diariamente cada servicio en `logs/servicios/AAAA-MM-DD-<servicio>.log.gz` mediante `ops/log-rotate.ps1`, sin perder líneas y sin comprimir dos veces el mismo día.
- RF-24: CUANDO se ejecuta la limpieza de logs, EL SISTEMA DEBE borrar los archivados con más de 90 días (hora local) y nunca los del día en curso.
- RF-25: EL SISTEMA DEBE conservar los backups durante 12 meses como máximo, según la política de RF-5.
- RF-26: EL SISTEMA NO DEBE escribir en logs credenciales, tokens ni datos personales de pacientes; los scripts no imprimen secretos ni el contenido del `.env`.

### Operación, incidentes y SLA
- RF-27: EL REPOSITORIO DEBE incluir `docs/operacion/plan-mantenimiento.md` con el calendario diario, semanal, mensual, trimestral y anual.
- RF-28: EL REPOSITORIO DEBE incluir `docs/operacion/sla.md` con severidades, tiempos de respuesta y solución, horario de soporte y canal de contacto.
- RF-29: EL REPOSITORIO DEBE incluir `docs/operacion/runbook.md` con los procedimientos de caída, disco lleno, base corrupta, correo caído, restauración, actualización fallida, ransomware y rotación de secretos.
- RF-30: EL REPOSITORIO DEBE incluir `docs/operacion/backup-restore.md` y `docs/operacion/checklist-release.md` con pasos verificables y rollback.
- RF-31: CUANDO se cierra un incidente S1 o S2, EL SISTEMA DEBE dejar un postmortem en `docs/operacion/incidentes/AAAA-MM-DD-<slug>.md` con causa, impacto, acciones y fecha.

## Requisitos no funcionales
- **RNF-1 (recuperación)**: RPO 24 h y RTO 4 h.
- **RNF-2 (disponibilidad)**: 99 % en horario de clínica (lunes a viernes de 08:00 a 18:00), medido por mes y excluyendo la ventana de mantenimiento.
- **RNF-3 (SLA)**: S1 respuesta 1 h / solución 4 h; S2 4 h / 1 día hábil; S3 1 día hábil / próximo release; S4 5 días / próximo release. Fuera del horario de soporte, atención de mejor esfuerzo.
- **RNF-4 (parches)**: crítico 7 días, alto 30 días, medio 90 días, bajo en el próximo release. Un crítico puede aplicarse fuera de la ventana con aprobación (RF-21).
- **RNF-5 (ventana)**: una ventana mensual fija fuera de horario, de 2 h.
- **RNF-6 (seguridad)**: la copia del USB se cifra en AES-256 y la contraseña vive en `OPS_BACKUP_PASSWORD`, nunca en el repositorio ni en el USB. **Excepción registrada**: el backup local no se cifra en reposo; se protege con ACL restringida al proveedor.
- **RNF-7 (plataforma)**: scripts en PowerShell 5.1 para Windows Server y Windows 10/11; el único requisito externo del servidor es 7-Zip instalado y documentado en el runbook. Node y `pwsh` 7 son herramientas de desarrollo y CI, no del servidor.
- **RNF-8 (idioma)**: documentación y mensajes en español; nombres de scripts e infraestructura en inglés.
- **RNF-9 (idempotencia)**: backup, restore, update y health-check deben poder reintentarse sin duplicar datos ni corromper el estado.
- **RNF-10 (evidencia)**: cada ejecución relevante deja log en `logs/ops.log` y es demostrable en `api/specs/005-mantenimiento/evidencias/`.
- **RNF-11 (validación)**: los scripts se validan en el servidor de la clínica o en una VM Windows del proveedor con Docker, nunca en el host de desarrollo (sin Docker); la evidencia se guarda en `evidencias/`.
- **RNF-12 (CI)**: los tests de lógica pura de `ops/tests/` se ejecutan con `node --test` en el job `desktop` del CI.

## Casos límite
- Disco lleno durante el dump: backup `INVALIDO`, alerta y copias previas intactas.
- Backup cifrado ilegible, hash distinto o contraseña incorrecta: restore aborta sin tocar la base actual.
- USB desconectado, lleno o retirado a mitad de copia: se elimina el archivo parcial del USB y se conserva el local.
- Restore sobre una versión distinta de la que generó el backup: se avisa y se exige `-Confirm`; las migraciones Flyway mandan.
- Update con la misma versión ya desplegada: no hace nada y lo informa.
- Update sin etiqueta anterior o sin imagen local de destino: aborta antes de tocar contenedores.
- Rollback que tampoco alcanza `health`: se deja constancia, se alerta y se deriva a restore.
- Dos ejecuciones simultáneas de backup, restore o update: la segunda falla por bloqueo.
- Lock abandonado por caída del proceso: se libera a las 2 h.
- Cambio de hora o DST: los nombres usan hora local y un duplicado del mismo minuto agrega sufijo `-2`.
- SMTP caído durante una alerta: se registra y se reintenta; el chequeo sigue.
- Health con timeout o cuerpo distinto: cuenta como fallo del componente.
- Varios componentes caídos a la vez: un solo correo por ciclo que los enumera.
- Parpadeo de salud: no se repite alerta/recuperación dentro de un mismo ciclo; rige RF-12.
- Base caída al generar el resumen: se informa “no disponible” y se envía el resto.
- Retención con backups inválidos: solo se borran tras 24 h y nunca se borra el último backup válido.
- Reinicio del servidor en medio de un backup: el archivo queda incompleto y la siguiente ejecución lo marca inválido.
- Reinicio en medio de un update o restore: el lock vence a las 2 h y el runbook indica restaurar.
- Etiqueta mutable (misma versión, imagen distinta): se compara la etiqueta, no el digest; se documenta como limitación.
- Antivirus o sincronización bloqueando archivos: el backup falla con mensaje claro y alerta.
- 7-Zip no instalado: el backup local se completa, la copia externa falla con mensaje claro y alerta.
- Contraseña de MySQL con caracteres especiales: los scripts no deben romperse.

## Fuera de alcance
- Versión portable de escritorio (ZIP): no se le agregan backups ni monitoreo.
- Ambiente de staging con datos anonimizados.
- Auto-update desde el cliente o desde el servidor.
- Monitoreo externo en la nube, APM o dashboard gráfico.
- Alta disponibilidad, clúster o réplica de MySQL.
- Firma de código, instalador MSI o distribución por registro.
- Cumplimiento legal específico más allá de la política de retención documentada.

## Criterios de finalización
- Todos los RF verificados con evidencia en `evidencias/`.
- Backup diario, cifrado con 7-Zip y retención probados en una VM Windows del proveedor con Docker.
- Un restore drill completo ejecutado una vez, con login y consultas verificadas.
- Alerta disparada apagando `api` a propósito y correo de recuperación recibido.
- Un update con rollback forzado probado con dos etiquetas distintas.
- Documentación de `docs/operacion/` revisada y aprobada.
- `node --test ops/tests` en verde en CI.
- `api/MEMORY.md` actualizado con la decisión y el estado.

## Dudas abiertas
- [NECESITA ACLARACIÓN] Horario real de atención de la clínica y correo/remitente definitivos; los valores por defecto (08:00-18:00, backup 20:00, resumen 08:00) están en `ops/operacion.example.json` y se confirman en la puesta en marcha.
