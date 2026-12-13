# Backup y restauración

Procedimiento y política de respaldo de la aplicación (spec 005). El backup lo
ejecuta `ops\backup.ps1` desde la Tarea programada y la restauración
`ops\restore.ps1` bajo supervisión del proveedor (L2).

## Objetivos

- **RPO 24 h**: como máximo se pierde el día en curso desde el último backup.
- **RTO 4 h**: el servicio debe volver a operar dentro de 4 h desde que se
  confirma la pérdida de datos.

## Qué se respalda

- Dump completo de `MYSQL_DATABASE` (`mysqldump --single-transaction`).
- `docker-compose.yml` y `.env` para poder reconstruir el entorno.
- Logs de `api`, `db` y `web` de las últimas 24 h.
- Verificación, hash y metadatos en `logs/ops.log`.

## Dónde se guarda

| Ubicación | Contenido | Protección |
|---|---|---|
| `backups/AAAA-MM-DD_HHmm/` (local) | Directorio con `db.sql`, `docker-compose.yml`, `.env`, logs y `db.sql.sha256` | ACL restringida al usuario del proveedor. **Excepción registrada**: no se cifra en reposo (RNF-6). |
| `<USB>/backups/` (externo) | Archivo `.7z` cifrado y su hash | Cifrado AES-256 con 7-Zip (`-mhe=on`). |

La contraseña del backup viene de `OPS_BACKUP_PASSWORD` en el servidor y no se
guarda en el repositorio ni en el USB.

## Frecuencia y retención

- Backup automático diario a las 20:00 (configurable en `ops/operacion.json`).
- Backup adicional antes de cada restore y de cada update.
- Retención: **7 diarios, 4 semanales y 12 mensuales** (cubos disjuntos).
- Máximo: **12 meses** de antigüedad; lo anterior se borra.
- La misma política se aplica en local y en el USB. Los backups inválidos se
  borran recién a las 24 h y nunca se borra el último backup válido.

## Verificación del backup

1. El dump debe salir con código 0, no estar vacío y empezar con la cabecera
   `-- MySQL dump`.
2. Se calcula el **SHA-256** del dump y del archivo cifrado.
3. El `.7z` se prueba en destino con `7z t`.
4. Si algo falla, se marca `INVALIDO`, se alerta y no se borran copias previas.
5. El USB ausente o lleno no invalida el backup local: se alerta y se conserva.

## Restauración

1. Elegir el backup válido más reciente y confirmar su hash.
2. `docker compose stop api web` (dejar `db` en ejecución).
3. Ejecutar `ops\restore.ps1 -Backup <ruta> -Confirm`.
4. El script descifra con `OPS_BACKUP_PASSWORD`, verifica `7z t`, importa **solo
   la base**, arranca los servicios y espera `health` en `UP`.
5. Verificar login y listado de consultas.
6. Anotar el incidente y la fecha en `logs/ops.log`.

El restore no sobrescribe `.env` ni `docker-compose.yml`. Si el backup proviene
de otra versión de la aplicación, se exige `-Confirm` y Flyway aplica las
migraciones al arrancar.

## Drill trimestral

Cada trimestre, en una máquina limpia:

1. Instalar Docker y 7-Zip, y copiar el proyecto.
2. Restaurar el backup más reciente con `ops\restore.ps1`.
3. Verificar login, consultas y `health` en `UP`.
4. Medir el tiempo total y compararlo con el RTO de 4 h.
5. Registrar el resultado en `api/specs/005-mantenimiento/evidencias/restore.md`.

Si el drill falla, se abre un incidente y se corrige antes del siguiente
trimestre.
