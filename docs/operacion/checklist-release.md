# Checklist de release

Se ejecuta en la ventana mensual, con la versión ya decidida por el usuario. Cada
casilla se marca solo cuando está verificada; si algo falla, se detiene el release.

## Pre-release

- [ ] Versión definida y comunicada (nunca `latest`).
- [ ] Suites en verde: backend, frontend, desktop y `node --test ops/tests`.
- [ ] Imágenes `vollmed/api:<v>` y `vollmed/web:<v>` construidas y cargadas en el servidor.
- [ ] Notas del release y cambios de la versión revisados.
- [ ] Ventana de mantenimiento acordada con el administrador.
- [ ] Backup previo ejecutado y validado (hash y `7z t`).

## Update

- [ ] Ejecutar `ops\update.ps1 -Version <v> -Responsable <nombre>`.
- [ ] Confirmar que conserva la etiqueta anterior para el rollback.
- [ ] `health` en `UP` dentro de los 5 minutos.

## Smoke

- [ ] `/actuator/health` responde `{"status":"UP"}`.
- [ ] Login de recepción correcto.
- [ ] Listado de consultas visible.
- [ ] Agendar y cancelar una consulta de prueba.
- [ ] Cola de correos sin pendientes anómalos.

## Rollback

- [ ] Si el health o el smoke fallan, el script vuelve a la etiqueta anterior.
- [ ] Si el rollback tampoco alcanza `UP`, ejecutar el restore del backup previo.
- [ ] Confirmar login y consultas después del rollback.

## Cierre

- [ ] Fila agregada en `docs/operacion/registro-versiones.md`.
- [ ] **SHA-256** del ZIP o de las imágenes anotado en la evidencia.
- [ ] Evidencia en `api/specs/005-mantenimiento/evidencias/update.md`.
- [ ] `api/MEMORY.md` actualizado con la versión desplegada.
