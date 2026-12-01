# Evidencia de Monitoreo — T13

Fecha: 2026-12-01
Spec: `specs/004-devops/spec.md` (RF-9 a RF-14)
Tareas: T7-T13 de `tasks.md`
Alcance: matriz de health (sano, sin MySQL, sin Redis, token inválido, disco bajo el
umbral) y matriz de `info`/`metrics` (200/401/403/404 anónimo), con los `curl`
transcriptos.

## 1. Entorno

- Windows 11, Java 17.0.12, PowerShell 5.1, `curl.exe` 8.x.
- Aplicación: `target/api-0.0.1-SNAPSHOT.jar`, compilada con
  `.\mvnw.cmd -DskipTests package`.
- Base de datos: MariaDB portable del proyecto (`desktop/vendor/mariadb`), puerto
  `3310`, base `vollmed_api`, usuario `root`, clave `t11`. No hay MySQL en `3306`.
- **No hay Docker ni Redis en el host**, así que la fila de Redis se verifica con el
  puerto `6379` cerrado y la fila de disco se verifica con el umbral alto sobre el
  disco real (ver §6). La receta `tmpfs` de la spec queda transcripta para Linux.
- Hora local `-03:00`; los `Date` de las respuestas están en UTC.

### 1.1 Arranque de la base

```powershell
Start-Process "C:\...\desktop\vendor\mariadb\bin\mysqld.exe" `
  -ArgumentList "--defaults-file=C:\Users\juans\AppData\Local\Temp\opencode\mariadb-t11\my.ini"
```

### 1.2 Usuarios para los JWT

En este punto el seed de demo es T18 y la tabla `usuario` está vacía. Para poder
probar `200/401/403` se crearon dos usuarios con la clave `Vollmed2026!` (hash
bcrypt generado con `BCryptPasswordEncoder`):

```sql
INSERT INTO usuario (login, clave, rol) VALUES
  ('recepcion.e2e', '$2a$10$Em0TT8guxIA0EUPvWvDaMetjWkhV/USpDyV8gUQW1EUKOacnW61tW', 'ROLE_ADMIN'),
  ('recepcion.t13', '$2a$10$Em0TT8guxIA0EUPvWvDaMetjWkhV/USpDyV8gUQW1EUKOacnW61tW', 'ROLE_RECEPCION');
```

Cuando exista el seed de T18, alcanza con `recepcion.e2e` / `Vollmed2026!`; el
usuario `recepcion.t13` solo existe para obtener el `ROLE_RECEPCION`.

### 1.3 Arranque de la API

```powershell
$env:VOLLMED_DB_URL="jdbc:mysql://127.0.0.1:3310/vollmed_api"
$env:VOLLMED_DB_USERNAME="root"
$env:VOLLMED_DB_PASSWORD="t11"
# Solo para MariaDB a través del conector MySQL; con MySQL 8 (CI/Docker) no hace falta.
$env:SPRING_JPA_DATABASE_PLATFORM="org.hibernate.dialect.MariaDBDialect"
java -jar target\api-0.0.1-SNAPSHOT.jar
```

### 1.4 Tokens

```powershell
$b = "http://127.0.0.1:8080"
$admin = (curl.exe -s -X POST -H "Content-Type: application/json" `
  -d '{\"login\":\"recepcion.e2e\",\"clave\":\"Vollmed2026!\"}' "$b/login" |
  ConvertFrom-Json).jwtToken
$recepcion = (curl.exe -s -X POST -H "Content-Type: application/json" `
  -d '{\"login\":\"recepcion.t13\",\"clave\":\"Vollmed2026!\"}' "$b/login" |
  ConvertFrom-Json).jwtToken
