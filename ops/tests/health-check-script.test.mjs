// T23: comprobaciones de salud, disco y contenedores (RF-10).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './harness.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const modulo = 'lib/health-logic.psm1';
const scriptPath = path.join(raiz, 'ops', 'health-check.ps1');

const servicios = [
  { Service: 'db', State: 'running', Health: 'healthy' },
  { Service: 'api', State: 'running', Health: 'healthy' },
  { Service: 'web', State: 'running', Health: '' },
];

test('interpreta docker compose ps como arreglo JSON y como NDJSON', async () => {
  const arreglo = await invoke(modulo, 'ConvertFrom-ComposePs', [JSON.stringify(servicios)]);
  assert.equal(arreglo.length, 3);
  assert.deepEqual(
    arreglo.map((s) => s.servicio),
    ['db', 'api', 'web']
  );
  assert.equal(arreglo[1].estado, 'running');
  assert.equal(arreglo[1].salud, 'healthy');

  const ndjson = servicios.map((s) => JSON.stringify(s)).join('\n');
  const lineas = await invoke(modulo, 'ConvertFrom-ComposePs', [ndjson]);
  assert.equal(lineas.length, 3);
  assert.equal(lineas[2].servicio, 'web');
  assert.equal(lineas[2].salud, '');
});

test('tolera salida vacia o corrupta de compose ps', async () => {
  const sinElementos = (valor) =>
    valor === null || (typeof valor === 'object' && Object.keys(valor).length === 0);
  assert.ok(sinElementos(await invoke(modulo, 'ConvertFrom-ComposePs', [''])));
  assert.ok(sinElementos(await invoke(modulo, 'ConvertFrom-ComposePs', ['no es json'])));
});

test('db, api y web arriba y sanos dejan el chequeo en OK', async () => {
  const r = await invoke(modulo, 'Test-ComposeServices', [JSON.stringify(servicios)]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.fallos, []);

  const sinHealthWeb = await invoke(modulo, 'Test-ComposeServices', [
    JSON.stringify(servicios.map((s) => (s.Service === 'web' ? { Service: 'web', State: 'running' } : s))),
  ]);
  assert.equal(sinHealthWeb.ok, true, 'web no declara healthcheck y basta con running');
});

test('detecta api caida, db unhealthy y servicio ausente', async () => {
  const apiCaida = await invoke(modulo, 'Test-ComposeServices', [
    JSON.stringify(servicios.map((s) => (s.Service === 'api' ? { ...s, State: 'exited', Health: '' } : s))),
  ]);
  assert.equal(apiCaida.ok, false);
  assert.ok(apiCaida.fallos.some((f) => f.includes('api')), 'debe nombrar api');

  const dbMala = await invoke(modulo, 'Test-ComposeServices', [
    JSON.stringify(servicios.map((s) => (s.Service === 'db' ? { ...s, Health: 'unhealthy' } : s))),
  ]);
  assert.equal(dbMala.ok, false);
  assert.ok(dbMala.fallos.some((f) => f.includes('db')));

  const sinWeb = await invoke(modulo, 'Test-ComposeServices', [
    JSON.stringify(servicios.filter((s) => s.Service !== 'web')),
  ]);
  assert.equal(sinWeb.ok, false);
  assert.ok(sinWeb.fallos.some((f) => f.includes('web: ausente')));
});

test('un health en starting tambien cuenta como fallo', async () => {
  const r = await invoke(modulo, 'Test-ComposeServices', [
    JSON.stringify(servicios.map((s) => (s.Service === 'api' ? { ...s, Health: 'starting' } : s))),
  ]);
  assert.equal(r.ok, false);
});

test('mapea el codigo de salida de wget al estado de health', async () => {
  assert.equal(await invoke(modulo, 'ConvertFrom-ContainerHealth', [0, '{"status":"UP"}']), 'UP');
  assert.equal(await invoke(modulo, 'ConvertFrom-ContainerHealth', [8, '{"status":"DOWN"}']), 'DOWN');
  assert.equal(await invoke(modulo, 'ConvertFrom-ContainerHealth', [125, '']), 'UNKNOWN');
  assert.equal(await invoke(modulo, 'ConvertFrom-ContainerHealth', [0, 'no es json']), 'UNKNOWN');
});

test('el script de health-check cumple el contrato de RF-10', () => {
  assert.ok(fs.existsSync(scriptPath), 'falta ops/health-check.ps1');
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /compose\s+exec\s+-T\s+api/);
  assert.match(texto, /actuator\/health/);
  assert.match(texto, /ConvertFrom-ContainerHealth/);
  assert.match(texto, /compose\s+ps\s+--format\s+json/);
  assert.match(texto, /Test-ComposeServices/);
  assert.match(texto, /['"]db['"][\s\S]*['"]api['"][\s\S]*['"]web['"]/);
  assert.match(texto, /Test-DiskSpace/);
  assert.match(texto, /\b15\b/);
  assert.match(texto, /AvailableFreeSpace|TotalSize/);
  assert.match(texto, /backupDir/);
  assert.match(texto, /exit\s+0/);
  assert.match(texto, /exit\s+1/);
  assert.doesNotMatch(texto, /\.lock/, 'health-check es de solo lectura y no toma lock');
});
