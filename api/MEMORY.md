# MEMORY.md

Memoria del proyecto entre sesiones. Máximo ~50 líneas: resume o elimina lo que ya no aporte.

## Escritorio portable (F0–F3, 2026-10-30)
- **F0** validó MariaDB 11.4.13 portable + jar + `frontend/dist` + proxy Node. **F1/F2**:
  Electron sin empaquetar (`cd desktop; npm install; npm start`; datos en `.dev-data/`).
- **F3** empaqueta el ZIP portable. `npm run dist` = `scripts/prepare.js` +
  `electron-builder --win zip` → `desktop/release/ClinicaMedicaVollmed-0.1.0-win-x64.zip`.
- `desktop/electron-builder.yml`: target `zip` win-x64, `asar: true`, `compression: maximum`.
  `files`: `main.js`, `splash.html`, `lib/**`, `package.json` (+ deps de producción auto).
  `extraResources`: jar → `resources/api/api.jar`, dist → `resources/frontend/dist`,
  MariaDB → `resources/vendor/mariadb`, JRE → `resources/jre`.
- `scripts/prepare.js`: comprueba jar/dist (falla con el comando si faltan), descarga MariaDB
  verificando SHA-256 y extrae en `vendor/mariadb`, crea la JRE con `jlink` en `build/jre`
  (44 MB, lista explícita de módulos, **sin** `ALL-MODULE-PATH`) y prueba el jar con ella.
- Empaquetada, `resolveJava()` usa **siempre** `resources/jre/bin/java.exe`; `config.js`
  expone `paths.jreJava` y apunta el jar a `resources/api/api.jar`. Datos en `data/` junto al
  `.exe` (`config.json`, `logs/`, `mysql/`). Icono `build/icon.ico` vía `scripts/make-icon.ps1`.
- Verificado en carpeta limpia: login `recepcion.e2e`, alta de paciente, persistencia tras
  reinicio, instancia única, cierre limpio (0 procesos, puertos libres). ZIP 318 MB; 756 MB
  la app + 143 MB `data/` al primer arranque. 1er arranque ~11 s, siguientes ~9 s.
- Perfil `desktop`: driver `org.mariadb.jdbc.Driver` (dev/tests con mysql-connector-j).
  Demo `recepcion.e2e` / `Vollmed2026!` (hash BCrypt de F0) tras Flyway. WS:
  `--app.websocket.allowed-origins`. Puertos libres; instancia única; cierre API → web
  → `mysqladmin shutdown`. MariaDB: `mysql_install_db.exe` (no `--initialize-insecure`),
  crea `root@127.0.0.1` y `root@localhost` (clave en ambos o shutdown falla). utf8mb4.
- **F4** (2026-11-01): workflow `.github/workflows/release-desktop.yml` (tags `v*` +
  manual) → job windows-latest: mvnw package, tests frontend (`node --test`), vite
  build, `npm run dist`, artifact + Release (`softprops/action-gh-release`). Backend
  tests NO en CI (necesitan MySQL real). `scripts/prepare.js` ya era idempotente y CI-
  apto; eliminado `server.js` y script `f0`; README con sección «Publicar una release».
  Sin firma: SmartScreen avisa al descargar el ZIP. Conmutado y tag v0.1.0 publicado.
- **Iteraciones del 1er run de CI** (2026-11-01): (1) `npm ci` del frontend ANTES de los
  tests; (2) Node **22** (jsdom/undici usa zstd, no existe en Node 20); (3) tests con
  **globs** `node --test "test/**/*.test.mjs" ...` (Node 22 no descubre ficheros dentro
  de directorios como argumento; Node 26 sí). (4) `prepare.js` crea `vendor/` (gitignored,
  no existe en CI). Al fallar `prepare.js`, el workflow publica la cola del log como
  anotaciones `::error::` (legibles por la API sin token). Reproducir CI en local:
  clonar limpio + Node 22 portable, no confiar en el `node` del sistema.
- **F4/F5 CERRADOS (2026-11-01)**: run verde → release `v0.1.0` publicada con ZIP
  319,7 MB; QA del ZIP de CI (no el local) en carpeta limpia: 1er arranque 14,3 s,
  login `recepcion.e2e` 200, pacientes 200, cierre limpio 0 procesos. Temp borrado.
  Pendiente menor: favicon/ico multi-tamaño (16/32/48/256), valorar compresión menos
  agresiva… y recordar que SmartScreen avisará al descargar la release.

## Estado del proyecto
- Repo `github.com/juangariboglio/Clinica-Medica`, rama `main`. Backend Spring Boot 4.1.2 +
  Security 7 + Hibernate 7 + Java 17 + MySQL (Flyway V1–V9, ddl-auto=validate).
- `application.properties` exige `VOLLMED_DB_PASSWORD`; JWT con `VOLLMED_JWT_SECRET`.
  Roles `ROLE_ADMIN`/`ROLE_RECEPCION`, auditoría, login limitado por IP, ticket WS efímero.
- Frontend React 19 + Vite 8 en `frontend/` (5173, proxy /api y /ws). Tests: 144/144
  frontend y 4/4 backend (MySQL temporal en 3307).
- F4 corrigió 4 tests obsoletos (fallaban antes del desktop): `Maquetacion` acepta el
  valor computado de 100vh (jsdom 30 lo resuelve a px); `eslintPrettierConfig` usa el
  nombre real `.eslintrc.cjs` y lanza `npx eslint` con cwd `frontend/`;
  `folderStructure` ya no exige `frontend/src/assets` (nunca existió).

## Correcciones y decisiones
- Security 7: `SecurityFilter` con `createEmptyContext+setContext+saveContext` y
  `RequestAttributeSecurityContextRepository`; `FilterRegistrationBean(disabled)`.
- `ValidacionMedicoActivo`: `datos.idPaciente()` → `idMedico()` (daba 500).
- Fechas: hora local y `dateUtils.aCadenaLocal()`, nunca `toISOString()` para “hoy”.
- JWT: `TokenService` exige ≥32 bytes; WS con ticket de 60 s de un solo uso.
- `npm run build` falla por tipos React ausentes; `npx vite build` sí compila.

## Aprendizajes y errores a evitar
- Rutas con espacios/acentos: comillar cada argumento; en Node usar `spawn` con array.
- PowerShell elimina comillas al pasar JSON a `curl.exe`: usar `--data-binary "@archivo"`.
- jsdom/Node 22: importar primero `frontend/test/helpers/dom.mjs`; `cleanup()` en afterEach.