```

## 2. Matriz de health

| Fila | Condición | HTTP | Cuerpo | Tiempo |
|---|---|---|---|---|
| Sano | MySQL arriba, Redis ausente, umbral 10 | **200** | `{"status":"UP"}` | inmediato |
| Sin MySQL | `mariadb-admin shutdown` | **503** | `{"status":"DOWN"}` | 30,4 s |
| MySQL recuperado | relanzar `mysqld` | **200** | `{"status":"UP"}` | inmediato |
| Sin Redis | puerto `6379` cerrado (`management.health.redis.enabled=false`) | **200** | `{"status":"UP"}` | inmediato |
| Token inválido | `Authorization: Bearer token-invalido` sobre health | **200** | `{"status":"UP"}` | inmediato |
| Disco bajo umbral | umbral 90 sobre disco con 45,85 % libre (instancia en `8081`) | **503** | `{"status":"DOWN"}` | 6 s |

### 2.1 Sano

```powershell
curl.exe -i http://127.0.0.1:8080/actuator/health
```

```
HTTP/1.1 200
X-Content-Type-Options: nosniff
X-XSS-Protection: 0
Cache-Control: no-cache, no-store, max-age=0, must-revalidate
Pragma: no-cache
Expires: 0
X-Frame-Options: DENY
Content-Type: application/vnd.spring-boot.actuator.v3+json
Transfer-Encoding: chunked
Date: Tue, 01 Dec 2026 16:49:56 GMT

{"status":"UP"}
```

### 2.2 Sin MySQL

```powershell
& "$MDB\mariadb-admin.exe" -h 127.0.0.1 -P 3310 -u root -pt11 shutdown
curl.exe -i --max-time 90 http://127.0.0.1:8080/actuator/health
```

```
HTTP/1.1 503
X-Content-Type-Options: nosniff
X-XSS-Protection: 0
Cache-Control: no-cache, no-store, max-age=0, must-revalidate
Pragma: no-cache
Expires: 0
X-Frame-Options: DENY
Content-Type: application/vnd.spring-boot.actuator.v3+json
Transfer-Encoding: chunked
Date: Tue, 01 Dec 2026 16:53:23 GMT
Connection: close

{"status":"DOWN"}
```

La respuesta tarda **30,4 s** porque el health espera el `connectionTimeout` de
Hikari. Es el comportamiento esperado y condiciona los timeouts del `HEALTHCHECK`
de T14.

### 2.3 MySQL recuperado

```powershell
Start-Process "$MDB\mysqld.exe" -ArgumentList "--defaults-file=...\mariadb-t11\my.ini"
curl.exe -i http://127.0.0.1:8080/actuator/health
```

```
HTTP/1.1 200
...
Date: Tue, 01 Dec 2026 16:53:38 GMT

{"status":"UP"}
```

### 2.4 Sin Redis

Redis no está instalado ni escuchando:

```powershell
(Test-NetConnection -ComputerName 127.0.0.1 -Port 6379 -WarningAction SilentlyContinue).TcpTestSucceeded
# False
curl.exe -i http://127.0.0.1:8080/actuator/health
```

```
HTTP/1.1 200
...
Date: Tue, 01 Dec 2026 16:53:59 GMT

{"status":"UP"}
```

El cuerpo no lista componentes (`show-components=never` y `show-details=never`). La
ausencia de Redis no altera el agregado porque
`management.health.redis.enabled=false` en `application.properties`.

### 2.5 Token inválido

```powershell
curl.exe -i -H "Authorization: Bearer token-invalido" http://127.0.0.1:8080/actuator/health
```

```
HTTP/1.1 200
...
Date: Tue, 01 Dec 2026 16:50:58 GMT

