# MEMORY.md

Memoria del proyecto entre sesiones. Máximo ~50 líneas: resume o elimina lo que ya no aporte.

## Estado del proyecto
- Repo `github.com/juangariboglio/Clinica-Medica`, rama `main`. Backend Spring Boot 4.1.2 +
  Security 7 + Hibernate 7 + Java 17 + MySQL (Flyway V1–V9, ddl-auto=validate).
- `application.properties` exige `VOLLMED_DB_PASSWORD`; JWT con `VOLLMED_JWT_SECRET`.
  Roles `ROLE_ADMIN`/`ROLE_RECEPCION`, auditoría, login limitado por IP, ticket WS efímero.
- Frontend React 19 + Vite 8 en `frontend/` (5173, proxy /api y /ws). Tests: 144/144
  frontend y backend (JUnit; MySQL real NO en CI).
- Portable v0.1.0 publicada (F0–F5 cerrados, 2026-11-01): ZIP 319,7 MB, verificado en
  carpeta limpia. `scripts/prepare.js` (MariaDB portable + JRE jlink), workflow
  `release-desktop.yml` (tags `v*`, Node 22, globs en `node --test`, backend tests NO en CI).
  Pendiente menor: ICO multi-imagen, 1 vulnerabilidad moderada de Dependabot.
- Correcciones clave: Security 7 (`createEmptyContext+setContext+saveContext`);
  `ValidacionMedicoActivo` usaba `idPaciente()` en vez de `idMedico()`; JPQL con enum
  como string (no query nativa); `npx vite build` (npm run build falla por tipos).

## Spec 002 — Caché Redis en la versión portable (EN CURSO, sin commitear)
- Carpeta `api/specs/002-redis-caching/` (spec+plan+tasks). Release final: v0.1.1.
- **T1 ✅**: funciones puras en `desktop/lib/cache-logica.js` + 20 tests `node --test`.
- **T2 ✅** (2026-11-10): `infra/cache/` = `CacheGateway` (get/put/incr/NX/GETDEL/prefijo,
  nunca lanza; null/-1 = degradado) + `RedisCacheGateway` (Lettuce, recuperación lazy) +
  `SinCacheGateway` + `SeguridadCacheService` (fallback memoria idéntica a v0.1.0) +
  `ClavesCache`. Starter data-redis en pom (excepción a constitución 1, manda la spec).
  Properties desktop: `app.cache.enabled`, `app.cache.ttl-segundos=600`, `spring.data.redis.*`
  desde env `VOLLMED_*`. 26 tests JUnit, sin Spring/BD/Redis real.
- **T3 ✅** (2026-11-10): 41/41 JUnit. Decisiones con usuario: A1 (nuevo `MedicoService`,
  controller delega; listado/detalle con caché, escrituras invalidan `medicos` y
  `disponibilidad`) y B1 (la clave pasó a `disponibilidad:<ESPECIALIDAD>:<fecha local>`,
  cachea `elegirMedicoAleatorioDisponibleEnLaFecha` en `ReservaDeConsultas`, que ahora usa
  inyección por constructor; crear/cancelar consulta invalida `disponibilidad`).
  Listado solo con paginación por defecto (página 0 sin orden) usa clave fija.
  En la reserva la BD igual se toca (validaciones/save): lo cacheado es la query de
  disponibilidad; RF-1 se demuestra en QA (T7) sobre listado/detalle y esa query.
- **T4 ✅** (2026-11-12): 49/49 JUnit. `AutenticacionService` y `ServicioTicketWebSocket`
  delegan en `SeguridadCacheService` (sin estado propio, inyección por constructor);
  `segundosDeBloqueo()` también delega (Retry-After). El límite de logins y los tickets
  viven ahora SOLO en `SeguridadCacheService`.
- **T5 ✅** (2026-11-12): 23/23 `node --test`. `desktop/lib/cache.js` (arranque/parada de
  redis-server.exe sin bloquear; sin binario = degradado), `config.js` (rutas redis +
  `redis.password` con mezcla v0.1.0 verificada en el `.dev-data` real), `main.js`
  (4 puertos, arranque BD→Redis→API, parada API→web→Redis→BD), `backend.js` (env
  `VOLLMED_*` vía `variablesEntornoCache`, nueva función pura). Arranque real con
  binario → T7 (binario llega en T6).
