# Evidencia CI — T6: un test rojo deja el pipeline en rojo

Fecha: 2026-11-28
Spec: `specs/004-devops/spec.md` (RF-1, RF-2, RF-8)
Tarea: T6 de `tasks.md`

## Montaje

- Rama descartable `qa/t6-ci-rojo`, creada desde `main` (`25c628f`).
- Commit `172b79e`: incluye el `ci.yml` de T1-T5 y un test temporal
  `api/test/t6FalloIntencional.test.js` que falla a propósito.
- PR [#27](https://github.com/juangariboglio/Clinica-Medica/pull/27), cerrado al terminar.
- Rama remota eliminada después de la evidencia.

## Comprobación local previa

```
node --test test/t6FalloIntencional.test.js
✖ T6 - fallo intencional para verificar el CI
  AssertionError: fallo intencional de T6
ℹ pass 0   ℹ fail 1
```

## Run de CI

- Workflow: `ci`
- Run: [46183379557](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46183379557)
- Evento: `pull_request`
- Conclusión: **failure**

| Job | Conclusión |
|---|---|
| `backend` | success |
| `frontend` | **failure** |
| `desktop` | success |
| `docker` | success (esqueleto de T1, sin pasos todavía) |

Pasos del job `frontend`:

| Paso | Resultado |
|---|---|
| Checkout | success |
| Configurar Node 22 | success |
| Instalar dependencias del frontend | success |
| Tests del frontend | **failure** |
| Compilar el frontend | skipped |

Checks del commit `172b79e`:

| Check | Conclusión |
|---|---|
| `backend` | success |
| `frontend` | **failure** |
| `desktop` | success |
| `docker` | success |

El PR quedó en `mergeable_state = unstable` por el check `frontend` en rojo.

## Lectura

- RF-1/RF-8: el workflow se disparó con el `pull_request` y funcionó desde una rama
  con el `.env` ficticio, sin secretos reales.
- RF-2: el check `frontend` queda en rojo cuando un test falla.
- De paso, este fue el primer run real de los jobs de T2-T5: `backend` (MySQL 8.0, bases,
  suite e IT de emails), `desktop` y `docker` quedaron en verde.
- La **protección formal de `main`** con los cuatro checks obligatorios se aplica en T20;
  hasta entonces el PR muestra el check rojo pero no está bloqueado por branch protection.
  Queda registrado así para no dar por cumplido algo que todavía no existe.

## T20 - job `docker` y proteccion de `main`

Fecha: 2026-12-01
Spec: `specs/004-devops/spec.md` (RF-1, RF-2, RF-6, RF-8)
Tarea: T20 de `tasks.md`

### Job `docker`

El job se ejecuta solo con `needs: [backend, frontend, desktop]` en verde y:

1. genera un `.env` ficticio **con valores** (no copia `.env.example`), con las 8 variables
   obligatorias, los puertos y `TZ=UTC`, y permisos `0600`;
2. valida el compose con `docker compose config -q`;
3. construye las imagenes con `docker compose build --platform linux/amd64`;
4. etiqueta `vollmed/api:0.3.0` y `vollmed/web:0.3.0` tambien como `estable`.

No ejecuta `docker login`, `docker push` ni usa `secrets.*`, asi que un PR desde un fork
puede completarlo sin credenciales.

Pendiente de evidencia real: el primer run de este job y un PR desde fork requieren
publicar el workflow en una rama; no se hizo push durante T20.

### Proteccion de `main`

Aplicada por la API de GitHub el 2026-12-01:

| Ajuste | Valor |
|---|---|
| Checks obligatorios | `backend`, `frontend`, `desktop`, `docker` |
| Rama actualizada antes de integrar | si (`strict`) |
| Incluye administradores | si |
| Force push | prohibido |
| Borrado de la rama | prohibido |
| Revisiones requeridas | 0 aprobaciones (el PR sigue siendo obligatorio) |

Verificacion posterior con `GET /repos/juangariboglio/Clinica-Medica/branches/main/protection`:

```text
checks=backend,frontend,desktop,docker strict=True admins=True force=False delete=False
```

## Cierre T20/T23 - runs reales (2026-12-01)

Una vez publicado el workflow en `main`:

- PR [#28](https://github.com/juangariboglio/Clinica-Medica/pull/28): run
  [46723586132](https://github.com/juangariboglio/Clinica-Medica/actions/runs/46723586132)
  con `backend`, `frontend`, `desktop` y `docker` en **success**.
- El job `docker` construyo las imagenes y las etiqueto `0.3.0` + `estable`.
  El runner rechaza `docker compose build --platform`; se usa
  `DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose build`.
- Se corrigio el build del frontend en el mismo PR (faltaban `@types/react`,
  `@types/react-dom` y `allowJs`), que hasta entonces rompia `npm run build`.
- `main` sigue protegida con los cuatro checks; los PR #28 y #29 se fusionaron
  solo con los cuatro en verde. CodeQL sigue con un fallo preexistente y no es
  un check obligatorio.
- La proteccion se volvio a verificar con
  `GET /repos/juangariboglio/Clinica-Medica/branches/main/protection`.
