# Operación y mantenimiento

Scripts y configuración para operar la aplicación en la clínica (spec 005). La
documentación de procedimientos está en [`docs/operacion/`](../docs/operacion/).

## Requisitos del servidor

- **Docker** con Docker Compose v2 en ejecución.
- **PowerShell 5.1** (Windows Server 2016+ o Windows 10/11).
- **7-Zip** instalado y en el `PATH` (`7z`). Se usa para cifrar los backups con
  AES-256. Se documenta su instalación en `docs/operacion/runbook.md`.
- Node.js y PowerShell 7 **no** son necesarios en el servidor: se usan solo en
  desarrollo y CI para ejecutar los tests de `ops/tests/`.

## Configuración

1. Copiar `ops/operacion.example.json` a `ops/operacion.json` (ignorado por Git).
2. Ajustar rutas, horarios de backup/resumen, SMTP y destinatarios.
3. Definir las variables de entorno del servidor (nunca en el repositorio):
   - `OPS_BACKUP_PASSWORD`: contraseña de cifrado 7-Zip de los backups.
   - `OPS_SMTP_PASSWORD`: contraseña de la cuenta SMTP de operación.
   - `OPS_SMOKE_USER` y `OPS_SMOKE_PASSWORD`: credenciales del smoke test de
     actualización (no se usan para enviar correo).
4. Completar `.env` con las credenciales de la aplicación.

Los umbrales (15 % de disco, 5 minutos, 3 fallos, 6 horas, retención 7/4/12 y 90
días de logs) son fijos según la spec 005 y no se configuran en `operacion.json`.

## Scripts

| Script | Función |
|---|---|
| `backup.ps1` | Dump validado, cifrado 7-Zip, copia al USB, hash, retención y log. |
| `restore.ps1` | Verifica, importa solo la base, arranca y comprueba login. |
| `health-check.ps1` | Salud, disco y contenedores; alertas, reenvío y resumen diario. |
| `update.ps1` | Backup previo, despliegue con `APP_VERSION`, smoke y rollback. |
| `log-rotate.ps1` | Archiva logs por servicio y día y purga a 90 días. |
| `install-tasks.ps1` | Registra las tareas programadas de forma idempotente. |

Los módulos de lógica pura están en `ops/lib/` y sus pruebas en `ops/tests/`.

## Instalación de tareas

```powershell
cd ops
.\install-tasks.ps1
schtasks /Query /TN "ClinicaMedica\Backup" /V /FO LIST
```

Registra el backup diario, el health-check cada 5 minutos, la rotación de logs y
el resumen diario. Ejecutarlo dos veces no duplica tareas.

| Tarea | Horario | Script |
|---|---|---|
| `ClinicaMedica\Backup` | diaria, `schedule.backupTime` (20:00) | `backup.ps1` |
| `ClinicaMedica\Health` | cada 5 min desde las 00:02 | `health-check.ps1` |
| `ClinicaMedica\LogRotation` | diaria a las 00:15 | `log-rotate.ps1` |
| `ClinicaMedica\Summary` | diaria, `schedule.summaryTime` (08:00) | `health-check.ps1` |

Las tareas se registran como `SYSTEM` con privilegios altos y se recrean con
`/Create /F`, por lo que el instalador es idempotente.

## Ejecución manual

```powershell
cd ops
.\backup.ps1
.\health-check.ps1
.\log-rotate.ps1
.\restore.ps1 -Backup ..\backups\AAAA-MM-DD_HHmm -Confirm
.\update.ps1 -Version 0.4.0 -Responsable "proveedor"
```

Códigos de salida: `0` éxito, `1` fallo. El detalle queda en `logs/ops.log`.

## Tests de la lógica pura

En desarrollo o CI (no en el servidor):

```powershell
cd ops
node --test tests/
```

El puente `tests/harness.mjs` invoca PowerShell; usa `pwsh` si está disponible y
si no `powershell`.
