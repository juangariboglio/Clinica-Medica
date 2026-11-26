# Plan 003 — Notificaciones por email de las consultas

Spec: `spec.md` (misma carpeta, revisión QA del 2026-11-19, RF-1 a RF-18). Reglas:
`AGENTS.md`, `docs/constitution.md`.

Envío decidido en la spec: **SMTP** contra un servidor que configura la clínica. Sin
proveedor SaaS, sin clave de API, sin remitente de pruebas. La única dependencia nueva es
`spring-boot-starter-mail` (Jakarta Mail), la librería de correo del propio stack Java.

> Nota sobre la plantilla: la plantilla de referencia pide "algoritmo del mapa" e "interfaz"
> de otro proyecto. Esta spec **no tiene mapa** ni **cambia la interfaz** (fuera de alcance):
> el "algoritmo del mapa" es aquí el flujo de negocio de los avisos (§3) y "cómo se pinta en
> la interfaz" es qué percibe recepción y qué queda en el log (§4).

## 0. Tensión con la constitución (resuelta)

| Punto | Cómo se cumple | RF |
|---|---|---|
| 1. Stack mínimo, sin dependencias extra salvo excepciones registradas | **Una dependencia nueva**: `spring-boot-starter-mail`, por mandato de la spec y registrada en el apéndice B (como el starter de Redis de la 002). Sin SDK de terceros ni servicio en la nube. `@Scheduled` ya está en spring-context | todos |
| 2. Comportamiento «ni más ni menos» | La spec cierra definiciones y criterios; el plan concreta estructura, orden de líneas y formato del log sin añadir comportamiento. Los tests verifican ese contrato | todos |
| 3. Negocio separado de la interfaz | Encolar y procesar viven en la capa de negocio (`infra/email` + `ReservaDeConsultas`); ningún controller cambia | 1, 2, 14 |
| 4. Tests sin paquetes externos | El envío se prueba con `JavaMailSender` simulado con Mockito (ya presente); no hay servidor SMTP ni red en los tests automatizados. El shell con `node --test`. Las herramientas de la demo manual de T6 (servidor de pruebas, truststore) están documentadas en la evidencia y no forman parte de la suite | 1-18 |
| 5. Protección de datos | Credenciales SMTP en `config.json` (0600) → variable de entorno; nunca en log, interfaz ni email. Es una excepción registrada al punto 5 de la constitución (no se cifran en reposo). La cola no guarda el cuerpo; retención de 30 días **solo para filas terminadas**; sin datos clínicos; conexión siempre cifrada | 11, 15, 17, RNF |
| 6. Nombres | Regla híbrida ratificada: **dominio en español** (`NotificacionConsultaService`, `ReglasDeEnvio`, `EnvioEmail`) e **infraestructura en inglés** (`EmailGateway`, `EmailQueueProcessor`, `EmailProperties`). `AGENTS.md` y la constitución la recogen | todos |
| 7. La spec manda | Las decisiones operativas (SMTP local, hora del recordatorio, límites, plazos, clasificación, casos límite) están en la spec y en el apéndice A, no solo aquí | todos |

## 1. Ficheros nuevos/modificados y responsabilidad (RF cubierto)