{"status":"UP"}
```

`SecurityFilter.shouldNotFilter` ignora `/actuator/health`: el health es público y
un token inválido no lo degrada ni provoca `401`.

## 3. Matriz de `info` y `metrics`

| Endpoint | Anónimo | `ROLE_RECEPCION` | `ROLE_ADMIN` |
|---|---|---|---|
| `/actuator/info` | **401** | **403** | **200** |
| `/actuator/metrics` | **401** | **403** | **200** |
| `/actuator/env` (no expuesto) | **404** | — | **404** |
| `/actuator/beans` (no expuesto) | — | — | **404** |
| Ruta inexistente con JWT | — | — | **404** |

### 3.1 `info` anónimo, con recepción y con admin

```powershell
curl.exe -i http://127.0.0.1:8080/actuator/info
curl.exe -i -H "Authorization: Bearer $recepcion" http://127.0.0.1:8080/actuator/info
curl.exe -i -H "Authorization: Bearer $admin" http://127.0.0.1:8080/actuator/info
```

```
# anónimo
HTTP/1.1 401
...
{"mensaje":"No autenticado: token ausente o inválido"}

# ROLE_RECEPCION
HTTP/1.1 403
...
{"timestamp":"2026-12-01T16:50:58.280Z","status":403,"error":"Forbidden","path":"/actuator/info"}

# ROLE_ADMIN
HTTP/1.1 200
...
Content-Length: 117

{"build":{"artifact":"api","name":"api","time":"1980-02-01T00:00:00Z","version":"0.0.1-SNAPSHOT","group":"med.voll"}}
```

`info` muestra **solo** `build`: no aparecen `git`, `env` ni `java`, y no hay datos
personales.

### 3.2 `metrics` anónimo, con recepción y con admin

```powershell
curl.exe -i http://127.0.0.1:8080/actuator/metrics
curl.exe -i -H "Authorization: Bearer $recepcion" http://127.0.0.1:8080/actuator/metrics
curl.exe -i -H "Authorization: Bearer $admin" http://127.0.0.1:8080/actuator/metrics
```

```
# anónimo
HTTP/1.1 401
...
{"mensaje":"No autenticado: token ausente o inválido"}

# ROLE_RECEPCION
HTTP/1.1 403
...
{"timestamp":"2026-12-01T16:50:58.352Z","status":403,"error":"Forbidden","path":"/actuator/metrics"}

# ROLE_ADMIN
HTTP/1.1 200
...
{"names":["application.ready.time","application.started.time","disk.free","disk.total",
"executor.active", ... 96 nombres en total ...]}
```

La lista de 96 métricas no contiene identificadores de médicos, pacientes ni
consultas; son métricas de JVM, Hikari, HTTP, disco, seguridad y proceso.

### 3.3 Endpoints no expuestos y ruta inexistente

```powershell
curl.exe -i http://127.0.0.1:8080/actuator/env
curl.exe -i -H "Authorization: Bearer $admin" http://127.0.0.1:8080/actuator/env
curl.exe -i -H "Authorization: Bearer $admin" http://127.0.0.1:8080/actuator/beans
curl.exe -i -H "Authorization: Bearer $admin" http://127.0.0.1:8080/no-existe-123
```

```
# /actuator/env anónimo
HTTP/1.1 404
...
{"timestamp":"2026-12-01T16:51:55.342Z","status":404,"error":"Not Found","path":"/actuator/env"}

# /actuator/env con admin
HTTP/1.1 404
...
{"timestamp":"2026-12-01T16:50:58.414Z","status":404,"error":"Not Found","path":"/actuator/env"}

# /actuator/beans con admin
HTTP/1.1 404
...
{"timestamp":"2026-12-01T16:50:58.441Z","status":404,"error":"Not Found","path":"/actuator/beans"}

