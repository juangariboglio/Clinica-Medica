# T7-bis — Reanudación tras suspensión real

Complementa el escenario «equipo suspendido / reanudado» de T6, que se había simulado con
`taskkill` (cierre abrupto + reapertura). Aquí **no se reinicia el proceso**: se suspende y se
reanuda el mismo proceso Java con `NtSuspendProcess`/`NtResumeProcess`.

## Montaje

- Jar `api/target/api-0.0.1-SNAPSHOT.jar` sobre una instancia MySQL 8.0 temporal
  (`127.0.0.1:3307`, base `vollmed_api_test`) con las migraciones V1–V10 aplicadas por Flyway.
- Fila encolada a mano: `AGENDAMIENTO` / `PACIENTE`, `estado=PENDIENTE`,
  `enviar_desde` y `proximo_intento` en el pasado.
- Correo activado apuntando a `127.0.0.1:2525` (puerto cerrado) para forzar un fallo
  temporal rápido y poder observar los reintentos sin depender de un servidor SMTP.
- Proceso: `java -jar api-0.0.1-SNAPSHOT.jar --server.port=8099 ...` (PID 4532).

## Secuencia observada

| Hora | Hecho |
|---|---|
| 14:51:21 | Arranca la aplicación; primera pasada del ciclo: `intento=1`, `ERROR_TEMPORAL` (conexión rechazada) |
| 14:51:53 | Se **suspende** el proceso (90 s, más que el ciclo de 60 s) |
| 14:53:23 | Se **reanuda** el proceso (mismo PID 4532, sin reinicio) |
| 14:53:52 | Siguiente pasada tras la reanudación: `intento=2`, `ERROR_TEMPORAL` |

Log del propio proceso (una línea por intento, RF-17):

```
2026-11-26T14:51:22.017-03:00  INFO ... EmailLog : Aviso email: fecha=2026-11-26T14:51:21.756321400 consulta=15 tipo=AGENDAMIENTO destinatario=PACIENTE direccion=paciente-susp@example.com intento=1 resultado=ERROR_TEMPORAL motivo=error temporal del servidor de correo; se reintentará
2026-11-26T14:53:52.053-03:00  INFO ... EmailLog : Aviso email: fecha=2026-11-26T14:53:52.034264 consulta=15 tipo=AGENDAMIENTO destinatario=PACIENTE direccion=paciente-susp@example.com intento=2 resultado=ERROR_TEMPORAL motivo=error temporal del servidor de correo; se reintentará
```

Estado en `envios_email` antes y después: `intentos` pasó de `1` a `2` sin tocar el proceso
ni la fila durante la suspensión (solo se adelantó `proximo_intento` a `NOW()` para que la
fila estuviera vencida al volver).

## Conclusión

El ciclo programado se detiene con el proceso suspendido y **se reanuda solo** al volver,
procesando los avisos vencidos. La cola persiste en MySQL, así que no se pierde nada durante
la suspensión. La entrega real por SMTP ya está cubierta por la evidencia de T6.

## Límite

La suspensión se hizo a nivel de proceso (equivalente observable al equipo dormido para este
proceso), no provocando un `sleep` real de Windows. No se modificó código para esta prueba.
