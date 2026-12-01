# Tasks 004 — DevOps: CI, Monitoreo y Docker

Orden de ejecución derivado de `spec.md` y `plan.md` (RF-1 a RF-24). Orden ratificado:
**CI → Monitoreo → Docker**. Cada tarea se ejecuta una por una, termina verificada, se marca
como `[x]` y actualiza `api/MEMORY.md` como exige `AGENTS.md`; no se empieza la siguiente
sin la orden explícita del usuario.

Dependencias clave: T2→T3, T7→T10→T14, T14→T15→T17→T20, T16→T17 y T18→T22.
La protección de `main` se aplica en T20, cuando el job `docker` ya existe.

## CI

- [x] **T1 — Esqueleto de `ci.yml`**
  `.github/workflows/ci.yml` con `on: push` a `main`, `pull_request` a `main`
  (`opened, synchronize, reopened, ready_for_review`), `workflow_dispatch`, exclusión de
  borradores y de tags `v*`, `concurrency` por rama con cancelación y `timeout-minutes: 30`
  por job.
  **RF: 1, 7.**
  **Hecho cuando:** el workflow aparece en Actions, un push a `main` lo dispara, un tag
  `v*` no lo dispara y un PR en borrador aparece con los jobs omitidos.

- [x] **T2 — Job `backend`: MySQL y bases**
  Servicio `mysql:8.0` con healthcheck `mysqladmin ping`, paso que crea `vollmed_api` y
  `vollmed_api_test`, JDK 17 (Temurin), caché de Maven, `TZ=UTC` y variables
  `VOLLMED_DB_*`/`VOLLMED_JWT_SECRET` ficticias.
  **RF: 3, 8 · RNF-2, RNF-10.**
  **Hecho cuando:** el run del job `backend` termina en verde y el log confirma que ambas
  bases existen. La ejecución de los tests se agrega en T3.

- [x] **T3 — Job `backend`: suite completa e IT**
  `chmod +x mvnw`, `./mvnw -B test` y después
  `./mvnw -B test -Dvollmed.it=true -Dtest=EncoladoEmailIntegrationIT` (Surefire no descubre
  `*IT` por nombre).
  **RF: 3 · RNF-1.**
  **Hecho cuando:** el run muestra la suite del backend en verde (146 tests al cerrar T3; el
  número crece con T7-T13) y la IT ejecuta sus 4 casos contra MySQL real, sin fallos.

- [x] **T4 — Job `frontend`**
  Node 22, `npm ci` en `api/frontend`, los globs de tests del release desde `api/` y
  `npm run build` (`tsc && vite build`).
  **RF: 4 · RNF-1.**
  **Hecho cuando:** la suite del frontend (incluye los tests de contrato de `ci.yml`) pasa
  completa y el build termina en verde.

