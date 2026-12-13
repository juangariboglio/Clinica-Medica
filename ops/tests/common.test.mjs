// T9: lock con vencimiento, estado JSON tolerante y escritura atomica.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { invoke } from './harness.mjs';

const modulo = 'lib/common.psm1';

test('un lock con menos de 2 h no esta vencido', async () => {
  const contenido = JSON.stringify({ createdAt: '2026-12-09T18:00:00' });
  const vencido = await invoke(modulo, 'Test-LockStale', [contenido, '2026-12-09T19:00:00', 120]);
  assert.equal(vencido, false);
});

test('un lock con mas de 2 h esta vencido', async () => {
  const contenido = JSON.stringify({ createdAt: '2026-12-09T16:00:00' });
  const vencido = await invoke(modulo, 'Test-LockStale', [contenido, '2026-12-09T19:00:01', 120]);
  assert.equal(vencido, true);
});

test('un lock vacio se considera vencido', async () => {
  const vencido = await invoke(modulo, 'Test-LockStale', ['', '2026-12-09T19:00:00', 120]);
  assert.equal(vencido, true);
});

test('un JSON de estado corrupto devuelve estado inicial vacio', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ops-state-'));
  const archivo = path.join(dir, 'estado.json');
  fs.writeFileSync(archivo, '{ esto no es json', 'utf8');
  const estado = await invoke(modulo, 'Read-StateJson', [archivo]);
  assert.deepEqual(estado, {});
  fs.rmSync(dir, { recursive: true, force: true });
});

test('escribe y lee el estado de forma atomica', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ops-state-'));
  const archivo = path.join(dir, 'sub', 'estado.json');
  const escrito = await invoke(modulo, 'Write-StateJson', [archivo, { fallos: 2, alertaActiva: true }]);
  assert.equal(escrito, archivo);
  assert.ok(fs.existsSync(archivo));
  const estado = await invoke(modulo, 'Read-StateJson', [archivo]);
  assert.equal(estado.fallos, 2);
  assert.equal(estado.alertaActiva, true);
  fs.rmSync(dir, { recursive: true, force: true });
});
