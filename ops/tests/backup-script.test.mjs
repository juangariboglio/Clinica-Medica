// T19: dump y verificacion del backup (parte pura + contrato del script).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './harness.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const modulo = 'lib/backup-logic.psm1';
const scriptPath = path.join(raiz, 'ops', 'backup.ps1');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ops-dump-'));
}

test('parsea el .env sin exponer ni ejecutar valores', async () => {
  const contenido = [
    '# comentario',
    '',
    'MYSQL_DATABASE=vollmed',
    'MYSQL_ROOT_PASSWORD="secreto con espacios"',
    "export VOLLMED_DB_USERNAME='vollmed'",
    'VACIA=',
  ].join('\n');

  const vars = await invoke(modulo, 'ConvertFrom-DotEnv', [contenido]);
  assert.equal(vars.MYSQL_DATABASE, 'vollmed');
  assert.equal(vars.MYSQL_ROOT_PASSWORD, 'secreto con espacios');
  assert.equal(vars.VOLLMED_DB_USERNAME, 'vollmed');
  assert.equal(vars.VACIA, '');
});

test('un dump con cabecera y contenido es valido', async () => {
  const dir = tempDir();
  const archivo = path.join(dir, 'db.sql');
  fs.writeFileSync(archivo, '-- MySQL dump 10.13  Distrib 8.0.36\nCREATE TABLE t (id INT);\n', 'utf8');
  const r = await invoke(modulo, 'Test-DumpFile', [archivo]);
  assert.equal(r.valido, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('un dump vacio o sin cabecera es invalido', async () => {
  const dir = tempDir();
  const vacio = path.join(dir, 'vacio.sql');
  const sinCabecera = path.join(dir, 'sin.sql');
  fs.writeFileSync(vacio, '', 'utf8');
  fs.writeFileSync(sinCabecera, 'CREATE TABLE t (id INT);\n', 'utf8');

  assert.equal((await invoke(modulo, 'Test-DumpFile', [vacio])).valido, false);
  assert.equal((await invoke(modulo, 'Test-DumpFile', [sinCabecera])).valido, false);
  assert.equal((await invoke(modulo, 'Test-DumpFile', [path.join(dir, 'no-existe.sql')])).valido, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('el script de backup cumple el contrato de RF-1 y RF-2', () => {
  assert.ok(fs.existsSync(scriptPath), 'falta ops/backup.ps1');
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /mysqldump/i);
  assert.match(texto, /--single-transaction/);
  assert.match(texto, /compose\b[\s\S]*?exec[\s\S]*?\bdb\b/);
  assert.match(texto, /logs[^\n]*--since\s+24h/);
  assert.match(texto, /docker-compose\.yml/);
  assert.match(texto, /\.env/);
  assert.match(texto, /ConvertFrom-DotEnv/);
  assert.match(texto, /Test-DumpFile/);
  assert.match(texto, /INVALIDO/);
  assert.match(texto, /exit\s+1/);
  for (const servicio of ['api', 'db', 'web']) {
    assert.match(texto, new RegExp(`['"]${servicio}['"]`), `falta el servicio ${servicio}`);
  }
});

test('calcula el SHA-256 de un archivo', async () => {
  const dir = tempDir();
  const archivo = path.join(dir, 'db.sql');
  const contenido = '-- MySQL dump\nCREATE TABLE t (id INT);\n';
  fs.writeFileSync(archivo, contenido, 'utf8');

  const esperado = crypto.createHash('sha256').update(contenido, 'utf8').digest('hex');
  const obtenido = await invoke(modulo, 'Get-FileSha256', [archivo]);
  assert.equal(obtenido, esperado);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('detecta si el USB esta disponible y escribible', async () => {
  const dir = tempDir();
  assert.equal(await invoke(modulo, 'Test-UsbAvailable', [dir]), true);
  assert.equal(await invoke(modulo, 'Test-UsbAvailable', [path.join(dir, 'no-existe')]), false);
  assert.equal(await invoke(modulo, 'Test-UsbAvailable', ['']), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('el script cifra con 7-Zip y copia al USB con verificacion', () => {
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /OPS_BACKUP_PASSWORD/);
  assert.match(texto, /-mhe=on/);
  assert.match(texto, /Get-FileSha256/);
  assert.match(texto, /Test-UsbAvailable/);
  assert.match(texto, /usbBackupDir/);
  assert.match(texto, /Copy-Item/);
  assert.match(texto, /Remove-Item/);
  assert.match(texto, /@\('a'/);
  assert.match(texto, /@\('t'/);
  assert.match(texto, /exit\s+1/);
});

test('el script aplica lock con vencimiento, estado y retencion en ambos destinos', () => {
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /\.lock/);
  assert.match(texto, /Test-LockStale/);
  assert.match(texto, /estado-backup\.json/);
  assert.match(texto, /Write-StateJson|Save-BackupState/);
  assert.match(texto, /Get-RetentionPlan/);
  assert.match(texto, /INVALIDO/);
  assert.match(texto, /TotalHours\s+-gt\s+24/i);
  assert.match(texto, /\.7z/);
  assert.match(texto, /finally[\s\S]*Remove-Item[\s\S]*lock/i);
});


