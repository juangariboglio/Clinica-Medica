# Evidencia del entorno Docker — T22

Fecha: 2026-12-01
Spec: `specs/004-devops/spec.md` (RF-15 a RF-24)
Tareas: T14-T22 de `tasks.md`

Estado: **PENDIENTE de ejecución real**. Este host no hay Docker, `docker compose`,
Podman ni una distribución de WSL, así que no se pudo hacer el `up`, el login ni la
prueba de persistencia. Este documento deja la matriz y el guion reproducible; no
se debe leer como una verificación end-to-end aprobada. La ejecución queda pendiente
para un host con Docker o para T23.

## 1. Entorno

| Comprobación | Resultado |
|---|---|
| `docker --version` | comando no encontrado |
| `docker compose version` | comando no encontrado |
| `podman --version` | comando no encontrado |
| `wsl -l -q` | sin distribución utilizable |

No se instaló Docker ni se modificó el host para esta tarea. La configuración de
imágenes, Compose y CI se cubre con los contratos de T14-T20; ver §3.

## 2. Matriz de comprobaciones

Todos los estados están en **PENDIENTE** hasta ejecutar el guion de §4 en un host
con Docker.

| # | Comprobación | Comando | Resultado esperado | Estado |
|---|---|---|---|---|
| 1 | `up` desde limpio | `docker compose up -d --build` | `db`/`redis` healthy, `api` healthy y `web` arriba | PENDIENTE |
| 2 | Flyway V1-V10 | consulta a `flyway_schema_history` | 10 migraciones `success = 1` | PENDIENTE |
| 3 | login demo | `curl` a `/api/login` | `200` con JWT de `ROLE_ADMIN` | PENDIENTE |
| 4 | `down` + `up` conserva datos | `docker compose down` y `up -d` | el dato de prueba sigue en MySQL | PENDIENTE |
| 5 | `down -v` borra datos | `docker compose down -v` y `up -d` | el dato de prueba ya no existe | PENDIENTE |
| 6 | puertos | `docker compose ps` / `docker compose port web 8080` | solo `web` publica en `127.0.0.1:${WEB_PORT}` | PENDIENTE |
| 7 | permisos del `.env` | `stat -c '%a' .env` | `0600` | PENDIENTE |
| 8 | ausencia de secretos | revisión de Git, imágenes y logs | sin credenciales reales | PENDIENTE |
| 9 | tags `v*` | `docker image ls` y Actions | `0.3.0` y `estable`; la release usa su workflow | PENDIENTE |
| 10 | health y WebSocket | `curl /actuator/health` y cliente `/ws` | `UP` y handshake correcto | PENDIENTE |

## 3. Cobertura por contrato mientras no hay Docker

| Contrato | Qué cubre |
|---|---|
| `test/dockerfile.test.js` | imagen de la API, usuario no root, volumen y healthcheck |
| `test/nginxConfig.test.js` | SPA, `/api/`, `/ws` y plantilla de Nginx |
| `test/composeEnv.test.js` | `.env.example`, `.gitignore`, `db` y `redis` |
| `test/composeServices.test.js` | `api`/`web`, orden de arranque y puertos |
| `test/composeSeed.test.js` | perfil `demo`, guardas y `ROLE_ADMIN` |
| `test/composeValidation.test.js` | variables obligatorias, `WEB_PORT` y etiquetas |
| `test/ciWorkflow.test.js` | `.env` ficticio, build `linux/amd64`, tags y protección |

Estos contratos no sustituyen la prueba de persistencia ni el login real.

## 4. Guion para ejecutar cuando haya Docker

```bash
# 1. Preparar el entorno
cp .env.example .env
# Completar las 8 variables obligatorias y SEED_LOGIN/SEED_PASSWORD_HASH.
chmod 600 .env

# 2. Validar y arrancar
docker compose config -q
docker compose up -d --build
docker compose ps

# 3. Comprobar Flyway V1-V10
docker compose exec db mysql -u root -p"$MYSQL_ROOT_PASSWORD" vollmed_api \
  -e "SELECT version, success FROM flyway_schema_history ORDER BY installed_rank;"

# 4. Comprobar el login demo
curl -s -X POST "http://127.0.0.1:${WEB_PORT:-8080}/api/login" \
  -H "Content-Type: application/json" \
  -d '{"login":"<SEED_LOGIN>","clave":"<clave-demo>"}'

# 5. Comprobar la persistencia: crear un dato, down, up y verificar que sigue.
docker compose down
docker compose up -d
docker compose ps

# 6. Borrado total (destructivo)
docker compose down -v
docker compose up -d

# 7. Puertos, permisos y secretos
docker compose port web 8080
stat -c '%a' .env
git status --short
docker compose config
```

Para el paso 6, `docker compose down -v` **destruye** los volúmenes
`vollmed_mysql_data` y `vollmed_api_data`: se pierden la base y los datos de la API.
Es irreversible y solo debe usarse para empezar de cero.

## 5. Tags `v*` y release

El CI no se dispara con tags `v*`; la release portable usa `release-desktop.yml`.
Las imágenes se etiquetan `vollmed/api:0.3.0`, `vollmed/web:0.3.0` y `estable`. La
evidencia real de los tags se completa cuando el job `docker` se ejecute en CI.

## 6. Lectura

- **No verificado:** `up` limpio, Flyway real, login demo, persistencia tras
  reinicio y borrado con `-v`. La matriz de §2 queda PENDIENTE.
- **Cubierto por contrato:** variables, imágenes, Nginx, Compose, seed, etiquetas y
  job de CI. Un fallo de configuración se detecta en `node --test`.
- **Bloqueo:** sin Docker no hay forma de producir la evidencia de persistencia que
  exige T22. Al ejecutar §4 en un host con Docker, reemplazar los PENDIENTE por los
  resultados y adjuntar los `curl`/consultas transcriptos.