- **T6 ✅** (2026-11-12): `prepare.js` descarga Redis 8.10.3 (blobs del tag inmutable
  `zkteco-home/redis-windows`, URLs raw.githubusercontent) con SHA-256 propios
  verificados (server `739130c0...`, cli `84f65777...`, conf `74d916aa...`); nueva
  `ensureRedis()` idempotente + `smokeTestRedis()` (arranca con args de la app, PING
  TCP, shutdown nosave); secciones renumeradas (Redis=3, JRE=4, copia=5, smoke jar=6,
  smoke redis=7, resumen=8). `electron-builder.yml`: extraResources
  `vendor/redis → resources/vendor/redis`. `desktop/README.md`: sección caché
  (origen comunitario, BSD, modo degradado, no persiste, bloqueo de IP se pierde al
  reiniciar, empezar de cero). QA: ejecutado `node scripts/prepare.js` real — descarga
  + verificación + smoke de Redis y del jar OK; idempotente (2ª pasada "ya presente");
  23/23 node --test. Falta: `npm run dist` completo (ZIP) → T7/T8.
- **QA spec 002** (2026-11-12): revisión de 28 puntos; el grupo de CONFLICTOS INTERNOS
  quedó resuelto editando spec/plan: RF-1 acotado con definición de "vigencia" + alcance
  B1 (la reserva toca BD para validaciones), RF-2 "por prefijo" (`medicos:*`,
  `disponibilidad:*`), H2 matizada con la salvedad de RF-10, caso límite de escritura
  alineado, duda abierta cerrada (producto = redis-windows 8.10.3) y apéndice en la spec
  con las piezas "ni más ni menos" ya implementadas; plan §1 corregido
  (`ReservaDeConsultas`, no `DisponibilidadService`) y §7 sin "CacheManager".
  Riesgos futuros (eviction de claves de seguridad, continuidad del estado de login
  entre modos, tickets que cruzan la caída, etc.) quedan APLAZADOS a decisión del
  usuario; los más relevantes: eviction `allkeys-lru` puede expulsar `login:block`
  antes de su TTL, y el switchover Redis↔memoria reinicia el contador de fallos.
- **T7 ✅** (2026-11-15): QA E2E completo con binario real, todo verificado en vivo:
  RF-1 (listado y detalle: 2a lectura 0 SQL `from medico` en api.log; claves
  `medicos:listado`/`medicos:detalle:<id>`; catálogo vacío TAMBIÉN se cachea), RF-2
  (alta/edición invalidan al instante; la re-lectura rellena), RF-3 (redis killed ->
  degradado WARN en api.log, lecturas OK por BD), RF-4 (redis relanzado mismo puerto ->
  "CACHE RECUPERADA", cold reload y re-caché), RF-5 (login:fail:<ip> con EX 900; login
  exitoso borra el contador), RF-8 (parada ordenada con señal de ventana: 0 huérfanos
  repetido en dev y en el ZIP), RF-9 (data/ borrada 2 veces; redis.password regenerada),
  RF-10 (TTL 544 s observado, EX 600). RNF: arranque frío dev 11.7 s / ZIP 13.1 s (≤19).
  ZIP: 329,7 MB, `resources/vendor/redis` con SHA-256 verificado; QA del exe
  empaquetado en carpeta limpia OK (login, 2 lecturas cacheadas, cierre 0 procesos).
  **BUGS ENCONTRADOS Y CORREGIDOS**: (1) `MedicoService` inyectaba
  `com.fasterxml.ObjectMapper` (Jackson 2), que Spring Boot 4 NO autoconfigura ->
  los tests mockeaban y el arranque REAL crasheaba; cambiado a `tools.jackson...JsonMapper`
  (Jackson 3, excepciones unchecked) + MedicoServiceTest actualizado; (2) la JRE jlink
  no incluía `jdk.net` (Lettuce lo usa) -> ClassNotFoundException solo en el ZIP;
  añadido a JLINK_MODULES + guardas en createJre que falla si falta; (3) añadido
  `logging.level.org.hibernate.SQL=DEBUG` a application-desktop.properties (RF-1 era
  "comprobable en logs" pero show-sql=false). Suites: 49/49 JUnit, 23/23 node --test.