### Backend (`api/src/main/java/med/voll/api/...`; nuevos salvo indicación)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `infra/email/EmailGateway.java` (interfaz) | Contrato `enviar(peticion)` → ENTREGADO / RECHAZO_DEFINITIVO / ERROR_TEMPORAL. Toda la app habla con esta interfaz | 1-3, 9, 13 |
| `infra/email/SmtpEmailGateway.java` | Implementación con `JavaMailSender`: texto + HTML, UTF-8, remitente y clínica desde configuración, TLS obligatorio (STARTTLS o SSL). Traduce excepciones de Jakarta Mail a los tres resultados | 1-3, 6, 9, 13, 15 |
| `infra/email/UnconfiguredEmailGateway.java` | Sin servidor, remitente o credenciales exigidas: no envía, registra una vez el motivo y responde ERROR_TEMPORAL (los avisos quedan en cola) | 9 |
| `infra/email/EnvioEmail.java` + `EnvioEmailRepository.java` | Cola persistente **sin cuerpo de email**: consulta, tipo, destinatario (rol + dirección), estado (PENDIENTE/ENTREGADO/FALLIDO/DESCARTADO), intentos, `enviarDesde`, `proximoIntento`, último motivo, fechas. Índice único `(consulta_id, tipo, destinatario)`; índice `(estado, proximo_intento)` | 6-10, 13, 14, 16-18 |
| `infra/email/NotificacionConsultaService.java` | Al agendar encola agendamiento ×2 y recordatorio ×2 **solo si la hora del recordatorio aún no pasó**; al cancelar descarta las pendientes de esa cita y encola cancelación ×2 si la cita aún no pasó (sin duplicar si se repite la petición). Nunca propaga la excepción | 1-6, 14, 16 |
| `infra/email/EmailOutbox.java` | Operaciones sobre la cola: selección de vencidos (máx. 10 por ciclo, ordenados por `proximoIntento`), persistencia de estado y purga **solo filas terminadas** de más de 30 días. El cálculo de la espera entre reintentos vive en `ReglasDeEnvio` y lo aplica `EnvioEmail` | 7-10, 13, 17, 18 |
| `infra/email/EmailQueueProcessor.java` | `@Scheduled(fixedDelay = 60 s, initialDelay = 0)`: primera pasada al arrancar y siguiente ciclo tras reanudar el equipo | 3, 7, 12 |
| `infra/email/EmailLog.java` | Una sola línea por intento o cambio de estado con los campos de RF-17; nunca cuerpo ni credenciales; si falla, no interrumpe | 10, 17 |
| `infra/email/EmailTemplates.java` | Asunto fijo por tipo, cuerpo texto + HTML equivalente, UTF-8, datos según RF-1/RF-2, nombres escapados; omite líneas vacías de clínica o contacto; nunca datos clínicos | 1, 2, 11, 15 |
| `infra/email/ReglasDeEnvio.java` | Funciones puras: hora del recordatorio, `tocaRecordatorio`, `envioVigente`, `proximoIntento`, `clasificar`, `direccionValida`, `escaparHtml`, control de ritmo | 3, 4, 7, 8, 12, 13, 16, 18 |
| `infra/email/EmailProperties.java` | `@ConfigurationProperties("app.email")`: habilitado, host, puerto, usuario, contraseña, cifrado (STARTTLS/SSL), remitente (nombre/dirección), clínica (nombre/dirección) y hora del recordatorio. Los 10 correos por ciclo y los 7 días de la cancelación son constantes, porque la spec los fija | 9, 15, 18 |
| `consulta/ReservaDeConsultas.java` (modificado) | Tras `save()` encola el agendamiento; tras `cancelar()` encola la cancelación. Solo escribe filas en la misma transacción: el envío ocurre fuera de la petición | 1, 2, 14 |
| `ApiApplication.java` (modificado) | `@EnableScheduling` | 3, 7, 12 |
| `pom.xml` (modificado) | Añade `spring-boot-starter-mail` (Boot 4: arrastra `spring-boot-mail` y Jakarta Mail; sin él solo vendría la librería, como pasó con Flyway). `SmtpEmailGateway` construye su `JavaMailSender` desde `app.email` para mantener una sola fuente de configuración | RNF |
| `src/main/resources/db/migration/V10__create-table-envios-email.sql` (nuevo) | Tabla `envios_email` (solo añade; no toca tablas existentes) | 6-10 |
| `application.properties` (modificado) | `app.email.enabled=false` por defecto (dev y tests nunca envían) y hora del recordatorio 18:00 | 9 |
| `application-desktop.properties` (modificado) | `app.email.enabled=${VOLLMED_EMAIL_ENABLED:false}`, host, puerto, usuario, contraseña, cifrado, remitente y clínica desde env, hora desde env. El shell solo manda `true` cuando hay servidor y remitente; el `false` por defecto cubre arrancar el jar con el perfil desktop sin configuración | 9, 15 |
| Log (config existente) | Una línea por intento y por cambio de estado con los campos de RF-17; nunca el cuerpo ni la contraseña | 10, 17 |

