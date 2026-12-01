# Evidencia de la release v0.3.0 — T23

Fecha: 2026-12-01
Spec: `specs/004-devops/spec.md` (RF-24 · §8)
Tarea: T23 de `tasks.md`

Estado: **versión preparada, publicación pendiente**. La versión `0.3.0` quedó
sincronizada en el código, pero **no se hizo commit, tag ni release**: este
trabajo no tiene autorización de push. El ZIP portable y la Release de GitHub se
generan cuando se publique el tag `v0.3.0` (workflow `release-desktop.yml`).

## 1. Versión sincronizada

| Archivo | Antes | Ahora |
|---|---|---|
| `api/pom.xml` | `0.0.1-SNAPSHOT` | `0.3.0` |
| `desktop/package.json` | `0.2.0` | `0.3.0` |
| `desktop/package-lock.json` | `0.2.0` | `0.3.0` |
| `docker-compose.yml` (`vollmed/api`) | `0.3.0` | `0.3.0` |
| `docker-compose.yml` (`vollmed/web`) | `0.3.0` | `0.3.0` |

El jar que compila el backend pasa a ser `api/target/api-0.3.0.jar`; por eso se
actualizaron las referencias del escritorio (`desktop/scripts/prepare.js` y
`desktop/lib/config.js`) y la guía de `desktop/README.md`.

Las imágenes conservan además la etiqueta fija `estable` (RF-23), que el job
`docker` aplica en CI.

## 2. Canal de publicación

La release portable usa el workflow `release-desktop.yml`, heredado de la spec
003:

- se dispara al publicar un tag `v*` o manualmente con `workflow_dispatch`;
- compila la API (`mvnw package -DskipTests`), ejecuta los tests del frontend,
  compila el frontend, prepara MariaDB + JRE y empaqueta el ZIP con `npm run dist`;
- sube el ZIP como artifact y lo adjunta a la Release con `action-gh-release`.

El CI general (`ci.yml`) no se dispara con tags `v*` (RF-1): los tags siguen
usando el workflow de release.

## 3. Pasos pendientes (requieren autorización de push)

```bash
git add api/pom.xml desktop/package.json desktop/package-lock.json \
        desktop/scripts/prepare.js desktop/lib/config.js desktop/README.md
git commit -m "chore(release): versión 0.3.0"
git push origin main
git tag v0.3.0
git push origin v0.3.0
```

Después del tag, verificar en Actions:

1. que el run `release-desktop` termina en verde;
2. que la Release `v0.3.0` contiene `ClinicaMedicaVollmed-0.3.0-win-x64.zip`;
3. el QA del ZIP en una carpeta limpia (doble clic, MariaDB embebida, login).

## 4. QA del entorno Docker

El QA end-to-end de Docker sigue **pendiente** por la misma limitación de T22:
este host no tiene Docker. La matriz y el guion están en
[`docker.md`](docker.md); cuando se ejecute en un host con Docker, esa evidencia
se completa y se enlaza aquí. RF-24 ya queda cubierto en la documentación: el
entorno Docker no incluye la app de escritorio; el ZIP sigue siendo su canal.

## 5. Lectura

- **Hecho:** versión `0.3.0` sincronizada y referencias del jar corregidas;
  contrato `test/releaseVersion.test.js`.
- **Pendiente:** commit, tag `v0.3.0`, publicación de la Release con el ZIP y QA
  real del entorno Docker. No se presentan como verificados.
