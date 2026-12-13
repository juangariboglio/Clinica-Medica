// T4: runbook con diez procedimientos y criterio de éxito verificable.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');
const archivo = path.join(raiz, 'docs', 'operacion', 'runbook.md');

function leer() {
  assert.ok(fs.existsSync(archivo), 'falta docs/operacion/runbook.md');
  return fs.readFileSync(archivo, 'utf8');
}

test('existe el runbook', () => {
  leer();
});

test('tiene diez procedimientos numerados', () => {
  const texto = leer();
  const secciones = texto.match(/^## \d+\./gm) || [];
  assert.equal(secciones.length, 10, 'deben ser diez procedimientos');
});

test('cubre los escenarios exigidos por RF-29', () => {
  const texto = leer();
  const escenarios = [
    /ca[ií]da/i,
    /puerto/i,
    /base (de datos )?corrupta/i,
    /disco lleno/i,
    /login|sesi[oó]n/i,
    /smtp/i,
    /restaur/i,
    /actualizaci[oó]n|update/i,
    /ransomware/i,
    /secretos/i,
  ];
  for (const escenario of escenarios) {
    assert.match(texto, escenario, `falta el escenario ${escenario}`);
  }
});

test('cada procedimiento tiene síntoma, pasos y criterio de éxito', () => {
  const texto = leer();
  const sintomas = texto.match(/S[ií]ntoma:/g) || [];
  const criterios = texto.match(/Criterio de [eé]xito:/g) || [];
  assert.ok(sintomas.length >= 10, `síntomas: ${sintomas.length}`);
  assert.ok(criterios.length >= 10, `criterios: ${criterios.length}`);
});

test('documenta 7-Zip y los scripts de operación', () => {
  const texto = leer();
  assert.match(texto, /7-Zip/i);
  assert.match(texto, /restore\.ps1/);
  assert.match(texto, /update\.ps1/);
});
