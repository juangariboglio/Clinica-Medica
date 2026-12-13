// T1: estructura de carpetas y entradas de .gitignore para operación.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');

const carpetas = [
  'ops',
  'ops/lib',
  'ops/tests',
  'docs/operacion',
  'docs/operacion/incidentes',
];

const ignoradas = [
  '/ops/operacion.json',
  '/ops/estado*.json',
  '/ops/.lock',
  '/backups/',
  '/logs/',
];

test('existen las carpetas de operación', () => {
  for (const carpeta of carpetas) {
    assert.ok(fs.existsSync(path.join(raiz, carpeta)), `falta ${carpeta}`);
  }
});

test('.gitignore protege la configuración y los artefactos de operación', () => {
  const contenido = fs.readFileSync(path.join(raiz, '.gitignore'), 'utf8');
  const lineas = contenido.split(/\r?\n/).map((linea) => linea.trim());
  for (const patron of ignoradas) {
    assert.ok(lineas.includes(patron), `falta el patrón ${patron}`);
  }
});
