# Runbook de incidentes

Procedimientos operativos para el proveedor (L2). Cada uno parte de un síntoma,
indica los pasos y termina con un criterio de éxito verificable. Todos los
comandos se ejecutan desde la carpeta del proyecto (`docker-compose.yml`).

## Requisitos previos

- Docker en ejecución y PowerShell 5.1.
- **7-Zip** instalado en el servidor. Si falta, instalar con
  `winget install --id 7zip.7zip -e` o desde 7-zip.org, y verificar con
  `7z | Select-String "7-Zip"`.
- Variables de entorno del servidor: `OPS_BACKUP_PASSWORD`, `OPS_SMTP_PASSWORD`.
- Credenciales de aplicación en `.env`; nunca se imprimen en consola.

## 1. La aplicación no arranca o está caída

**Síntoma:** la web no responde, `docker compose ps` muestra `api` o `web` detenidos o reiniciándose.

**Pasos:**
1. `docker compose ps` y `docker compose logs --tail 100 api web`.
2. `ops\health-check.ps1` para confirmar el componente caído.
3. Si el fallo es por credenciales o variables, revisar `.env` sin mostrarlo.
4. `docker compose up -d` para reintentar; observar 4 arranques como máximo.
5. Si persiste, seguir al procedimiento 3 (base) o 7 (restauración).

**Criterio de éxito:** `/actuator/health` responde `{"status":"UP"}` y la web abre el login.

## 2. Puerto ocupado

**Síntoma:** `docker compose up` falla con `bind: address already in use` en `WEB_PORT` (8080 por defecto).

**Pasos:**
1. `Get-NetTCPConnection -LocalPort 8080 -State Listen | Select-Object OwningProcess`.
2. Identificar el proceso con `Get-Process -Id <pid>` y detenerlo solo si no es del sistema.
3. Alternativa no destructiva: cambiar `WEB_PORT` en `.env` y `docker compose up -d`.
4. Verificar que solo `web` publica puertos.

**Criterio de éxito:** `docker compose ps` muestra `web` arriba y `http://127.0.0.1:<puerto>` responde.

## 3. Base de datos corrupta o no arranca

**Síntoma:** `db` en `unhealthy`, la API falla con error de conexión o Flyway se detiene.

**Pasos:**
1. `docker compose logs --tail 200 db` y `docker compose ps db`.
2. `docker compose exec -T -e MYSQL_PWD=$env:MYSQL_ROOT_PASSWORD db mysqladmin ping`.
3. Si el volumen está dañado, **no** ejecutar `down -v`.
4. Restaurar el último backup válido con el procedimiento 7.
5. Si no hay backup, abrir incidente S1 y documentar en `docs/operacion/incidentes/`.

**Criterio de éxito:** `mysqladmin ping` responde `mysqld is alive` y Flyway termina sin error.

## 4. Disco lleno

**Síntoma:** alerta de disco de `ops\health-check.ps1`, fallos de escritura o backups incompletos.

**Pasos:**
1. `Get-PSDrive C | Select-Object Used,Free` (o la unidad de Docker).
2. Revisar tamaño: `Get-ChildItem backups,logs -Recurse | Measure-Object Length -Sum`.
3. Borrar logs archivados de más de 90 días con `ops\log-rotate.ps1`.
4. Mover o purgar backups antiguos según retención 7/4/12.
5. Revisar imágenes huérfanas: `docker image prune -f` (nunca `volume prune`).

**Criterio de éxito:** el disco vuelve a tener al menos 15 % libre y el health-check queda en verde.

## 5. Login bloqueado o usuarios

**Síntoma:** recepción no puede iniciar sesión, la cuenta está bloqueada o devuelve `401/403`.

**Pasos:**
1. Confirmar el mensaje exacto y si afecta a un usuario o a todos.
2. Revisar los intentos fallidos en `docker compose logs --tail 200 api`.
3. Verificar que el usuario exista y esté activo (consulta SQL de solo lectura).
4. Reiniciar `api` si el bloqueo es por límite de intentos por IP.
5. Si es un problema de roles, escalar a L3; no cambiar permisos a ciegas.

**Criterio de éxito:** el usuario afectado inicia sesión y ve el listado de consultas.

## 6. Correos no salen (SMTP)

**Síntoma:** alertas o avisos de consulta no llegan; `logs/ops.log` registra error de envío.

**Pasos:**
1. `Get-Content logs\ops.log -Tail 50` para ver el error SMTP.
2. Verificar host, puerto y remitente en `ops/operacion.json`.
3. Confirmar `OPS_SMTP_PASSWORD` en el servidor (sin imprimirla).
4. Probar conectividad al puerto SMTP con `Test-NetConnection`.
5. El monitoreo sigue funcionando aunque el correo falle; reintenta en el próximo ciclo.

**Criterio de éxito:** llega un correo de prueba y el resumen diario se envía.

## 7. Restauración de datos

**Síntoma:** pérdida de datos, base corrupta o un update que dejó el sistema inutilizable.

**Pasos:**
1. Elegir el backup válido más reciente en `backups/` y verificar su hash.
2. Detener la aplicación: `docker compose stop api web` (dejar `db` arriba).
3. Ejecutar `ops\restore.ps1 -Backup <ruta> -Confirm`.
4. El script verifica `7z t`, importa solo la base, arranca y espera health.
5. Verificar login y consultas; anotar el incidente.

**Criterio de éxito:** login correcto, consultas visibles y `health` en `UP`; `.env` sin cambios.

## 8. Actualización fallida

**Síntoma:** tras `ops\update.ps1`, la nueva versión no alcanza `health` o el smoke test falla.

**Pasos:**
1. `ops\update.ps1 -Version <v> -Responsable <nombre>` hace rollback automático a la etiqueta anterior.
2. Si el rollback alcanza `health`, confirmar login y registrar el incidente.
3. Si el rollback **también** falla, el script alerta y deriva: ejecutar el procedimiento 7 con el backup previo al update.
4. Anotar versión anterior, nueva y resultado en `docs/operacion/registro-versiones.md`.

**Criterio de éxito:** la clínica queda operativa en la versión anterior o, si no, restaurada desde el backup previo.

## 9. Ransomware o malware

**Síntoma:** archivos cifrados o renombrados, procesos desconocidos, backups alterados.

**Pasos:**
1. Aislar el servidor de la red (desconectar cable/Wi-Fi) sin apagarlo.
2. No ejecutar `docker compose down -v` ni borrar archivos.
3. Avisar al administrador y al responsable de datos; abrir incidente S1.
4. Revisar integridad de los backups del USB en un equipo limpio.
5. Reinstalar el servidor desde cero y restaurar el último backup verificado.
6. Rotar todos los secretos (procedimiento 10).

**Criterio de éxito:** sistema reinstalado, restaurado y con secretos nuevos; evidencia del incidente.

## 10. Rotación de secretos

**Síntoma:** cambio de personal, sospecha de filtración o vencimiento anual.

**Pasos:**
1. Generar nuevos valores para `VOLLMED_JWT_SECRET`, `MYSQL_PASSWORD`,
   `REDIS_PASSWORD`, `OPS_BACKUP_PASSWORD` y `OPS_SMTP_PASSWORD`.
2. Actualizar `.env` y las variables de entorno del servidor, sin commitear.
3. `docker compose up -d` para recrear los servicios afectados.
4. Verificar login, health, backup y alertas.
5. Anotar la fecha y el responsable de la rotación.

**Criterio de éxito:** los servicios arrancan con los secretos nuevos y el backup vuelve a cifrarse y copiarse.
