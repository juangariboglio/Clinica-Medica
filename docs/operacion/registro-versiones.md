# Registro de versiones

Bitácora de despliegues. Es de **solo agregado**: cada update agrega una fila y
nunca se borran filas anteriores. No se anotan secretos ni datos de pacientes.

| Fecha y hora | Versión anterior | Versión nueva | Resultado | Hora de cierre | Responsable | Notas |
|---|---|---|---|---|---|---|
| 2026-12-09 20:30 | 0.3.0 | 0.4.0 | OK | 20:40 | proveedor | Ejemplo; reemplazar en el primer update real |

## Reglas

- Una fila por update, incluso si termina en rollback.
- `Resultado`: `OK`, `ROLLBACK` o `FALLIDO`.
- `Hora de cierre`: momento en que el servicio quedó operativo.
- `Responsable`: nombre de quien ejecutó el update (`-Responsable`).
- Ante `ROLLBACK` o `FALLIDO`, enlazar el incidente en `docs/operacion/incidentes/`.
