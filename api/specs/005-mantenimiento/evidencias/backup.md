# Evidencia T34 — Backup

**RF cubiertos:** RF-1 a RF-6.
**RNF aplicables:** RNF-10 (evidencia verificable) y RNF-11 (validación en el
servidor/VM de la clínica, no en el host de desarrollo).

> **Estado: PENDIENTE DE EJECUCIÓN.**
> Este documento es la plantilla de la evidencia. T34 no se considera cerrada
> hasta que cada escenario tenga su salida real, la fecha y el responsable.
> No completar a mano: pegar la salida tal cual la devuelve el servidor.

## Entorno requerido

- Servidor de la clínica o VM Windows con Docker y el compose levantado
  (`api`, `db`, `redis`, `web`).
- 7-Zip instalado en `C:\Program Files\7-Zip\7z.exe`.
- USB conectado y montado, con `paths.usbBackupDir` de `ops/operacion.json`
  apuntando a su letra real.
- `OPS_BACKUP_PASSWORD` definida en la sesión (nunca se escribe en este
  documento).

## Paso 0 — Verificación previa

```powershell
Get-Location
Test-Path .\docker-compose.yml
Test-Path .\ops\backup.ps1
docker --version
docker compose ps
Test-Path 'C:\Program Files\7-Zip\7z.exe'
(Get-Content .\ops\operacion.json -Raw | ConvertFrom-Json).paths
Get-PSDrive -PSProvider FileSystem | Select-Object Name, Root, Free
```

- Fecha de ejecución: `PENDIENTE`
- Salida real: `PENDIENTE`

## Escenario 1 — Backup real con USB conectado

```powershell
$env:OPS_BACKUP_PASSWORD = Read-Host "Clave de backup"
.\ops\backup.ps1 -Motivo "evidencia T34"
"exit=$LASTEXITCODE"
```

Criterio de éxito: `exit=0`, backup local creado y `.7z` copiado al USB.

- Fecha: `PENDIENTE`
- Salida real: `PENDIENTE`

## Escenario 2 — Hash y contenido

```powershell
Get-Content .\ops\estado-backup.json -Raw
Get-ChildItem .\backups -Recurse -File |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 6 FullName, Length, LastWriteTime
Get-ChildItem <USB>:\backups -File |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 4 Name, Length, LastWriteTime
Get-Content .\logs\ops.log -Tail 15
```

- Ruta local: `PENDIENTE`
- Ruta USB: `PENDIENTE`
- Tamaño del `.7z`: `PENDIENTE`
- SHA-256 del `.7z`: `PENDIENTE`
- Salida real: `PENDIENTE`

## Escenario 3 — USB desconectado

Desconectar el USB y ejecutar:

```powershell
.\ops\backup.ps1 -Motivo "evidencia T34 sin USB"
"exit=$LASTEXITCODE"
Get-Content .\ops\estado-backup.json -Raw
Get-Content .\logs\ops.log -Tail 5
```

Criterio de éxito: el backup local se completa y se conserva; la copia al USB
falla con aviso claro y `exit=1`.

- Fecha: `PENDIENTE`
- Salida real: `PENDIENTE`

## Escenario 4 — Corte a mitad de la copia al USB

Con el USB reconectado, lanzar el backup y desconectarlo mientras se copia el
`.7z`:

```powershell
.\ops\backup.ps1 -Motivo "evidencia T34 corte de copia"
"exit=$LASTEXITCODE"
Get-ChildItem <USB>:\backups -Filter '*.7z' | Select-Object Name, Length
Get-Content .\logs\ops.log -Tail 8
```

Criterio de éxito: no queda un `.7z` parcial en el USB y el backup local
permanece intacto.

- Fecha: `PENDIENTE`
- Salida real: `PENDIENTE`

## Resumen

| Escenario | Resultado | Fecha | Responsable |
|---|---|---|---|
| Backup con USB | PENDIENTE | — | — |
| Hash y contenido | PENDIENTE | — | — |
| USB desconectado | PENDIENTE | — | — |
| Corte de copia | PENDIENTE | — | — |

## Cierre

T34 se marca `[x]` solo cuando la tabla anterior esté completa con salidas
reales del servidor y la fecha de ejecución.