- [x] **T5 — Job `desktop`**
  Node 22 con `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, `npm ci` en `desktop/` y `node --test`,
  sin GUI.
  **RF: 5 · RNF-1.**
  **Hecho cuando:** los 38 tests pasan y el log no muestra descarga ni arranque de Electron.

- [x] **T6 — PR de prueba con un test roto**
  PR con un test fallido para demostrar que el check queda en rojo.
  **RF: 2, 8.**
  **Hecho cuando:** existe la evidencia del run rojo y del PR bloqueado (la protección
  formal de `main` se configura en T20). Evidencia: `evidencias/ci.md` (PR #27, run
  46183379557).

## Monitoreo

- [x] **T7 — Actuator y build-info**
  `spring-boot-starter-actuator` y el goal `build-info` en `pom.xml`.
  **RF: 9-14 · RNF-3.**
  **Hecho cuando:** `./mvnw -B test` sigue verde y `/actuator/health` responde con el
  contexto levantado en local.

- [x] **T8 — Exposición cerrada y cuerpo mínimo**
  `exposure.include=health,info,metrics`, `discovery.enabled=false`,
  `endpoint.health.probes.enabled=false`, `show-details=never`, `show-components=never`,
  info sin `git` ni `env`, nombre y versión acotados.
  **RF: 9, 12, 13.**
  **Hecho cuando:** `/actuator/health` devuelve exactamente `{"status":"UP"}` (sin
  `groups`) y `/actuator`, `/actuator/env`, `/actuator/beans` devuelven `404`.

- [x] **T9 — Umbral de disco puro**
  `DiskSpacePolicy` (comparación entera), `MonitoringProperties`
  (`MONITORING_DISCO_MINIMO_PORCENTAJE` 10 y `MONITORING_DISCO_RUTA` `.`) y
  `DiskSpacePolicyTest` primero.
  **RF: 10.**
  **Hecho cuando:** los tests cubren 10 % exacto (`true`), 9,99 % (`false`), 0 %, total 0,
  libre negativo, umbrales 1/100 y ruta fuera de rango.

- [x] **T10 — Indicador de disco y Redis fuera del agregado**
  `DiskSpaceHealthIndicator` (ruta configurable, una lectura, `UP` si no puede medir),
  `DiskSpaceHealthIndicatorTest` y `management.health.redis.enabled=false`.
  **RF: 10, 14 · RNF-11.**
  **Hecho cuando:** con `MONITORING_DISCO_RUTA` en un `tmpfs` de 1 MB y el umbral alto el
  health da `503 DOWN` con solo `"status":"DOWN"`; con disco sano da `200 UP`; con Redis
  apagado sigue `200 UP`.

- [x] **T11 — Seguridad de Actuator**
  `ConfigurationSecurity` (health público, info/métricas solo `ROLE_ADMIN`,
  `/actuator/**` público después de esas reglas para que lo no expuesto dé `404`) y
  `SecurityFilter` ignorando `/actuator/health`; `ActuatorSecurityTest` con MockMvc primero.
  **RF: 9, 11, 12.**
  **Hecho cuando:** info y métricas dan `401` anónimo, `403` con `ROLE_RECEPCION`, `200` con
  `ROLE_ADMIN`; los endpoints no expuestos dan `404` también anónimo; health con token
  inválido sigue `200`.

- [x] **T12 — Métricas sin datos personales e info acotada**
  Verificación de plantillas de ruta, `NOT_FOUND` para rutas desconocidas y de que info solo
  muestra nombre, versión y fecha ISO-8601 UTC (omitida sin `build-info`).
  **RF: 13.**
  **Hecho cuando:** `/actuator/metrics/http.server.requests` no contiene IDs y una ruta
  inexistente aparece como `NOT_FOUND`; info no muestra `git`, `env` ni `java`.

- [x] **T13 — Evidencia de Monitoreo**
  `evidencias/monitoring.md` con la matriz de health (sano, sin MySQL, sin Redis, token
  inválido, `tmpfs` con umbral alto) y de info/métricas (`200/401/403/404` anónimo), con
  los `curl` transcriptos.
  **RF: 9-14.**
  **Hecho cuando:** el documento permite reproducir cada fila sin pasos adicionales.

## Docker

- [x] **T14 - Imagen de la API**
  `api/Dockerfile` multi-stage (Maven → JRE 17 alpine), usuario `vollmed` (UID 10001),
  `/app/data` como volumen de datos, `HEALTHCHECK` con `wget` a `/actuator/health`,
  `EXPOSE ${API_PORT:-8080}`, y `api/.dockerignore`.
  **RF: 15, 19, 22 · RNF-5.**
  **Hecho cuando:** `docker build` termina y `docker run --rm --entrypoint id <imagen>`
  devuelve un UID distinto de 0.

- [x] **T15 - Imagen del frontend y Nginx**
  `api/frontend/Dockerfile` (Node 22 → `nginxinc/nginx-unprivileged`), `nginx.conf` con
  fallback SPA, `/api` sin prefijo, `/ws` con upgrade, `proxy_buffering off`, cabeceras
  `X-Forwarded-*`, 1 h de timeout y `server_tokens off`; `.dockerignore`.
  **RF: 17, 22, 23.**
  **Hecho cuando:** una ruta profunda devuelve `index.html`, `/api/login` llega a la API sin
  el prefijo y el handshake `/ws` completa con `X-Forwarded-*` presentes.

- [x] **T16 - `.env.example`, `.gitignore` y `db`/`redis`**
  Plantilla con las 8 obligatorias sin valores y los puertos opcionales, `.env` ignorado por
  Git, servicios `db` y `redis` con healthchecks, volúmenes `vollmed_mysql_data` y
  `vollmed_api_data`, red interna y sin puertos publicados.
  **RF: 15, 16, 18, 20 · RNF-8.**
  **Hecho cuando:** `docker compose up db redis` arranca sano y `docker compose config` con
  `.env` completo no publica puertos internos.

- [x] **T17 - `api` y `web` en Compose**
  `depends_on` con `service_healthy`, `restart: on-failure:3` en `api` (4 arranques),
  `TZ`, `MONITORING_DISCO_RUTA=/app/data`, `WEBSOCKET_ALLOWED_ORIGINS`, puertos internos
  por variable y solo `web` publicado en `127.0.0.1:${WEB_PORT:-8080}:8080`.
  **RF: 15, 16, 17, 19, 20 · RNF-8, RNF-10.**
  **Hecho cuando:** `docker compose up` levanta los cuatro servicios, Flyway aplica V1-V10 y
  `curl 127.0.0.1:${WEB_PORT}/api/...` responde.

- [x] **T18 - Perfil `demo` con `seed`**
  Servicio `seed` con `mysql:8.0`, `SEED_LOGIN` y `SEED_PASSWORD_HASH`, inserción solo si no
  existe, sin valores por defecto; documentar la generación del hash con `htpasswd` y el
  escape `$$` en `.env`.
  **RF: 21.**
  **Hecho cuando:** con `--profile demo` se inicia sesión como administrador y sin perfil no
  se crea ningún usuario.

- [x] **T19 - Validación de variables, puertos y etiquetas**
  `${VAR:?mensaje}` en las 8 obligatorias, `WEB_PORT` opcional con 8080, comprobación de
  puerto ocupado y etiquetas `vollmed/api:0.3.0` / `vollmed/web:0.3.0` más `estable`.
  **RF: 16, 18, 23.**
  **Hecho cuando:** sin `MYSQL_ROOT_PASSWORD` el compose falla antes de crear contenedores
  nombrando la variable, con `WEB_PORT` ocupado falla indicando el puerto, y las imágenes
  quedan etiquetadas `0.3.0` y `estable`.

- [x] **T20 - Job `docker` y protección de `main`**
  `.env` ficticio **con valores**, `docker compose config -q`, `docker compose build` con
  `--platform linux/amd64`, sin login ni push, `needs` de los tres jobs; luego proteger
  `main` con los cuatro checks.
  **RF: 1, 2, 6, 8.**
  **Hecho cuando:** el job corre solo con los otros tres en verde, un PR desde fork lo
  completa sin secretos y `main` exige `backend`, `frontend`, `desktop` y `docker`.
  **Estado:** el run [46723586132](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46723586132)
  completó los cuatro checks en verde y `main` está protegida con esos checks
  (verificado por API). El build usa `DOCKER_DEFAULT_PLATFORM=linux/amd64` porque el
  runner rechaza `docker compose build --platform`.

## Cierre

- [x] **T21 - Documentación de operación**
  `README.md` raíz (requisitos, `.env` con permisos `0600`, `up`, perfil `demo` y hash con
  `htpasswd`, `down` vs `down -v`, puertos, diagnóstico y 3 reintentos) y
  `desktop/README.md` (el ZIP sigue siendo el canal de escritorio).
  **RF: 21, 24 · RNF-6, RNF-9.**
  **Hecho cuando:** un operador levanta el entorno siguiendo solo el README y el documento
  advierte que `down -v` destruye los datos.

- [x] **T22 - Evidencia de Docker y QA completo**
  `evidencias/docker.md`: `up` desde limpio, Flyway V1-V10, login demo, `down`+`up`, `down -v`,
  puertos, `0600` del `.env`, ausencia de secretos y nota sobre tags `v*`.
  **RF: 15-24.**
  **Hecho cuando:** la evidencia muestra persistencia tras reinicio y borrado total con `-v`,
  y `api/MEMORY.md` queda actualizado.
  **Estado:** **ejecutado en Actions** ([46730776889](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46730776889),
  0 fallos) mediante el workflow manual `docker-qa`; el host local sigue sin Docker.
  La matriz y el guion están en `evidencias/docker.md`. El primer run detectó el bug del
  `seed` (command escalar), corregido en el PR #29.

- [x] **T23 — Release v0.3.0**
  Versión `0.3.0` sincronizada (pom, `desktop/package.json` y etiqueta de imagen), commit,
  tag, release con el ZIP portable y QA del entorno Docker.
  **RF: 24 · §8.**
  **Hecho cuando:** la release publicada contiene el ZIP y el QA de Docker está documentado.
  **Estado:** **publicada**. Tag `v0.3.0` sobre `fa7ec48`, Release con
  `ClinicaMedicaVollmed-0.3.0-win-x64.zip` y run de `release-desktop`
  [46724059565](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46724059565)
  en verde. El QA de Docker está en `evidencias/docker.md`. Solo queda el QA manual del
  ZIP en una sesión de escritorio Windows.
