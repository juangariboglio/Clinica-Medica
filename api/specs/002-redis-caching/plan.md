# Plan 002 — Caché con Redis en la versión portable

Spec: `spec.md` (misma carpeta). Reglas: `api/AGENTS.md`, `api/docs/constitution.md`.

> Nota sobre la plantilla: la plantilla de referencia trae "mapa" e "interfaz" de otro
> proyecto; esta spec **no cambia la interfaz** (fuera de alcance). Por eso "cómo se
> pinta en la interfaz" es aquí "cómo se nota en el uso" (rapidez + logs), y el
> pseudocódigo describe el algoritmo de caché/degradado, no un mapa.

## 0. Tensión con la constitución (resuelta)

- Punto 1 («Stack mínimo... sin dependencias extra»): se añade
  `spring-boot-starter-data-redis` **por mandato de la spec 002**, aprobada por el
  propietario (punto 7: «la spec manda»). Excepción justificada y registrada aquí.
- Punto 4 (tests solo con dependencias del proyecto): tests Java con JUnit/Mockito ya
  presentes (gestionados por el BOM, sin paquetes nuevos); capa JavaScript del shell
  con `node --test` (convención del repo: `api/test` y `api/frontend/test`).

## 1. Ficheros nuevos/modificados y responsabilidad (RF cubierto)

### Backend (`api/src/main/java/med/voll/api/...`; nuevos salvo indicación)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `infra/cache/CacheGateway.java` (interfaz) | Contrato get/put/clear/estado; toda la app habla con esta interfaz, nunca con Redis directo | 1,3,4 |
| `infra/cache/RedisCacheGateway.java` | Implementación Lettuce; captura TODA excepción → el llamador nunca ve el fallo (solo "NULO") | 1,3,4 |
| `infra/cache/SinCacheGateway.java` | Fallback no-op con estado INDISPONIBLE (modo degradado) | 3,5,6 |
| `infra/cache/SeguridadCacheService.java` | Seguridad sobre Redis: contador de logins fallidos por IP + bloqueo; tickets WS one-use. Fallback a memoria | 5,6 |
| `infra/security/AutenticacionService.java` (modificado) | Delega `estaBloqueado`/`registrarIntentoFallido`/`registrarInicioSesionExitoso` en `SeguridadCacheService` y borra su lógica en memoria; mismos límites (10 fallos/15 min) | 5 |
| `infra/websocket/ServicioTicketWebSocket.java` (modificado) | Delega `generar`/`consumir` en `SeguridadCacheService` (tickets en Redis, TTL 60 s) | 6 |
| `medico/MedicoService.java` (modificado) | Lecturas por el gateway (`obtener`/`guardar` con `ClavesCache`); `invalidarPrefijo("medicos")` en alta/edición/baja antes de responder (sin `@Cacheable`: decisión §5.1) | 1,2 |
| `consulta/ReservaDeConsultas.java` (modificado) | Igual para la disponibilidad: la única lectura real es elegir médico libre por especialidad+fecha; caché en esa query e invalidación al crear/cancelar consulta (**cambiado en T3, decisión B1 con el usuario**: el fichero es `ReservaDeConsultas`, no un `DisponibilidadService`; el flujo de reserva sigue tocando la BD para validaciones y guardado) | 1,2 |
| `application-desktop.properties` (modificado) | `app.redis.host/port/password` (env), `app.cache.enabled`, TTL 10 min | 3,7,10 |
| Log (config existente, sin fichero nuevo) | WARN entradas/salidas de degradado; ERROR invalidación fallida | 2,3 |

### Shell (`desktop/`)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `lib/cache.js` (nuevo) | Ciclo de vida como `database.js`: lanza `redis-server.exe` (puerto dinámico 127.0.0.1, password de `config.json`, `--save ""`, dir `data/redis`, maxmemory 128mb), espera PING (15 s máx), `stop()` ordenado. Si falla el arranque NO bloquea: la app sigue y el backend arranca con `app.cache.enabled=false` | 7,8,9 |
| `lib/config.js` (modificado) | `redis.password` aleatoria al primer arranque; en config existente sin la clave, se AÑADE sin regenerar el resto | 7,9 |
| `main.js` (modificado) | Arranque MariaDB → Redis → API; parada API → web → Redis → MariaDB; pasa env `VOLLMED_REDIS_*` y `VOLLMED_CACHE_ENABLED` | 7,8 |
| `backend.js` (modificado) | Mapea las env nuevas al jar | 7 |
| `scripts/prepare.js` (modificado) | Paso Redis idempotente: descarga de `redis-server.exe`/`redis-cli.exe`/`redis.conf` por URL del tag `8.10.3`, valida SHA-256 propia, extrae a `vendor/redis/` (gitignored) | 7 |
| `electron-builder.yml` (modificado) | `extraResources`: `vendor/redis → resources/vendor/redis` | 7 |
| `desktop/README.md` (modificado) | Sección caché: origen del binario, licencia BSD de Redis, carácter comunitario, empezar de cero, nota de la IP bloqueada que se pierde si Redis se reinicia | doc |

