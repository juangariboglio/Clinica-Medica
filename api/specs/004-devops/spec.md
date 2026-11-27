# Spec 004 — DevOps: CI, Monitoring y Docker

## 1. Contexto y objetivo
La v0.2.0 ya tiene release portable, pero el proyecto carece de integración continua general, de endpoints de salud y de una forma reproducible de levantar API, frontend, MySQL y Redis juntos. El objetivo de la v0.3.0 es incorporar tres piezas acotadas: CI con la suite completa sobre MySQL real, Monitoring básico con Actuator y un entorno Docker Compose para ejecución local/servidor único. No se busca desplegar en la nube ni automatizar releases.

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
- **RF-1**: CUANDO se hace push a `main`, se abre un pull request hacia `main` o se marca un PR como listo para revisión, EL PIPELINE DE CI DEBE ejecutarse automáticamente. Los borradores (`draft`) NO DEBEN ejecutarlo hasta pasar a revisión. También DEBE poder lanzarse manualmente. Los tags `v*` NO DEBEN disparar este pipeline; siguen usando el workflow de release.
- **RF-2**: LA RAMA `main` DEBE estar protegida y DEBE exigir los checks `backend`, `frontend`, `desktop` y `docker` en verde antes de integrar cambios.
- **RF-3**: CUANDO se ejecuta el pipeline, EL JOB `backend` DEBE usar un MySQL 8.0 oficial efímero, crear las bases `vollmed_api` y `vollmed_api_test`, y ejecutar la suite completa del backend con `-Dvollmed.it=true`, incluidos los tres `@SpringBootTest` y `EncoladoEmailIntegrationIT`. Si cualquier prueba falla, el job DEBE quedar en rojo.
- **RF-4**: CUANDO se ejecuta el pipeline, EL JOB `frontend` DEBE usar Node 22 LTS, ejecutar todos los tests del frontend y completar `vite build`. Si los tests o el build fallan, el job DEBE quedar en rojo. El artefacto de build NO necesita conservarse.
- **RF-5**: CUANDO se ejecuta el pipeline, EL JOB `desktop` DEBE usar Node 22 LTS, instalar dependencias con `npm ci` y ejecutar los tests del shell con `node --test`, sin abrir Electron ni la interfaz gráfica.
- **RF-6**: CUANDO `backend`, `frontend` y `desktop` terminen en verde, EL JOB `docker` DEBE construir las imágenes de API y frontend con un `.env` efímero de valores ficticios, sin publicarlas en ningún registro. La plataforma soportada es `linux/amd64`.
- **RF-7**: EL PIPELINE NO DEBE desplegar en ningún servidor, publicar imágenes, crear releases ni modificar tags existentes.
- **RF-8**: EL PIPELINE NO DEBE requerir secretos reales y DEBE funcionar igual en PRs desde forks y en PRs de Dependabot. Las credenciales del MySQL de CI son efímeras y propias del runner.

### Monitoring
- **RF-9**: CUANDO un cliente consulta `/actuator/health` sin autenticarse, EL SISTEMA DEBE responder `200` con cuerpo JSON que solo contenga `"status":"UP"`, o `503` con solo `"status":"DOWN"`. NO DEBE incluir componentes, versiones, hosts, rutas, credenciales ni detalles de dependencias.
- **RF-10**: EL HEALTH DEBE evaluar MySQL, el espacio en disco y Redis con esta semántica:
  - MySQL accesible y respondiendo a una consulta de validación: requerido. Si falla, el agregado es `DOWN` (`503`).
  - Espacio libre en el volumen de datos por debajo del umbral: requerido. Si baja del 10 % libre (configurable con `MONITORING_DISCO_MINIMO_PORCENTAJE`), el agregado es `DOWN` (`503`).
  - Redis no disponible, lento o con error de credenciales: opcional. El agregado sigue `UP` (`200`), porque la aplicación opera con caché degradada.
  - SMTP y la cola de emails NO forman parte del health: el correo es opcional y la cola tolera fallos.
