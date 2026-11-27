# Tasks 003 — Notificaciones por email de las consultas

Orden de ejecución (spec revisada, RF-1 a RF-18). Cada tarea empieza por sus tests (TDD),
termina en verde y se marca como `[x]`. Se va una por una: no se empieza la siguiente sin
la orden explícita del usuario.

- [x] **T1 — Dependencia, migración, entidad y reglas puras**
  `spring-boot-starter-mail` en `pom.xml`; `V10__create-table-envios-email.sql` (tabla
  `envios_email` con índice único `(consulta_id, tipo, destinatario)` e índice
  `(estado, proximo_intento)`), `EnvioEmail`, `EnvioEmailRepository`, enums
  `TipoEnvio`/`Destinatario`/`EstadoEnvio` y `ReglasDeEnvio` (`horaRecordatorio` con el
  salto de horario, `tocaRecordatorio` incluida la hora exacta, `envioVigente` con los 7
  días naturales de la cancelación y la cita pasada, `proximoIntento`, `clasificar`,
  `direccionValida` según la spec, `escaparHtml`, control de 10 por ciclo). Tests
  `ReglasDeEnvioTest` primero.
  **RF: 3, 4, 7 (backoff), 8, 13, 16 (validación), 18, RNF.**

- [x] **T2 — Plantillas y pasarela SMTP**
  `EmailTemplates` (asuntos fijos por tipo; texto + HTML equivalentes; UTF-8; nombres
  escapados; datos del otro participante vigentes al enviar; clínica opcional; sin motivo
  ni datos clínicos), `EmailGateway` + `SmtpEmailGateway` (TLS obligatorio, STARTTLS o SSL,
  sin degradar a texto plano) + `UnconfiguredEmailGateway` (sin servidor/remitente/
  credenciales = temporal) y `EmailProperties`. Tests `EmailTemplatesTest` y
  `SmtpEmailGatewayTest` con `JavaMailSender` simulado y excepciones de Jakarta Mail
  (conexión, autenticación, timeout, 5xx de destinatario vs 4xx, composición).
  **RF: 1, 2, 9, 11, 13, 15.**

- [x] **T3 — Cola y procesador**
  `EmailOutbox` (selección de vencidos con tope de 10 por ciclo, vigencia, backoff,
  estados, purga solo de terminadas a 30 días) y `EmailQueueProcessor` (`@Scheduled` 60 s,
  primera pasada al arrancar y tras reanudar), `@EnableScheduling`. Tests
  `EmailQueueProcessorTest` (aceptación, rechazo permanente, errores de conexión,
  reintento temporal, tope, purga, sin duplicados, descarte por vigencia y caducidad, ambos
  destinatarios inválidos, fallo de log que no interrumpe).
  **RF: 6, 7, 8, 10, 12, 13, 16, 17, 18, RNF.**

- [x] **T4 — Encolado desde la reserva y la cancelación**
  `NotificacionConsultaService` + llamada desde `ReservaDeConsultas`: al agendar, 4 filas
  (o 2 si la hora del recordatorio ya pasó); al cancelar, descartar no entregadas y encolar
  2 cancelaciones (una cita ya pasada solo registra la cancelación, no envía). Tests con
  Mockito, incluido que un fallo del encolado no rompe la reserva y que no se persiste el
  cuerpo.
  **RF: 1, 2, 3, 4, 5, 14, 16.**

- [x] **T5 — Shell: configuración del servidor de correo**
  `desktop/lib/config.js` (bloque `email` aditivo con `mezclarConfig`), `desktop/lib/backend.js`
  (env `VOLLMED_EMAIL_*`), test `desktop/test/email-config.test.mjs`, sección nueva en
  `desktop/README.md` (host, puerto, cifrado, credenciales, remitente y datos de clínica;
  aviso de que sin servidor no hay envíos).
  **RF: 9, 15.**

- [x] **T6 — QA E2E con SMTP real y modo degradado**
  Agendar → paciente y médico reciben; cancelar → cancelación sin motivo; cancelación
  inmediata → solo cancelación; cancelar una cita pasada → no envía; recordatorio
  adelantando la hora por configuración; app cerrada a esa hora → recordatorio al reabrir;
  equipo suspendido → recordatorio al reanudar; cita agendada en la hora o después → sin
  recordatorio ni tras reiniciar; servidor caído → pendiente y sale al volver; rechazo
  permanente (buzón inexistente) → fallido sin reintento; dirección inválida local →
  fallido sin conectar; servidor sin TLS o credenciales incorrectas → queda en cola y sale
  al corregir; tope de 10 por ciclo; `data/` borrada desde cero; ZIP en carpeta limpia.
  Revisar `data/logs/api.log` (una línea por intento) y la tabla `envios_email`. Guardar
  evidencia (capturas o fragmentos de log) en la carpeta de la spec.
  **Cubre los criterios de finalización de la spec (demo y RF).**

- [x] **T7 — Cierre documental**
  Revisión cruzada spec ↔ plan ↔ código (como el QA de la 002) y actualización de
  `MEMORY.md` y del README.
  **Cubre los criterios de finalización (documentación).**