### Tests (`node --test`, patrón del repo, sin dependencias nuevas)

| Fichero | Contenido |
|---|---|
| `desktop/test/cache-args.test.mjs` | Función pura `argsRedis(...)` → array exacto de argumentos del exe (incluye escape de rutas con espacios) |
| `desktop/test/cache-config.test.mjs` | Función pura `mezclarConfig(...)` añade `redis.password` sin regenerar lo demás; idempotente |
| `desktop/test/claves-cache.test.mjs` | Funciones puras de claves del backend reproducidas como contrato para el shell/logs (medicos:listado, disponibilidad, login:fail, ws:ticket) |
| `api/test/estructuraCache.test.js` | Presencia de clases gateway/properties (patrón CJS de estructura existente) |

Los tests de caché en vivo van a QA manual/E2E: un Redis embebido para Java sería un
paquete de test externo (prohibido por la constitución punto 4). La lógica Java pura
(`esBloqueada`) se testa con JUnit; `node --test` cubre la capa JS.

## 2. Funciones puras de lógica (con «hoy»/fecha como parámetro)

1. `clavesCache.listadoMedicos()` → `"medicos:listado"` (RF-1)
2. `clavesCache.detalleMedico(id)` → `"medicos:detalle:<id>"` (RF-1)
3. `clavesCache.disponibilidad(especialidad, fecha)` → `"disponibilidad:<ESPECIALIDAD>:<fecha>"`;
   **cambiado en T3 (decisión B1 con el usuario)**: la única lectura real de
   disponibilidad es elegir médico libre por especialidad+fecha; la fecha es
   "AAAA-MM-DD" local del LocalDateTime elegido (nunca UTC, misma regla de
   fechas del proyecto) (RF-1,2)
4. `clavesCache.loginFallos(ip)` → `"login:fail:<ip>"` (RF-5)
5. `clavesCache.ticketWebSocket(valor)` → `"ws:ticket:<valor>"` (RF-6)
6. `limiteLogin.esBloqueada(fallosPrevios)` → `fallosPrevios >= 10`; la ventana se
   lleva desde la clave con EX 900 s (RF-5)
7. `argsRedis(puerto, password, dirDatos, maxMemoriaMB)` → argumentos del exe (RF-7)
8. `mezclarConfig(actual, nuevos)` → config con `redis.password` sin tocar lo demás (RF-9)

## 3. Algoritmo del gateway de caché (pseudocódigo)

```text
obtener(clave):
  SI deshabilitado → devolver NULO                          # RF-3
  INTENTAR valor ← Redis GET clave
    SI existe → devolver valor                              # RF-1
    SINO → NULO (el service lee BD y llama a guardar)
  CAPTURAR cualquier excepción:
    WARN("caché caída") ; estado ← DEGRADADO ; devolver NULO   # RF-3, RF-4

guardar(clave, valor):
  SI DEGRADADO o deshabilitado → no-op
  INTENTAR Redis SET clave valor EX 600 (TTL de seguridad)  # RF-10
  CAPTURAR → WARN + estado DEGRADADO

invalidar(prefijo):
  SI DEGRADADO → no-op (caché vacía: no hay datos viejos que servir)
  INTENTAR Redis DEL claves_del_prefijo → OK                # RF-2
  CAPTURAR → ERROR("invalidación fallida") (el TTL 10 min es el respaldo)

recuperar (lazy, en la siguiente operación; sin hilo dedicado):
  SI estado==DEGRADADO Y Redis PING OK → estado ← DISPONIBLE; WARN("recuperada")
```

Seguridad:

