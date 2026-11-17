# Clínica Médica Vollmed — versión portable (escritorio)

Aplicación de escritorio que arranca **todo en local**: MariaDB portable, la API de
Spring Boot y el frontend, sin necesidad de tener Java, Node ni MySQL instalados. Se
distribuye como un **ZIP** que se descomprime en cualquier carpeta y se ejecuta con
doble clic.

## Contenido del ZIP

Al descomprimir `ClinicaMedicaVollmed-<versión>-win-x64.zip` (los archivos van en la raíz
del ZIP, sin carpeta contenedora) se obtiene:

```text
<carpeta que tú elijas>/
├── Clínica Médica Vollmed.exe        # ejecutable principal
├── data/                             # SE CREA SOLO al primer arranque (ver abajo)
└── resources/
    ├── app.asar                      # código del proceso principal (main.js, lib/, …)
    ├── api/api.jar                   # API Spring Boot
    ├── frontend/dist/                # interfaz web compilada
    ├── jre/                          # JRE 17 recortada con jlink (~44 MB)
    ├── vendor/mariadb/               # MariaDB 11.4.13 portable (~290 MB)
    └── vendor/redis/                 # Redis 8.10.3 portable (~5 MB, caché)
```

La app usa **siempre** el Java de `resources/jre` y el MariaDB de `resources/vendor`,
nunca los del sistema.

## Requisitos para compilar (solo en la máquina que genera el ZIP)

- **Node.js 22+** y npm (los tests del frontend usan jsdom/undici, que requieren >= 22).
- **JDK 17** (se usa `jlink`; basta con que esté en el `PATH` o en `JAVA_HOME`).
- Conexión a Internet la primera vez (para descargar MariaDB si no está ya en `vendor/`).
- El **jar** y el **dist** ya compilados (ver más abajo).

## Cómo compilar el ZIP desde cero

```powershell
# 1. Compilar la API (genera api/target/api-0.0.1-SNAPSHOT.jar)
cd api
.\mvnw.cmd package -DskipTests

# 2. Compilar el frontend (genera api/frontend/dist)
cd frontend
npm install
npm run build

# 3. Preparar recursos y empaquetar (desde desktop/)
cd ..\..\desktop
npm install
npm run dist
```

`npm run dist` hace dos cosas:

1. `npm run prepare:assets` → `scripts/prepare.js`:
   - comprueba que existan el jar y el `dist` (si faltan, falla indicando el comando);
   - descarga MariaDB 11.4.13 si no está, **verifica su SHA-256** y la extrae en
     `vendor/mariadb`;
   - descarga Redis 8.10.3 si no está (tag inmutable, **SHA-256 verificado**) y
     **prueba el binario** con los mismos argumentos que usa la app;
   - crea la JRE con `jlink` en `build/jre` (solo los módulos que necesita Spring Boot);
   - copia el jar y el `dist` a `build/`;
   - **prueba el jar con esa JRE** antes de empaquetar (si faltara un módulo, avisa).
2. `electron-builder --win zip` → genera el ZIP en `desktop/release/`.