### Shell (`desktop/`)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `lib/config.js` (modificado) | Bloque `email: { habilitado, host, puerto, usuario, password, cifrado, remitenteNombre, remitenteEmail, clinicaNombre, clinicaDireccion }` al crear config; en config antiguos se añade con `mezclarConfig` **sin regenerar** secretos | 9, 15 |
| `lib/backend.js` (modificado) | Pasa `VOLLMED_EMAIL_*` al jar; sin servidor o sin remitente, el backend funciona en modo «solo cola» | 9, 15 |
| `desktop/README.md` (modificado) | Qué servidor SMTP usar, host/puerto/cifrado, credenciales, remitente de la clínica, datos de clínica y aviso de que sin servidor no hay envíos | doc (RF-15) |

### Tests (RF cubierto)

| Fichero | Contenido | RF |
|---|---|---|
| `api/src/test/java/.../ReglasDeEnvioTest.java` | Hora del recordatorio (18:00 por defecto, hora configurada, hora inexistente y repetida por salto de horario), `tocaRecordatorio` incluida la hora exacta, vigencia de los tres tipos (agendamiento y recordatorio mueren con la cita; cancelación válida hasta el instante de los 7 días), backoff sin tope, clasificación, `direccionValida` en los bordes (sin `@`, dos `@`, dominio sin punto, espacios, comas/separadores, etiquetas vacías, punto final, 254 válidos y 255 inválidos, mayúsculas, alias `+`), `escaparHtml`, control de 10 por ciclo | 3, 4, 7, 8, 12, 13, 16, 18, RNF |
| `EmailTemplatesTest.java` | Cada destinatario ve los datos del otro y no los suyos; asuntos fijos por tipo con formato `dd/mm/aaaa` y 24 h; el motivo de cancelación no aparece; ni motivo de consulta ni notas; UTF-8 con acentos; texto y HTML equivalentes; todos los valores escapados; líneas de clínica y de contacto ausentes omitidas; datos vigentes al enviar | 1, 2, 11, 15 |
| `NotificacionConsultaServiceTest.java` | Agendar → 4 filas; agendar en la hora del recordatorio o después → 2; cancelar → descarta pendientes + 2 cancelaciones; cancelar dos veces no duplica; RF-5 con recordatorio ya entregado → solo cancelación; cancelar una cita pasada → solo registra; un fallo del encolado no revienta la reserva; no se guarda cuerpo | 1-6, 14, 16 |
| `EmailQueueProcessorTest.java` | Aceptación → ENTREGADO; rechazo permanente de destinatario → FALLIDO sin reintento; excepción de conexión → PENDIENTE con backoff; rechazo temporal 4xx → PENDIENTE; tope de 10 por ciclo; purga solo de terminadas y pendientes de citas lejanas conservados; dos pasadas no duplican; descarte por vigencia y por caducidad; ambos destinatarios inválidos; prioridad de RF-16 sobre RF-9; mismo buzón para paciente y médico → dos envíos; cambio de configuración entre intentos sin reiniciar el contador; fallo de log que no interrumpe | 6-10, 12, 13, 16-18 |
| `EmailLogTest.java` | Una línea por intento/cambio con fecha, consulta, tipo, destinatario, dirección, intento, resultado y motivo; sin cuerpo ni credenciales | 10, 17 |
| `SmtpEmailGatewayTest.java` | Con `JavaMailSender` simulado: mensaje con remitente configurado, destinatario, asunto y dos cuerpos (texto/HTML); UTF-8; `MailAuthenticationException`, `MailConnectException`, timeout, cierre sin respuesta, TLS/certificado, `SMTPSendFailedException` 5xx de destinatario vs 5xx global vs 4xx, `SMTPAddressFailedException` permanente, error de composición | 1-3, 9, 13, 15 |
| `MigracionEnviosEmailTest.java` | La migración V10 crea `envios_email` con FK, índice único `(consulta_id, tipo, destinatario)` e índices de estado y purga | 6-10, RNF |
| `EncoladoEmailIntegrationIT.java` | Integración real con MySQL (desactivada por defecto con `-Dvollmed.it=true`): agendar persiste las 4 filas con FK, el índice único impide duplicados, la FK impide borrar una consulta con avisos y la purga borra terminados >30 días conservando recientes y pendientes. Se lanza con `-Dvollmed.it=true -Dtest=EncoladoEmailIntegrationIT` | 6-10, 18, RNF |
| `evidencias/t7-bis/reanudacion-suspension.md` | Demo manual: proceso suspendido 90 s con `NtSuspendProcess` y reanudado sin reinicio; el ciclo retoma y reintenta el aviso (`intento` 1 → 2) | 7, 12 |
| `desktop/test/email-config.test.mjs` | `mezclarConfig` añade el bloque `email` sin tocar `redis`, `database` ni `jwtSecret`; mapeo de env; `application-desktop.properties` declara todas las propiedades `app.email.*` con las variables `VOLLMED_EMAIL_*` (sin deriva entre shell y jar) | 9, 15 |

