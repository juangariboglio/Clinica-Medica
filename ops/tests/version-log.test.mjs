// T30: registro de cada update en docs/operacion/registro-versiones.md (RF-22).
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
const registroPath = path.join(raiz, 'docs', 'operacion', 'registro-versiones.md');

const tabla = [
  '# Registro de versiones',
  '',
  '| Fecha y hora | Versión anterior | Versión nueva | Resultado | Hora de cierre | Responsable | Notas |',
  '|---|---|---|---|---|---|---|',
  '| 2026-12-09 20:30 | 0.3.0 | 0.4.0 | OK | 20:40 | proveedor | Ejemplo |',
  '',
  '## Reglas',
  '',
  '- Una fila por update.'
].join('\r\n');

test('agrega la fila al final de la tabla con fecha, resultado y responsable', async () => {
  const nuevo = await invoke(modulo, 'Add-VersionLogRow', [
    tabla, '0.4.0', '0.5.0', 'OK', '2026-12-10T21:15:00', 'proveedor', 'smoke correcto'
  ]);
  const lineas = nuevo.split(/\r?\n/);
  const indiceEjemplo = lineas.findIndex((l) => l.includes('| 0.3.0 | 0.4.0 |'));
  const indiceNuevo = lineas.findIndex((l) => l.includes('| 0.4.0 | 0.5.0 |'));
  assert.ok(indiceNuevo === indiceEjemplo + 1, 'la fila nueva debe ir justo despues de la ultima');
  assert.match(lineas[indiceNuevo], /^\| 2026-12-10 21:15 \| 0\.4\.0 \| 0\.5\.0 \| OK \| 21:15 \| proveedor \| smoke correcto \|$/);
  assert.ok(nuevo.includes('## Reglas'), 'las reglas se conservan');
});

test('un update y un rollback dejan dos filas correctas y en orden', async () => {
  const conOk = await invoke(modulo, 'Add-VersionLogRow', [
    tabla, '0.4.0', '0.5.0', 'OK', '2026-12-10T21:15:00', 'proveedor', ''
  ]);
  const conRollback = await invoke(modulo, 'Add-VersionLogRow', [
    conOk, '0.4.0', '0.6.0', 'ROLLBACK', '2026-12-11T22:00:00', 'proveedor', 'health roto'
  ]);

  const filas = conRollback.split(/\r?\n/).filter((l) => l.startsWith('|') && !l.includes('---') && !l.includes('Fecha y hora'));
  assert.equal(filas.length, 3);
  assert.match(filas[1], /\| 0\.4\.0 \| 0\.5\.0 \| OK \|/);
  assert.match(filas[2], /\| 0\.4\.0 \| 0\.6\.0 \| ROLLBACK \|/);
});

test('escapa barras y saltos de linea para no romper la tabla', async () => {
  const nuevo = await invoke(modulo, 'Add-VersionLogRow', [
    tabla, '0.4.0', '0.5.0', 'FALLIDO', '2026-12-10T21:15:00', 'pro|veedor', 'fallo\r\ncon restore|manual'
  ]);
  const fila = nuevo.split(/\r?\n/).find((l) => l.includes('| 0.5.0 |'));
  assert.ok(fila, 'falta la fila');
  assert.equal((fila.match(/\|/g) || []).length, 8, 'debe haber 7 columnas');
  assert.doesNotMatch(fila, /\r|\n/);
  assert.match(fila, /pro\/veedor/);
  assert.match(fila, /restore\/manual/);
});

test('un resultado fuera de OK/ROLLBACK/FALLIDO lanza error', async () => {
  await assert.rejects(
    () => invoke(modulo, 'Add-VersionLogRow', [tabla, '0.4.0', '0.5.0', 'EXITO', '2026-12-10T21:15:00', 'proveedor', '']),
    /resultado invalido/
  );
});

test('update.ps1 registra OK, ROLLBACK y FALLIDO sin secretos', () => {
  const texto = fs.readFileSync(updatePath, 'utf8');
  assert.match(texto, /registro-versiones\.md/);
  assert.match(texto, /Add-VersionLogRow/);
  assert.match(texto, /Add-VersionLog/);
  assert.match(texto, /Save-DeployState -Resultado 'OK'[\s\S]*Add-VersionLog/);
  assert.match(texto, /'ROLLBACK'[\s\S]*Add-VersionLog|Add-VersionLog[\s\S]*'ROLLBACK'/);
  assert.match(texto, /FALLIDO[\s\S]*Add-VersionLog|Add-VersionLog[\s\S]*FALLIDO/);
  assert.match(texto, /\$Responsable/);

  // La clave del smoke y la del SMTP nunca se escriben en el registro ni en el log.
  assert.doesNotMatch(texto, /Add-VersionLog[^\r\n]*\$smokeClave/);
  assert.doesNotMatch(texto, /Write-OpsLog[^\r\n]*\$smokeClave/);
  assert.doesNotMatch(texto, /Write-OpsLog[^\r\n]*OPS_SMTP_PASSWORD\s*=/);
});

test('el registro real conserva su cabecera y sus reglas', () => {
  const contenido = fs.readFileSync(registroPath, 'utf8');
  assert.match(contenido, /# Registro de versiones/);
  assert.match(contenido, /\| Fecha y hora \| Versión anterior \| Versión nueva \| Resultado \| Hora de cierre \| Responsable \| Notas \|/);
  assert.match(contenido, /## Reglas/);
});
