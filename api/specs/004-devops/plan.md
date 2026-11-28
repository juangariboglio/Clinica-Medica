# Plan 004 — DevOps: CI, Monitoreo y Docker

Spec: `spec.md` (misma carpeta, RF-1 a RF-24, RNF-1 a RNF-13). Reglas: `AGENTS.md`,
`docs/constitution.md` (actualizada en el punto 1 y el punto 4 para esta spec).

Orden de trabajo ratificado por el usuario: **CI → Monitoreo → Docker**.

> Nota sobre la plantilla: la plantilla de referencia pide «funciones puras con `hoy`»,
> «algoritmo del mapa» y «cómo se pinta en la interfaz». Esta spec **no maneja fechas**,
> **no tiene mapa** y **no agrega pantallas** (fuera de alcance). Los equivalentes son:
> el umbral de disco como función pura (§2), el algoritmo de salud y el orden de arranque
> del compose (§3) y lo que percibe el operador/administrador (§4). Los tests con
> `node --test` cubren el frontend y el desktop; el backend usa JUnit + MockMvc.

## 0. Tensión con la constitución (resuelta)

| Punto | Cómo se cumple | RF |
|---|---|---|
| 1. Stack mínimo, sin dependencias extra salvo excepciones registradas | **Una dependencia nueva de aplicación**: `spring-boot-starter-actuator`, agregada a la lista de excepciones del punto 1 en `docs/constitution.md` (starter de Actuator de la 004) | todos |
| 2. Comportamiento «ni más ni menos» | La spec fija el contrato (códigos, cuerpo JSON, endpoints, variables, volúmenes, reintentos). El plan solo concreta el cómo: nombres de jobs, estructura de imágenes y archivos | todos |
| 3. Negocio separado de la interfaz | Monitoreo vive en `infra/monitoring` y la regla de acceso en `infra/security`; no hay lógica de negocio nueva ni controllers de dominio | 9-14 |
| 4. Tests sin paquetes externos | Backend: JUnit + MockMvc + Mockito ya presentes. Frontend y desktop: `node --test` existente. MySQL 8 de CI, Docker y Compose son infraestructura reproducible; la constitución recoge la excepción explícitamente (RNF-4) | 1-24 |
| 5. Protección de datos | Credenciales solo por entorno (`${VAR:?}`); `.env` fuera de Git y con permisos `0600`; imágenes sin `.env`; health sin detalles; métricas sin IDs. El `.env` no se cifra en reposo: excepción registrada en RNF-13 | 9-13, 18, 22 · RNF-5, 6, 13 |
| 6. Nombres | Dominio en español; infraestructura en inglés (`DiskSpacePolicy`, `DiskSpaceHealthIndicator`, servicios `db`/`web`). La funcionalidad se llama **Monitoreo** en la documentación; «Monitoring» queda como término técnico | todos |
| 7. La spec manda | La spec ya fija las decisiones que antes estaban solo en el plan: ruta y volumen de disco, puertos internos, etiquetas, semántica de reintentos y origen del WebSocket. Si aparece una decisión nueva, se para y se pregunta | todos |

## 1. Ficheros nuevos/modificados y responsabilidad

### CI (`.github/workflows/`)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `.github/workflows/ci.yml` | `on: push` a `main`, `pull_request` a `main` (`types: [opened, synchronize, reopened, ready_for_review]`) y `workflow_dispatch`. `concurrency` por rama con cancelación. `timeout-minutes: 30` **en cada job** (GitHub no lo admite en la raíz) | 1, 7 · RNF-1 |
| — job `backend` | `services.mysql` con `mysql:8.0` (healthcheck por `options`, puerto 3306 publicado al runner), crea `vollmed_api` y `vollmed_api_test`, `chmod +x mvnw`, ejecuta `./mvnw -B test` y después `./mvnw -B test -Dvollmed.it=true -Dtest=EncoladoEmailIntegrationIT` (Surefire no descubre `*IT` por nombre), con `VOLLMED_DB_*`, `VOLLMED_JWT_SECRET` ficticio y `TZ=UTC`. Cachea `~/.m2` | 3 · RNF-1, 2, 10 |
| — job `frontend` | Node 22; `npm ci` en `api/frontend`; tests con los globs del release desde `api/`; build con `npm run build`. Cachea npm | 4 · RNF-1 |
| — job `desktop` | Node 22, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, `npm ci` en `desktop/`, `node --test`. Sin GUI | 5 · RNF-1 |
| — job `docker` | `needs: [backend, frontend, desktop]`; genera un `.env` ficticio **con valores** (no copia el ejemplo vacío); `docker compose config -q`; `docker compose build` con `--platform linux/amd64` y tags `<version>`/`estable`. Sin login, push ni release | 6, 7, 8 · RNF-2, 5, 6 |
| Protección de `main` (configuración del repositorio) | Exigir `backend`, `frontend`, `desktop` y `docker`; se documenta en la evidencia. Se aplica al final, cuando el job `docker` ya existe | 2, 8 |

