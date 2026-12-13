// T29: rollback automático y smoke test (RF-19, RF-20, RF-21).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './harness.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const modulo = 'lib/version-logic.psm1';
const updatePath = path.join(raiz, 'ops', 'update.ps1');

test('health UP y smoke correcto dejan el update como OK', async () => {
  const r = await invoke(modulo, 'Get-UpdateOutcome', ['UP', true, 'UP']);
  assert.equal(r.resultado, 'OK');
  assert.equal(r.alerta, false);
  assert.equal(r.derivarRestore, false);
});

test('health roto dispara rollback y queda como ROLLBACK si la anterior sana', async () => {
  const r = await invoke(modulo, 'Get-UpdateOutcome', ['DOWN', true, 'UP']);
  assert.equal(r.resultado, 'ROLLBACK');
  assert.equal(r.alerta, false);
  assert.equal(r.derivarRestore, false);
  assert.match(r.motivo, /rollback/i);
});

test('smoke fallido tambien vuelve a la version anterior', async () => {
  const r = await invoke(modulo, 'Get-UpdateOutcome', ['UP', false, 'UP']);
  assert.equal(r.resultado, 'ROLLBACK');
  assert.equal(r.alerta, false);
  assert.equal(r.derivarRestore, false);
  assert.match(r.motivo, /smoke/i);
});

test('si el rollback tampoco alcanza health, alerta y deriva a restore', async () => {
  const r = await invoke(modulo, 'Get-UpdateOutcome', ['UP', false, 'DOWN']);
  assert.equal(r.resultado, 'FALLIDO');
  assert.equal(r.alerta, true);
  assert.equal(r.derivarRestore, true);
  assert.match(r.motivo, /restore/i);
});

test('update.ps1 hace rollback, smoke de login y consultas y alerta al fallar', () => {
  const texto = fs.readFileSync(updatePath, 'utf8');

  // Rollback con la etiqueta anterior y la misma espera de health.
  assert.match(texto, /Get-RollbackTarget/);
  assert.match(texto, /Get-UpdateOutcome/);
  assert.match(texto, /APP_VERSION\s*=\s*\$actual/);
  assert.match(texto, /Wait-ApiHealth/);
  assert.match(texto, /AddMinutes\(5\)/);

  // Smoke: health, login y listado de consultas autenticado.
  assert.match(texto, /OPS_SMOKE_USER/);
  assert.match(texto, /OPS_SMOKE_PASSWORD/);
  assert.match(texto, /\/api\/login/);
  assert.match(texto, /\/api\/consultas/);
  assert.match(texto, /Authorization/);
  assert.match(texto, /Bearer/);

  // Si el rollback tambien falla: alerta, restore del runbook y estado FALLIDO.
  assert.match(texto, /Send-UpdateAlert/);
  assert.match(texto, /runbook/);
  assert.match(texto, /derivarRestore/);
  assert.match(texto, /'FALLIDO'/);
  assert.match(texto, /'ROLLBACK'/);
});

test('el update no persiste la version nueva hasta que el smoke pasa', () => {
  const texto = fs.readFileSync(updatePath, 'utf8');
  const posicionSmoke = texto.indexOf('Invoke-Smoke');
  const posicionEnv = texto.indexOf('Set-DotEnvValue');
  const posicionDeploy = texto.indexOf('Save-DeployState -Resultado \'OK\'');
  assert.ok(posicionSmoke > 0, 'falta Invoke-Smoke');
  assert.ok(posicionEnv > posicionSmoke, 'el .env se escribe antes del smoke');
  assert.ok(posicionDeploy > posicionSmoke, 'el estado OK se guarda antes del smoke');
});
