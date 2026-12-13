// T28: validacion de version, imagenes locales, backup y despliegue (RF-17, RF-18).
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

test('una version nueva con ambas imagenes se despliega', async () => {
  const r = await invoke(modulo, 'Get-UpdateDecision', ['0.3.0', '0.4.0', true, true]);
  assert.equal(r.accion, 'actualizar');
  assert.equal(r.version, '0.4.0');
});

test('la misma version no hace nada', async () => {
  const r = await invoke(modulo, 'Get-UpdateDecision', ['0.4.0', '0.4.0', true, true]);
  assert.equal(r.accion, 'noop');
  assert.equal(r.version, '0.4.0');
});

test('un downgrade se aborta y no toca contenedores', async () => {
  const r = await invoke(modulo, 'Get-UpdateDecision', ['0.5.0', '0.4.0', true, true]);
  assert.equal(r.accion, 'abortar');
  assert.match(r.motivo, /downgrade/i);
});

test('si falta cualquiera de las dos imagenes se aborta antes del backup', async () => {
  const sinApi = await invoke(modulo, 'Get-UpdateDecision', ['0.3.0', '0.4.0', false, true]);
  assert.equal(sinApi.accion, 'abortar');
  assert.match(sinApi.motivo, /vollmed\/api:0\.4\.0/);

  const sinWeb = await invoke(modulo, 'Get-UpdateDecision', ['0.3.0', '0.4.0', true, false]);
  assert.equal(sinWeb.accion, 'abortar');
  assert.match(sinWeb.motivo, /vollmed\/web:0\.4\.0/);
});

test('un formato invalido lanza error', async () => {
  await assert.rejects(
    () => invoke(modulo, 'Get-UpdateDecision', ['0.3.0', 'latest', true, true]),
    /formato de version invalido/
  );
});

test('Set-DotEnvValue reemplaza APP_VERSION sin tocar el resto del .env', async () => {
  const original = 'MYSQL_DATABASE=clinica\r\nAPP_VERSION=0.3.0\r\nTZ=UTC\r\n';
  const nuevo = await invoke(modulo, 'Set-DotEnvValue', [original, 'APP_VERSION', '0.4.0']);
  assert.match(nuevo, /^MYSQL_DATABASE=clinica\r\nAPP_VERSION=0\.4\.0\r\nTZ=UTC\r\n$/);
  assert.equal((nuevo.match(/APP_VERSION=/g) || []).length, 1);

  const sinClave = await invoke(modulo, 'Set-DotEnvValue', ['TZ=UTC\n', 'APP_VERSION', '0.4.0']);
  assert.match(sinClave, /TZ=UTC\nAPP_VERSION=0\.4\.0\n?$/);
});

test('update.ps1 valida, hace backup previo y espera health con APP_VERSION', () => {
  assert.ok(fs.existsSync(updatePath), 'falta ops/update.ps1');
  const texto = fs.readFileSync(updatePath, 'utf8');

  assert.match(texto, /\[string\]\$Version/);
  assert.match(texto, /\[string\]\$Responsable/);
  assert.match(texto, /Get-UpdateDecision/);
  assert.match(texto, /docker image inspect/);
  assert.match(texto, /vollmed\/api:/);
  assert.match(texto, /vollmed\/web:/);
  assert.match(texto, /backup\.ps1/);
  assert.match(texto, /pre-update/);
  assert.match(texto, /-LockHeld/);
  assert.match(texto, /up -d --no-build/);
  assert.match(texto, /APP_VERSION/);
  assert.match(texto, /actuator\/health/);
  assert.match(texto, /ConvertFrom-ContainerHealth/);
  assert.match(texto, /AddMinutes\(5\)/);
  assert.match(texto, /estado-deploy\.json/);
  assert.match(texto, /Write-StateJson/);
  assert.match(texto, /Set-DotEnvValue/);
  assert.match(texto, /\.lock/);
  assert.match(texto, /finally/);
  assert.match(texto, /exit\s+0/);
  assert.match(texto, /exit\s+1/);
});