## 2. Funciones puras de lógica (con «ahora» y configuración como parámetros)

| Función | Firma / comportamiento | RF |
|---|---|---|
| `horaRecordatorio(fechaConsulta, horaConfigurada)` | Instante del día anterior a esa hora, en hora local del equipo; si esa hora no existe por el salto de horario, la primera hora válida posterior | 3 |
| `tocaRecordatorio(fechaConsulta, horaConfigurada, agendadaEn)` | `true` solo si se agendó **antes** de ese instante (en la hora exacta ya no hay recordatorio) | 4 |
| `envioVigente(tipo, fechaConsulta, cancelada, fechaCancelacion, ahora)` | Agendamiento y recordatorio mueren cuando la cita pasó o se canceló; cancelación muere a los 7 días naturales | 8, 18 |
| `proximoIntento(intentos, ahora)` | 1 min, 5, 15, 1 h y luego cada 6 h, sin tope | 7 |
| `clasificar(resultado)` / `clasificar(error)` | `ReglasDeEnvio` traduce el resultado de la pasarela a estado de la cola; `SmtpEmailGateway` clasifica la excepción por causa (permanente de destinatario vs temporal), no por un código aislado | 13 |
| `direccionValida(texto)` | Recorta espacios; exige una sola `@`, dominio con punto y sin etiquetas vacías, sin espacios interiores ni comas, puntos y coma, comillas o caracteres de control, y ≤254 caracteres (254 válidos, 255 no); acepta mayúsculas y alias `+` | 16 |
| `escaparHtml(texto)` | Escapa `&`, `<`, `>` y comillas en todos los valores que se insertan en el HTML | 1 |
| `puedeEnviarCiclo(enviadosEnCiclo, limiteCiclo)` | Control de ritmo con el tope fijo de 10 por ciclo de 60 s | RNF |
| `mezclarConfig(actual, nuevos)` (shell, ya existente) | Añade el bloque `email` sin tocar secretos ni bloques anteriores | 9, 15 |

Todas reciben «ahora» (o la fecha/hora actual) como parámetro, nunca lo leen del reloj: eso
las hace deterministas y testeables sin esperas.

## 3. Algoritmo del flujo de avisos (pseudocódigo)

