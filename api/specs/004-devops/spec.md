# Spec 004 — DevOps: CI, Monitoreo y Docker

## 1. Contexto y objetivo
La v0.2.0 ya tiene release portable, pero el proyecto carece de integración continua general, de endpoints de salud y de una forma reproducible de levantar API, frontend, MySQL y Redis juntos. El objetivo de la v0.3.0 es incorporar tres piezas acotadas: CI con la suite completa sobre MySQL real, Monitoreo básico con Actuator y un entorno Docker Compose para ejecución local/servidor único. No se busca desplegar en la nube ni automatizar releases.

## 2. Usuarios
- **Desarrollador**: necesita que cada cambio se valide automáticamente.
- **Revisor de PR**: necesita checks obligatorios y reproducibles antes de integrar.
- **Administrador de la clínica**: necesita saber si el sistema y sus dependencias están operativos.
- **Operador de despliegue**: necesita levantar el sistema con un comando y configuración explícita.
- **Responsable de seguridad**: necesita que no haya secretos en el repositorio, imágenes ni logs.

## 3. Historias de usuario
- Como desarrollador, quiero que cada push o PR ejecute toda la suite con MySQL real para detectar roturas antes de integrar.
- Como revisor, quiero que `main` exija checks verdes y que un test o build fallido bloquee la integración.
- Como administrador, quiero una URL de salud pública que diga si el servicio puede atender, sin exponer detalles internos.
- Como administrador, quiero consultar información y métricas autenticado como `ROLE_ADMIN`.
- Como operador, quiero levantar API, frontend, MySQL y Redis con `docker compose up` y conservar los datos de MySQL entre reinicios.
- Como responsable de seguridad, quiero que las credenciales se pasen por entorno desde un `.env` no versionado y que los contenedores de aplicación no corran como root.

## 4. Requisitos funcionales

### CI
- **RF-1**: CUANDO se hace push a `main`, se abre un pull request hacia `main` o se marca un PR como listo para revisión, EL PIPELINE DE CI DEBE ejecutarse automáticamente. Los borradores (`draft`) NO DEBEN ejecutar jobs hasta pasar a revisión. También DEBE poder lanzarse manualmente. Los tags `v*` NO DEBEN disparar este pipeline; siguen usando el workflow de release.
- **RF-2**: LA RAMA `main` DEBE estar protegida y DEBE exigir los checks `backend`, `frontend`, `desktop` y `docker` en verde antes de integrar cambios.
- **RF-3**: CUANDO se ejecuta el pipeline, EL JOB `backend` DEBE usar un MySQL 8.0 oficial efímero, crear las bases `vollmed_api` y `vollmed_api_test`, y ejecutar la suite completa del backend y `EncoladoEmailIntegrationIT` con `-Dvollmed.it=true`. Si cualquier prueba falla, el job DEBE quedar en rojo.
- **RF-4**: CUANDO se ejecuta el pipeline, EL JOB `frontend` DEBE usar Node 22 LTS, ejecutar todos los tests del frontend y completar `vite build`. Si los tests o el build fallan, el job DEBE quedar en rojo. El artefacto de build NO necesita conservarse.
- **RF-5**: CUANDO se ejecuta el pipeline, EL JOB `desktop` DEBE usar Node 22 LTS, instalar dependencias con `npm ci` sin descargar el binario de Electron (la suite no abre la interfaz) y ejecutar los tests del shell con `node --test`.
- **RF-6**: CUANDO `backend`, `frontend` y `desktop` terminen en verde, EL JOB `docker` DEBE construir las imágenes de API y frontend con un `.env` efímero de valores ficticios, usando el mismo `docker compose build` que ejecuta el operador, sin publicarlas en ningún registro. La plataforma soportada es `linux/amd64`.
- **RF-7**: EL PIPELINE NO DEBE desplegar en ningún servidor, publicar imágenes, crear releases ni modificar tags existentes.
- **RF-8**: EL PIPELINE NO DEBE requerir secretos reales y DEBE funcionar igual en PRs desde forks y en PRs de Dependabot. Las credenciales del MySQL de CI son efímeras y propias del runner.

