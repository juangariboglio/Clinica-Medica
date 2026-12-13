# Plan de mantenimiento

Documento operativo de la clínica (spec 005). Define el calendario de
mantenimiento, la ventana mensual y los responsables. Horario de soporte: lunes a viernes
de 08:00 a 18:00 (hora local); fuera de ese horario la atención es de mejor esfuerzo.

## Roles y responsables

| Rol | Quién | Responsabilidad |
|---|---|---|
| **L1** | Recepción | Reporta fallos con hora y captura, reinicia la aplicación si se le indica y avisa al proveedor. No ejecuta scripts ni toca el servidor. |
| **L2** | Proveedor / soporte | Backups, monitoreo, diagnóstico remoto, restauración, actualizaciones, tareas programadas y evidencias. |
| **L3** | Desarrollo | Correcciones de código, releases y cambios de infraestructura. |

El administrador de la clínica aprueba la ventana mensual y los accesos. El
responsable de datos/seguridad aprueba retención y rotación de secretos.

## Ventana de mantenimiento

- Una **ventana mensual fija de 2 h**, fuera de horario (por defecto el primer
  viernes a las 20:00), acordada con el administrador.
- Durante la ventana se aplican parches, actualizaciones y pruebas que requieran
  reinicio.
- Un parche crítico de seguridad puede aplicarse fuera de la ventana con
  aprobación del administrador (spec 005, RF-21 y RNF-4).
- La ventana no cuenta para el objetivo de disponibilidad del 99 % en horario de
  clínica.

## Calendario

### Diario

| Tarea | Cuándo | Quién | Duración |
|---|---|---|---|
| Backup automático con cifrado y copia al USB | 20:00 | Automático (L2 verifica) | — |
| Health-check (salud, disco y contenedores) | cada 5 min | Automático | — |
| Resumen diario por correo | 08:00 | Automático | — |
| Revisión de alertas y del resultado del backup | inicio de jornada | L2 | 10 min |

### Semanal

| Tarea | Quién | Duración |
|---|---|---|
| Revisar errores en `logs/ops.log` y en los logs de los servicios | L2 | 15 min |
| Revisar cola de correos y avisos de Dependabot | L2 | 10 min |
| Verificar espacio en disco y estado del USB | L2 | 5 min |
| Confirmar que el último backup es válido y reciente | L2 | 5 min |

### Mensual

| Tarea | Quién | Duración |
|---|---|---|
| Aplicar parches altos y medios según RNF-4 | L2 | 1–2 h |
| Revisar accesos, usuarios y rotación de secretos pendiente | L2 + responsable de datos | 20 min |
| Ejecutar el backup previo y la ventana de mantenimiento | L2 | 2 h |
| Revisar métricas del mes (incidentes, MTTR, backups exitosos) | L2 + L3 | 20 min |

### Trimestral

| Tarea | Quién | Duración |
|---|---|---|
| Restore drill completo en una máquina limpia, con evidencia | L2 | 3–4 h |
| Revisión de capacidad (disco, tamaño de backups, retención) | L2 | 30 min |
| Actualización menor de dependencias de infraestructura | L2 + L3 | 1 h |
| Revisión de secretos y accesos remotos | L2 + responsable de datos | 30 min |

### Anual

| Tarea | Quién | Duración |
|---|---|---|
| Actualización mayor (Java, MySQL, Redis, Electron) | L3 + L2 | 1 día |
| Revisión del contrato, SLA y plan de continuidad | Administrador + L2 | 2 h |
| Auditoría de seguridad y de retención de datos | Responsable de datos + L2 | 1 día |
| Revisión del presente plan y del runbook | L2 + L3 | 1 h |

## Registro y evidencia

- Cada ejecución relevante deja rastro en `logs/ops.log` (spec 005, RNF-10).
- Los backups, restores, updates y logs se documentan en
  `api/specs/005-mantenimiento/evidencias/`.
- Las versiones desplegadas se anotan en `docs/operacion/registro-versiones.md`.
- Los incidentes S1/S2 cierran con postmortem en `docs/operacion/incidentes/`.
- El detalle de cada procedimiento está en `docs/operacion/runbook.md`.
