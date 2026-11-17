# Tasks 002 — Caché con Redis en la versión portable

Orden de ejecución de las tareas. Cada tarea termina en verde (tests/QA de la tarea)
y se marca como `[x]`. Se va una por una.

- [x] **T1 — Funciones puras del shell y de claves (node --test)**  <!-- 2026-11-09: 19/19 tests verdes -->
  `desktop/test/cache-args.test.mjs`, `desktop/test/cache-config.test.mjs`,
  `desktop/test/claves-cache.test.mjs` + código puro en `desktop/lib/cache-logica.js`
  (`argsRedis`, `mezclarConfig`, `clavesCache.*`). **RF cubiertos: RF-7 y RF-9 (parte
  shell; el arranque real llega en T5)** y contrato de claves de RF-1, RF-5 y RF-6
  (las claves las consumirán el backend en T2-T4).
- [x] **T2 — Gateway de caché en el backend**  <!-- 2026-11-10: 26/26 tests JUnit verdes + 20/20 node --test -->
  `CacheGateway`, `RedisCacheGateway`, `SinCacheGateway`, `SeguridadCacheService`,
  `ClavesCache` en `infra/cache`; starter data-redis en `pom.xml`; properties del
  perfil desktop (`app.redis.*` via env `VOLLMED_REDIS_*`, `app.cache.enabled`,
  TTL 10 min). Tests JUnit: degradación (Redis caído → null sin lanzar),
  recuperación perezosa, invalidación por prefijo, fallback a memoria de la
  seguridad (10 fallos/15 min) y tickets one-use. NOTA: la seguridad (RF-5/RF-6)
  queda implementada en `SeguridadCacheService` pero AUN NO se usa desde
  `AutenticacionService`/`ServicioTicketWebSocket` (eso es T4). Extensión del
  contrato: clave nueva `login:block:<ip>` (bloqueo separado del contador para
  TTLs correctos) — espejada en `cache-logica.js` (tests JS pasan de 19 a 20).
  Cubre RF-1, RF-3, RF-4, RF-10 y la lógica de RF-5/RF-6.
- [x] **T3 — Caché de médicos y disponibilidad**  <!-- 2026-11-10: 41/41 tests JUnit verdes + 20/20 node --test -->
  DECISIONES con el usuario: **A1** (nuevo `MedicoService`, el controller delega) y
  **B1** (la "disponibilidad" cacheable es la lectura real `elegirMedicoAleatorioDisponibleEnLaFecha`,
  por especialidad+fecha — la clave `disponibilidad:<idMedico>:<fecha>` de T1 se
  cambió a `disponibilidad:<ESPECIALIDAD>:<fecha local AAAA-MM-DD>`, espejo en JS
  y Java con tests). Implementado: `MedicoService` nuevo (listar/detalle con
  caché + copias JSON; alta/edición/baja con auditoría e invalidación de
  `medicos` y `disponibilidad`); `MedicoController` delega en el service;
  `ReservaDeConsultas` inyección por constructor + caché de disponibilidad e
  invalidación al crear/cancelar consulta. Listado: solo la paginación por
  defecto (página 0 sin orden, la que pide el frontend portable) usa la clave
  fija `medicos:listado`; otra paginación lee de BD. Tests nuevos:
  `MedicoServiceTest` (10) y `ReservaDeConsultasTest` (5). Cubre RF-1, RF-2
  (y RF-3 comprobado en degradado).
  Decisiones finales A/A/B (2026-11-10): (1) listado solo con paginación por
  defecto cacheada, otras lecturas directas; (2) en la reserva la BD se toca
  igual (lo cacheado es la query de disponibilidad) — documentado en
  `api/MEMORY.md`; (3) nota en MEMORY.md de cómo correr la suite completa con
  MySQL real (`VOLLMED_DB_*`).
