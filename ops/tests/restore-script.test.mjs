// T22: restore verificado, con confirmacion y backup previo (RF-7, RF-8).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './harness.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const modulo = 'lib/backup-logic.psm1';
const scriptPath = path.join(raiz, 'ops', 'restore.ps1');
const backupPath = path.join(raiz, 'ops', 'backup.ps1');

test('resuelve el archivo .7z a partir de una carpeta o de un archivo', async () => {
  const carpeta = path.join('C:', 'backups', '2026-12-09_2000');
  assert.equal(
    await invoke(modulo, 'Get-RestoreArchivePath', [carpeta]),
    path.join(carpeta + '.7z')
  );
  assert.equal(
    await invoke(modulo, 'Get-RestoreArchivePath', [carpeta + path.sep]),
    path.join(carpeta + '.7z')
  );
  assert.equal(
    await invoke(modulo, 'Get-RestoreArchivePath', [carpeta + '.7z']),
    carpeta + '.7z'
  );
});

test('interpreta el conteo de tablas con datos y limpia ruido de mysql', async () => {
  assert.equal(await invoke(modulo, 'ConvertFrom-TableCount', ['3\r\n']), 3);
  assert.equal(await invoke(modulo, 'ConvertFrom-TableCount', ['\r\n0\r\n']), 0);
  assert.equal(await invoke(modulo, 'ConvertFrom-TableCount', ['12']), 12);
  assert.equal(
    await invoke(modulo, 'ConvertFrom-TableCount', ['mysql: [Warning] Using a password\n7\n']),
    7
  );
  assert.equal(await invoke(modulo, 'ConvertFrom-TableCount', ['ERROR 1045 (28000)']), 0);
  assert.equal(await invoke(modulo, 'ConvertFrom-TableCount', ['']), 0);
});

test('exige -Confirm solo cuando la base tiene tablas con datos', async () => {
  assert.equal(await invoke(modulo, 'Test-RestoreConfirmRequired', [1]), true);
  assert.equal(await invoke(modulo, 'Test-RestoreConfirmRequired', [42]), true);
  assert.equal(await invoke(modulo, 'Test-RestoreConfirmRequired', [0]), false);
  assert.equal(await invoke(modulo, 'Test-RestoreConfirmRequired', [-1]), false);
});

test('acepta solo una respuesta de login con token no vacio', async () => {
  assert.equal(await invoke(modulo, 'Test-SmokeLoginResponse', [{ jwtToken: 'abc.def' }]), true);
  assert.equal(await invoke(modulo, 'Test-SmokeLoginResponse', [{ jwtToken: '' }]), false);
  assert.equal(await invoke(modulo, 'Test-SmokeLoginResponse', [{ jwtToken: '   ' }]), false);
  assert.equal(await invoke(modulo, 'Test-SmokeLoginResponse', [{ token: 'abc' }]), false);
  assert.equal(await invoke(modulo, 'Test-SmokeLoginResponse', [null]), false);
});

test('el script de restore cumple la verificacion previa de RF-7', () => {
  assert.ok(fs.existsSync(scriptPath), 'falta ops/restore.ps1');
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /Get-RestoreArchivePath/);
  assert.match(texto, /OPS_BACKUP_PASSWORD/);
  assert.match(texto, /@\('t'/);
  assert.match(texto, /@\('x'/);
  assert.match(texto, /Get-FileSha256/);
  assert.match(texto, /db\.sql\.sha256/);
  assert.match(texto, /Test-DumpFile/);
  assert.match(texto, /exit\s+1/);
});

test('el script de restore detiene api/web, deja db e importa solo la base', () => {
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /compose\s+stop\s+api\s+web/);
  assert.match(texto, /exec\s+-T\s+-e\s+MYSQL_PWD\s+db\s+mysql\s+-u\s+root/);
  assert.match(texto, /db\.sql/);
  assert.match(texto, /up\s+-d\s+--no-build/);
  assert.match(texto, /actuator\/health/);
  assert.match(texto, /ConvertFrom-ContainerHealth/);
  assert.match(texto, /\/api\/login/);
  assert.match(texto, /OPS_SMOKE_USER/);
  assert.match(texto, /OPS_SMOKE_PASSWORD/);
  assert.match(texto, /Test-SmokeLoginResponse/);
  assert.doesNotMatch(texto, /Copy-Item[^\n]*(?:\.env|docker-compose\.yml)/i);
});

test('el script de restore exige -Confirm y backup previo si hay datos', () => {
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /ConvertFrom-TableCount/);
  assert.match(texto, /Test-RestoreConfirmRequired/);
  assert.match(texto, /\$Confirm|\[switch\]\$Confirm/);
  assert.match(texto, /pre-restore/);
  assert.match(texto, /backup\.ps1/);
  assert.match(texto, /LockHeld/);
  assert.match(texto, /exit\s+1/);
});

test('el backup permite omitir el lock cuando lo sostiene el restore', () => {
  const texto = fs.readFileSync(backupPath, 'utf8');
  assert.match(texto, /\[switch\]\$LockHeld/);
  assert.match(texto, /if\s*\(\s*-not\s+\$LockHeld\s*\)/);
});

test('el script de restore toma y libera el lock en finally', () => {
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /\.lock/);
  assert.match(texto, /Test-LockStale/);
  assert.match(texto, /finally[\s\S]*Remove-Item[\s\S]*lock/i);
});
