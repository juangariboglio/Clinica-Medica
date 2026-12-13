// T32: archivo diario por servicio, sin re-comprimir y con retención de 90 días.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { invoke } from './harness.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const modulo = 'lib/logs-logic.psm1';
const scriptPath = path.join(raiz, 'ops', 'log-rotate.ps1');
const ahora = '2026-12-11T00:15:00';
const servicios = ['api', 'db', 'redis', 'web'];

test('crea un archivo por servicio para el dia anterior y omite los ya archivados', async () => {
  const r = await invoke(modulo, 'Get-LogArchivePlan', [servicios, ['2026-12-10-api.log.gz'], ahora, 90]);
  assert.equal(r.fecha, '2026-12-10');
  assert.deepEqual(r.crear.map((c) => c.archivo), [
    '2026-12-10-db.log.gz',
    '2026-12-10-redis.log.gz',
    '2026-12-10-web.log.gz',
  ]);
  assert.deepEqual(r.crear.map((c) => c.servicio), ['db', 'redis', 'web']);
});

test('dos ejecuciones seguidas no duplican archivos', async () => {
  const primera = await invoke(modulo, 'Get-LogArchivePlan', [servicios, [], ahora, 90]);
  const existentes = primera.crear.map((c) => c.archivo);
  const segunda = await invoke(modulo, 'Get-LogArchivePlan', [servicios, existentes, ahora, 90]);
  assert.deepEqual(segunda.crear, []);
});

test('borra a los 91 dias, conserva a los 90 y nunca toca el dia en curso', async () => {
  const r = await invoke(modulo, 'Get-LogArchivePlan', [
    servicios,
    ['2026-09-11-web.log.gz', '2026-09-12-web.log.gz', '2026-12-11-api.log.gz'],
    ahora,
    90,
  ]);
  assert.deepEqual(r.borrar, ['2026-09-11-web.log.gz']);
});

test('Compress-LogText genera un gzip valido que se puede descomprimir', async () => {
  const texto = 'linea 1\nlínea con acentos\nlinea 3\n';
  const b64 = await invoke(modulo, 'Compress-LogText', [texto]);
  const descomprimido = zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');
  assert.equal(descomprimido, texto);
});

test('log-rotate.ps1 archiva con docker compose logs y aplica el plan', () => {
  assert.ok(fs.existsSync(scriptPath), 'falta ops/log-rotate.ps1');
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /Get-LogArchivePlan/);
  assert.match(texto, /Compress-LogText/);
  assert.match(texto, /compose logs --no-color --since 24h/);
  assert.match(texto, /logs\\servicios|'servicios'|"servicios"/);
  assert.match(texto, /\.log\.gz/);
  assert.match(texto, /para cada|foreach/i);

  // RF-26: nunca se escribe el contenido de los logs ni credenciales.
  assert.match(texto, /Write-OpsLog/);
  assert.doesNotMatch(texto, /Write-OpsLog[^\r\n]*\$salida/);
  assert.doesNotMatch(texto, /MYSQL_PASSWORD|MYSQL_ROOT_PASSWORD|OPS_SMTP_PASSWORD/);
  assert.doesNotMatch(texto, /Write-OpsLog[^\r\n]*\$texto/);

  assert.match(texto, /exit 0/);
  assert.match(texto, /exit 1/);
});
