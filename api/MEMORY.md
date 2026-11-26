# MEMORY.md

Memoria del proyecto entre sesiones. Máximo ~50 líneas: resume o elimina lo que ya no aporte.

## Estado del proyecto
- Repo `github.com/juangariboglio/Clinica-Medica`, rama `main`. Backend Spring Boot 4.1.2 +
  Security 7 + Hibernate 7 + Java 17 + MySQL (Flyway V1-V10, ddl-auto=validate).
- `application.properties` exige `VOLLMED_DB_PASSWORD`; JWT con `VOLLMED_JWT_SECRET`.
  Roles `ROLE_ADMIN`/`ROLE_RECEPCION`, auditoría, login limitado por IP, ticket WS efímero.
- Frontend React 19 + Vite 8 en `frontend/` (5173, proxy /api y /ws). Tests: **144/144**
  frontend; backend JUnit aparte (MySQL real NO en CI). Suites sin BD: **122/122** JUnit y
  **34/34** `node --test` en `desktop/`.
- Portable **v0.1.1** publicada (2026-11-17, tag + release + CI `release-desktop` OK):
  ZIP 331,2 MB verificado en carpeta limpia. `desktop/scripts/prepare.js` (MariaDB +
  Redis + JRE jlink), workflow `release-desktop.yml` (tags `v*`, Node 22).
  Pendientes menores: CodeQL roto desde 2026-11-09 (preexistente, no bloquea releases),
  ICO multi-imagen, compresión del ZIP, 1 vulnerabilidad moderada de Dependabot.
- Correcciones clave: Security 7 (`createEmptyContext+setContext+saveContext`);
  `ValidacionMedicoActivo` usaba `idPaciente()` en vez de `idMedico()`; JPQL con enum
  como string (no query nativa); `npx vite build` (npm run build falla por tipos);
  Boot 4 no autoconfigura Jackson 2 → usar `tools.jackson...JsonMapper`; la JRE jlink
  necesita `jdk.net` (Lettuce).

## Spec 002 — Caché Redis (CERRADA, v0.1.1)
- `api/specs/002-redis-caching/`. Gateway propio `CacheGateway`/`RedisCacheGateway`
  (Lettuce, nunca lanza, degradado a memoria con `SinCacheGateway`), `SeguridadCacheService`
  (fallback idéntico a v0.1.0), starter `data-redis` como excepción justificada a la
  constitución 1 (registrada en plan §0). Redis sin persistencia (`--save ""`),
  TTL 600 s, binario `zkteco-home/redis-windows` 8.10.3 con SHA-256 propios en
  `prepare.js`, recuperación lazy (sin watchdog).
- Claves: `medicos:listado`, `medicos:detalle:<id>`,
  `disponibilidad:<ESPECIALIDAD>:<fecha local>`, `login:fail:<ip>` + `login:block:<ip>`
  (EX 900, 10 fallos), `ws:ticket:<valor>` (SET NX EX 60).
- QA E2E (T7) verificado en vivo: RF-1 (0 SQL `from medico` en lectura cacheada),
  RF-2 (invalidación instantánea por prefijo), RF-3 (degradado al matar Redis),
  RF-4 (`CACHE RECUPERADA` al relanzar), RF-5 (login fail/block), RF-8 (0 huérfanos),
  RF-9 (`data/` borrada), RF-10 (TTL 544 s observado). Arranque frío: dev 11,7 s /
  ZIP 13,1 s (RNF ≤19 s).

## Deuda conocida (futura spec de hardenización de la caché, NO es la 003)
Auditada 2026-11-17 post-release; ninguna rompe v0.1.1 (requieren caída de Redis en una
microventana o escenario multiusuario que la app no presenta):
1. `estaBloqueado()`: el gateway confunde "clave ausente" con "fallo" (ambos null) → en la
   primera petición tras morir Redis un bloqueo activo se evalúa como no bloqueado.