- **T8 ✅** (2026-11-17): release **v0.1.1** publicada. Versión 0.1.1 en desktop/package.json,
  commit `5fe89de` (38 ficheros, 49/49 JUnit + 23/23 node --test antes de commitear), tag
  `v0.1.1` empujado explícito (--follow-tags NO empuja tags ligeros). Run
  `release-desktop` de CI: **success**; release con asset
  `ClinicaMedicaVollmed-0.1.1-win-x64.zip` (331,2 MB). QA del ZIP de CI: estructura
  correcta, SHA-256 de redis-server.exe verificado, jre/release contiene jdk.net, E2E
  en carpeta limpia (14,6 s arranque, 2 lecturas cacheadas, cierre 0 procesos).
  **Fallo PREEXISTENTE**: CodeQL falla desde el 9-nov (schedule en commit anterior a
  la spec 002; falla en el paso "analyze" de Java y JavaScript). Investigar aparte:
  no bloquea la release.
- **Estado spec 002**: CERRADA. F0–F5 (v0.1.0) + spec 002 (v0.1.1) en GitHub.
  Pendientes menores: CodeQL (preexistente), ICO multi-imagen, compresión del ZIP,
  1 vulnerabilidad moderada de Dependabot, riesgos futuros del QA de spec (eviction
  de claves de seguridad, switchover Redis↔memoria).
- **Deuda conocida para una futura spec 003 (hardenización de la caché)** — auditada
  2026-11-17 post-release; NINGUNA rompe v0.1.1 (todas requieren caída de Redis en
  una microventana o escenario multiusuario que la app portable no presenta):
  1. `SeguridadCacheService.estaBloqueado()`: el gateway confunde "clave ausente" con
     "fallo de conexión" (ambos = null). En la PRIMERA petición tras morir Redis el
     flag de degradado aún no está marcado -> un bloqueo activo se evalúa como
     "no bloqueado" una vez, sin consultar memoria. Raíz común: gateway traga
     excepciones sin distinguir ausencia de fallo (obtener/guardarSiAusente).
  2. `registrarIntentoFallido()`: fallo parcial a mitad de operación (caída entre el
     INCR del contador y el SET del bloqueo) -> el bloqueo no queda registrado y el
     contador se borra igualmente; la IP con 10 fallos sale sin bloqueo ni contador.
  3. `RedisCacheGateway.incrementar()`: INCR + EXPIRE en dos operaciones, no
     atómico; una caída entre ambas deja el contador SIN TTL (huérfano hasta que
     Redis se reinicia). Usar una operación atómica o SET NX GET estilo contador.
  4. `invalidarPrefijo()` usa `KEYS` (O(N), bloquea Redis al escanear). Inofensivo
     con ~4 claves; escanear con SCAN o mantener el índice si el catálogo crece.
  5. `registrarInicioSesionExitoso()` borra también `login:block:<ip>`: un login
     exitoso desde una IP bloqueada (dos usuarios tras un NAT) limpia el bloqueo de
     toda la IP. Inofensivo con una recepcionista local; revisar si hay multiusuario.

## Correr la suite completa de backend (los 3 tests @SpringBootTest)
- Necesitan MySQL/MariaDB real con migraciones: definir `VOLLMED_DB_PASSWORD` (y si
  hace falta `VOLLMED_DB_URL`, p.ej. el MariaDB portable del desktop arrancado a mano
  en el puerto 3307) y `VOLLMED_JWT_SECRET`, y luego `mvnw test`. Sin esos env vars los
  3 tests @SpringBootTest fallan por "Access denied" (limitación conocida, no un bug).
- Para el resto de la suite sin BD:
  `mvnw test "-Dtest=!ApiApplicationTests,!ConsultaControllerTest,!MedicoRepositoryTest"`.

## Aprendizajes y errores a evitar
- Rutas con espacios/acentos: comillar cada argumento; en Node usar `spawn` con array.
- PowerShell elimina comillas al pasar JSON a `curl.exe`: usar `--data-binary "@archivo"`.
- jsdom/Node 22: importar primero `frontend/test/helpers/dom.mjs`; `cleanup()` en afterEach.
- Mockito: `when()` con método que lanza re-lanza al stubber → usar `doReturn`/`doThrow`;
  stubs `void` con `doThrow`; respuestas consecutivas con `thenReturn(1L, 2L, ...)`.
- Fechas: hora local y `dateUtils.aCadenaLocal()`, nunca `toISOString()` para "hoy".