- [x] **T4 — Seguridad en Redis con fallback**  <!-- 2026-11-12: 49/49 tests JUnit verdes -->
  Cableado completado: `AutenticacionService` delega `estaBloqueado`/
  `registrarIntentoFallido`/`registrarInicioSesionExitoso`/`segundosDeBloqueo`
  en `SeguridadCacheService` y BORRA su logica en memoria (mapa
  `RegistroIntentos` eliminado); `ServicioTicketWebSocket` delega
  `generar`/`consumir` (sin mapa propio). Ambos pasaron a inyeccion por
  constructor. Contrato de claves con DOS claves por IP: contador
  `login:fail:<ip>` (EX 900 desde el primer fallo) y bloqueo `login:block:<ip>`
  (EX 900 desde el 10º fallo); tickets `ws:ticket:<valor>` (SET NX EX 60,
  consumo con GETDEL). Fallback a memoria automatico en degradado (lo hace
  `SeguridadCacheService`). Tests nuevos: `AutenticacionServiceTest` (5) y
  `ServicioTicketWebSocketTest` (3). Cubre RF-5, RF-6 (y RF-3: degradado =
  comportamiento v0.1.0).
- [x] **T5 — Shell Electron: `lib/cache.js`**  <!-- 2026-11-12: 23/23 node --test + QA dev de ruta degradada y mezcla de config -->
  `lib/cache.js` nuevo (mismo patron que `database.js`): lanza
  `redis-server.exe` con `argsRedis` (puerto dinamico 127.0.0.1, password de
  `config.json`, `--save ""`, dir `data/redis`, maxmemory 128mb), espera
  conexiones 15 s, `stop()` con redis-cli shutdown nosave + taskkill de
  respaldo. **NO bloquea**: si falta el binario o no arranca, devuelve
  `disponible=false` y la app sigue (RF-3). `config.js`: rutas
  `redisVendorDir`/`redisServer`/`redisCli`/`redisDataDir`/`redisLog`,
  `redis.password` aleatoria en config nuevo y mezcla SIN regenerar en config
  existente (v0.1.0 -> v0.1.1, verificada en el `.dev-data` real);
  `main.js`: 4 puertos, arranque MariaDB -> Redis -> API y parada API -> web
  -> Redis -> MariaDB; `backend.js`: env `VOLLMED_*` via funcion pura
  `variablesEntornoCache` (nueva en `cache-logica.js`, testada). QA dev hecho:
  ruta degradada sin binario (no lanza, stop no-op) y mezcla de config real.
  El arranque REAL con binario y cierre sin huerfanos se demuestran en T7
  (el binario llega en T6). Cubre RF-7, RF-8, RF-9.
- [x] **T6 — Empaquetado**: paso Redis en `scripts/prepare.js` (descarga por tag
  8.10.3 + SHA-256 propia), `electron-builder.yml` (extraResources), README (caché,
  licencia, notas). Cubre RF-7 (empaquetado) y RNF de portabilidad.
  <!-- 2026-11-12: preparado con binario real descargado y verificado -->
- [x] **T7 — QA de RF de ciclo de vida (E2E)**: lectura repetida sin tocar BD en
  log; matar Redis a mitad de sesión y recuperar sin reiniciar; borrar `data/`;
  estructura dentro del ZIP en carpeta limpia; tiempos/patrones RNF. NOTA (T3):
  RF-1 se demuestra en los LOGS sobre el listado/detalle de médicos y la query
  de disponibilidad de la reserva (no sobre "el POST de consulta entero": en
  ese flujo la BD se usa para validaciones y guardado, es decisión de la spec). Cubre RF-1/3/4/
  7/8/9 (criterios de finalización).
  <!-- 2026-11-15: QA completo con binario real; 2 bugs encontrados y corregidos
  (ObjectMapper Jackson 2→JsonMapper Jackson 3 en MedicoService; falta jdk.net en
  la JRE jlink) + logging.level.org.hibernate.SQL=DEBUG en perfil desktop (RF-1
  "comprobable en logs" exigia trazas de SQL). Ver detalle en api/MEMORY.md -->
- [ ] **T8 — Release v0.1.1**: versión 0.1.1 en desktop/package.json, commit, tag,
  verificar el run de CI y el ZIP escrito en la release; QA del ZIP de CI;
  `api/MEMORY.md`. Cubre criterios de finalización (release).