2. `registrarIntentoFallido()`: caída entre INCR y SET del bloqueo pierde el bloqueo.
3. `incrementar()`: INCR + EXPIRE no atómicos → contador huérfano sin TTL.
4. `invalidarPrefijo()` usa `KEYS` (O(N)); inofensivo con ~4 claves.
5. Un login exitoso borra `login:block:<ip>` (dos usuarios tras un NAT).

## Spec 003 - Emails por SMTP local (EN IMPLEMENTACIÓN, T1–T7-bis cerradas; T8 pendiente)
- `api/specs/003-emails/spec.md` escrita (solo QUÉ/PORQUÉ); plan y tasks alineados con la
  revisión QA.
- Decisiones cerradas con el usuario: (a) tres momentos — agendar, cancelar y recordatorio;
  (b) recordatorio el **día anterior a las 18:00 local** (hora configurable); (c) si el
  email falla, la operación sigue y el envío va a una **cola local** con reintentos mientras
  la app está abierta y al reabrir; (d) contenido = datos de la cita + contacto de ambas
  partes, **sin** motivo ni notas clínicas; (e) si la cita se agenda en la hora del
  recordatorio o después, no hay recordatorio; cancelar tras el recordatorio solo manda
  cancelación.
- **Envío: SMTP contra un servidor de la clínica** (decisión del propietario: stack
  estrictamente local). Se descarta Resend y cualquier SaaS: sin clave de API, sin remitente
  de pruebas y sin límite diario de 100. Consecuencia asumida: sin servidor SMTP no hay
  avisos; quedan en cola.
- **Nombres de código (ratificado)**: dominio en español (`NotificacionConsultaService`,
  `ReglasDeEnvio`, `EnvioEmail`) e infraestructura en inglés (`EmailGateway`,
  `EmailQueueProcessor`, `EmailProperties`); comentarios y textos en español. `AGENTS.md`
  actualizado.
- `Paciente` y `Medico` ya tienen `email` y `telefono` → la feature no cambia el esquema.
- Spec endurecida (**RF-1 a RF-18** + «Definiciones» + apéndice B): asuntos fijos por tipo,
  contenido del correo de cancelación, «vigente» = no cancelada **y futura**, «correo
  configurado» = servidor + remitente + credenciales si se exigen, formato de dirección
  válida, RF-16 prioritario sobre RF-9, clasificación por causa (permanente de destinatario
  vs temporal), entrega = aceptación del servidor, límites fijos (10 por ciclo de 60 s),
  retención de 30 días **solo de filas terminadas**, 7 días naturales fijos para la
  cancelación, consultas antiguas sin recordatorio, hora inexistente por cambio de horario,
  escapado HTML, TLS obligatorio sin degradar a texto plano, log auxiliar, purga sin recrear
  avisos y duplicados por doble clic.
- `plan.md` y `tasks.md` reescritos para SMTP (T1–T8, TDD). Decisiones técnicas: **una
  dependencia**, `spring-boot-starter-mail` (excepción al punto 1 de la constitución, como
  el starter de Redis en la 002); cola persistente en tabla nueva `envios_email` (V10)
  porque la app muere con `taskkill /F`; el recordatorio nace encolado en el agendamiento
  con `enviarDesde` y no requiere escaneo ni `creado_en`; `app.email.enabled=false` por
  defecto (dev y tests nunca envían); servidor, credenciales y remitente en `config.json` →
  env `VOLLMED_EMAIL_*`; envío probado con `JavaMailSender` simulado (sin red); las
  consultas anteriores a v0.2.0 no reciben recordatorio. Release objetivo **v0.2.0**.
