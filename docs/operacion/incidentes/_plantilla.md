# Postmortem — <título del incidente>

> Copiar esta plantilla a `docs/operacion/incidentes/AAAA-MM-DD-<slug>.md` al
> cerrar un incidente S1 o S2. No incluir datos personales de pacientes ni
> credenciales.

| Campo | Valor |
|---|---|
| **Fecha del incidente** | AAAA-MM-DD HH:MM (hora local) |
| **Fecha del postmortem** | AAAA-MM-DD |
| **Severidad** | S1 / S2 |
| **Responsable** | Nombre de quien coordina el cierre |
| **Duración** | Tiempo total hasta el restablecimiento |
| **Servicios afectados** | `api` / `db` / `web` / correo / otro |

## Resumen

Qué pasó, en dos o tres frases, para alguien que no lo vivió.

## Impacto

- Usuarios y funciones afectadas.
- Consultas o datos en riesgo (sin datos personales).
- Tiempo sin servicio y si se perdió información.

## Causa

- Causa raíz identificada.
- Condiciones que lo permitieron (monitoreo, permisos, capacidad).
- Qué se descartó durante el diagnóstico.

## Detección y respuesta

- Cómo se detectó (alerta, aviso de recepción, revisión manual).
- Hora de cada hito: detección, respuesta, diagnóstico, restablecimiento, cierre.
- Si el SLA de `docs/operacion/sla.md` se cumplió.

## Acciones

| Acción | Responsable | Plazo | Estado |
|---|---|---|---|
| Acción correctiva 1 | Nombre | AAAA-MM-DD | Pendiente |
| Acción preventiva 1 | Nombre | AAAA-MM-DD | Pendiente |

## Lecciones aprendidas

- Qué funcionó bien.
- Qué cambiar en el runbook, el monitoreo o el plan de mantenimiento.

## Referencias

- Runbook aplicado: `docs/operacion/runbook.md` (procedimiento N).
- Evidencias: `api/specs/005-mantenimiento/evidencias/`.
- Registro de versiones: `docs/operacion/registro-versiones.md` (si aplica).