- **RF-11**: CUANDO un usuario se autentica con JWT y `ROLE_ADMIN` y consulta `/actuator/info`, `/actuator/metrics` o `/actuator/metrics/{nombre}`, EL SISTEMA DEBE permitir el acceso. SI la petición es anónima, ENTONCES DEBE responder `401`. SI está autenticada sin `ROLE_ADMIN`, ENTONCES DEBE responder `403`.
- **RF-12**: EL SISTEMA SOLO DEBE exponer por HTTP `health`, `info`, `metrics` y `metrics/{nombre}`. Cualquier otro endpoint de Actuator (`env`, `beans`, `heapdump`, `threaddump`, `loggers`, `caches`, índice `/actuator`, etc.) DEBE responder `404` para todos los usuarios, estén o no autenticados.
- **RF-13**: `/actuator/info` SOLO DEBE mostrar nombre de la aplicación, versión y fecha de build. Las métricas NO DEBEN usar etiquetas con datos personales ni identificadores de pacientes, consultas o médicos; las rutas HTTP DEBEN etiquetarse con plantillas, no con IDs reales.
- **RF-14**: MIENTRAS la aplicación arranca o aplica migraciones, `/actuator/health` NO DEBE responder `UP`. Durante un apagado ordenado PUEDE dejar de responder. El healthcheck de Docker DEBE usar este endpoint para decidir si la API está lista.

### Docker
- **RF-15**: CUANDO el operador ejecuta `docker compose up` con un `.env` válido, EL ENTORNO DEBE levantar exactamente estos servicios: `db` (MySQL 8.0), `redis`, `api` (Spring Boot sobre JRE 17) y `web` (Nginx con el frontend). El servicio opcional `seed` solo se ejecuta con el perfil `demo`.
- **RF-16**: POR DEFECTO SOLO `web` DEBE publicarse en el host, en `127.0.0.1:${WEB_PORT}`. `api`, `db`, `redis` y `seed` DEBEN comunicarse solo por la red interna de Compose y NO DEBEN publicar puertos. Los puertos internos y `WEB_PORT` DEBEN ser configurables.
- **RF-17**: CUANDO Nginx sirve el frontend, EL SISTEMA DEBE:
  - Entregar la SPA y devolver `index.html` en rutas profundas desconocidas.
  - Reenviar `/api/*` a la API quitando el prefijo `/api`.
  - Reenviar `/ws` a la API con upgrade de WebSocket, cabeceras `Upgrade`/`Connection` y timeout de 1 hora.
  - Aplicar timeouts de proxy finitos y no exponer la versión de Nginx en las respuestas.