- **T1 completada (2026-11-21)**: `spring-boot-starter-mail` en `pom.xml`, migración V10
  (`envios_email`), `EnvioEmail` + `EnvioEmailRepository`, enums `TipoEnvio`/
  `Destinatario`/`EstadoEnvio`/`ResultadoEnvio` y `ReglasDeEnvio` (hora del recordatorio con
  salto de horario, `tocaRecordatorio`, `envioVigente`, `proximoIntento`, `clasificar`,
  `direccionValida`, `escaparHtml`, tope de 10 por ciclo). `ReglasDeEnvioTest`: 21 tests en
  verde. V10 validada contra MariaDB 11.4 real (Flyway rank 10, `ddl-auto=validate` OK) con
  la suite completa: **74/74**. No se pudo usar el MariaDB del puerto 3306 (acceso denegado);
  se levantó una instancia temporal en el puerto 3310 desde `desktop/vendor/mariadb`.
- **T2 completada (2026-11-21)**: `EmailMessage`, `DatosAviso`, `EmailProperties`
  (`app.email.*`, `enabled=false` por defecto), `EmailTemplates` (asuntos fijos, texto +
  HTML, escapado, líneas de contacto/clínica opcionales), `EmailGateway`,
  `SmtpEmailGateway` (TLS obligatorio STARTTLS/SSL, timeouts 10 s, clasificación 5xx
  definitivo / 4xx y conexión temporales) y `UnconfiguredEmailGateway` (enabled=false).
  `EmailTemplatesTest` 13 + `SmtpEmailGatewayTest` 14 en verde; suite sin BD **97/97**;
  contexto Spring validado con BD real; `node --test` 23/23.
  Decisión: el código SMTP (`getReturnCode`) se lee por reflexión porque Angus Mail es
  `runtime` en Maven; así no se añade otra dependencia.
- **T3 completada (2026-11-22)**: `EmailOutbox` (vencidos con `PageRequest` de 10 y
  `JOIN FETCH` de consulta/médico/paciente, guardado y purga de terminadas a 30 días),
  `EmailQueueProcessor` (`@Scheduled` 60 s, primera pasada al arrancar, vigencia, dirección
  inválida, backoff, tope, sin duplicados y errores aislados) y `EmailLog` (una línea por
  intento con los campos de RF-17, sin cuerpo ni credenciales); `@EnableScheduling` en
  `ApiApplication`. `marcarEntregado`/`marcarFallido` cuentan el intento.
  `EmailQueueProcessorTest`: 16 tests; suite sin BD **113/113**; `node --test` **34/34**.
  Decisión: la fecha de cancelación de RF-18 es el `creadoEn` de la fila CANCELACION (la
  tabla `consultas` no guarda cuándo se canceló). No se repitió el contexto Spring con BD:
  el MySQL del 3306 rechaza credenciales (limitación conocida).
- **T4 completada (2026-11-22)**: `NotificacionConsultaService` encola 2 agendamientos + 2
  recordatorios si `tocaRecordatorio`; al cancelar descarta los PENDIENTES de agendamiento y
  recordatorio, y encola 2 cancelaciones solo si la cita aún no pasó. Se llama desde
  `ReservaDeConsultas` tras `save()`/`cancelar()`, dentro de la transacción del controlador,
  y nunca propaga errores. Las direcciones nulas se guardan como `""` para que RF-16 las
  marque fallidas al procesar. `NotificacionConsultaServiceTest`: 8 tests; suite sin BD
  **121/121**; `ReservaDeConsultasTest` verifica el enganche. Sin cambios en datos guardados.
- **T5 completada (2026-11-21, pedida fuera de orden; T4 ya cerrada)**:
  `desktop/lib/email-logica.js` (nuevo, funciones puras `emailPorDefecto`,
  `mezclarConfigEmail`, `variablesEntornoEmail`), bloque `email` en `config.json` (creación
  y migración de configs antiguos sin tocar secretos), `backend.js` pasa `VOLLMED_EMAIL_*`,
  `application-desktop.properties` mapea esos env a `app.email.*`, y sección de correo en
  `desktop/README.md`. `email-config.test.mjs`: 11 tests; `node --test` **34/34**; migración
  y creación verificadas en un directorio temporal. Decisión: se añadió
  `horaRecordatorio` al bloque `email` (el plan no lo listaba) para que T6 pueda adelantar
  la hora sin tocar el jar; `variablesEntornoEmail` solo activa si hay `habilitado`, host y
  remitente (barrera gruesa; la validación completa es del backend), y cualquier cifrado
  desconocido cae en STARTTLS. Decisiones ratificadas y convertidas en regla permanente en
  `AGENTS.md`: lógica pura del shell en `lib/<feature>-logica.js`, bloques de `config.json`
  aditivos y ajustes operativos expuestos por env.