```text
reservar(datos):                                  # RF-1, RF-14
  ... validaciones y save(consulta) como hoy
  notificarAgendamiento(consulta)
    por cada destinatario en [PACIENTE, MEDICO]:            # RF-1
        encolar(AGENDAMIENTO, ahora)                        # RF-6 (solo escribe fila)
        SI tocaRecordatorio(fecha, horaCfg, ahora):         # RF-4
            encolar(RECORDATORIO, horaRecordatorio)         # RF-3
  (nunca lanza: la cita ya está guardada)                   # RNF

cancelar(datos):                                            # RF-2, RF-5
  ... cancelar(consulta) como hoy
  descartar(consulta, tipos [AGENDAMIENTO, RECORDATORIO],
            estado == PENDIENTE)                            # RF-14
  SI la cita aún no pasó y no hay CANCELACION ya encolada:
      encolar(CANCELACION, ahora) ×2                        # RF-2 (doble clic sin duplicados)

procesarCola() (cada 60 s, al arrancar y tras reanudar):     # RF-7, RF-12
  filas ← PENDIENTE con proximoIntento <= ahora, máx. 10    # RNF (10 por ciclo)
  por cada fila:
    SI NO envioVigente(...) → DESCARTADO + log               # RF-8, RF-18
    SI NO direccionValida(fila.direccion) →
        FALLIDO sin llamar al gateway + log                  # RF-16
    resultado ← gateway.enviar(plantilla(fila))              # cuerpo generado aquí
    SEGÚN resultado:
      ENTREGADO          → ENTREGADO + log                  # RF-10, RF-17
      RECHAZO_DEFINITIVO → FALLIDO + log, sin reintento      # RF-13
      ERROR_TEMPORAL     → PENDIENTE, intentos++, backoff    # RF-6, RF-7, RF-9
  purgar terminadas con más de 30 días                       # RNF retención
```

El recordatorio **no necesita un escaneo aparte**: la fila nace al agendar con
`enviarDesde` = día anterior a la hora configurada y el procesador la ignora hasta
entonces. Si la app estaba cerrada o el equipo suspendido, la fila sigue pendiente y sale
en el primer ciclo al reanudar (RF-12); si la cita ya pasó, la vigencia la descarta (RF-8).

## 4. Cómo se pinta en la interfaz

- **Sin pantallas, textos ni flujos nuevos** (fuera de alcance). Recepción agenda y cancela
  igual que hoy: ningún cambio visual. — RF: ninguno visual (RF-1 a RF-18 se resuelven en
  segundo plano).
- **Lo que percibe el usuario**: los correos llegan al buzón del paciente y del médico si la
  clínica tiene servidor SMTP configurado; si no, no llegan y quedan en cola.
- **Lo que percibe quien mantiene la app**: `data/logs/api.log` muestra una línea por
  intento con los campos de RF-17, y la tabla `envios_email` de MariaDB portable permite
  ver el estado de cada aviso (RF-10). El cuerpo del email no se guarda en ningún sitio
  (RNF de privacidad).
- **Configuración sin interfaz**: servidor SMTP, credenciales, remitente, datos de clínica y
  hora del recordatorio se editan en `data/config.json` (RF-15).

## 5. Decisiones técnicas (justificadas, con alternativa descartada)

1. **`spring-boot-starter-mail` (Jakarta Mail), la librería de correo del stack**: una sola
   dependencia, ya versionada por el parent, sin SDK ni servicio en la nube.
   [Descartada: cliente SMTP a mano sobre `Socket` — reinventar TLS, autenticación, MIME y
   codificación, con más riesgo que una dependencia estándar]. — RF 1-3, 9, 13, 15
2. **Cola en la base de datos** (tabla `envios_email`): la app se cierra con `taskkill /F`
   y un fichero JSON podría quedar a medias; la BD ya es transaccional.
   [Descartada: cola en `data/emails/*.json` — atomicidad, bloqueo y deduplicación a mano].
   — RF 6-10
3. **Encolar dentro de la transacción de la reserva y enviar después**: la petición nunca
   espera a la red y un fallo de envío no deshace la cita. [Descartada: enviar en
   `reservar()` — bloquea la respuesta y puede perder la cita]. — RF 1, 2, 6, RNF
4. **Una fila por correo desde el agendamiento**, con `enviarDesde` futuro para el
   recordatorio: resuelve RF-4 sin necesitar la fecha de creación de la consulta (la tabla
   `consultas` no la tiene). [Descartada: añadir `creado_en` — cambiar una tabla existente
   para nada]. — RF 3, 4, 12
5. **La cola no guarda el cuerpo**: se genera al enviar desde la consulta y la
   configuración. Menos datos personales persistidos y menos duplicación. [Descartada:
   guardar el HTML — más PII en reposo y contenido obsoleto si cambia la plantilla].
   — RF 11, RNF