### Monitoreo (backend)

| Fichero | Responsabilidad | RF |
|---|---|---|
| `api/pom.xml` (modificado) | `spring-boot-starter-actuator` y goal `build-info` (fecha de build) | 9-14 · RNF-3 |
| `api/src/main/resources/application.properties` (modificado) | `exposure.include=health,info,metrics`; `discovery.enabled=false`; `endpoint.health.show-details=never` y `show-components=never`; `endpoint.health.probes.enabled=false` (sin grupos en el cuerpo); `management.health.redis.enabled=false`; `monitoring.disco.minimo-porcentaje` y `monitoring.disco.ruta`; info sin `env`/`git` y con `build`; `server.forward-headers-strategy=framework`; timeouts de Hikari/validación | 9, 10, 12, 13, 17 |
| `api/.../infra/monitoring/DiskSpacePolicy.java` (nuevo) | Función pura del umbral: bytes totales, bytes libres y porcentaje mínimo → booleano | 10 |
| `api/.../infra/monitoring/DiskSpaceHealthIndicator.java` (nuevo) | Indicador `diskSpace`: resuelve `MONITORING_DISCO_RUTA` (por defecto el directorio de trabajo), lee una vez el `FileStore` y delega en la política. Si la medición falla, devuelve `UP` con detalle vacío | 10 · RNF-11 |
| `api/.../infra/monitoring/MonitoringProperties.java` (nuevo) | `monitoring.disco.minimo-porcentaje` (1..100, 10) y `monitoring.disco.ruta` (`.`), validados con Jakarta | 10 |
| `api/.../infra/security/ConfigurationSecurity.java` (modificado) | `permitAll` a `/actuator/health`; `hasRole("ADMIN")` en `/actuator/info` y `/actuator/metrics/**`; `permitAll` en `/actuator/**` **después** de esas reglas, para que los endpoints no expuestos den `404` y no `401`. Orden explícito y comentado | 11, 12 |
| `api/.../infra/security/SecurityFilter.java` (modificado) | Ignora `/actuator/health` para que un token inválido no altere el health público | 9 |
| `application-production.properties` (modificado) | Misma exposición, sin detalles y sin endpoints sensibles | 9-13 |
| `docker-compose.yml` (variable) | `WEBSOCKET_ALLOWED_ORIGINS=http://127.0.0.1:${WEB_PORT:-8080}` por defecto | 17 |

### Docker

