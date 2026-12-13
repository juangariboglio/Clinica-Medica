// T17: comparacion semantica de versiones y etiqueta de rollback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { invoke } from './harness.mjs';

const modulo = 'lib/version-logic.psm1';

test('compara versiones de forma semantica, no lexicografica', async () => {
  assert.equal(await invoke(modulo, 'Compare-AppVersion', ['0.9.0', '0.10.0']), -1);
  assert.equal(await invoke(modulo, 'Compare-AppVersion', ['0.10.0', '0.9.0']), 1);
  assert.equal(await invoke(modulo, 'Compare-AppVersion', ['0.3.0', '0.3.0']), 0);
});

test('un formato invalido lanza error', async () => {
  await assert.rejects(() => invoke(modulo, 'Compare-AppVersion', ['1.0', '1.0.0']), /formato de version invalido/);
  await assert.rejects(() => invoke(modulo, 'Compare-AppVersion', ['latest', '1.0.0']), /formato de version invalido/);
});

test('el rollback exige una etiqueta anterior valida y distinta', async () => {
  assert.equal(await invoke(modulo, 'Get-RollbackTarget', ['0.3.0', '0.4.0']), '0.3.0');
  assert.equal(await invoke(modulo, 'Get-RollbackTarget', ['v0.4.0', '0.5.0']), '0.4.0');
  assert.equal(await invoke(modulo, 'Get-RollbackTarget', ['0.4.0', '0.4.0']), null);
  assert.equal(await invoke(modulo, 'Get-RollbackTarget', ['', '0.4.0']), null);
  assert.equal(await invoke(modulo, 'Get-RollbackTarget', ['latest', '0.4.0']), null);
});