```text
registrarFallosDeLogin(ip):                       # DOS claves por IP (decision T2):
  SI disponible:
      n ← INCR login:fail:<ip> ; SI n==1 → EX 900 (ventana desde el 1er fallo)
      SI n>=10 → SET login:block:<ip> EX 900 (bloqueo desde el 10º fallo)
                 + DEL login:fail:<ip> (el conteo reinicia tras el bloqueo)
  SINO: memoria como hoy (10 fallos/15 min)                 # RF-5 fallback
esLoginBloqueado(ip): EXISTS login:block:<ip> (o memoria en degradado)
consumirTicket(valor): SI disponible: SET NX EX 60 en ws:ticket:<valor>;
  consumir con GETDEL (una sola operacion atomica)
  SINO: one-use en memoria como hoy                         # RF-6
```

## 4. Cómo se nota en la interfaz (sin cambios visuales)

- El usuario percibe solo RAPIDEZ (HU-1/2) y que la app sigue funcionando con la
  caché caída (HU-3).
- Nada nuevo en pantalla/textos/flujo (lo prohíbe «Fuera de alcance» de la spec).
- Diagnóstico: `data/logs/api.log` (degradado/recuperación/invalidaciones) y
  `data/logs/redis.log`.

## 5. Decisiones técnicas (con alternativa descartada)

1. **Gateway propio (`CacheGateway`)** en vez de `@EnableCaching` anotado en los
   services: centraliza el try/catch de degradación y el estado/log. [Descartada:
   `@Cacheable` directo — no permite el fallback de seguridad ni el estado global sin
   duplicar lógica]
2. **Seguridad (logins IP + tickets) en el mismo Redis con fallback memoria**: lo pidió
   el usuario en las preguntas de la spec («también gestionar cosas de seguridad»).
   [Descartada: solo memoria — el estado viviría duplicado con dos comportamientos]
3. **Redis sin persistencia de disco** (`--save ""`): caché transitoria, cold start
   limpio, cero ficheros fuera de `data/`. [Descartada: AOF/RDB — no aporta y añade
   ficheros]
4. **Lettuce** (starter data-redis del BOM): reconexión automática (RF-4), default de
   Spring. [Descartada: Jedis — pool manual, no es el default]
5. **Binario `zkteco-home/redis-windows` tag `8.10.3`** por URL de tag inmutable +
   SHA-256 propia validada en `prepare.js` (el repo no publica hashes); mismo método
   que con MariaDB. [Descartadas: Memurai (servicio de Windows + licencia por
   revisar), tporadowski 5.x (2022), Garnet (exige runtime .NET)]
6. **Recuperación lazy** (ping en la siguiente operación) sin hilo watchdog.
   [Descartada: watchdog — complejidad extra; Lettuce ya reconecta]
7. **Tensión con constitución punto 1**: el starter se añade por mandato de la spec
   (punto 7 «la spec manda»); excepción registrada en §0.

## 6. Estrategia de tests (node --test + convención del repo)

- `node --test` (como el resto del proyecto, en CI con globs y Node 22):
  `desktop/test/*.test.mjs` y `api/test/estructuraCache.test.js` (node:test +
  node:assert, sin dependencias nuevas).
- Java: tests JUnit con dependencias ya presentes; mocks de `RedisTemplate` que
  lanzan excepciones para probar la degradación (RF-3), invalidación (RF-2) y la
  función pura `esBloqueada`. NO se instala servidor Redis en tests (constitución 4).
- RF de ciclo de vida (1/3/4/7/8/9): QA manual/E2E como en F4/F5 (lecturas sin tocar
  BD en log, matar Redis a mitad de sesión, recuperar, borrar `data/`, cierre sin
  huérfanos, carpeta limpia desde el ZIP).
- CI y release: el workflow no cambia; ZIP pasa de ~320 a ~326 MB; primer arranque
  objetivo ≤ 19 s. Release final como `v0.1.1`.

## 7. Cobertura RF ↔ plan

RF-1 gateway+claves en services · RF-2 invalidarPrefijo()+test JUnit · RF-3
SinCacheGateway+flag · RF-4 reconexión lazy · RF-5 SeguridadCacheService+limiteLogin ·
RF-6 TicketStoreRedis · RF-7 cache.js+config.js+env+prepare · RF-8 orden de parada ·
RF-9 `--save ""`+mezclarConfig+`data/redis` · RF-10 EX 600 (TTL de seguridad del gateway).
