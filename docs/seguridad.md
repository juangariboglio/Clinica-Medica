# Auditoría de seguridad y dependencias

Fecha: 2026-12-03. Alcance: dependencias npm y Maven, configuración de CI,
secretos, Electron, backend y Docker. Sin cambios de comportamiento de la app.

## Resultado

| Origen | Antes | Después |
| --- | --- | --- |
| Alertas Dependabot abiertas | 22 | 0 (se cierran al refrescar el grafo) |
| `npm audit` en `desktop/` | 9 (1 critical, 2 high, 6 moderate) | 0 |
| `npm audit --omit=dev` en `desktop/` | 1 high (runtime) | 0 |
| `npm audit` en `api/frontend/` | 1 critical (dev) | 0 |

Las 22 alertas eran dos paquetes de build (`tar@7.5.22` y `minimatch@10.2.6`)
usados por `electron-builder`, más dos vulnerabilidades que Dependabot no
mostraba: `cross-spawn@7.0.6` (crítica, solo build) y
`http-proxy-middleware@3.0.10` (alta y **presente en el ZIP**).

## Cambios

- `desktop/package.json`: `overrides` para `tar@8.1.2` y `minimatch@11.0.10`.
  Electron-builder solo usa `tar.extract({file, cwd, strip, filter, onwarn})`,
  API que tar 8 mantiene, y Node 22 cumple el mínimo. El ZIP se verificó con
  `npm run dist`.
- `desktop/package-lock.json` y `api/frontend/package-lock.json`: regenerados
  con `http-proxy-middleware@3.0.11`, `cross-spawn@7.1.2`, `electron@45.6.1`
  y sin versiones vulnerables de `tar`/`minimatch`.
- `.github/dependabot.yml`: se añaden `/desktop`, `docker-compose` y los dos
  `Dockerfile`. Antes `/desktop` no estaba y sus alertas no generaban PR.
- Actualizaciones automáticas de seguridad de Dependabot: activadas en el repo.
- `.github/workflows/ci.yml`: `npm audit --audit-level=high` en frontend y
  escritorio; bloquea altas y críticas.
- `.gitignore`: `desktop/data/` ya estaba; se añaden `/pctx.json`,
  `/api/opencode.json` y `*.log`.

## Revisión de seguridad del resto del proyecto

Sin hallazgos altos:

- Sin secretos versionados ni en el historial de Git; `.env` ignorado.
- Electron: `sandbox`, `contextIsolation`, sin `nodeIntegration`, navegación
  externa bloqueada y `setWindowOpenHandler` denegando ventanas.
- CSP en `index.html`; React escapa por defecto y no hay `innerHTML` ni
  `eval`.
- Backend: JWT HMAC de 2 h, secreto mínimo de 32 bytes, rechazo del secreto de
  desarrollo en `production`, roles, rate limit de login por IP, ticket de
  WebSocket de un solo uso, Actuator sin detalles y Swagger apagado fuera de
  desarrollo; sin SQL nativo.
- Docker: solo `web` publica puerto y en `127.0.0.1`; servicios no root donde
  aplica; `.env` con `0600` y fuera de Git.

## Riesgos aceptados y recomendaciones

- **CodeQL no puede ejecutarse**: el repo es privado y no tiene GitHub Advanced
  Security; la API responde 403. Secret scanning tampoco está disponible. Se
  deja el workflow como está.
- `tar@8` se fuerza con `overrides` porque `electron-builder` aún declara
  `^7.5.7`; si una actualización futura rompe el empaquetado, revisar primero
  este punto.
- El JWT vive en `localStorage`; la CSP reduce el riesgo de XSS, pero migrar a
  cookie `HttpOnly` sería el siguiente paso si se publica en Internet.
- El ZIP no está firmado y las imágenes Docker usan etiquetas mutables. Se
  recomienda firmar el ejecutable y fijar digests antes de distribución
  externa.

## Cómo repetir la auditoría

```powershell
cd desktop; npm audit; npm audit --omit=dev
cd ..\api\frontend; npm audit
```

Y en GitHub: Security > Dependabot alerts.