- **RF-18**: SI falta una variable obligatoria del `.env`, ENTONCES `docker compose` DEBE fallar antes de crear contenedores, con un mensaje que nombre la variable. Las variables obligatorias son: `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `VOLLMED_DB_USERNAME`, `VOLLMED_DB_PASSWORD`, `VOLLMED_JWT_SECRET`, `REDIS_PASSWORD` y `WEB_PORT`. `WEB_PORT` tiene valor por defecto `8080`; las credenciales NO DEBEN tener valor por defecto.
- **RF-19**: CUANDO arranca `api`, EL SISTEMA DEBE aplicar las migraciones Flyway antes de aceptar tráfico. SI una migración falla, ENTONCES el proceso DEBE terminar con error visible y el contenedor DEBE reintentar como máximo 3 veces; NO DEBE quedar en un bucle infinito.
- **RF-20**: CUANDO el operador ejecuta `docker compose down` y luego `docker compose up`, EL SISTEMA DEBE conservar los datos de MySQL en el volumen nombrado `vollmed_mysql_data`. Redis NO DEBE persistir. `docker compose down -v` DEBE borrar los datos y estar documentado como acción destructiva.
- **RF-21**: SI el operador levanta el perfil `demo` y `SEED_LOGIN`/`SEED_PASSWORD_HASH` están definidos, ENTONCES el servicio `seed` DEBE crear ese usuario con `ROLE_ADMIN` solo si no existe, y terminar. Sin perfil `demo` o sin esas variables, NO DEBE crear usuarios ni ejecutarse. Las credenciales demo NO DEBEN tener valores por defecto en el repositorio.
- **RF-22**: LAS IMÁGENES de `api` y `web` DEBEN ejecutarse con usuario no root y DEBEN usar bases oficiales y mínimas (JRE 17 para la API y Nginx sin privilegios para el frontend). Las imágenes de MySQL y Redis usan sus usuarios propios de la imagen oficial.
- **RF-23**: LAS IMÁGENES construidas localmente DEBEN etiquetarse con la versión de la aplicación (`0.3.0`) además de una etiqueta estable, y NO DEBEN depender de `latest` para el QA.
- **RF-24**: EL ENTORNO DOCKER NO DEBE incluir la aplicación de escritorio portable; esta sigue distribuyéndose por su ZIP y su MariaDB embebida.

## 5. Requisitos no funcionales
- **RNF-1**: El pipeline DEBE tener un timeout duro de 30 minutos y un objetivo de 20 minutos o menos con cachés calientes en un runner estándar. Se permiten cachés de Maven, npm y capas Docker; “checkout limpio” significa sin artefactos de builds anteriores, no sin caché.
- **RNF-2**: El pipeline DEBE ser reproducible desde un checkout limpio y NO DEBE requerir secretos reales para ejecutar tests ni builds.
- **RNF-3**: La única dependencia nueva de aplicación es Actuator, que esta spec registra como excepción al punto 1 de la constitución mientras sea la spec activa. Docker, Nginx y las imágenes base son infraestructura, no dependencias de la aplicación.
- **RNF-4**: Los tests automatizados siguen usando solo dependencias del proyecto (constitución 4). Los servicios de CI (MySQL oficial) y las imágenes Docker son infraestructura reproducible y no cuentan como paquetes de test.
- **RNF-5**: Las imágenes DEBEN usar bases oficiales, JRE 17 para la API, ejecutarse como usuario no root en `api` y `web`, y NO DEBEN contener secretos, `.env` ni claves. La plataforma soportada es `linux/amd64`.
- **RNF-6**: Los logs de CI y de contenedores NO DEBEN imprimir contraseñas, tokens ni cadenas de conexión con credenciales. `docker compose config` NO DEBE ejecutarse en CI con secretos reales.
- **RNF-7**: La ejecución local existente (`mvnw`, `npm run dev`, ZIP portable) DEBE seguir funcionando sin Docker obligatorio.
- **RNF-8**: Los puertos del compose DEBEN ser configurables y, por defecto, solo `web` se publica en `127.0.0.1`. `db`, `redis` y `api` no se publican al host.
- **RNF-9**: La documentación de operación DEBE estar en español en `README.md` y `desktop/README.md` según corresponda.
- **RNF-10**: Los contenedores DEBEN aceptar `TZ` como variable configurable para fechas y horas de las consultas; en CI se usa UTC. Los tests no deben depender de la zona horaria del runner.
- **RNF-11**: `/actuator/health` NO DEBE ejecutar escrituras ni operaciones costosas; solo comprobaciones de lectura con timeout acotado. La protección contra abuso o rate limiting queda fuera de esta versión.
- **RNF-12**: El esquema de base de datos NO cambia en esta spec; Flyway sigue en V10 y el seed de demo es una operación opcional, no una migración.

## 6. Casos límite
- Redis caído, lento o con credenciales incorrectas: health `UP`; la aplicación sigue operando sin caché.
- MySQL caído, en solo lectura, con autenticación fallida o pool agotado: health `DOWN` (`503`).
- MySQL tarda más que el healthcheck: `api` no se marca lista y Compose espera; no se acepta tráfico antes de Flyway.
- Migración Flyway fallida: `api` termina con error, como máximo 3 reintentos y el operador ve el fallo; no hay reparación automática.
- Volumen con esquema viejo o historial Flyway inconsistente: se aplican las migraciones pendientes; si no es posible, el arranque falla de forma visible.
- Volumen con permisos incorrectos: el arranque falla y se documenta; no se ejecuta MySQL como root del host.
- `.env` ausente, vacío o con variable obligatoria en blanco: fallo inmediato antes de crear contenedores.
- `.env` con caracteres especiales (`#`, `$`, comillas, espacios): se documenta el entrecomillado y los valores no se interpretan como secretos en logs.
- Puerto `WEB_PORT` ocupado: `docker compose up` falla indicando el puerto; no deja un entorno parcial.
- `docker compose down` conserva MySQL; `down -v` lo borra y se avisa en la documentación.
- Reinicio del host: los servicios vuelven a arrancar con sus políticas de reinicio y el volumen se reutiliza.
- Colisión de nombres de proyecto/volúmenes: se fija `COMPOSE_PROJECT_NAME=vollmed`.
- PR desde fork o Dependabot: sin secretos, con `.env` ficticio y build de imágenes correcto.
- Cancelación o timeout de CI: no quedan volúmenes ni contenedores persistentes en el runner; se puede relanzar.
- Dos ejecuciones simultáneas: cada runner usa su propio MySQL efímero; no comparten base ni puerto.
- Rutas profundas de la SPA (`/consultas/123`) y recarga del navegador: devuelven `index.html`.
- WebSocket a través de Nginx: upgrade correcto, timeout de 1 hora, reconexión del cliente y ticket efímero caducado.
- Métricas con rutas que contienen IDs: se etiquetan con plantillas y sin datos personales.
- Disco por debajo del 10 %: health `DOWN`; no se intenta liberar espacio automáticamente.
- SMTP caído o sin configurar: no afecta al health; los avisos quedan en cola.
- Acceso anónimo a `/actuator/info`, `/actuator/metrics` o endpoints no expuestos: `401` en los protegidos y `404` en los no expuestos.
- Etiqueta de imagen `latest` o versión incorrecta: el QA usa la etiqueta `0.3.0`; no se publica nada.
- Docker Desktop en Windows con WSL2: soportado en `linux/amd64`; ARM/Apple Silicon queda fuera de soporte.
- Apagado ordenado: health puede dejar de responder; no se promete `UP` durante el cierre.

