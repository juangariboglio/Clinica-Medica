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


## Spec 004 — DevOps: CI, Monitoreo y Docker (EN IMPLEMENTACIÓN, T1-T23 cerradas)
- `api/specs/004-devops/` (`spec.md`, `plan.md`, `tasks.md`). Orden: CI → Monitoreo →
  Docker. Kubernetes/AWS/Terraform/CD/TLS/Prometheus fuera de alcance.
- **CI** (`.github/workflows/ci.yml`, T1–T6): `push`/`pull_request` a `main`,
  `workflow_dispatch`, sin tags `v*`, borradores excluidos, `concurrency` por rama y
  `timeout-minutes: 30` por job. Cuatro jobs: `backend` (MySQL 8.0 service, crea
  `vollmed_api` y `vollmed_api_test`, JDK 17 Temurin, `chmod +x mvnw`, suite + IT de emails),
  `frontend` (Node 22, `npm ci`, globs de test, `npm run build`), `desktop` (Node 22,
  `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, `npm ci`, `node --test`) y `docker` (esqueleto).
  Contrato validado por `api/test/ciWorkflow.test.js` (T1–T5).
  Evidencia T6: `evidencias/ci.md` (PR #27, run 46183379557 en rojo por un test rojo;
  backend/desktop/docker en verde). La protección de `main` se aplica en T20.
- **Monitoreo T7**: `spring-boot-starter-actuator` (excepción a la constitución punto 1,
  registrada en `docs/constitution.md` y en el `pom.xml`) y goal `build-info` en
  `spring-boot-maven-plugin`. Test: `api/test/monitoringConfig.test.js` (5/5).
- **Monitoreo T8**: en `application.properties`, exposición solo `health,info,metrics`,
  discovery off, `show-details`/`show-components=never`, probes off, info sin `env`/`git` y
  con `build`. Tests de T8 en `monitoringConfig.test.js` (7 más). La seguridad de Actuator
  (`/actuator/**` → `404` para lo no expuesto) llega en T11.
- **Monitoreo T9**: `infra/monitoring/DiskSpacePolicy` (función pura, comparación entera con
  `BigInteger` para no desbordar: `libre*100 >= total*minimo`; borde exacto cumple) y
  `MonitoringProperties` (`monitoring.disco.minimo-porcentaje` 1..100 por defecto 10 y
  `monitoring.disco.ruta` por defecto `.`, validados con Jakarta; en
  `application.properties` se alimentan de `MONITORING_DISCO_MINIMO_PORCENTAJE` y
  `MONITORING_DISCO_RUTA`). Tests `DiskSpacePolicyTest` (9) y `MonitoringPropertiesTest` (4).
- **Monitoreo T10**: `DiskSpaceHealthIndicator` (`@Component`, mismo nombre de bean que el
  de Boot para que su autoconfig se retire; una lectura de `FileStore` por consulta, delega
  en `DiskSpacePolicy`, y si no puede medir queda `UP` sin detalles por RNF-11) y
  `management.health.redis.enabled=false` para que Redis nunca cambie el agregado. Tests
  `DiskSpaceHealthIndicatorTest` (6). Boot 4 movió el health a
  `org.springframework.boot.health.contributor.*`.
- **Monitoreo T11**: `ConfigurationSecurity` ordena health público → info/metrics solo
  `ROLE_ADMIN` → `/actuator/**` `permitAll` (lo no expuesto lo resuelve el mapeo con `404`);
  `SecurityFilter.shouldNotFilter` ignora `/actuator/health` (token inválido no altera).
  `ActuatorSecurityTest` (6, `@SpringBootTest` + MockMvc): 401 anónimo, 403 RECEPCION, 200
  ADMIN, 404 anónimo en no expuestos, health exacto y con token inválido.
- **Monitoreo T12**: `ActuatorMetricsInfoTest` (2, `@SpringBootTest` con puerto aleatorio):
  `/actuator/info` solo trae `build` (nombre, versión y `time` ISO-8601 UTC; sin `git`/`env`/
  `java`) y `http.server.requests` etiqueta la ruta desconocida como `NOT_FOUND` (sin la URL
  literal ni IDs). **Dos ajustes que descubrió el test real:**
  (a) el dispatch de error de un 404 volvía a pasar por la cadena y daba `401`; se agregó
  `permitAll` a `/error` (RF-12);
  (b) el handler estático `/**` de Boot hacía que Micrometer etiquetara `/**`; se puso
  `spring.web.resources.add-mappings=false` (la API no sirve estáticos; el frontend va en
  Nginx y Springdoc mantiene sus propios handlers).
- **Monitoreo T13**: `evidencias/monitoring.md` con la matriz real (jar + MariaDB portable
  3310, Java 17, Windows, sin Docker ni Redis). Salud: **200 UP** sano; **503 DOWN** sin
  MySQL en **30,4 s** (es el `connectionTimeout` de Hikari: el `HEALTHCHECK` de T14 debe
  tolerarlo); **200 UP** sin Redis (`6379` cerrado); **200 UP** con token inválido; **503
  DOWN** con umbral 90 y 45,85 % libre en `C:` (no había `tmpfs`; la receta Linux con
  `dd` dentro de un `tmpfs` de 1 MB queda transcripta). Info/metrics: **401** anónimo,
  **403** RECEPCION, **200** ADMIN; `/actuator/env` y `/actuator/beans` dan **404**;
  ruta inexistente con JWT da **404** (anónima sigue **401**). `build.time` es
  `1980-02-01T00:00:00Z`: timestamp reproducible por defecto de Boot 4 (ISO-8601 UTC
  válido); para fecha real, fijar `project.build.outputTimestamp` en T23. El seed de
  demo es T18, así que se insertaron dos usuarios con hash bcrypt de `Vollmed2026!`.
- **Docker T14**: `api/Dockerfile` multi-stage (`maven:3.9-eclipse-temurin-17` →
  `eclipse-temurin:17-jre-alpine`), usuario/grupo `vollmed` **10001:10001**, `VOLUME
  ["/app/data"]`, `ENV MONITORING_DISCO_RUTA=/app/data`, `EXPOSE ${API_PORT:-8080}`,
  `ENTRYPOINT java -jar /app/app.jar` y `api/.dockerignore` (target/, .env, specs/,
  frontend/node_modules). Decisiones: `ENV SERVER_PORT=8080` para que el puerto real y el
  healthcheck coincidan (Compose lo mapeará desde `API_PORT` en T17); `HEALTHCHECK
  --interval=30s --timeout=40s --start-period=60s --retries=3` con `wget -q --spider`,
  timeout > 30 s porque el health con MySQL caído tarda 30,4 s (T13) — la brecha de 2 s de
  RNF-11 sigue pendiente; **sin `--tries`** (el busybox wget de Alpine no lo soporta).
  Contrato en `test/dockerfile.test.js` (9). **Este host no tiene Docker, podman ni
  distro WSL**, así que `docker build` y `docker run --entrypoint id` no se pudieron
  ejecutar: quedan para el job `docker` de T20/CI.
- **Docker T15**: `api/frontend/Dockerfile` (`node:22-alpine` → `nginxinc/nginx-unprivileged:1.27-alpine`,
  `npm ci && npm run build`, `USER 101`, `EXPOSE 8080`) y `api/frontend/nginx.conf` copiado como
  `/etc/nginx/templates/default.conf.template` con `ENV API_PORT=8080`: el entrypoint de la
  imagen (trae `20-envsubst-on-templates.sh`; `/etc/nginx` es del UID 101 con `g+w`) expande
  `${API_PORT}` al arrancar. Ojo: no fijar el puerto de la API en el `proxy_pass`; así
  `API_PORT` sigue siendo configurable (RF-16). Nginx: `listen 8080`, `server_tokens off`,
  SPA con `try_files $uri $uri/ /index.html`, `/api/` con barra final en `proxy_pass`
  (quita el prefijo), `/ws` con `Upgrade`/`Connection`, `proxy_buffering off`, 1 h y
  `X-Forwarded-*`; timeouts de API 5s/60s. Contrato: `test/nginxConfig.test.js` (9).
  Sin Docker en el host: ruta profunda, `/api/login` y handshake `/ws` reales quedan para
  T20/CI; el etiquetado `<version>` + `estable` de RF-23 es de T19/T20.
- **Docker T16**: en la raíz, `docker-compose.yml` (`name: vollmed`) con `db` (`mysql:8.0`) y
  `redis` (`redis:7-alpine`) en la red `vollmed_internal`, sin `ports:`, con healthchecks
  (`mysqladmin ping` / `redis-cli … ping | grep PONG`) y volúmenes declarados
  `vollmed_mysql_data` y `vollmed_api_data` (este último se monta en T17). `.env.example` con
  las 8 obligatorias **vacías** y `WEB_PORT`/`API_PORT`/`DB_PORT`/`REDIS_PORT` con defaults;
  `.gitignore` con `.env`, `.env.*` y `!.env.example`. Decisiones: `MYSQL_TCP_PORT=${DB_PORT}`
  y `--port ${REDIS_PORT}` para que los puertos internos sean configurables sin publicarlos;
  Redis sin persistencia (`--save ""`, `--appendonly "no"` — la `no` va entre comillas porque
  un YAML 1.1 la lee como booleano); `${VAR:?falta …}` ya en las 5 variables que consumen
  db/redis (las 3 `VOLLMED_*` se cablean en T17 y T19 valida las 8). Contrato:
  `test/composeEnv.test.js` (10). Sin Docker: `docker compose up db redis` y
  `docker compose config` reales quedan para T20; el YAML se validó localmente con PyYAML.
- **Docker T17**: `api` y `web` en el compose. `api` usa `SPRING_PROFILES_ACTIVE=production`
  (es el perfil que mapea `WEBSOCKET_ALLOWED_ORIGINS` y exige `VOLLMED_JWT_SECRET`), con
  `DATASOURCE_URL=jdbc:mysql://db:${DB_PORT}/${MYSQL_DATABASE}`, `DATASOURCE_USERNAME/PASSWORD`
  desde `VOLLMED_DB_*` (así el `.env` sigue teniendo 8 variables), `SERVER_PORT=${API_PORT}`,
  `MONITORING_DISCO_RUTA=/app/data`, volumen `vollmed_api_data:/app/data`,
  `restart: on-failure:3` y `depends_on` db/redis `service_healthy`. Se habilitó la cache de la
  002 contra el Redis del compose (`APP_CACHE_ENABLED=true`, `SPRING_DATA_REDIS_HOST/PORT/
  PASSWORD`, timeouts 2s). `web` compila `./api/frontend`, recibe `API_PORT` para la plantilla
  de Nginx, espera `api` healthy y publica **solo** `127.0.0.1:${WEB_PORT:-8080}:8080`. `TZ`
  en los cuatro servicios (`${TZ:-UTC}`) y `TZ=UTC` en `.env.example`. Decisión a vigilar: el
  perfil production fija `sslMode=REQUIRED`; el MySQL 8 oficial genera certificados propios,
  pero si el arranque fallara por TLS, la alternativa es quitar ese requisito o usar el perfil
  desktop. Contrato: `test/composeServices.test.js` (11). Sin Docker: `up`, Flyway y
  `curl /api/...` reales quedan para T20/CI; YAML validado con PyYAML.
- **Docker T18**: servicio `seed` (`mysql:8.0`) en `profiles: ["demo"]`, sin puertos ni
  `restart`, en `vollmed_internal` y con `depends_on: db` **y `api`** `service_healthy`:
  esperar solo a db (como decía el diagrama del plan) haría que el INSERT compita con Flyway.
  `MYSQL_PWD` toma
  `MYSQL_ROOT_PASSWORD`; `SEED_LOGIN`/`SEED_PASSWORD_HASH` usan `${VAR:-}` **vacío**: no
  pueden usar `${VAR:?}` porque Compose interpola aunque el perfil no esté activo y sin demo el
  compose debe seguir funcionando. El script (`/bin/sh -c`) sale con 0 si falta cualquiera de
  las dos; si están, ejecuta `INSERT ... SELECT ... FROM DUAL WHERE NOT EXISTS (login)` con
  `ROLE_ADMIN` y termina. Las variables del script van como `$${VAR}` para que las expanda el
  shell del contenedor y no Compose; el hash bcrypt conserva sus `$`. `.env.example` documenta
  `htpasswd -bnBC 10 "" 'TuClave'` y el escape `$$`; el README explica `--profile demo`.
  Contrato: `test/composeSeed.test.js` (9). Sin Docker no se probó el login real ni la
  idempotencia contra MySQL: queda para T20/CI.
- **Docker T19**: validación final del compose. Las 8 obligatorias están una o más veces con
  `${VAR:?falta VAR}` y ninguna con `:-`; `MYSQL_DATABASE` sigue apareciendo sin `:?` dentro de
  `DATASOURCE_URL`, pero db/seed ya abortan nombrándola. `WEB_PORT` es opcional con 8080 y solo
  `web` publica `127.0.0.1:${WEB_PORT:-8080}:8080`; `API_PORT`/`DB_PORT`/`REDIS_PORT` mantienen
  sus defaults internos. `api` y `web` ahora llevan `image: vollmed/api:0.3.0` y
  `vollmed/web:0.3.0` (Compose etiqueta al construir) y el README documenta `docker tag …:estable`
  y qué error da Docker si `WEB_PORT` está ocupado (`port is already allocated`). Contrato:
  `test/composeValidation.test.js` (9). Sin Docker no se ejecutó `docker compose config` ni el
  build, no se creó la etiqueta `estable` y no se provocó el puerto ocupado: T20/CI lo verifica.
- **CI T20 (cerrado)**: job `docker` con `needs: [backend, frontend, desktop]`; genera un `.env`
  ficticio **con valores**, `docker compose config -q`, build amd64 y etiqueta
  `vollmed/api:0.3.0`/`vollmed/web:0.3.0` como `estable`. Sin login, push ni `secrets.*`.
  El runner rechaza `docker compose build --platform`; se usa
  `DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose build`. Run real
  [46723586132](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46723586132) en verde.
  `main` protegida por API: `backend`, `frontend`, `desktop`, `docker`, `strict`, admins, sin
  force-push ni borrado, 0 aprobaciones pero PR obligatorio. Ya no hay push directo a `main`.
- **Docs T21**: README raíz con requisitos (Engine 24+/Desktop WSL2, Compose v2), `.env`
  (`cp .env.example .env`, `chmod 600`, 8 obligatorias, no versionado), `up -d --build`, tabla
  de puertos (solo `web`), perfil `demo`, `htpasswd`/escape `$$`, etiquetas, puerto ocupado,
  `down` vs `down -v` y diagnóstico (`ps`, `logs`, `/actuator/health`, `on-failure:3` =
  3 reintentos/4 arranques). Contrato: `test/operacionDocs.test.js` (6).
- **QA Docker T22 (cerrado)**: `evidencias/docker.md` recoge el run real
  [46730776889](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46730776889)
  del workflow manual `docker-qa`: 10 comprobaciones en verde (up, Flyway V1-V10, login demo,
  persistencia `down`/`up`, `down -v`, puertos, `0600`, secretos, tags y health). El host local
  sigue sin Docker, pero el runner lo ejecuta. El primer run
  ([46729500253](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46729500253)) dio 401
  por el **bug del seed**: un `command` escalar multilínea se divide y `sh -c` solo recibe `set`;
  ahora es una lista de un elemento (PR #29). Contrato: `test/dockerEvidence.test.js` y
  `test/dockerQaWorkflow.test.js`.
- **Release T23 (cerrada)**: `v0.3.0` publicada (tag `v0.3.0`, release con
  `ClinicaMedicaVollmed-0.3.0-win-x64.zip`, run
  [46724059565](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46724059565) en verde).
  Versión sincronizada en `api/pom.xml`, `desktop/package.json` y lock; el jar pasa a
  `api-0.3.0.jar` y hay que actualizar `desktop/scripts/prepare.js` y `desktop/lib/config.js`.
  Para publicar hubo que arreglar `npm run build`: faltaban `@types/react`, `@types/react-dom`
  y `allowJs` en el tsconfig. **Pendiente:** QA manual del ZIP en una sesión de escritorio.
  `--follow-tags` no empuja tags ligeros: usar `git push origin v0.3.0`.
- **README de releases (2026-12-01)**: decisión del usuario, aplicada a las cuatro releases
  (`v0.1.0`, `v0.1.1`, `v0.2.0`, `v0.3.0`): la descripción pasa a ser un README con «Qué
  agrega» y «Cómo se usa», y se adjunta el mismo texto como asset `README.md` (el ZIP se
  conserva). El changelog automático previo queda dentro de un `<details>` al final.
  Publicado por API y verificado por hash (cuerpo y asset idénticos byte a byte). Los README
  fuente están en el temporal de la sesión, **no** en el repo.
- **Seguridad (2026-12-03, rama `fix/seguridad-dependencias`)**: las 22 alertas de
  Dependabot eran `tar@7.5.22` (20) y `minimatch@10.2.6` (2), solo build de
  electron-builder. Se cerraron con `overrides` en `desktop/package.json`: `tar@8.1.2`,
  `minimatch@^9` y `minimatch@^10` → `11.0.10`. `npm audit` también destapó
  `http-proxy-middleware@3.0.10` (alta, **sí va en el ZIP**) → 3.0.11 y
  `cross-spawn@7.0.6` (crítica, dev) → 7.1.2. Ambos audits en **0**. `npm run dist`
  verificado con tar 8 (ZIP 348.616.300 B, 980 entradas). Los overrides no se aplican
  sobre un lock viejo: regenerar `package-lock.json` desde cero.
- Dependabot: se añadió `/desktop`, `docker-compose` y los dos `Dockerfile`, y se
  activaron las actualizaciones automáticas (antes desactivadas). CI ejecuta
  `npm audit --audit-level=high` en frontend y escritorio. CodeQL seguirá fallando:
  repo privado sin GHAS (403 y secret scanning 404); no es check obligatorio.
  Evidencia en `docs/seguridad.md`.
- **Suite completa local**: se levantó el MariaDB portable en el puerto 3310 con datadir
  temporal (`mysql_install_db.exe`, root `t11`); con `VOLLMED_DB_*`,
  `SPRING_DATASOURCE_URL` (para el perfil `test`) y
  `SPRING_JPA_DATABASE_PLATFORM=org.hibernate.dialect.MariaDBDialect` corre **173/173**.
  Sin el dialecto explícito, Hibernate 7 no detecta MariaDB vía el conector MySQL.
- `node --test` desde `api/`: **268/268**; `desktop/`: **38/38**.

## Spec 005 — Mantenimiento operativo (SPEC/PLAN/TASKS LISTOS, sin implementar)
- `api/specs/005-mantenimiento/`: 31 RF, 12 RNF, 39 tareas + T0. Entrega Docker en
  servidor de la clínica; el proveedor gestiona todo. Portable y staging **fuera de alcance**.
- Decisiones: backup local con ACL + USB cifrado 7-Zip AES-256 (`OPS_BACKUP_PASSWORD`);
  health cada 5 min por Tarea programada consultando el health dentro de la red Docker;
  alertas por SMTP propio (`operacion.json` + `OPS_SMTP_PASSWORD`); `update.ps1` con
  rollback automático y `APP_VERSION` parametrizada en `docker-compose.yml`.
- Lógica pura en PowerShell (`ops/lib/*.psm1`) testeada con `node --test` vía
  `ops/tests/harness.mjs`; sin Pester. Evidencias requieren VM Windows con Docker.
- T0 cerró los hallazgos QA (contradicciones RF/RNF, casos límite y alcance). La
  constitución no se modifica: la excepción del backup local está en RNF-6.
- Pendiente: T34–T39 son validación manual en el servidor (Docker, 7-Zip, USB y
  SMTP reales; RNF-11) y están documentadas en
  `docs/operacion/pendientes-validacion.md`. T1 a T33 cerradas
  (estructura, documentación, puente de tests, lógica pura, backup completo con
  dump, cifrado, USB, retención, estado y lock, restore verificado, chequeo de
  salud, alertas por correo, resumen diario, tareas programadas y versión
  parametrizada, validación/despliegue del update con rollback y registro de
  versiones; 143 tests en verde).
- CI (T33, RNF-12): el job `desktop` de `ci.yml` ejecuta
  `node --test "tests/**/*.test.mjs" "tests/**/*.test.js"` con
  `working-directory: ops`. No hay job nuevo ni setup extra: `ubuntu-latest`
  trae `pwsh` y el harness lo usa. Los globs cubren también los `docs-*.test.js`
  y `structure.test.js`, que el patrón solo-`.mjs` dejaba fuera (109 vs 143).
  Un test fallido hace que el paso y el job terminen en rojo.
- `ops/log-rotate.ps1` (T32, RF-23/24): a las 00:15 archiva el día anterior de
  `api`, `db`, `redis` y `web` con `docker compose logs --no-color --since 24h`,
  comprime en memoria con `System.IO.Compression.GZipStream` (UTF-8, sin depender
  de `gzip`) y escribe `logs/servicios/AAAA-MM-DD-<servicio>.log.gz` de forma
  atómica. Si el archivo ya existe no lo re-comprime. `Get-LogArchivePlan` calcula
  el plan y borra los archivados de más de 90 días sin tocar el día en curso.
  `ops.log` solo registra nombres/tamaños, nunca contenido ni credenciales.
- `docker-compose.yml` (T31, RF-23): `api`, `db`, `redis` y `web` usan
  `logging: json-file` con `max-size: "10m"` y `max-file: "3"`; el log vivo
  queda acotado a 30 MB por servicio y `ops/log-rotate.ps1` (T32) hará el
  archivo diario a host con retención de 90 días. El YAML se validó con el
  parser de Python; `docker compose config` queda para la VM/CI.
- `ops/update.ps1` (T30, RF-22): tras cada intento de despliegue agrega una fila
  a `docs/operacion/registro-versiones.md` con fecha, anterior, nueva, resultado
  (`OK`/`ROLLBACK`/`FALLIDO`), hora de cierre, responsable y notas. La lógica pura
  `Add-VersionLogRow` conserva cabecera/reglas, inserta al final de la tabla y
  escapa `|` y saltos de línea. Las notas nunca incluyen claves ni secretos.
- `ops/update.ps1` (T29, RF-19/20/21): tras `up` espera health 5 min y ejecuta
  smoke real contra `smoke.baseUrl`: `POST /api/login` (`OPS_SMOKE_USER` +
  `OPS_SMOKE_PASSWORD`, usuario también en `operacion.json`) y `GET /api/consultas`
  con `Bearer`. Si health o smoke falla, vuelve a la etiqueta anterior con su
  propia espera; `Get-UpdateOutcome` decide `OK`/`ROLLBACK`/`FALLIDO`; si el
  rollback tampoco llega a UP, envía alerta SMTP (`alertTo`), registra `FALLIDO`
  y deriva al restore del runbook. La versión nueva solo se escribe en `.env`
  cuando el smoke pasa. Faltar credenciales de smoke aborta antes del backup.
- `ops/update.ps1` (T28, RF-17/18): exige `-Version` y `-Responsable`, compara
  contra la desplegada (`estado-deploy.json`, si no `APP_VERSION` del `.env`),
  rechaza formato inválido y downgrade, hace no-op con la misma versión y aborta
  si falta `vollmed/api:<v>` o `vollmed/web:<v>` (docker image inspect) antes del
  backup. Tras validar: lock compartido, backup `pre-update` con `-LockHeld`,
  `compose up -d --no-build` con `APP_VERSION`, health en 5 min y persistencia
  de la etiqueta. Rollback/smoke llegan en T29.
- Lógica pura del update en `version-logic.psm1`: `Get-UpdateDecision`
  (`actualizar`/`noop`/`abortar`) y `Set-DotEnvValue` (reemplaza solo la clave,
  conserva el resto y los saltos de línea).
- `APP_VERSION` (T27, RF-17..19): `docker-compose.yml` usa
  `vollmed/api:${APP_VERSION:?falta APP_VERSION}` y lo mismo para `web`; sin la
  variable Compose aborta. `.env.example` documenta `APP_VERSION=0.4.0` como
  valor de ejemplo (la versión real la decide el usuario). `ci.yml` y
  `docker-qa.yml` fijan `APP_VERSION=0.4.0` en su `.env` efímero para que
  `docker compose config/build` y las etiquetas del QA sigan funcionando.
- Versión 0.4.0: sincronizada en `api/pom.xml`, `desktop/package.json` y lock,
  `ci.yml`, `docker-qa.yml` y `desktop/README.md`; el jar pasa a
  `api-0.4.0.jar` (`desktop/scripts/prepare.js` y `desktop/lib/config.js`). Los
  tests de `api/test` que fijaban 0.3.0 se actualizaron y ahora el compose se
  valida contra `${APP_VERSION}` (antes estaban en rojo por T27).
- `ops/install-tasks.ps1` (T26, RF-1/10/14/23): registra con `schtasks /Create
  /F` las tareas `ClinicaMedica\Backup` (diaria, `schedule.backupTime`),
  `Health` (cada 5 min desde 00:02), `LogRotation` (diaria 00:15) y `Summary`
  (diaria, `schedule.summaryTime`) como `SYSTEM` con privilegios altos.
  `Get-OpsTaskPlan` y `Get-SchTasksCommandLine` en `common.psm1`; `/F` hace la
  instalación idempotente. Health arranca a las 00:02 para no coincidir con el
  resumen de las 08:00. Si `log-rotate.ps1` aún no existe avisa y registra igual.
- `ops/health-check.ps1` (T25, RF-14/16): resumen diario a la hora
  `schedule.summaryTime` (08:00 por defecto) con salud, último backup
  (`estado-backup.json`, resultado y frescura de 24 h), disco, respuestas 5xx
  del día desde `compose logs api` y correos `PENDIENTE` de `envios_email` por
  SQL; si la base no responde informa "no disponible" y envía el resto.
  `ultimoResumen` en `estado-salud.json` evita duplicados y permite reintentar
  si falla el envío. El resumen va a `mail.to` y las alertas a `mail.alertTo`,
  con SMTP de `operacion.json` y contraseña solo en `OPS_SMTP_PASSWORD`.
- `ops/health-check.ps1` (T24, RF-11..13/15): estado atómico en
  `ops/estado-salud.json` con `Get-NextAlertState` (3 fallos, un correo por
  ciclo, reenvío cada 6 h, recuperación) y correo SMTP con `operacion.json` +
  `OPS_SMTP_PASSWORD`. Si el envío falla se registra y se conserva el estado
  anterior para reintentar en el próximo ciclo; el exit sigue dependiendo solo
  de la salud.
- `ops/health-check.ps1` (T23, RF-10): health dentro de la red con
  `compose exec -T api wget`, disco del host de `backupDir` al 15 % y estado de
  `db`/`api`/`web` con `compose ps --format json`; sin lock, sale 0 si todo está
  bien y 1 registrando los componentes afectados. `ConvertFrom-ContainerHealth`
  traduce el código de salida de wget (0 = 2xx) para no marcar UNKNOWN.
- `ops/restore.ps1` (T22): lock compartido con backup/update; verifica `7z t` y
  el SHA-256 del `db.sql` extraído contra `db.sql.sha256`; si hay tablas con
  datos exige `-Confirm` y crea backup `pre-restore`; detiene `api`/`web`
  dejando `db`, importa solo la base por stdin con `MYSQL_PWD`, arranca con
  `up -d --no-build`, espera health 5 min y valida login `/api/login` con
  `OPS_SMOKE_USER`/`OPS_SMOKE_PASSWORD`. No toca `.env` ni
  `docker-compose.yml`. `backup.ps1` acepta `-LockHeld` para ese backup previo.
- `ops/backup.ps1` (T21): lock `ops/.lock` con vencimiento de 2 h liberado en
  `finally`; `ops/estado-backup.json` con último intento/éxito y resultado;
  retención 7/4/12 en local y USB, borrando el `.7z` pareja y los inválidos solo
  tras 24 h. Los módulos importan `common.psm1` **sin `-Force`** para no borrar
  sus exports globales al cargar `backup-logic`.
- `ops/lib/`: `common.psm1` (lock/JSON), `backup-logic.psm1` (nombre,
  validación, retención 7/4/12, frescura), `health-logic.psm1` (disco, health,
  alertas, resumen), `logs-logic.psm1` (rotación) y `version-logic.psm1`
  (semver y rollback). Tests con `node --test` vía `ops/tests/harness.mjs`
  (usa `pwsh` o, si falta, `powershell`).
- `ops/operacion.example.json` sin secretos ni umbrales y `ops/README.md` con
  requisitos, variables `OPS_*` y ejecución manual.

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