- [x] **T7-bis — Cierre de los hallazgos del QA de la spec**
  Resolver, con TDD cuando toque código, todo lo detectado en la revisión QA de `spec.md`
  (no se renumera T8). Decisiones con el usuario antes de tocar comportamiento dudoso.
  - **Ambigüedades**: instante exacto de «consulta pasada» (RF-3/8/12); formato, rango y
    ámbito de la hora del recordatorio; cómo se decide que el servidor exige credenciales;
    dirección válida aplicada al remitente y límite de 254 inclusivo; qué campos se escapan
    al HTML y qué es «datos de contacto»; definición de «no responde»; semántica del
    contador y de la fecha en RF-17; una o dos líneas de log por intento/cambio; durabilidad
    de la «cola local»; remisión al ciclo de 60 s; formato de fecha/hora de los asuntos;
    desde cuándo se cuentan los 30 días de retención.
  - **Contradicciones**: snapshot frente a datos vigentes (baja del médico); credenciales en
    «correo configurado» (definición/RF-9/RF-15); campos del log en RF-10 frente a RF-17;
    límite exacto de los 7 días («supera» vs «7 días»); «aviso perdido» con y sin fila;
    tope de cola contado por consulta o por destinatario; doble clic al agendar frente a la
    regla de una consulta por paciente y día; rechazo definitivo de destinatario frente a
    5xx global; Apéndice B obsoleto sobre Boot 4.1.1/AGENTS 3.3.5.
  - **Casos límite**: cancelación pendiente cuya cita pasa antes de los 7 días; hora
    repetida y cambio de zona/reloj con recordatorio pendiente; cambio de la hora del
    recordatorio con avisos ya encolados; 5xx sin destinatario, 3xx y cierre sin respuesta;
    certificado TLS inválido/caducado; entrega incierta tras aceptar y cortar; cambio de
    email del destinatario entre encolado y envío; direcciones con comas, comillas o saltos
    de línea; reapertura tras más de 30 días con pendientes y terminadas; crecimiento del
    log; BD llena al encolar; credenciales con caracteres especiales o cambiadas a mitad
    de la cola.
  - **Constitución** (`docs/constitution.md`): registrar la excepción de
    `spring-boot-starter-mail` (y la de Redis de la 002); definir protección en reposo de la
    contraseña SMTP (punto 5); hacer reproducible el QA sin artefactos externos
    (`smtp_qa.py`, truststore) o documentarlos como parte del proyecto (punto 4); acotar lo
    que la spec delega al plan para que «ni más ni menos» sea comprobable (punto 2); cerrar
    las dudas abiertas que contradicen el punto 7; corregir el Apéndice B.
  - **Tests que faltan**: ambos destinatarios inválidos; RF-5 con recordatorio ya entregado;
    contenido y formato del log de RF-17 y contador que no se reinicia; prioridad RF-16
    sobre RF-9; 5xx global, certificado TLS y cierre sin respuesta; límites de
    `direccionValida` (254 inclusivo, etiquetas vacías, punto final, caracteres prohibidos);
    mapeo real `application-desktop.properties` → `app.email.*`; integración Spring+BD del
    encolado (FK, índice único, rollback); pendientes de citas a más de 30 días que
    sobreviven a la purga y purga sin recrear avisos; reanudación tras suspensión real (no
    `taskkill`); Flyway V10 automatizado; dos destinatarios con el mismo buzón; cambio de
    configuración entre intentos.
  - **Cierre**: actualizar spec, plan, `tasks.md`, `MEMORY.md`, README y la evidencia de T6
    si cambia el comportamiento; suites en verde (JUnit sin BD y `node --test`).
  **Cubre los criterios de finalización (RF, RNF y documentación) antes de la release.**

  **Estado 2026-11-26 (cerrada)**:
  - **Spec/plan/constitución**: cerrados (ambigüedades, contradicciones, casos límite,
    excepciones registradas y Apéndice B).
  - **Código**: `direccionValida` rechaza separadores, comillas, control, etiquetas vacías y
    >254; `SmtpEmailGateway` trata el 5xx global como temporal y solo `RCPT TO` 5xx como
    definitivo.
  - **Tests unitarios**: ambos destinatarios inválidos, RF-5, prioridad RF-16/RF-9, mismo
    buzón, contador que no se reinicia, cancelación pasada dentro de 7 días, 5xx global, TLS,
    cierre sin respuesta, límites de dirección, contenido del log, contrato de V10 y mapeo
    `application-desktop.properties` ↔ `VOLLMED_EMAIL_*`.
  - **Integración real con MySQL** (`EncoladoEmailIntegrationIT`, `-Dvollmed.it=true`):
    4/4 en verde — las 4 filas con FK, índice único, FK impide borrar la consulta, y purga de
    terminados >30 días conservando recientes y pendientes antiguos. Flyway aplicó V1–V10.
  - **Suspensión real**: proceso suspendido 90 s con `NtSuspendProcess` (sin reinicio) y
    reanudado; el ciclo retomó solo y reintentó el aviso (`intento` 1 → 2). Evidencia en
    `evidencias/t7-bis/reanudacion-suspension.md`; T6 queda enlazado.
  - **Suites**: 146 JUnit (0 fallos, 4 omitidas: la IT desactivada) y 38/38 `node --test`.

- [ ] **T8 — Release v0.2.0**
  Versión 0.2.0 en `desktop/package.json`, commit, tag `v0.2.0` empujado explícito,
  verificar el run de CI y el ZIP de la release, QA del ZIP de CI, `MEMORY.md`.
  **Cubre los criterios de finalización (release).**

  **Estado 2026-11-26 (en curso)**: versión 0.2.0 en `desktop/package.json` y
  `package-lock.json`; commit `feat(email): avisos por SMTP local de las consultas (spec 003)`
  rebasado sobre `main`; tag `v0.2.0` empujado. Primer run de CI falló en el test de ESLint
  por la subida de Dependabot a ESLint 10 (ya no lee `.eslintrc.cjs`); corregido en
  `fix(frontend): migrar ESLint a flat config para v10` (`eslint.config.js` + `@eslint/js` y
  `globals`) y tag recolocado. Suites locales: **146** JUnit con 4 omitidas, **38/38**
  desktop y **144/144** frontend. CI `release-desktop` en curso; pendiente verificar el ZIP
  publicado y su QA en carpeta limpia.
