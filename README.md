# Clínica Médica Vollmed

Aplicación web para la gestión de una clínica médica. Combina una **API REST en Java 17 con Spring Boot 4** y una **SPA en React 19**, e incluye autenticación JWT, administración de pacientes y médicos, agenda en tiempo real y reserva de consultas con las reglas de negocio de la clínica.

![Interfaz de Vollmed: listado de pacientes](api/docs/capturas/interfaz.png)

## Contenido

- [Tecnologías](#tecnologías)
- [Funcionalidades](#funcionalidades)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Requisitos](#requisitos)
- [Configuración](#configuración)
- [Ejecución](#ejecución)
- [Pruebas](#pruebas)
- [Docker Compose](#docker-compose)
- [Documentación](#documentación)
- [Datos de ejemplo](#datos-de-ejemplo)
- [Reglas de negocio](#reglas-de-negocio)
- [Licencia](#licencia)

## Tecnologías

### Backend

- **Java 17** y **Spring Boot 4.1.2**
- **Spring Web MVC**, **Spring Data JPA** e **Hibernate 7**
- **Spring Security 7** con autenticación **JWT** (`java-jwt 4.6.1`)
- **MySQL 8** y **Flyway** para migraciones
- **Springdoc OpenAPI 3.1.1** para la documentación interactiva
- **Spring Mail (Jakarta Mail)** para los avisos por correo de las consultas
- **WebSocket** para avisar de cambios en la agenda
- **Lombok**, **Maven** y pruebas con **JUnit 5** y **Spring Security Test**

### Frontend

- **React 19** y **React Router 7**
- **Vite 8** como servidor de desarrollo y empaquetador
- **CSS propio** con diseño responsive e identidad visual de la clínica
- Pruebas de componentes y utilidades con **node:test**, **Testing Library** y **jsdom**

## Funcionalidades

### API REST

- CRUD de médicos y pacientes con borrado lógico y paginación.
- Registro, listado, detalle y cancelación de consultas.
- Validaciones de negocio: horarios, anticipación, disponibilidad e inactividad.
- Asignación automática de un médico disponible cuando no se indica uno.
- Manejo estructurado de errores y respuestas de validación.
- Autenticación y autorización mediante JWT con roles `ROLE_ADMIN` y `ROLE_RECEPCION`.
- Avisos por email al agendar, al cancelar y un recordatorio el día anterior, con cola local,
  reintentos sin límite y cifrado TLS obligatorio.
- Auditoría de altas, cambios, bajas, reservas y cancelaciones.
- Documentación de la API con Swagger UI (desactivada en producción).

### Interfaz web

- Inicio de sesión y rutas protegidas; cierre automático de sesión por inactividad.
- **Pacientes**: búsqueda, alta, edición y eliminación lógica.
- **Médicos**: búsqueda por nombre, filtro por especialidad, alta y edición.
- **Agenda**: filtro por médico y fecha, actualización en tiempo real por WebSocket con ticket efímero de un solo uso.
- **Nueva consulta**: selección de paciente, médico y horario según disponibilidad.
- Mensajes de error accesibles, foco visible y navegación adaptada a móvil.

## Estructura del repositorio

```text
Clinica-Medica/
├── api/                     # Proyecto Spring Boot
│   ├── src/main/java/       # Código de la API por dominio
│   ├── src/main/resources/  # Configuración y migraciones Flyway
│   ├── src/test/java/       # Pruebas del backend
│   ├── frontend/            # Aplicación React + Vite
│   ├── test/                # Pruebas de servicios, hooks y utilidades
│   ├── docs/                # Guía de usuario y capturas
│   └── specs/               # Especificación y plan de la interfaz
├── LICENSE
└── README.md
```

## Requisitos

- **Java 17** o superior.
- **MySQL 8** en ejecución.
- **Node.js 20** o superior y **npm** (para el frontend).
- Maven no es necesario: el proyecto incluye el wrapper `mvnw`.

## Configuración

El backend toma la conexión de base de datos y el secreto JWT de variables de entorno. Los valores por defecto permiten trabajar en local, salvo la contraseña de MySQL y, en producción, el secreto JWT, que son obligatorios.

| Variable | Descripción | Valor por defecto |
| --- | --- | --- |
| `VOLLMED_DB_URL` | URL JDBC de la base principal | `jdbc:mysql://localhost:3306/vollmed_api` |
| `VOLLMED_DB_USERNAME` | Usuario de MySQL | `root` |
| `VOLLMED_DB_PASSWORD` | Contraseña de MySQL | **sin valor: hay que definirla** |
| `VOLLMED_JWT_SECRET` | Secreto para firmar los JWT | En local hay un valor de desarrollo; **en producción es obligatorio y no tiene default** |
| `WEBSOCKET_ALLOWED_ORIGINS` | Origen del frontend autorizado para WebSocket | **obligatorio en producción** |

Bases de datos necesarias:

- `vollmed_api` para la aplicación.
- `vollmed_api_test` para las pruebas del backend.

Flyway crea y actualiza el esquema automáticamente al arrancar.

En producción existe el perfil `production`, que utiliza `DATASOURCE_URL`, `DATASOURCE_USERNAME`, `DATASOURCE_PASSWORD`, `VOLLMED_JWT_SECRET` y `WEBSOCKET_ALLOWED_ORIGINS`; además exige TLS para MySQL, desactiva Swagger/OpenAPI y no acepta el secreto JWT de desarrollo.

El login limita los intentos fallidos por IP: 10 intentos cada 15 minutos y bloqueo de 15 minutos. Se puede ajustar con `seguridad.login.max-intentos`, `seguridad.login.minutos-ventana` y `seguridad.login.minutos-bloqueo`.

### Correo (avisos de consultas)

Los avisos salen contra un servidor SMTP configurado por la clínica. En desarrollo está
desactivado (`app.email.enabled=false`); si falta el servidor, el remitente o la
configuración, la cita se guarda igual y los avisos quedan pendientes en la tabla
`envios_email` hasta que se corrijan.

| Propiedad | Descripción | Valor por defecto |
| --- | --- | --- |
| `app.email.enabled` | Activa el envío real | `false` |
| `app.email.host` / `app.email.puerto` | Servidor SMTP | vacío / `587` |
| `app.email.usuario` / `app.email.password` | Credenciales, solo si el servidor las exige | vacío |
| `app.email.cifrado` | `STARTTLS` o `SSL` (nunca texto plano) | `STARTTLS` |
| `app.email.remitente.nombre` / `.direccion` | Remitente de los avisos | vacío |
| `app.email.clinica.nombre` / `.direccion` | Datos que aparecen en el correo (opcionales) | vacío |
| `app.email.hora-recordatorio` | Hora local (`HH:mm`, 24 h) del día anterior a la cita | `18:00` |

En la versión portable estos valores se editan en el bloque `email` de `data/config.json` y
el shell los pasa al jar como `VOLLMED_EMAIL_*` (ver [`desktop/README.md`](desktop/README.md)).

### Roles y auditoría

- `ROLE_RECEPCION`: operación diaria (listados, altas, ediciones, reservas y cancelaciones).
- `ROLE_ADMIN`: además puede eliminar médicos y pacientes.
- El usuario demo `recepcion.e2e` queda como administrador solo para la demo.
- Para promover otro usuario:
  ```sql
  UPDATE usuario SET rol = 'ROLE_ADMIN' WHERE login = 'usuario.deseado';
  ```
- Cada operación sensible se registra en la tabla `auditoria` (usuario, acción, entidad, id, detalle y fecha).

### Base de datos de producción

El script `api/docs/sql/usuario-produccion.sql` crea un usuario de aplicación con permisos mínimos. No uses `root` en producción. La conexión del perfil `production` exige `sslMode=REQUIRED`.

### Seguridad del repositorio

- `.github/dependabot.yml` revisa Maven y npm cada semana, y GitHub Actions cada mes.
- `.github/workflows/codeql.yml` analiza Java y JavaScript en cada push/PR a `main`.
- Se recomienda proteger `main` sin force-push ni borrado, y activar secret scanning y push protection en la configuración del repositorio.

## Ejecución

### 1. Backend

```bash
cd api
./mvnw spring-boot:run
```

En Windows:

```powershell
cd api
.\mvnw.cmd spring-boot:run
```

La API queda disponible en `http://localhost:8080`.

### 2. Frontend

En otra terminal:

```bash
cd api/frontend
npm install
npm run dev
```

La aplicación se abre en `http://localhost:5173`. Vite redirige `/api` al backend y `/ws` al WebSocket.

Para generar la versión de producción:

```bash
npm run build
```

## Pruebas

### Backend

Requiere MySQL en ejecución y las bases `vollmed_api` y `vollmed_api_test`:

```bash
cd api
./mvnw test
```

En Windows: `.\mvnw.cmd test`.

### Frontend

Desde `api/`, con las dependencias instaladas:

```bash
node --test "test/*.test.mjs" "frontend/test/componentes/*.test.mjs"
```

La suite cubre servicios, hooks, utilidades, componentes y maquetación (140 pruebas).

## Documentación

- **Swagger UI**: `http://localhost:8080/swagger-ui.html`
- **Guía de usuario**: [`api/docs/guia-usuario.md`](api/docs/guia-usuario.md)
- **Especificación de la interfaz**: [`api/specs/001-front-end/spec.md`](api/specs/001-front-end/spec.md)
- **Plan de implementación**: [`api/specs/001-front-end/plan.md`](api/specs/001-front-end/plan.md)
- **Spec de avisos por email**: [`api/specs/003-emails/spec.md`](api/specs/003-emails/spec.md)
- **App portable y correo**: [`desktop/README.md`](desktop/README.md)

## Operación y mantenimiento

El despliegue en la clínica se opera con los documentos y scripts de la spec 005:

- **Documentación operativa**: [`docs/operacion/`](docs/operacion/) — plan de
  mantenimiento, SLA, runbook, backup y restauración, checklist de release y
  registro de versiones.
- **Scripts y requisitos**: [`ops/README.md`](ops/README.md) — backup,
  restauración, monitoreo, actualizaciones, rotación de logs y variables
  `OPS_*`.
- **Pendientes de validación en servidor**:
  [`docs/operacion/pendientes-validacion.md`](docs/operacion/pendientes-validacion.md)
  — las evidencias T34–T39 requieren Docker, 7-Zip, USB y SMTP reales; no se
  validan en el host de desarrollo (RNF-11).

## Datos de ejemplo

Para probar la interfaz en un entorno local se incluye el usuario de demostración:

- **Usuario**: `recepcion.e2e`
- **Contraseña**: `Vollmed2026!`

Son credenciales de ejemplo para desarrollo; no deben utilizarse en producción.

## Docker Compose

Entorno reproducible para ejecución local o un servidor único. Levanta MySQL,
Redis, la API y el frontend sin instalar Java ni Node en el host. **No incluye**
la aplicación de escritorio portable: esa se sigue distribuyendo por su ZIP (ver
[`desktop/README.md`](desktop/README.md)).

### Requisitos

- **Docker Engine 24+** o **Docker Desktop** con WSL2 en Windows.
- **Docker Compose v2**: comprueba con `docker compose version`.
- 4 GB de RAM libres recomendados para construir las imágenes.

### Variables de entorno

1. Copia la plantilla y completa las **8 variables obligatorias**:
   `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`,
   `VOLLMED_DB_USERNAME`, `VOLLMED_DB_PASSWORD`, `VOLLMED_JWT_SECRET` y
   `REDIS_PASSWORD`.

   ```bash
   cp .env.example .env
   ```

2. Restringe los permisos del archivo con las credenciales:

   ```bash
   chmod 600 .env
   ```

   El `.env` **no se versiona**; solo se publica `.env.example`, sin valores.

3. Opcionalmente ajusta los puertos: `WEB_PORT=8080`, `API_PORT=8080`,
   `DB_PORT=3306` y `REDIS_PORT=6379`, y la zona horaria con `TZ=UTC`.

Si falta una variable obligatoria, `docker compose` aborta antes de crear
contenedores y nombra la variable que falta.

### Arranque

```bash
docker compose up -d --build
docker compose ps
```

`db` y `redis` esperan a estar `healthy`, la API aplica Flyway antes de abrir el
puerto y `web` espera a que la API esté sana. La aplicación queda en
`http://127.0.0.1:8080`.

| Variable | Por defecto | Visibilidad |
|---|---:|---|
| `WEB_PORT` | 8080 | Publicado en `127.0.0.1` |
| `API_PORT` | 8080 | Solo red interna |
| `DB_PORT` | 3306 | Solo red interna |
| `REDIS_PORT` | 6379 | Solo red interna |

Solo `web` publica un puerto en el host; `api`, `db`, `redis` y `seed` hablan
por la red interna de Compose.

### Perfil `demo` en Docker

El entorno Docker de la spec 004 puede crear un administrador de demostración
sin credenciales por defecto. Define `SEED_LOGIN` y `SEED_PASSWORD_HASH` en
`.env` y levanta el perfil `demo`:

```bash
docker compose --profile demo up -d
```

El servicio `seed` espera a que MySQL y la API estén sanos, inserta el usuario
con `ROLE_ADMIN` solo si el login no existe y termina. Sin `--profile demo` o
sin esas dos variables no crea ningún usuario.

Genera el hash bcrypt con `htpasswd`:

```bash
htpasswd -bnBC 10 "" 'TuClave' | tr -d ':\n'
```

Cada `$` del hash debe escaparse como `$$` al escribirlo en `.env`
(por ejemplo `$$2y$$05$$...`), porque Docker Compose usa `$` para interpolar
variables.

### Imágenes y etiquetas

El compose construye `vollmed/api:${APP_VERSION}` y
`vollmed/web:${APP_VERSION}`, con la versión fijada en `.env` (el ejemplo usa
`0.4.0`). Si falta `APP_VERSION`, Compose aborta antes de construir. Además de
la versión, el QA usa la etiqueta fija `estable` (nunca `latest`):

```bash
APP_VERSION=0.4.0 docker compose build
docker tag vollmed/api:0.4.0 vollmed/api:estable
docker tag vollmed/web:0.4.0 vollmed/web:estable
```

### Puerto ocupado

Solo `web` publica un puerto en el host, en `127.0.0.1:${WEB_PORT:-8080}`. Si
ese puerto ya está ocupado, Docker detiene el arranque del contenedor `web`
con un error del tipo `Bind for 127.0.0.1:8080 failed: port is already
allocated`. Cambia `WEB_PORT` en `.env` y vuelve a ejecutar `docker compose up`.

### Persistencia y bajas

- `docker compose down` detiene los contenedores y **conserva** los datos:
  MySQL en el volumen `vollmed_mysql_data` y los datos de la API en
  `vollmed_api_data`.
- `docker compose down -v` **destruye** esos volúmenes y con ellos todos los
  datos. Es una acción irreversible: úsala solo cuando quieras empezar de cero.
- Redis no usa volumen ni persiste datos.

### Diagnóstico y reintentos

```bash
docker compose ps
docker compose logs -f api
docker compose logs db
curl http://127.0.0.1:8080/actuator/health
```

El contenedor `api` usa `restart: on-failure:3`: tras el primer fallo hace
**3 reintentos**, es decir, hasta **4 arranques**. Si Flyway o la conexión con
MySQL fallan de forma persistente, el contenedor termina y el operador debe
revisar los logs e intervenir. `docker compose restart api` reinicia el
contador de reintentos. `/actuator/health` solo responde `UP` cuando Flyway ya
terminó y la base está disponible.

## Reglas de negocio

- Atención de lunes a sábado, de 07:00 a 19:00.
- Consultas de una hora de duración.
- Reserva con al menos 30 minutos de anticipación.
- No se puede reservar con médicos o pacientes inactivos.
- Un paciente no puede tener más de una consulta el mismo día.
- El médico no puede tener dos consultas en el mismo horario.
- Si no se indica médico, se asigna uno disponible automáticamente.
- Recordatorio por email el día anterior a la cita a las 18:00 (hora configurable).

## Licencia

Este proyecto se distribuye bajo la licencia **Apache 2.0**. Consulta el archivo [LICENSE](LICENSE) para más detalles.