- **T6 completada (2026-11-23)**: QA E2E con SMTP real (`smtp_qa.py` propio con STARTTLS,
  AUTH y rechazo 550) sobre el ZIP v0.1.1 en carpeta limpia y `data/` desde cero. Verificados
  los 16 escenarios del plan (agendar/cancelar/recordatorio, app cerrada, proceso matado,
  servidor caído, 550 sin reintento, dirección inválida local, sin TLS, credenciales mal,
  tope de 10, cita en la hora o después). Evidencias en
  `specs/003-emails/evidencias/t6/` (`escenarios.md`, volcado de `envios_email`, `api.log`,
  `smtp.log` y `.eml` aceptados). **Defecto encontrado y corregido**: Spring envuelve el 550
  en `MailSendException.getMessageExceptions()` sin causa, así que el primer E2E lo tomó por
  temporal; `SmtpEmailGateway.clasificar` ahora recorre esos mensajes y se añadió
  `rechazoPermanenteEnFailedMessages` (SmtpEmailGatewayTest 15/15). Suites al cierre:
  **122/122** JUnit sin BD y **34/34** `node --test`; los 3 `@SpringBootTest` siguen
  fallando por acceso a MySQL local (preexistente, ajeno a la 003).
- **T7 completada (2026-11-23)**: revisión cruzada spec ↔ plan ↔ código. Los 18 RF quedan
  cubiertos por tests y/o el E2E de T6. Correcciones documentales: plan (el perfil desktop
  usa `app.email.enabled=${VOLLMED_EMAIL_ENABLED:false}` y el shell solo manda `true` cuando
  hay servidor y remitente; backoff en `ReglasDeEnvio`/`EnvioEmail`, no en `EmailOutbox`;
  ubicación real de las dos `clasificar`; nota del starter), spec (RF-2 aclara «contactos de
  la otra parte» y el caso de doble clic), `README.md` raíz (tecnología Spring Mail,
  funcionalidad, tabla `app.email.*` y enlace a la 003) y `desktop/README.md` (consultas
  anteriores sin recordatorio, caducidad de cancelaciones a 7 días, doble clic e inspección
  de la cola). `AGENTS.md` y `docs/constitution.md`: Boot 4.1.2, migraciones V1–V10 sin V5 y
  regla híbrida de nombres (se cierra la deriva que arrastraban).
  **Defecto encontrado y corregido**: cancelar dos veces (doble clic o petición repetida)
  reventaba la transacción del controller al chocar con el índice único de `envios_email`
  (500 y sin auditoría). `NotificacionConsultaService` consulta ahora si ya existe el aviso
  de cancelación (`existsByConsultaIdAndTipo`) y no lo duplica; test nuevo
  («cancelar dos veces no duplica», `NotificacionConsultaServiceTest` 9/9). Suites al cierre:
  **123/123** JUnit sin BD y **34/34** `node --test`.