### Monitoreo
- **RF-9**: CUANDO un cliente consulta `/actuator/health`, EL SISTEMA DEBE responder `200` con el cuerpo exacto `{"status":"UP"}` o `503` con el cuerpo exacto `{"status":"DOWN"}`. NO DEBE incluir componentes, grupos, versiones, hosts, rutas, credenciales ni detalles de dependencias. El encabezado `Authorization` se ignora en este endpoint: un token ausente o inválido NO cambia la respuesta.
- **RF-10**: EL HEALTH DEBE evaluar MySQL, el espacio en disco y Redis con esta semántica:
  - MySQL: consulta de validación `SELECT 1` con timeout de 2 s. Si falla, el agregado es `DOWN` (`503`).
  - Disco: sistema de archivos de la ruta `MONITORING_DISCO_RUTA` (por defecto el directorio de trabajo). Si el espacio libre baja del `MONITORING_DISCO_MINIMO_PORCENTAJE` (10 % por defecto), el agregado es `DOWN` (`503`). En Docker la ruta es `/app/data`, respaldada por el volumen `vollmed_api_data`; el disco de MySQL se vigila con el healthcheck de su propio contenedor.
  - Redis: su indisponibilidad, lentitud o credenciales incorrectas NO DEBEN cambiar el agregado (`200 UP`), porque la aplicación opera con caché degradada. El indicador de Redis queda deshabilitado y se documenta así.
  - SMTP y la cola de emails NO forman parte del health: el correo es opcional y la cola tolera fallos.
- **RF-11**: CUANDO un usuario se autentica con JWT y `ROLE_ADMIN` y consulta `/actuator/info`, `/actuator/metrics` o `/actuator/metrics/{nombre}`, EL SISTEMA DEBE permitir el acceso. SI la petición es anónima, ENTONCES DEBE responder `401`. SI está autenticada sin `ROLE_ADMIN`, ENTONCES DEBE responder `403`.
- **RF-12**: EL SISTEMA SOLO DEBE exponer por HTTP `health`, `info`, `metrics` y `metrics/{nombre}`. Cualquier otro endpoint de Actuator (`env`, `beans`, `heapdump`, `threaddump`, `loggers`, `caches`, índice `/actuator`, etc.) DEBE responder `404` para todos los usuarios, estén o no autenticados: la lista de exposición es la única puerta y la cadena de seguridad debe dejar que el `404` lo produzca el mapeo.
- **RF-13**: `/actuator/info` SOLO DEBE mostrar nombre de la aplicación, versión y fecha de build en ISO-8601 UTC; si no hay `build-info` (ejecución con `spring-boot:run`), la fecha se omite. Las métricas NO DEBEN usar etiquetas con datos personales ni identificadores de pacientes, consultas o médicos; las rutas HTTP DEBEN etiquetarse con plantillas y las no encontradas con `NOT_FOUND`.
- **RF-14**: MIENTRAS la aplicación arranca o aplica migraciones, `/actuator/health` NO DEBE responder `UP`: el servidor web no abre el puerto hasta terminar el arranque (incluido Flyway). Durante un apagado ordenado el endpoint PUEDE dejar de responder. El healthcheck de Docker DEBE usar este endpoint y `depends_on: service_healthy` para no arrancar `web` antes de tiempo.

### Docker
- **RF-15**: CUANDO el operador ejecuta `docker compose up` con un `.env` válido, EL ENTORNO DEBE levantar exactamente estos servicios en el perfil por defecto: `db` (MySQL 8.0), `redis`, `api` (Spring Boot sobre JRE 17) y `web` (Nginx con el frontend). El servicio `seed` solo se ejecuta con el perfil `demo` y no cuenta como servicio del perfil por defecto.
- **RF-16**: POR DEFECTO SOLO `web` DEBE publicarse en el host, en `127.0.0.1:${WEB_PORT:-8080}`. `api`, `db`, `redis` y `seed` DEBEN comunicarse solo por la red interna de Compose y NO DEBEN publicar puertos. Los puertos internos DEBEN ser configurables con `API_PORT` (8080), `DB_PORT` (3306) y `REDIS_PORT` (6379), y `WEB_PORT` con `8080`.
- **RF-17**: CUANDO Nginx sirve el frontend, EL SISTEMA DEBE:
  - Entregar la SPA y devolver `index.html` en rutas profundas desconocidas.
  - Reenviar `/api/*` a la API quitando el prefijo `/api`.
  - Reenviar `/ws` a la API con upgrade de WebSocket, cabeceras `Upgrade`/`Connection`, `proxy_buffering off`, cabeceras `X-Forwarded-*` y timeout de 1 hora.
  - Aplicar timeouts de proxy finitos y no exponer la versión de Nginx en las respuestas.