| Fichero | Responsabilidad | RF |
|---|---|---|
| `docker-compose.yml` (raíz, nuevo) | `name: vollmed`; `db`, `redis`, `api`, `web` y `seed` (perfil `demo`); red interna; solo `web` publica `127.0.0.1:${WEB_PORT:-8080}:8080`; puertos internos por `API_PORT`/`DB_PORT`/`REDIS_PORT`; volúmenes `vollmed_mysql_data` y `vollmed_api_data`; `depends_on` con `service_healthy`; `restart: on-failure:3` en `api` (3 reintentos = 4 arranques); `TZ` | 15, 16, 18-23 · RNF-8, 10 |
| `.env.example` (raíz, nuevo) | Las 8 variables obligatorias con comentarios y sin valores; `WEB_PORT=8080` y los puertos internos como opcionales sugeridos | 16, 18 · RNF-6 |
| `.gitignore` (raíz, nuevo) | Ignora `.env`, `.env.*` y `!.env.example` | 18 · RNF-6 |
| `api/Dockerfile` (nuevo) | Maven 3.9 + Temurin 17 → `eclipse-temurin:17-jre-alpine`, usuario `vollmed` (UID 10001), `/app/data` como volumen de datos, `HEALTHCHECK` con `wget` a `/actuator/health`, `EXPOSE ${API_PORT:-8080}` | 15, 19, 22 · RNF-5 |
| `api/.dockerignore` (nuevo) | Excluye `target/`, `.env`, `specs/`, `frontend/node_modules` | 22 · RNF-5, 6 |
| `api/frontend/Dockerfile` (nuevo) | Node 22 `npm ci && npm run build` → `nginxinc/nginx-unprivileged:1.27-alpine`, `dist/` y `nginx.conf`, `EXPOSE 8080` | 17, 22 · RNF-5 |
| `api/frontend/nginx.conf` (nuevo) | `listen 8080`; `try_files $uri $uri/ /index.html`; `/api/` con `proxy_pass http://api:${API_PORT}/`; `/ws` con upgrade, `proxy_buffering off`, `X-Forwarded-*` y 1 h; timeouts finitos; `server_tokens off` | 17 |
| `api/frontend/.dockerignore` (nuevo) | Excluye `node_modules/`, `dist/`, `.env` | 22 · RNF-5 |
| `README.md` (raíz, modificado) | Operación en español: requisitos, `.env` (permisos `0600`), `up`, perfil `demo` y generación del hash bcrypt con `htpasswd` (y escape `$$`), `down` vs `down -v`, puertos, diagnóstico, 3 reintentos | 21 · RNF-6, 9 |
| `desktop/README.md` (modificado) | El ZIP sigue siendo el canal de escritorio; Docker no lo incluye | 24 · RNF-9 |

### Evidencias (§8)

| Fichero | Contenido | RF |
|---|---|---|
| `specs/004-devops/evidencias/ci.md` | Run verde, run rojo de prueba, protección de `main`, tiempos, nota de que los tags usan el workflow de release | 1-8 |
| `specs/004-devops/evidencias/monitoring.md` | Matriz de health (incluido token inválido y `tmpfs`), `401/403/200` y `404` anónimo | 9-14 |
| `specs/004-devops/evidencias/docker.md` | `up` limpio, Flyway, login demo, persistencia, `down -v`, puertos, permisos del `.env` | 15-24 |

## 2. Funciones puras de lógica

No hay fechas en esta spec, así que no existe el parámetro `hoy`. La única lógica
determinista que conviene aislar es el umbral de disco:

| Función | Firma / comportamiento | RF |
|---|---|---|
| `DiskSpacePolicy.hayEspacioSuficiente(totalBytes, libreBytes, minimoPorcentaje)` | `false` si `totalBytes <= 0` o `libreBytes < 0`; en otro caso `libreBytes * 100 >= totalBytes * minimoPorcentaje` (comparación entera). El borde exacto del 10 % **cumple** | 10 |
| `MonitoringProperties` | `minimoPorcentaje` 1..100 (10 por defecto) y `ruta` (`.`), desde `MONITORING_DISCO_MINIMO_PORCENTAJE` y `MONITORING_DISCO_RUTA`; fuera de rango, el arranque falla | 10 |

El agregado lo hace Actuator: MySQL con `SELECT 1` y timeout, disco con el indicador
propio y Redis deshabilitado (decisión 2 de §5).

## 3. Algoritmo en pseudocódigo

```
// Indicador de disco (una lectura, sin escrituras)
funcion saludDeDisco():
    store = FileStore de monitoring.disco.ruta
    total = store.totalSpace
    libre = store.usableSpace
    si hayEspacioSuficiente(total, libre, minimoPorcentaje):
        retornar UP
    retornar DOWN
    // si FileStore lanza IOException: retornar UP con motivo "no medible"
    // (RNF-11: el health no debe tumbar el servicio por un fallo de medición)

// Agregado que expone Actuator en /actuator/health
funcion estadoAgregado():
    estado = UP
    si SELECT 1 falla o supera 2 s: estado = DOWN
    si saludDeDisco() es DOWN: estado = DOWN
    // Redis: indicador deshabilitado, nunca influye
    responder 200 o 503 con {"status": estado} como único contenido

// Orden de arranque del compose
db (mysqladmin ping saludable)
  → redis (redis-cli ping con contraseña)
  → api (Flyway aplica V1..V10; abre el puerto; /actuator/health UP)
  → web (Nginx sirve la SPA)
seed (perfil demo): espera db saludable → si existen SEED_LOGIN y SEED_PASSWORD_HASH
  → INSERT ... WHERE NOT EXISTS (login) → termina

// Interpolación de variables (RF-18)
${MYSQL_ROOT_PASSWORD:?falta MYSQL_ROOT_PASSWORD}
  → Compose aborta antes de crear contenedores y nombra la variable
```

