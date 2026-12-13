// T13: umbral de disco con borde exacto y parseo de /actuator/health.
import test from 'node:test';
import assert from 'node:assert/strict';
import { invoke } from './harness.mjs';

const modulo = 'lib/health-logic.psm1';

test('el borde exacto del 15 % cumple', async () => {
  assert.equal(await invoke(modulo, 'Test-DiskSpace', [15, 100, 15]), true);
});

test('14,99 % no cumple', async () => {
  assert.equal(await invoke(modulo, 'Test-DiskSpace', [14.99, 100, 15]), false);
});

test('total cero o libre negativo cuentan como fallo', async () => {
  assert.equal(await invoke(modulo, 'Test-DiskSpace', [0, 0, 15]), false);
  assert.equal(await invoke(modulo, 'Test-DiskSpace', [-1, 100, 15]), false);
});

test('health 200 con status UP es UP', async () => {
  assert.equal(await invoke(modulo, 'ConvertFrom-Health', [200, '{"status":"UP"}']), 'UP');
});

test('health 503 o status DOWN es DOWN', async () => {
  assert.equal(await invoke(modulo, 'ConvertFrom-Health', [503, '{"status":"DOWN"}']), 'DOWN');
  assert.equal(await invoke(modulo, 'ConvertFrom-Health', [200, '{"status":"DOWN"}']), 'DOWN');
});

test('timeout, cuerpo raro o distinto es UNKNOWN (fallo)', async () => {
  assert.equal(await invoke(modulo, 'ConvertFrom-Health', [0, '']), 'UNKNOWN');
  assert.equal(await invoke(modulo, 'ConvertFrom-Health', [200, 'no es json']), 'UNKNOWN');
  assert.equal(await invoke(modulo, 'ConvertFrom-Health', [200, '{"status":"WARN"}']), 'UNKNOWN');
});

test('alerta al tercer fallo, silencio despues, reenvio a las 6 h y recuperacion', async () => {
  const invocar = (estado, ok, ahora) => invoke(modulo, 'Get-NextAlertState', [estado, ok, ahora]);

  let estado = { fallos: 0, alertaActiva: false, ultimoCorreo: null };

  let r = await invocar(estado, false, '2026-12-09T08:00:00');
  assert.equal(r.accion, 'ninguna');
  estado = r.nuevoEstado;
  assert.equal(estado.fallos, 1);

  r = await invocar(estado, false, '2026-12-09T08:05:00');
  assert.equal(r.accion, 'ninguna');
  estado = r.nuevoEstado;
  assert.equal(estado.fallos, 2);

  r = await invocar(estado, false, '2026-12-09T08:10:00');
  assert.equal(r.accion, 'alertar');
  estado = r.nuevoEstado;
  assert.equal(estado.alertaActiva, true);

  r = await invocar(estado, false, '2026-12-09T08:15:00');
  assert.equal(r.accion, 'ninguna', 'no repite en cada ciclo');
  estado = r.nuevoEstado;

  r = await invocar(estado, false, '2026-12-09T14:11:00');
  assert.equal(r.accion, 'reenviar', 'reenvia pasadas 6 h');
  estado = r.nuevoEstado;

  r = await invocar(estado, true, '2026-12-09T15:00:00');
  assert.equal(r.accion, 'recuperar');
  assert.equal(r.nuevoEstado.alertaActiva, false);
  assert.equal(r.nuevoEstado.fallos, 0);
});

test('todo OK sin alerta previa no envia correo y reinicia el contador', async () => {
  const r = await invoke(modulo, 'Get-NextAlertState', [{ fallos: 2, alertaActiva: false, ultimoCorreo: null }, true, '2026-12-09T08:00:00']);
  assert.equal(r.accion, 'ninguna');
  assert.equal(r.nuevoEstado.fallos, 0);
});

test('el resumen diario se debe antes, a la hora y no dos veces', async () => {
  assert.equal(await invoke(modulo, 'Test-SummaryDue', ['2026-12-09T07:59:00', '08:00', false]), false);
  assert.equal(await invoke(modulo, 'Test-SummaryDue', ['2026-12-09T08:00:00', '08:00', false]), true);
  assert.equal(await invoke(modulo, 'Test-SummaryDue', ['2026-12-09T09:30:00', '08:00', false]), true);
  assert.equal(await invoke(modulo, 'Test-SummaryDue', ['2026-12-09T09:30:00', '08:00', true]), false);
});
