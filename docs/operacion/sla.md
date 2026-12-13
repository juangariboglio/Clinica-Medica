# Acuerdo de nivel de servicio (SLA)

Define tiempos, horario, canales y escalamiento del soporte de la aplicación
(spec 005). Aplica a la entrega en Docker sobre el servidor de la clínica.

## Horario de soporte

- Lunes a viernes de 08:00 a 18:00 (hora local).
- S1 tiene guardia dentro de ese horario.
- Fuera del horario de soporte la atención es de **mejor esfuerzo**: los avisos
  se atienden al inicio de la jornada siguiente, salvo que el administrador
  acuerde otra cosa.
- La ventana mensual de mantenimiento no cuenta para el objetivo de
  disponibilidad.

## Severidades y tiempos

| Severidad | Ejemplo | Respuesta | Solución o workaround |
|---|---|---|---|
| **S1** | Aplicación caída, pérdida de datos, no se puede atender | 1 h | 4 h |
| **S2** | No se puede agendar o iniciar sesión, correos caídos | 4 h | 1 día hábil |
| **S3** | Función degradada, error no bloqueante | 1 día hábil | próximo release |
| **S4** | Cosmético o mejora | 5 días | próximo release |

La respuesta es el primer contacto con diagnóstico; la solución es el servicio
restablecido o un workaround aceptado por la clínica. Si un S1 no se resuelve en
4 h, se activa el restore del runbook.

## Disponibilidad

- Objetivo: **99 % mensual en horario de clínica** (lunes a viernes de 08:00 a
  18:00), excluyendo la ventana de mantenimiento.
- La medición se hace con los incidentes registrados y el monitoreo de la
  aplicación.

## Canales

| Severidad | Canal |
|---|---|
| S1 | Teléfono o WhatsApp al proveedor, con registro posterior por correo. |
| S2 | Correo o ticket de soporte. |
| S3 y S4 | Correo o ticket de soporte. |

Todo aviso debe incluir hora, mensaje visible, captura y qué estaba haciendo el
usuario. L1 no reinicia el servidor sin indicación del proveedor.

## Escalamiento

| Nivel | Quién | Cuándo interviene |
|---|---|---|
| **L1** | Recepción | Detecta y reporta; reinicia la aplicación solo si L2 lo indica. |
| **L2** | Proveedor / soporte | Recibe el aviso, diagnostica, ejecuta backups, restore y updates; escala a L3 si el problema es de código. |
| **L3** | Desarrollo | Corrige código, publica releases o cambia infraestructura. |

Reglas de escalamiento:

- S1: L2 responde en 1 h; si no hay diagnóstico en 2 h, escala a L3.
- S2: L2 responde en 4 h; escala a L3 si requiere cambio de código.
- Un S1 o S2 cerrado deja postmortem en `docs/operacion/incidentes/`.
- La rotación de secretos y los accesos remotos los aprueba el responsable de
  datos/seguridad.

## Métricas del servicio

Se revisan en la reunión mensual: disponibilidad, MTTR, backups exitosos,
restore drills, parches fuera de plazo e incidentes por severidad.