- **RF-18**: SI falta una variable obligatoria del `.env`, ENTONCES `docker compose` DEBE fallar antes de crear contenedores, con un mensaje que nombre la variable. Las variables obligatorias son: `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `VOLLMED_DB_USERNAME`, `VOLLMED_DB_PASSWORD`, `VOLLMED_JWT_SECRET` y `REDIS_PASSWORD`; las credenciales NO DEBEN tener valor por defecto. `WEB_PORT` (8080) es opcional.
- **RF-19**: CUANDO arranca `api`, EL SISTEMA DEBE aplicar las migraciones Flyway antes de aceptar tráfico. SI una migración falla, ENTONCES el proceso DEBE terminar con error visible y el contenedor DEBE reintentar como máximo 3 veces después del primer fallo (4 arranques en total), reiniciando el contador al recrear el contenedor o ejecutar `docker compose restart`.
- **RF-20**: CUANDO el operador ejecuta `docker compose down` y luego `docker compose up`, EL SISTEMA DEBE conservar los datos de MySQL en el volumen nombrado `vollmed_mysql_data` y los datos de la API en `vollmed_api_data`. Redis NO DEBE usar volumen ni persistir. `docker compose down -v` DEBE borrar los datos y estar documentado como acción destructiva.
- **RF-21**: SI el operador levanta el perfil `demo` y `SEED_LOGIN`/`SEED_PASSWORD_HASH` están definidos, ENTONCES el servicio `seed` DEBE crear ese usuario con `ROLE_ADMIN` solo si no existe, y terminar. Sin perfil `demo` o sin esas variables, NO DEBE crear usuarios ni ejecutarse. Las credenciales demo NO DEBEN tener valores por defecto en el repositorio; el hash bcrypt se documenta en el README y sus `$` se escapan como `$$` en `.env`.
- **RF-22**: LAS IMÁGENES de `api` y `web` DEBEN ejecutarse con usuario no root y DEBEN usar bases oficiales y mínimas (JRE 17 para la API y Nginx sin privilegios para el frontend). Las imágenes de MySQL y Redis usan el arranque y el usuario propios de la imagen oficial.
- **RF-23**: LAS IMÁGENES construidas localmente DEBEN etiquetarse con `<version>` (`0.3.0`) además de la etiqueta `estable`, y el QA NO DEBE depender de `latest`.
- **RF-24**: EL ENTORNO DOCKER NO DEBE incluir la aplicación de escritorio portable; esta sigue distribuyéndose por su ZIP y su MariaDB embebida.

## 5. Requisitos no funcionales
- **RNF-1**: Cada job DEBE tener un timeout duro de 30 minutos (GitHub no admite el límite a nivel de workflow) y el pipeline completo DEBE apuntar a 20 minutos o menos con cachés calientes. Se permiten cachés de Maven, npm y capas Docker; “checkout limpio” significa sin artefactos de builds anteriores, no sin caché.
- **RNF-2**: El pipeline DEBE ser reproducible desde un checkout limpio y NO DEBE requerir secretos reales para ejecutar tests ni builds.
- **RNF-3**: La única dependencia nueva de aplicación es Actuator, registrada como excepción al punto 1 de la constitución en `docs/constitution.md`. Docker, Nginx y las imágenes base son infraestructura, no dependencias de la aplicación.
- **RNF-4**: Los tests automatizados siguen usando solo dependencias del proyecto (constitución 4). MySQL 8 de CI, Docker y Compose son servicios de infraestructura reproducibles, no paquetes de test, y la constitución lo recoge como excepción explícita.
- **RNF-5**: Las imágenes DEBEN usar bases oficiales, JRE 17 para la API, ejecutarse como usuario no root en `api` y `web`, y NO DEBEN contener secretos, `.env` ni claves. La plataforma soportada es `linux/amd64`.
- **RNF-6**: Los logs de CI y de contenedores NO DEBEN imprimir contraseñas, tokens ni cadenas de conexión con credenciales. `docker compose config` NO DEBE ejecutarse en CI con secretos reales. El `.env` DEBE quedar fuera de Git y, en sistemas Unix, con permisos `0600`.
- **RNF-7**: La ejecución local existente (`mvnw`, `npm run dev`, ZIP portable) DEBE seguir funcionando sin Docker obligatorio.
- **RNF-8**: Los puertos del compose DEBEN ser configurables y, por defecto, solo `web` se publica en `127.0.0.1`. `db`, `redis` y `api` no se publican al host.
- **RNF-9**: La documentación de operación DEBE estar en español en `README.md` y `desktop/README.md` según corresponda.
- **RNF-10**: Los contenedores DEBEN aceptar `TZ` como variable configurable para fechas y horas de las consultas; en CI se usa UTC. Los tests no deben depender de la zona horaria del runner.
- **RNF-11**: `/actuator/health` NO DEBE ejecutar escrituras ni operaciones costosas; usa comprobaciones de lectura con timeout acotado (2 s para MySQL y 2 s para disco). La protección contra abuso o rate limiting queda fuera de esta versión y se documenta como limitación.
- **RNF-12**: El esquema de base de datos NO cambia en esta spec; Flyway sigue en V10 y el seed de demo es una operación opcional, no una migración.
- **RNF-13**: El `.env` se guarda sin cifrar en reposo; es una excepción registrada, igual que en la 003. Se mitiga con permisos `0600`, exclusión de Git y ausencia de secretos en imágenes y logs.

## 6. Casos límite
- Redis caído, lento o con credenciales incorrectas: health `UP`; la aplicación sigue operando sin caché.
- MySQL caído, en solo lectura, con autenticación fallida o pool agotado: health `DOWN` (`503`) dentro del timeout de 2 s.
- Token inválido o vencido enviado a `/actuator/health`: se ignora y la respuesta sigue siendo `200`/`503`.
- MySQL tarda más que el healthcheck: `api` no abre el puerto ni se marca lista y `web` espera; no se acepta tráfico antes de Flyway.
- Migración Flyway fallida: `api` termina con error, 3 reintentos (4 arranques) y el operador ve el fallo; no hay reparación automática. Tras agotarlos, `web` no arranca y el operador debe intervenir.
- Volumen con esquema viejo o historial Flyway inconsistente: se aplican las migraciones pendientes; si no es posible, el arranque falla de forma visible.
- Volumen con permisos incorrectos: el arranque falla y se documenta; no se ejecuta MySQL como root del host.
- `.env` ausente, vacío o con variable obligatoria en blanco: fallo inmediato antes de crear contenedores.
- `.env` con caracteres especiales (`#`, `$`, comillas, espacios): se documenta el entrecomillado; el hash bcrypt se escribe con `$$` y nunca se imprime.
- Puerto `WEB_PORT` ocupado: `docker compose up` falla indicando el puerto; no deja un entorno parcial.
- `docker compose down` conserva MySQL y los datos de la API; `down -v` los borra y se avisa en la documentación.
- Reinicio del host: los servicios vuelven a arrancar con sus políticas de reinicio y los volúmenes se reutilizan.
- Colisión de nombres de proyecto/volúmenes: se fija `COMPOSE_PROJECT_NAME=vollmed`.
- PR desde fork o Dependabot: sin secretos, con `.env` ficticio y build de imágenes correcto.
- Cancelación o timeout de CI: no quedan volúmenes ni contenedores persistentes en el runner; se puede relanzar.
- Dos ejecuciones simultáneas: cada runner usa su propio MySQL efímero; no comparten base ni puerto.
- Rutas profundas de la SPA (`/consultas/123`) y recarga del navegador: devuelven `index.html`.
- WebSocket a través de Nginx: upgrade correcto, `proxy_buffering off`, timeout de 1 hora, `WEBSOCKET_ALLOWED_ORIGINS` con el origen público (`http://127.0.0.1:${WEB_PORT}` por defecto) y ticket efímero caducado.
- Métricas con rutas que contienen IDs: se etiquetan con plantillas y las desconocidas como `NOT_FOUND`, sin datos personales.
- Disco por debajo del 10 %: health `DOWN`; no se intenta liberar espacio automáticamente.
- SMTP caído o sin configurar: no afecta al health; los avisos quedan en cola.
- Acceso anónimo a `/actuator/info` o `/actuator/metrics`: `401`; endpoints no expuestos: `404` también para anónimos.
- Etiqueta de imagen incorrecta: el QA usa `0.3.0`; no se publica nada.
- Docker Desktop en Windows con WSL2: soportado en `linux/amd64`; ARM/Apple Silicon queda fuera de soporte.
- Apagado ordenado: health puede dejar de responder; no se promete `UP` durante el cierre.
- Un tag `v*` no pasa por el CI: la release usa su workflow propio y esa limitación queda documentada en la evidencia.

