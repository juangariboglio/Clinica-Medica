// T2: el plan de mantenimiento cubre las cinco frecuencias, la ventana y los roles.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');
const archivo = path.join(raiz, 'docs', 'operacion', 'plan-mantenimiento.md');

function leer() {
  assert.ok(fs.existsSync(archivo), 'falta docs/operacion/plan-mantenimiento.md');
  return fs.readFileSync(archivo, 'utf8');
}

test('existe el plan de mantenimiento', () => {
  leer();
});

test('incluye las cinco frecuencias del calendario', () => {
  const texto = leer();
  for (const frecuencia of ['Diario', 'Semanal', 'Mensual', 'Trimestral', 'Anual']) {
    assert.match(texto, new RegExp(`#{2,3}\\s*${frecuencia}`, 'i'), `falta ${frecuencia}`);
  }
});

test('define la ventana mensual de 2 h fuera de horario', () => {
  const texto = leer();
  assert.match(texto, /ventana/i);
  assert.match(texto, /2\s*h/i);
  assert.match(texto, /fuera de horario/i);
});

test('define roles L1, L2 y L3 con responsables', () => {
  const texto = leer();
  for (const rol of ['L1', 'L2', 'L3']) {
    assert.match(texto, new RegExp(rol), `falta ${rol}`);
  }
  assert.match(texto, /recepci[oó]n/i);
  assert.match(texto, /proveedor/i);
  assert.match(texto, /desarrollo/i);
});

test('respeta el horario de soporte 08:00-18:00', () => {
  const texto = leer();
  assert.match(texto, /08:00/);
  assert.match(texto, /18:00/);
  assert.match(texto, /lunes a viernes/i);
});

test('no afirma un número incorrecto de frecuencias', () => {
  const texto = leer();
  assert.doesNotMatch(texto, /cuatro frecuencias/i);
});