6. **TLS obligatorio, sin degradar a texto plano**: STARTTLS requerido o SSL según el
   puerto. Si el servidor no lo ofrece, la conexión falla y el envío queda pendiente como
   temporal. [Descartada: permitir cifrado opcional — la spec prohíbe enviar sin cifrar].
   — RNF
7. **Modo deshabilitado por defecto** (`app.email.enabled=false`): dev y tests nunca
   envían; el desktop lo activa al configurar el servidor. [Descartada: activo por defecto —
   los tests tocarían la red]. — RF 9
8. **«No configurado» es fallo temporal**, no fallido: faltan servidor, remitente o
   credenciales exigidas; los avisos esperan a que se corrija la configuración.
   [Descartada: marcarlos fallidos — se perderían al terminar la instalación]. — RF 9, 15
9. **Clasificación por causa**: solo el rechazo permanente del servidor **ligado a la
   dirección del destinatario** (`RCPT TO` 5xx) es definitivo; conexión, autenticación,
   certificado, 3xx, cierre sin respuesta, 4xx y límites son temporales. Un 5xx global
   (`MAIL FROM`, `DATA`, relay denegado, cuota, tamaño) también es temporal: reintentarlo no
   pierde el aviso y una configuración de relay corregida lo resuelve. [Descartada: tratar
   todo 5xx como definitivo — un 550 de relay mal configurado perdería avisos; descartada
   también: reintentar los 5xx de destinatario para siempre — nunca se arreglan]. — RF 13
10. **Tope de 10 correos por ciclo de 60 s**: no satura el servidor de la clínica y la spec
    lo fija. [Descartada: enviar todo de golpe tras una caída — ráfaga contra el servidor].
    — RNF
11. **Purga de filas terminadas a los 30 días desde `terminado_en`** (primer ciclo que
    cumpla el plazo) y caducidad de cancelaciones a los 7 días naturales (válidas hasta el
    instante exacto, descartadas después): acota el crecimiento y la retención de datos sin
    afectar a los pendientes. [Descartada: conservar todo — crece sin límite y retiene PII].
    — RF 18, RNF
12. **Consultas anteriores a esta versión no reciben recordatorio**: sus filas no existen y
    no se inventan (no hay forma fiable de saber cuándo se agendaron). Documentado en el
    README; desde el primer arranque con la 003 todo se encola normalmente. — RF 3, 4
13. **Errores locales de composición del mensaje** (`MailParseException`, plantilla rota) se
    marcan fallidos sin reintento y se registran: reintentar no los arregla, igual que la
    dirección inválida de RF-16. [Descartada: tratarlos como temporales — cola bloqueada
    para siempre]. — RF 13, 17

## 6. Estrategia de tests

### 6.1 `node --test` (shell, patrón del repo: `desktop/test/*.test.mjs`)

| Test | Qué comprueba | RF |
|---|---|---|
| `email-config.test.mjs` | `mezclarConfig` añade el bloque `email` a un config v0.1.1 sin tocar `redis`, `database` ni `jwtSecret`; es idempotente | 9, 15 |
| `email-config.test.mjs` | `variablesEntornoEmail(...)` (función pura nueva) mapea config → `VOLLMED_EMAIL_*`, incluido el caso sin servidor (modo solo cola) | 9, 15 |

No se reproduce en JavaScript la lógica del backend (reglas, plantillas): duplicarla sería
una segunda fuente de verdad. En el shell solo hay lógica propia (config y entorno) y es la
que se cubre con `node --test`. — Decisión registrada aquí.

### 6.2 JUnit (backend, dependencias ya presentes)

- Funciones puras de §2, plantillas, encolado y procesador.
- `SmtpEmailGateway` con `JavaMailSender` simulado: se comprueban el mensaje construido y la
  traducción de excepciones de Jakarta Mail. No se levanta ningún servidor SMTP ni se usa la
  red en los tests (constitución 4).
- Mocks de repositorio y gateway para RF-6/7/13/16 sin BD ni red.

