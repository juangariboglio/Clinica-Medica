# Evidencia de la release v0.3.0 — T23

Fecha: 2026-12-01
Spec: `specs/004-devops/spec.md` (RF-24 · §8)
Tarea: T23 de `tasks.md`

Estado: **PUBLICADA**. La release `v0.3.0` existe en GitHub con el ZIP portable
y el QA del entorno Docker está documentado y ejecutado.

- Release: [v0.3.0](https://github.com/juangariboglio/Clinica-Medica/releases/tag/v0.3.0)
- Tag: `v0.3.0` sobre el merge `fa7ec480c8869dfe9d8a9dcdbb0986827320de4b`.
- Asset: `ClinicaMedicaVollmed-0.3.0-win-x64.zip` (349 730 689 bytes), estado `uploaded`.
- Run de la release portable: [46724059565](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46724059565) — **success**.
- CI del PR de la spec: [46723586132](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46723586132) — **success** (4 checks).
- QA de Docker: [46730776889](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46730776889) — **success**, 0 fallos.

## 1. Versión sincronizada

| Archivo | Antes | Ahora |
|---|---|---|
| `api/pom.xml` | `0.0.1-SNAPSHOT` | `0.3.0` |
| `desktop/package.json` | `0.2.0` | `0.3.0` |
| `desktop/package-lock.json` | `0.2.0` | `0.3.0` |
| `docker-compose.yml` (`vollmed/api`) | `0.3.0` | `0.3.0` |
| `docker-compose.yml` (`vollmed/web`) | `0.3.0` | `0.3.0` |

El jar del backend es `api/target/api-0.3.0.jar`; se actualizaron las referencias
del escritorio (`desktop/scripts/prepare.js`, `desktop/lib/config.js`) y la guía
de `desktop/README.md`. Las imágenes conservan además la etiqueta fija `estable`
(RF-23), aplicada por el job `docker` y por el workflow `docker-qa`.

## 2. Publicación realizada

1. PR [#28](https://github.com/juangariboglio/Clinica-Medica/pull/28) con toda la
   spec 004; los 4 checks (`backend`, `frontend`, `desktop`, `docker`) en verde.
2. PR [#29](https://github.com/juangariboglio/Clinica-Medica/pull/29) con el fix
   del `seed` demo detectado por el QA; los 4 checks en verde.
3. Merge en `main` (`fa7ec48`), tag `v0.3.0` y push explícito del tag.
4. `release-desktop` compiló la API, el frontend y el ZIP, y lo adjuntó a la
   Release.

## 3. Correcciones necesarias para publicar

- **Frontend:** `npm run build` (`tsc && vite build`) fallaba por falta de
  `@types/react`/`@types/react-dom` y por importar `App.js` sin `allowJs`. Se
  añadieron los tipos y `"allowJs": true` en `api/frontend/tsconfig.json`.
- **Job `docker`:** el runner rechaza `docker compose build --platform`; se usa
  `DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose build`.
- **Seed demo:** el `command` escalar multilínea se dividía y `sh -c` solo
  recibía `set`; ahora es una lista de un elemento. Detectado por `docker-qa`.

## 4. QA del entorno Docker

Ejecutado y documentado en [`docker.md`](docker.md): 10 comprobaciones en verde
(up limpio, Flyway V1-V10, login demo, persistencia, `down -v`, puertos, `0600`,
secretos, etiquetas y health).

## 5. Pendiente

- QA manual del ZIP en una carpeta limpia de Windows (doble clic, MariaDB
  embebida, login). El ZIP está publicado y el workflow que lo genera terminó en
  verde; la prueba de escritorio requiere una sesión gráfica que este entorno no
  tiene.

## 6. Lectura

- **Hecho:** versión `0.3.0` publicada, tag `v0.3.0`, Release con el ZIP y QA de
  Docker ejecutado. Contratos: `test/releaseVersion.test.js`,
  `test/dockerEvidence.test.js` y `test/dockerQaWorkflow.test.js`.
- **Pendiente:** solo el QA manual del ZIP en Windows.