El icono (`build/icon.ico`) se versiona ya generado. Para regenerarlo:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/make-icon.ps1
```

### Ejecutar sin empaquetar (desarrollo)

```powershell
cd desktop
npm install
npm start
```

En este modo los datos viven en `desktop/.dev-data/` y se usa el Java y el MariaDB que
haya disponibles (o los de `desktop/vendor/mariadb`).

## Dónde van los datos

La carpeta **`data/` se crea junto al `.exe`** (no dentro de `resources/`) al primer
arranque:

```text
data/
├── config.json      # secreto JWT y contraseñas aleatorias (solo lectura del usuario)
├── logs/            # desktop.log, api.log, mariadb.log y redis.log
├── mysql/           # datos de MariaDB (InnoDB, base vollmed_api)
└── redis/           # directorio de trabajo de Redis (la caché no persiste)
```

Todo es local: no se envía nada a Internet.

## Cómo empezar de cero

1. Cierra la aplicación.
2. Borra la carpeta `data/` que está junto al `.exe`.
3. Vuelve a abrir el `.exe`: se crea de nuevo `data/`, se inicializa MariaDB y se
   recrea el usuario demo `recepcion.e2e` / `Vollmed2026!`.

Los puertos (web, API, MariaDB y Redis) se eligen libres en cada arranque, así que no
hay que configurar nada ni preocuparse por conflictos.

## Caché con Redis (spec 002)

La app incluye un **Redis portable 8.10.3** que acelera lecturas frecuentes (listado y
detalle de médicos, disponibilidad por especialidad y fecha) y guarda los contadores
de seguridad (intentos de login fallidos por IP y tickets de WebSocket). No hay que
configurar nada: arranca y se para junto con el resto de servicios.

- **Origen del binario**: compilación comunitaria del tag inmutable
  [`8.10.3` de `zkteco-home/redis-windows`](https://github.com/zkteco-home/redis-windows).
  `prepare.js` lo descarga y **verifica su SHA-256** en cada empaquetado. Redis es
  software con licencia **BSD**; el binario lo mantiene un proyecto comunitario
  (no oficial de Redis Ltd.), se fija por hash y, si el tag cambiara, el empaquetado
  fallaría en vez de meter algo no verificado.
- **La caché no es la fuente de verdad**: si Redis no puede arrancar (por ejemplo, si
  el antivirus bloqueara el binario), la app arranca igual en **modo degradado**, sin
  caché, leyendo siempre de MariaDB. Todo lo importante vive en la base de datos.
- **No persiste**: la caché se vacía al cerrar la app (`--save ""`, sin dump de disco).
  Consecuencia práctica: si una IP quedó **bloqueada por 10 intentos fallidos de
  login**, ese bloqueo se pierde al reiniciar la app y el contador vuelve a cero. Es
  una decisión de seguridad intencional: no guardar datos sensibles en disco.
- **Empezar de cero**: borrar `data/` también borra la caché (no hay nada que
  conservar) y regenera la contraseña aleatoria de Redis en `config.json`.

## Limitaciones conocidas

- **Solo Windows x64** en esta fase.
- El ZIP **no está firmado**. Al descargarlo de Internet, SmartScreen puede mostrar un
  aviso ("Windows protegió su PC"); se puede continuar con "Más información → Ejecutar
  de todas formas". Un ZIP generado en local no muestra ese aviso.
- El antivirus puede tardar en analizar los ~290 MB de MariaDB la primera vez.
- La contraseña del usuario demo es pública: es solo para la demo.
- El puerto de MariaDB es aleatorio y escucha en `127.0.0.1`; el MySQL del sistema
  (3306) no se toca nunca.
- La primera ejecución inicializa MariaDB y tarda algo más (~11 s frente a ~9 s de las
  siguientes).

## Publicar una release

El workflow **`release-desktop.yml`** (GitHub Actions) compila el ZIP portable en
`windows-latest` y lo adjunta automáticamente a la Release de GitHub. Se dispara al
publicar un tag `v*`, o a mano desde la pestaña *Actions* (ejecución manual para
probar, sin publicar nada).

Para cortar una versión:

```powershell
# 1. Subir la versión en desktop/package.json (edítala a mano, p. ej. 0.2.0)
# 2. Commit de los cambios
cd "C:\ruta\al\repo"
git add .
git commit -m "chore(desktop): versión 0.2.0"

# 3. Etiquetar y publicar el tag
git tag v0.2.0
git push origin main --follow-tags
```

El workflow hace: compilar la API (`mvnw package -DskipTests`) → tests del frontend
(`node --test`) → compilar el frontend (`npx vite build`) → `npm run dist` (descarga
MariaDB si hace falta, crea la JRE con `jlink` y empaqueta) → subir el ZIP como
artifact y adjuntarlo a la Release con notas generadas automáticamente.

Los **tests del backend no corren en CI** porque necesitan un MySQL real; ejecútalos
en local (`mvnw.cmd test`) antes de cortar la versión.

**Nota de SmartScreen:** el ZIP no está firmado con certificado de autenticación, así
que al descargarlo de GitHub, Windows puede mostrar el aviso «Windows protegió su
PC». Se continúa con *Más información → Ejecutar de todas formas*.
