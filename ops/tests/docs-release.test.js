// T6: checklist de release y bitácora de versiones.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');
const carpeta = path.join(raiz, 'docs', 'operacion');
const checklist = path.join(carpeta, 'checklist-release.md');
const registro = path.join(carpeta, 'registro-versiones.md');

function leer(archivo, nombre) {
  assert.ok(fs.existsSync(archivo), `falta ${nombre}`);
  return fs.readFileSync(archivo, 'utf8');
}

test('existen el checklist y el registro', () => {
  leer(checklist, 'docs/operacion/checklist-release.md');
  leer(registro, 'docs/operacion/registro-versiones.md');
});

test('el checklist cubre pre-release, update, smoke, rollback y cierre', () => {
  const texto = leer(checklist, 'checklist-release.md');
  for (const etapa of [/pre-release|antes del release/i, /update/i, /smoke/i, /rollback/i, /cierre/i]) {
    assert.match(texto, etapa, `falta la etapa ${etapa}`);
  }
});

test('el checklist incluye backup previo y checksums', () => {
  const texto = leer(checklist, 'checklist-release.md');
  assert.match(texto, /backup/i);
  assert.match(texto, /SHA-256|checksum/i);
});

test('el checklist usa casillas verificables', () => {
  const texto = leer(checklist, 'checklist-release.md');
  const casillas = texto.match(/^- \[ \]/gm) || [];
  assert.ok(casillas.length >= 8, `casillas: ${casillas.length}`);
});

test('el registro tiene las columnas de RF-22', () => {
  const texto = leer(registro, 'registro-versiones.md');
  for (const columna of [/versi[oó]n anterior/i, /versi[oó]n nueva/i, /resultado/i, /hora/i, /responsable/i]) {
    assert.match(texto, columna, `falta la columna ${columna}`);
  }
});

test('el registro trae una fila de ejemplo y es de solo agregado', () => {
  const texto = leer(registro, 'registro-versiones.md');
  assert.match(texto, /^\|.*\|.*\|.*\|/m);
  assert.match(texto, /solo agregado|append/i);
});