## 7. Fuera de alcance
- Kubernetes, AWS, Terraform y cualquier despliegue en nube.
- CD automático, despliegue por SSH y publicación de imágenes en GHCR u otro registro.
- HTTPS/TLS y certificados en Nginx (queda en HTTP local).
- Prometheus, Grafana, alertas, agregación de logs y APM.
- Backups, alta disponibilidad, escalado y recuperación ante desastres.
- Incluir la app de escritorio o su MariaDB embebida dentro de Docker.
- Cambios en reglas de negocio, consultas, emails, caché o interfaz. Sí se añaden la superficie de Monitoreo y su seguridad asociada.
- Rate limiting o autenticación adicional para `/actuator/health`.
- Soporte para arquitecturas ARM o imágenes multi-plataforma.
- Migrar el `.env` a Docker secrets o cifrado en reposo.

## 8. Criterios de finalización
- Workflow `ci.yml` en verde en `main` y en un PR de prueba, con `backend` (suite completa + IT contra MySQL 8.0), `frontend`, `desktop` y `docker`.
- Evidencia de un PR o commit de prueba donde un test fallido deja el check en rojo y bloquea la integración.
- `main` protegida con los cuatro checks obligatorios.
- Matriz de health verificada: `200 UP` con MySQL, disco y Redis sanos; `503 DOWN` sin MySQL; `503 DOWN` con disco por debajo del umbral (con `MONITORING_DISCO_RUTA` apuntando a un `tmpfs` pequeño); `200 UP` sin Redis; `200` con token inválido.
- `/actuator/info` y métricas: `200` con JWT `ROLE_ADMIN`, `401` anónimo, `403` autenticado sin rol; endpoints no expuestos `404` también para anónimos.
- `docker compose up` desde checkout limpio con `.env` derivado de `.env.example` levanta el sistema, aplica Flyway y deja la SPA y la API accesibles solo por `127.0.0.1:${WEB_PORT}`, sin usuario creado.
- Perfil `demo` con `SEED_LOGIN`/`SEED_PASSWORD_HASH` permite iniciar sesión como administrador; sin perfil no se crea ningún usuario.
- `docker compose down` + `up` conserva los datos; `down -v` los borra y queda documentado.
- No hay secretos en Git, imágenes, compose, `.env.example` ni logs.
- Documentación actualizada (`README.md`, `desktop/README.md`), `MEMORY.md` al día y release v0.3.0 publicada con el ZIP portable habitual (canal heredado de la 003) y el QA de esta spec.

## 9. Dudas abiertas
Ninguna. Las decisiones que estaban abiertas quedaron cerradas así:
- Umbral de disco: 10 % libre sobre `MONITORING_DISCO_RUTA`, configurable con `MONITORING_DISCO_MINIMO_PORCENTAJE`.
- Datos iniciales de Docker: el entorno arranca vacío; el perfil `demo` crea un único administrador solo si se pasan `SEED_LOGIN` y `SEED_PASSWORD_HASH`, sin credenciales por defecto.
- SMTP: excluido del health porque el correo es opcional y la cola tolera fallos.
- Redis: indicador deshabilitado; nunca cambia el agregado.
- Monitoreo es el nombre en español de la funcionalidad; «Monitoring» queda como término técnico de infraestructura.