### 6.3 QA manual/E2E (T6)

- Servidor SMTP real (el de la clínica o uno de pruebas de la red local), caída del
  servidor, cierre y reapertura, suspensión del equipo, tope por ciclo, ZIP en carpeta
  limpia y revisión de `data/logs/api.log` + tabla `envios_email`.
- CI sin cambios. Release final: **v0.2.0**.

## 7. Cobertura RF ↔ plan

| RF | Dónde se cumple | Test principal |
|---|---|---|
| 1 | `NotificacionConsultaService` + `EmailTemplates` | `EmailTemplatesTest` |
| 2 | `ReservaDeConsultas.cancelar` + plantilla sin motivo | `EmailTemplatesTest` |
| 3 | `horaRecordatorio` + `enviarDesde` + hora configurable | `ReglasDeEnvioTest` |
| 4 | `tocaRecordatorio` en el encolado (no se crea fila) | `ReglasDeEnvioTest` |
| 5 | Solo existe el tipo CANCELACION | `NotificacionConsultaServiceTest` |
| 6 | Encolado en transacción + estado PENDIENTE + motivo | `EmailQueueProcessorTest` |
| 7 | `EmailQueueProcessor` + `proximoIntento` | `EmailQueueProcessorTest` |
| 8 | `envioVigente` → DESCARTADO | `ReglasDeEnvioTest` |
| 9 | `UnconfiguredEmailGateway` + flag + log | `SmtpEmailGatewayTest` |
| 10 | Cuatro estados + log por cambio | `EmailQueueProcessorTest` |
| 11 | `EmailTemplates` sin datos clínicos | `EmailTemplatesTest` |
| 12 | Primera pasada al arrancar y tick tras reanudar | `EmailQueueProcessorTest` + T6 |
| 13 | `clasificar` → FALLIDO sin reintento | `ReglasDeEnvioTest` + `SmtpEmailGatewayTest` |
| 14 | `descartar` al cancelar (solo no entregadas) | `NotificacionConsultaServiceTest` |
| 15 | Servidor, remitente y clínica desde configuración | `SmtpEmailGatewayTest`, `email-config` |
| 16 | `direccionValida` → FALLIDO sin llamar al gateway | `EmailQueueProcessorTest` |
| 17 | Log por intento con los campos exigidos | `EmailQueueProcessorTest` + T6 |
| 18 | `envioVigente` con 7 días naturales + purga | `ReglasDeEnvioTest` |

## 8. Cambios respecto a la versión anterior del plan

- Se retira **Resend** y todo lo asociado: `HttpClient`, `Idempotency-Key`, clave de API,
  remitente de pruebas y límite diario de 100. El envío es **SMTP** con
  `spring-boot-starter-mail`.
- La dependencia nueva pasa a ser una excepción explícita al punto 1 de la constitución
  (§0), como el starter de Redis en la 002.
- «No configurado» = falta servidor, remitente o credenciales; ya no existe el remitente de
  respaldo.
- Se fija TLS obligatorio (STARTTLS o SSL) y se prohíbe el texto plano (§5.6).
- El ritmo queda en 10 correos por ciclo; desaparece el tope diario y el control asociado.
- La clasificación se define con las excepciones de Jakarta Mail (permanente de
  destinatario vs temporal) y se añade el error local de composición como fallido (§5.13).
- Nombres de código según la regla ratificada: dominio en español, infraestructura en
  inglés (`EmailGateway`, `EmailTemplates`, `EmailQueueProcessor`, `EmailProperties`).

### Segunda revisión QA (2026-11-19)

- Los límites (10 por ciclo de 60 s) y los 7 días de la cancelación pasan a ser **valores
  fijos de la spec**, no configuración.
- Se añade el escapado HTML, la regla de hora inexistente por cambio de horario y la
  validación de dirección antes de conectar.
- La purga afecta **solo a filas terminadas**; los pendientes de citas lejanas se conservan.
- Los asuntos por tipo y el contenido del correo de cancelación quedan cerrados en la spec;
  el plan solo los materializa.
