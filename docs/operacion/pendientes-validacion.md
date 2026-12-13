# Pendientes de validación en servidor

La spec 005 dejó implementados los scripts y la documentación de mantenimiento
(T0–T33), pero **la validación real no se puede hacer en el host de desarrollo**:
RNF-11 exige ejecutarla en el servidor de la clínica o en una VM Windows del
proveedor, con Docker, 7-Zip, USB y SMTP reales.

Este documento lista lo que queda **manual** (T34–T39) y cómo cerrarlo. Hasta
que cada evidencia esté completa, la spec figura como *implementada pero no
validada*.

## Requisitos del entorno

- Docker Engine o Docker Desktop con el compose levantado (`api`, `db`, `redis`,
  `web`).
- 7-Zip en `C:\Program Files\7-Zip\7z.exe`.
- USB montado y `paths.usbBackupDir` de `ops/operacion.json` apuntando a su letra.
- Servidor SMTP configurado en `operacion.json` y `OPS_SMTP_PASSWORD` en la sesión.
- `OPS_BACKUP_PASSWORD` y credenciales de smoke (`OPS_SMOKE_USER`,
  `OPS_SMOKE_PASSWORD`) definidas.
- Tareas programadas instaladas con `ops/install-tasks.ps1` (T26).

## Qué falta y cómo se cierra

| Tarea | Evidencia | Documento | Criterio de cierre |
|---|---|---|---|
| T34 | Backup real, hash, USB, USB desconectado y corte de copia | `api/specs/005-mantenimiento/evidencias/backup.md` | Cada escenario con salida y fecha |
| T35 | Restore con login y consultas, `-Confirm`, clave incorrecta y hash distinto | `evidencias/restore.md` | Cuatro escenarios reproducidos |
| T36 | Alerta, no repetición, reenvío, recuperación, resumen y SMTP caído | `evidencias/monitor.md` | Cada caso con correo o log |
| T37 | Update feliz, no-op, rollback forzado, rollback fallido y registro | `evidencias/update.md` | Cinco escenarios con salida |
| T38 | Rotación, compresión única y purga a 90 días | `evidencias/logs.md` | Archivo de 91 días borrado y el del día intacto |
| T39 | Revisión documental y cierre | `evidencias/docs.md` | Toda la spec con evidencia y MEMORY actualizado |

## Procedimiento

1. Copiar el repo actualizado al servidor o VM.
2. Completar `ops/operacion.json` (rutas, SMTP, smoke) y cargar los secretos en
   la sesión. No versionar `.env`, `operacion.json` ni artifacts.
3. Ejecutar los escenarios de cada tarea en orden T34 → T39. Después de cada
   una, pegar la salida real (sin claves ni tokens) en el documento de evidencia
   y anotar fecha y responsable.
4. Marcar la tarea en `api/specs/005-mantenimiento/tasks.md` solo cuando la
   evidencia esté completa.
5. Al cerrar T39, actualizar `api/MEMORY.md` y confirmar que
   `node --test "tests/**/*.test.mjs" "tests/**/*.test.js"` sigue en verde en
   `ops/`.

## Reglas

- No se inventan salidas, fechas, hashes ni correos: si un escenario no se pudo
  reproducir, queda anotado como tal y la tarea sigue abierta.
- No se validan backups, restores ni updates sobre datos de producción sin una
  ventana acordada y backup previo.
- Las claves solo viajan por variables de entorno; nunca se escriben en la
  evidencia ni en `logs/ops.log`.
