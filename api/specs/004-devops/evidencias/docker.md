# Evidencia del entorno Docker — T22

Fecha: 2026-12-01
Spec: `specs/004-devops/spec.md` (RF-15 a RF-24)
Tareas: T14-T23 de `tasks.md`

Estado: **EJECUTADO Y EN VERDE**. El workflow manual `docker-qa` corrió sobre
`main` en GitHub Actions:

- Run: [46730776889](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46730776889)
- Resultado: **success**, **0 fallos** en las 10 comprobaciones.
- El host local sigue **sin Docker**, así que el QA se ejecutó en el runner
  `ubuntu-latest` (Docker + Compose v2) mediante `workflow_dispatch`.
- El primer intento ([46729500253](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46729500253))
  falló solo el login demo: el `seed` no ejecutaba su script por un `command`
  escalar multilínea. Se corrigió en el PR #29 y el segundo run quedó limpio.

## 1. Matriz de comprobaciones

| # | Comprobación | Comando | Resultado real |
|---|---|---|---|
| 1 | `up` desde limpio | `docker compose build` + `docker compose --profile demo up -d` | OK: `db`/`redis` healthy, `api` healthy, `web` arriba, `seed` terminó |
| 2 | Flyway V1-V10 | `SELECT version, success FROM flyway_schema_history` | OK: 9 migraciones (`1,2,3,4,6,7,8,9,10`) con `success = 1` |
| 3 | login demo | `POST /api/login` | OK: `200` con JWT de `ROLE_ADMIN` |
| 4 | `down` + `up` conserva datos | `docker compose down` y `up -d` | OK: el dato de prueba siguió en MySQL |
| 5 | `down -v` borra datos | `docker compose down -v` y `up -d` | OK: la tabla de prueba desapareció |
| 6 | puertos | `docker compose ps` / `docker compose port web 8080` | OK: solo `web` en `127.0.0.1:8080`; `api`, `db` y `redis` sin puerto |
| 7 | permisos del `.env` | `stat -c '%a' .env` | OK: `0600` |
| 8 | ausencia de secretos | `git check-ignore` / `git ls-files -- .env` | OK: `.env` ignorado y no versionado |
| 9 | tags `v*` | `docker image ls` | OK: `vollmed/api:0.3.0`, `vollmed/api:estable`, `vollmed/web:0.3.0`, `vollmed/web:estable`; sin `latest` |
| 10 | health y WebSocket | `actuator/health` y `/ws` | OK: `{"status":"UP"}` y `/ws` responde `401` sin ticket |

## 2. Resultados clave transcriptos

Arranque:

```text
NAME              IMAGE               STATUS                    PORTS
vollmed-api-1     vollmed/api:0.3.0   Up (healthy)              8080/tcp
vollmed-db-1      mysql:8.0           Up (healthy)              3306/tcp, 33060/tcp
vollmed-redis-1   redis:7-alpine      Up (healthy)              6379/tcp
vollmed-web-1     vollmed/web:0.3.0   Up                        127.0.0.1:8080->8080/tcp
```

Flyway:

```text
1:1
2:1
3:1
4:1
6:1
7:1
8:1
9:1
10:1
```

Login y salud:

```text
POST /api/login -> 200 (JWT presente)
GET /actuator/health -> {"status":"UP"}
GET /ws (sin ticket) -> 401
```

Persistencia:

```text
down + up        -> SELECT COUNT(*) de qa_persistencia = 1
down -v + up     -> table_schema = vollmed_api, table_name = qa_persistencia = 0
```

## 3. Bug real detectado y corregido

El primer run insertó nada en `usuario` y el login dio `401`. La causa: el
`command` del servicio `seed` era un escalar multilínea y Compose lo dividía por
espacios, de modo que `sh -c` recibía solo `set`. Se cambió a una **lista de un
elemento** en `docker-compose.yml` (PR #29) y se añadió un contrato de regresión
en `test/composeSeed.test.js`.

## 4. Guion reproducible

```bash
# 1. Preparar el entorno
cp .env.example .env
# Completar las 8 variables obligatorias y SEED_LOGIN/SEED_PASSWORD_HASH.
chmod 600 .env

# 2. Validar y arrancar
docker compose config -q
DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose build
docker compose --profile demo up -d --build
docker compose ps

# Arranque sin perfil demo (sin usuario de demostracion)
docker compose up -d --build

# 3. Comprobar Flyway V1-V10
docker compose exec -T db mysql -u root -p"$MYSQL_ROOT_PASSWORD" vollmed_api \
  -e "SELECT version, success FROM flyway_schema_history ORDER BY installed_rank;"

# 4. Comprobar el login demo
curl -s -X POST "http://127.0.0.1:${WEB_PORT:-8080}/api/login" \
  -H "Content-Type: application/json" \
  -d '{"login":"<SEED_LOGIN>","clave":"<clave-demo>"}'

# 5. Persistencia: crear un dato, down, up y verificar que sigue.
docker compose down
docker compose up -d

# 6. Borrado total (destructivo)
docker compose down -v
docker compose up -d
```

`docker compose down -v` **destruye** los volúmenes `vollmed_mysql_data` y
`vollmed_api_data`: se pierden la base y los datos de la API. Es irreversible y
solo debe usarse para empezar de cero.

Para automatizarlo, el workflow `docker-qa` ejecuta esta misma secuencia y sube
el informe como artifact `qa-docker-evidencia`.

## 5. Cobertura por contrato

| Contrato | Qué cubre |
|---|---|
| `test/dockerfile.test.js` | imagen de la API, usuario no root, volumen y healthcheck |
| `test/nginxConfig.test.js` | SPA, `/api/`, `/ws` y plantilla de Nginx |
| `test/composeEnv.test.js` | `.env.example`, `.gitignore`, `db` y `redis` |
| `test/composeServices.test.js` | `api`/`web`, orden de arranque y puertos |
| `test/composeSeed.test.js` | perfil `demo`, guardas, script como lista y `ROLE_ADMIN` |
| `test/composeValidation.test.js` | variables obligatorias, `WEB_PORT` y etiquetas |
| `test/ciWorkflow.test.js` | `.env` ficticio, build amd64 y tags |
| `test/dockerQaWorkflow.test.js` | workflow manual de QA |

## 6. Lectura

- **Verificado en Actions:** `up` limpio, Flyway, login demo, persistencia tras
  `down`/`up`, borrado con `down -v`, puertos, `0600`, ausencia de secretos,
  etiquetas y health.
- **No verificado aquí:** el QA manual del ZIP portable en una carpeta limpia
  (requiere una sesión de escritorio Windows); queda anotado en `release.md`.