- **T7-bis cerrada (2026-11-26)**: cierre del QA de la spec.
  - **Spec/plan/constitución**: fijados instante de cita pasada (inclusive), hora del
    recordatorio global `HH:mm`, credenciales opcionales pero completas, dirección 254
    inclusiva sin separadores/comillas/control ni etiquetas vacías, contacto = teléfono +
    email, una línea de log por intento/cambio con contador desde 0, cola persistente,
    ciclo de 60 s, formato `dd/mm/aaaa` + 24 h, retención desde `terminado_en`, 7 días
    exclusivos, tope de cola por destinatario, doble clic al agendar sujeto a la regla de
    negocio, rechazo definitivo solo si el 5xx es de `RCPT TO`, y snapshot/vigencia
    (dirección guardada, datos mostrados vigentes). Apéndice B reescrito; constitución
    admite excepciones registradas (Redis 002, correo 003), demos manuales con herramientas
    del sistema y credenciales locales con permisos restringidos (contraseña SMTP en claro
    como excepción consciente).
  - **Código**: `ReglasDeEnvio.direccionValida` rechaza `, ; : " ' < > ( ) [ ] \`, control,
    etiquetas vacías y >254; `SmtpEmailGateway` clasifica 5xx global (`MAIL FROM`, `DATA`,
    relay, cuota) como temporal y solo `RCPT TO` 5xx como definitivo.
  - **Tests**: ambos destinatarios inválidos, RF-5, prioridad RF-16/RF-9, mismo buzón,
    contador sin reinicio, cancelación pasada dentro de 7 días, 5xx global, TLS, cierre sin
    respuesta, límites de dirección, `EmailLogTest`, contrato de V10 y mapeo
    `application-desktop.properties` ↔ `VOLLMED_EMAIL_*`.
  - **Integración MySQL** (`EncoladoEmailIntegrationIT`, `-Dvollmed.it=true`): **4/4** —
    4 filas con FK, índice único, FK impide borrar la consulta y purga >30 días conservando
    recientes y pendientes antiguos. Flyway aplicó V1–V10.
  - **Suspensión real**: proceso suspendido 90 s y reanudado sin reinicio; el ciclo retomó y
    reintentó (`intento` 1 → 2). Evidencia en `evidencias/t7-bis/reanudacion-suspension.md`.
  - **Suites**: **146** JUnit (0 fallos, 4 omitidas = IT desactivada) y **38/38**
    `node --test`.


## Reglas de trabajo
- **El usuario da siempre la orden explícita de crear `plan.md` y `tasks.md`**: ninguno de
  los dos se escribe por iniciativa propia al cerrar una spec; los pide él, igual que el
  paso de implementación. Aplica a cada spec nueva. (Candidato a moverse a `AGENTS.md` como
  regla permanente.)

## Correr la suite completa de backend (los 3 tests @SpringBootTest)
- Necesitan MySQL/MariaDB real con migraciones: definir `VOLLMED_DB_PASSWORD` (y si hace
  falta `VOLLMED_DB_URL`, p.ej. el MariaDB portable del desktop en el puerto 3307) y
  `VOLLMED_JWT_SECRET`, y luego `mvnw test`. Sin esos env vars fallan por "Access denied"
  (limitación conocida, no un bug).
- Resto de la suite sin BD:
  `mvnw test "-Dtest=!ApiApplicationTests,!ConsultaControllerTest,!MedicoRepositoryTest"`.

## Aprendizajes y errores a evitar
- Rutas con espacios/acentos: comillar cada argumento; en Node usar `spawn` con array.
- PowerShell elimina comillas al pasar JSON a `curl.exe`: usar `--data-binary "@archivo"`.
- jsdom/Node 22: importar primero `frontend/test/helpers/dom.mjs`; `cleanup()` en afterEach.
- Mockito: `when()` con método que lanza re-lanza al stubber → usar `doReturn`/`doThrow`;
  stubs `void` con `doThrow`; respuestas consecutivas con `thenReturn(1L, 2L, ...)`.
- Fechas: hora local y `dateUtils.aCadenaLocal()`, nunca `toISOString()` para "hoy".
- Tags: `--follow-tags` NO empuja tags ligeros; empujar el tag explícito.
- `api/mvnw.cmd` sufre churn CRLF por OneDrive: aislado con
  `git update-index --assume-unchanged`.
- El token del credential manager no tiene permiso de Actions y `gh` no está instalado:
  usar la API de GitHub con token para runs/releases.
