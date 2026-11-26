# Evidencias T6 — QA E2E de emails (spec 003)

Fecha: 22–23/11/2026 (hora local, UTC-3).
Instalación: ZIP `desktop/release/ClinicaMedicaVollmed-0.1.1-win-x64.zip` extraído en una
carpeta limpia (`instalacion-limpia`), con `data/` creada desde cero (sin copiar nada).
Servidor SMTP de QA: `smtp_qa.py` (STARTTLS/plain, AUTH y rechazo 550), certificado
autofirmado y truststore PKCS12 pasado al proceso Java con `JAVA_TOOL_OPTIONS`.

## Resumen

| Escenario | Resultado observado |
|---|---|
| Agendar cita → paciente y médico | 2 `AGENDAMIENTO` entregados y 2 `RECORDATORIO` pendientes con la hora configurada |
| Cancelar cita → paciente y médico | 2 `CANCELACION` entregadas; recordatorios pendientes pasan a `DESCARTADO` |
| Cancelación inmediata | 4 avisos de agendamiento/recordatorio `DESCARTADO`; solo 2 `CANCELACION`, entregadas |
| Cancelar cita pasada | La API rechaza la cancelación (400, límite de 24 h). Los avisos del agendamiento ya pasados quedan `DESCARTADO` por vigencia y no se envía nada |
| Cita en la hora del recordatorio o después | Solo 2 `AGENDAMIENTO`; no se crea `RECORDATORIO` (tampoco tras reiniciar) |
| Recordatorio adelantado por configuración | Con `horaRecordatorio=23:58` se encola a las 23:58 y se entrega a las 23:58:31 (antes de la cita del día siguiente) |
| App cerrada a la hora del recordatorio | Proceso terminado a las 00:01:16; recordatorio de 00:05 entregado a las 00:05:47 en la primera pasada tras reabrir a las 00:05:34 |
| Equipo suspendido / reanudado | Se simuló con terminación abrupta (`taskkill /F`) y reapertura: misma primera pasada al arrancar, recordatorio entregado |
| Servidor caído | `AGENDAMIENTO` queda `PENDIENTE` con motivo temporal e intento 1; al volver el servidor se entrega en el reintento (intento 2) |
| Rechazo 550 (buzón inexistente) | `FALLIDO` en el intento 1, sin reintento |
| Dirección inválida local (`sin-arroba`) | `FALLIDO` en el intento 1 sin conectar al SMTP; el aviso del médico sí se entrega |
| Servidor sin TLS | `PENDIENTE` con “STARTTLS is required but host does not support STARTTLS”; al restaurar STARTTLS se entrega en el intento 2 |
| Credenciales incorrectas | `PENDIENTE` con `MailAuthenticationException`; al corregir la contraseña y reiniciar, se entrega en el intento 3 |
| Tope de 10 por ciclo | 12 agendamientos vencidos: 10 entregados en el ciclo de 23:49:54 y 2 en el de 23:50:54 |
| `data/` desde cero | La primera ejecución crea `config.json`, MariaDB, Redis y aplica Flyway V1–V10 (falta V5, no existe en el repo) |
| ZIP en carpeta limpia | Extraído y arrancado sin instalar nada; interfaz y API responden |

## Detalle y ficheros

- `envios_email.txt`: volcado completo de la cola (estado, intentos, fechas, motivo).
- `consultas.txt`: citas usadas en las pruebas.
- `resumen-estados.txt`: conteo por estado y tipo.
- `logs/api-avisos.log`: una línea `Aviso email:` por intento y los `WARN` de fallo.
- `smtp/smtp.log`: eventos del servidor SMTP (STARTTLS, AUTH, RCPT 550, mensajes).
- `smtp/*.eml`: mensajes aceptados (agendamiento, cancelación y recordatorio).
- `evidencia-inicio-limpio.txt`: primer arranque, migraciones y tablas.

### Notas

- La cancelación de una cita ya pasada no se puede provocar desde la API porque
  `ValidacionCancelacionConsulta` exige cancelar con más de 24 h de antelación. El caso se
  cubrió por dos vías: la API devuelve 400 y la cola descarta los avisos caducados
  (`el aviso ya no está vigente`); la rama “cita pasada” de
  `NotificacionConsultaService` está cubierta por sus tests unitarios.
- La suspensión del equipo no se pudo hacer con el SO; se usó terminación abrupta del
  proceso, que ejercita el mismo camino (primera pasada al arrancar). La suspensión real
  del proceso (sin reinicio) se cubrió después en
  `evidencias/t7-bis/reanudacion-suspension.md`.
- **Defecto encontrado y corregido durante T6:** Spring envuelve el 550 real en
  `MailSendException.getMessageExceptions()` sin dejarlo como causa, así que el primer
  intento E2E lo clasificó como temporal. Se añadió el test
  `rechazoPermanenteEnFailedMessages` y `SmtpEmailGateway.clasificar` ahora recorre esos
  mensajes. Tras recompilar y sustituir `resources/api/api.jar` en la instalación limpia,
  el 550 quedó `FALLIDO` al primer intento.
- Suites: `SmtpEmailGatewayTest` 15/15. Backend completo 126 tests con 4 errores de suites
  que necesitan MySQL local (contexto/repositorio), ya presentes antes y ajenos a la 003.