## 7. Fuera de alcance
- Kubernetes, AWS, Terraform y cualquier despliegue en nube.
- CD automático, despliegue por SSH y publicación de imágenes en GHCR u otro registro.
- HTTPS/TLS y certificados en Nginx (queda en HTTP local).
- Prometheus, Grafana, alertas, agregación de logs y APM.
- Backups, alta disponibilidad, escalado y recuperación ante desastres.
- Incluir la app de escritorio o su MariaDB embebida dentro de Docker.
- Cambios en reglas de negocio, consultas, emails, caché o interfaz. Sí se añaden la superficie de Monitoring y su seguridad asociada.
- Rate limiting o autenticación adicional para `/actuator/health`.
- Soporte para arquitecturas ARM o imágenes multi-plataforma.

## 8. Criterios de finalización
- Workflow `ci.yml` en verde en `main` y en un PR de prueba, con `backend` (suite completa + IT contra MySQL 8.0), `frontend`, `desktop` y `docker`.
- Evidencia de un PR o commit de prueba donde un test fallido deja el check en rojo y bloquea la integración.
- `main` protegida con los cuatro checks obligatorios.
- Matriz de health verificada: `200 UP` con MySQL, Redis y disco sanos; `503 DOWN` sin MySQL; `503 DOWN` con disco bajo el umbral; `200 UP` sin Redis.
- `/actuator/info` y métricas: `200` con JWT `ROLE_ADMIN`, `401` anónimo, `403` autenticado sin rol; endpoints no expuestos `404`.
- `docker compose up` desde checkout limpio con `.env` derivado de `.env.example` levanta el sistema, aplica Flyway y deja la SPA y la API accesibles solo por `127.0.0.1:${WEB_PORT}`.
- Perfil `demo` con `SEED_LOGIN`/`SEED_PASSWORD_HASH` permite iniciar sesión como administrador; sin perfil no se crea ningún usuario.
- `docker compose down` + `up` conserva los datos; `down -v` los borra y queda documentado.
- No hay secretos en Git, imágenes, compose, `.env.example` ni logs.
- Documentación actualizada (`README.md`, `desktop/README.md`), `MEMORY.md` al día y release v0.3.0 publicada con el ZIP portable habitual y el QA de esta spec.

## 9. Dudas abiertas
Ninguna. Las decisiones que estaban abiertas quedaron cerradas así:
- Umbral de disco: 10 % libre, configurable con `MONITORING_DISCO_MINIMO_PORCENTAJE`.
- Datos iniciales de Docker: el entorno arranca vacío; el perfil `demo` crea un único administrador solo si se pasan `SEED_LOGIN` y `SEED_PASSWORD_HASH`, sin credenciales por defecto.
- SMTP: excluido del health porque el correo es opcional y la cola tolera fallos.