# /no-existe-123 con admin
HTTP/1.1 404
...
{"timestamp":"2026-12-01T16:50:58.484Z","status":404,"error":"Not Found","path":"/no-existe-123"}
```

`/actuator/**` tiene `permitAll` **después** de las reglas de `health`, `info` y
`metrics`, así que lo no expuesto da `404` y no `401` (incluido el dispatch de
`/error`, que también es `permitAll`). En cambio, una ruta fuera de `/actuator/**`
sin JWT sigue dando `401` porque toda la API requiere autenticación:

```powershell
curl.exe -i http://127.0.0.1:8080/no-existe-123
```

```
HTTP/1.1 401
...
{"mensaje":"No autenticado: token ausente o inválido"}
```

## 4. Métricas HTTP sin datos personales

```powershell
curl.exe -s -H "Authorization: Bearer $admin" `
  http://127.0.0.1:8080/actuator/metrics/http.server.requests
```

```
{"availableTags":[
  {"tag":"exception","values":["none"]},
  {"tag":"method","values":["POST","GET"]},
  {"tag":"error","values":["none"]},
  {"tag":"uri","values":["NOT_FOUND","/actuator/info","/actuator/health","/login","UNKNOWN","/actuator/metrics"]},
  {"tag":"outcome","values":["CLIENT_ERROR","SUCCESS"]},
  {"tag":"status","values":["404","200","401","403"]}
],"baseUnit":"seconds",
"measurements":[{"statistic":"COUNT","value":26.0},
{"statistic":"TOTAL_TIME","value":0.5409876},
{"statistic":"MAX","value":0.1424533}],
"name":"http.server.requests"}
```

La etiqueta `uri` solo contiene plantillas: la ruta inexistente queda como
`NOT_FOUND` (no la URL literal `no-existe-123`) y no hay IDs numéricos. El
`status=404` confirma el `404` real de RF-12.

## 5. `info` y la fecha de build

`build.time` es `1980-02-01T00:00:00Z` (ISO-8601 UTC), no la fecha de la
compilación. Es el timestamp reproducible por defecto de `build-info` en Spring
Boot 4 cuando no se configura `project.build.outputTimestamp`. Cumple el requisito
de formato de RF-13, pero para un valor real conviene fijar
`project.build.outputTimestamp` en la release (T23).

## 6. Disco bajo el umbral: equivalente Windows y receta `tmpfs`

En este host no hay Docker ni `tmpfs`. El indicador mide lo mismo (`totalSpace` y
`usableSpace` del `FileStore` de `monitoring.disco.ruta`), así que se usó el umbral
alto sobre el disco real: `C:` tenía **45,85 % libre** y se arrancó una segunda
instancia con `monitoring.disco.minimo-porcentaje=90`.

```powershell
$env:SERVER_PORT="8081"
$env:MONITORING_DISCO_MINIMO_PORCENTAJE="90"
java -jar target\api-0.0.1-SNAPSHOT.jar
curl.exe -i http://127.0.0.1:8081/actuator/health
```

```
HTTP/1.1 503
...
Date: Tue, 01 Dec 2026 16:55:02 GMT
Connection: close

{"status":"DOWN"}
```

La receta original de la spec, en Linux, llena el `tmpfs` para que el porcentaje
libre quede por debajo del umbral (un `tmpfs` vacío está al 100 % y no sirve):

```bash
sudo mkdir -p /mnt/tmpfs-t13
sudo mount -t tmpfs -o size=1m tmpfs /mnt/tmpfs-t13
# Deja ~40 % libre: 600 KiB de 1 MiB.
sudo dd if=/dev/zero of=/mnt/tmpfs-t13/lleno bs=1k count=600
MONITORING_DISCO_RUTA=/mnt/tmpfs-t13 \
MONITORING_DISCO_MINIMO_PORCENTAJE=90 \
java -jar target/api-0.0.1-SNAPSHOT.jar
curl -i http://127.0.0.1:8080/actuator/health   # 503 {"status":"DOWN"}
sudo umount /mnt/tmpfs-t13
```

Con `90`, un `tmpfs` vacío daría `UP` (100 % libre) y por eso se llena antes de
medir. El borde exacto del umbral (10 % justo = `UP`) está cubierto por
`DiskSpacePolicyTest`.

## 7. Limpieza

```powershell
# Detener la API
Get-NetTCPConnection -LocalPort 8080 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
# Detener MariaDB portable
& "$MDB\mariadb-admin.exe" -h 127.0.0.1 -P 3310 -u root -pt11 shutdown
```