## 4. Cómo se percibe (equivalente a «interfaz»)

- **No hay pantalla nueva.** La SPA se sirve igual desde `web` en
  `http://127.0.0.1:${WEB_PORT}`; el usuario final no nota diferencias (RF-17).
- **Administrador**: `GET /actuator/info` y `/actuator/metrics` con su JWT de `ROLE_ADMIN`.
- **Monitor externo / Docker**: `GET /actuator/health` sin credenciales, cuerpo de una línea.
- **Operador**: `docker compose ps` muestra `healthy`/`unhealthy`; los logs de arranque dicen
  si Flyway falló y, tras 4 arranques fallidos, `web` no queda arriba y hay que intervenir.

## 5. Decisiones técnicas justificadas

| # | Decisión | Alternativa descartada y porqué | RF |
|---|---|---|---|
| 1 | MySQL 8.0 como *service container* de GitHub Actions | Testcontainers: agrega dependencia de test y exige Docker en el runner | 3 · RNF-2, 4 |
| 2 | `management.health.redis.enabled=false` | Grupo `readiness` aparte: `/actuator/health` seguiría incluyendo Redis y daría `DOWN` | 9, 10 |
| 3 | Indicador propio por porcentaje sobre `MONITORING_DISCO_RUTA` con volumen `vollmed_api_data` | `management.health.diskspace.threshold` en bytes sobre el `overlayfs` del host: no expresa el 10 % ni el volumen real | 10, 20 |
| 4 | `${VAR:?mensaje}` de Compose | Script de entrypoint: el contenedor ya estaría creado | 18 |
| 5 | `seed` como servicio del perfil `demo` con `mysql:8.0` y hash bcrypt documentado | Migración Flyway (prohibida por RNF-12) o endpoint Java (código innecesario) | 21 |
| 6 | `exposure.include` como puerta única + `permitAll` en `/actuator/**` tras las reglas específicas | `denyAll`: devolvería `403` y rompería el `404` exigido; la lista de exposición sigue siendo la protección real | 12 |
| 7 | Nginx `unprivileged` en 8080 | Nginx root con `cap_net_bind_service`: más privilegios | 17, 22 |
| 8 | Imagen API `eclipse-temurin:17-jre-alpine` con `wget` de BusyBox | `curl` en base Debian: imagen más grande | 19, 22 |
| 9 | `restart: on-failure:3` (3 reintentos, 4 arranques) | `unless-stopped`: reintentos infinitos, prohibido por RF-19 | 19 |
| 10 | Tags `vollmed/api:0.3.0` y `vollmed/web:0.3.0` más `estable`; el QA usa la versión | `latest`: etiqueta mutable | 23 |
| 11 | `TZ` como variable, UTC en CI | Fijar la zona en el código: impediría operar en otra zona | RNF-10 |
| 12 | Flyway en el arranque de la API (el puerto se abre después) | Job de migración separado: agrega un servicio y una carrera | 14, 15, 19 |
| 13 | CI construye con `docker compose build`, el mismo camino que el operador | `docker build` suelto: validaría algo distinto de lo que se ejecuta | 6 |
| 14 | El job `docker` no reutiliza artefactos: compila de nuevo con caché de BuildKit | Compartir jar entre jobs: exige artefactos y acopla tiempos | 6 · RNF-1 |

## 6. Estrategia de tests

### Backend — JUnit + MockMvc (sin paquetes nuevos)

