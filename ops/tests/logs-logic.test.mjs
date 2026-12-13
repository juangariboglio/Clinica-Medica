// T16: rotacion por tamano, purga a 90 dias y proteccion del archivo de hoy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { invoke } from './harness.mjs';

const modulo = 'lib/logs-logic.psm1';
const MB = 1024 * 1024;
const ahora = '2026-12-09T23:00:00';

function plan(archivos) {
  return invoke(modulo, 'Get-RotationPlan', [archivos, ahora, 10 * MB, 90]);
}

test('un log de 11 MB rota y uno de 9 MB no', async () => {
  const r = await plan([
    { nombre: 'api.log', bytes: 11 * MB, fecha: ahora, comprimido: false },
    { nombre: 'web.log', bytes: 9 * MB, fecha: ahora, comprimido: false },
  ]);
  assert.deepEqual(r.rotar, ['api.log']);
});

test('un archivo de 91 dias se borra y uno de 90 no', async () => {
  const r = await plan([
    { nombre: 'viejo.log', bytes: 1 * MB, fecha: '2026-09-09T10:00:00', comprimido: false },
    { nombre: 'limite.log', bytes: 1 * MB, fecha: '2026-09-10T10:00:00', comprimido: false },
  ]);
  assert.deepEqual(r.borrar, ['viejo.log']);
});

test('el archivo de hoy nunca se borra', async () => {
  const r = await plan([
    { nombre: 'hoy.log', bytes: 1 * MB, fecha: '2026-12-09T01:00:00', comprimido: false },
  ]);
  assert.deepEqual(r.borrar, []);
});

test('un .gz no se vuelve a comprimir aunque supere el tamano', async () => {
  const r = await plan([
    { nombre: 'api.log.gz', bytes: 20 * MB, fecha: ahora, comprimido: true },
  ]);
  assert.deepEqual(r.rotar, []);
  assert.deepEqual(r.borrar, []);
});
