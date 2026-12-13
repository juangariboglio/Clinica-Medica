// T8: el puente Node -> PowerShell invoca funciones y propaga errores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { invoke } from './harness.mjs';

test('el puente invoca una funcion PowerShell y devuelve el resultado', async () => {
  const resultado = await invoke('tests/fixtures/probe.psm1', 'Get-ProbeValue', [2, 3]);
  assert.equal(resultado, 5);
});

test('el puente propaga los errores de PowerShell', async () => {
  await assert.rejects(
    () => invoke('tests/fixtures/probe.psm1', 'Throw-Probe', []),
    /fallo a proposito/
  );
});