| Fichero | Casos | RF |
|---|---|---|
| `api/src/test/java/.../infra/monitoring/DiskSpacePolicyTest.java` | 10 % exacto → `true`; 9,99 % → `false`; 0 %; total 0; libre negativo; umbrales 1 y 100; volúmenes grandes sin desbordar | 10 |
| `.../infra/monitoring/DiskSpaceHealthIndicatorTest.java` | Ruta inexistente o `FileStore` que falla → `UP`; ruta temporal con umbral alto → `DOWN`; delega en la política | 10 · RNF-11 |
| `.../infra/monitoring/ActuatorSecurityTest.java` | Health anónimo `200` y cuerpo exacto; `DOWN` → `503` exacto; con token inválido sigue `200`; `/actuator/info` y `/metrics` → `401` anónimo, `403` con `ROLE_RECEPCION`, `200` con `ROLE_ADMIN`; `/actuator/env`, `/beans`, `/loggers`, `/actuator` → `404` **también anónimo**; info sin `git`/`env`/`java` | 9-13 |
| `.../infra/monitoring/ActuatorConfiguracionTest.java` | Se exponen exactamente `health`, `info`, `metrics`; `redis` no registrado; sin `components`, `details` ni `groups` en el cuerpo | 9, 10, 12 |
| Suites existentes | Siguen verdes con Actuator y las nuevas reglas | 11, 12 |
| `EncoladoEmailIntegrationIT` | Corre en el job `backend` con MySQL real | 3 |

### Frontend, desktop e infraestructura

| Comando | Qué valida | RF |
|---|---|---|
| `cd api && node --test "test/**/*.test.mjs" "test/**/*.test.js" "frontend/test/componentes/**/*.test.mjs"` y `cd api/frontend && npm run build` | Suite del frontend (incluye el contrato de `ci.yml`) y build de producción | 4 |
| `cd desktop && ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci && node --test` | 38 tests del shell sin GUI | 5 |
| `docker compose config -q` con `.env` incompleto y completo | RF-18 en ambos sentidos | 18 |
| `docker compose build` + `docker run --entrypoint id` | Imágenes construidas y UID ≠ 0 | 6, 22, 23 |
| `curl` a `/api/...`, ruta profunda y handshake `/ws` | Reescritura, fallback y WebSocket con origen permitido | 17 |

### Evidencia manual obligatoria (§8)

1. CI verde en `main` y en un PR de prueba; luego un PR con un test roto que bloquee el merge.
2. Matriz de health: sano; sin MySQL; sin Redis; con token inválido; con disco bajo el umbral,
   usando `MONITORING_DISCO_RUTA` sobre un `tmpfs` de 1 MB (`docker run --tmpfs` o `mount -t tmpfs`
   en Linux) y el umbral en 90-100.
3. `401/403/200` y `404` anónimo de Actuator con JWT real.
4. `docker compose up` limpio con `.env` de `.env.example`; Flyway; login con perfil `demo`;
   `down`+`up`; `down -v`; verificación de `0600` en `.env` y de `WEBSOCKET_ALLOWED_ORIGINS`.

## 7. Orden de implementación (igual que `tasks.md`)

| Fase | Tareas | Contenido | RF |
|---|---|---|---|
| CI | T1-T6 | `ci.yml` por pasos, MySQL, suite e IT, frontend, desktop, PR rojo | 1-8 |
| Monitoreo | T7-T13 | Actuator, exposición, disco, seguridad, métricas, evidencia | 9-14 |
| Docker | T14-T20 | Imágenes, compose, seed, validaciones, job `docker` y protección de `main` | 15-23 |
| Cierre | T21-T23 | Documentación, QA completo y release | §8 · RNF-9 |

## 8. Riesgos asumidos (sin decisiones pendientes)

- **Tiempo del pipeline**: cachés de Maven, npm y BuildKit; el job `docker` recompila con caché.
  Si el total supera los 20 minutos, el límite duro de 30 minutos sigue vigente y se registra el
  tiempo real en la evidencia.
- **Actuator en Spring Boot 4**: la primera tarea de Monitoreo valida el arranque; si el starter
  exigiera módulos adicionales, se resuelve dentro de esa tarea sin cambiar la spec.
- **Disco en CI**: el indicador es estable porque el umbral es configurable y una medición
  fallida no derriba el health.
- **`on-failure:3`**: tras 4 arranques fallidos el operador debe intervenir; documentado.
- **Tags `v*` fuera del CI**: la release usa su workflow; se documenta como limitación conocida.
- **ARM/Apple Silicon**: solo `linux/amd64`; se documenta como no soportado.
