// T7: plantilla de postmortem y sección de operación en el README raíz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');
const plantilla = path.join(raiz, 'docs', 'operacion', 'incidentes', '_plantilla.md');
const readme = path.join(raiz, 'README.md');

test('existe la plantilla de postmortem', () => {
  assert.ok(fs.existsSync(plantilla), 'falta docs/operacion/incidentes/_plantilla.md');
});

test('la plantilla pide causa, impacto, acciones y fecha', () => {
  const texto = fs.readFileSync(plantilla, 'utf8');
  for (const campo of [/causa/i, /impacto/i, /acciones/i, /fecha/i]) {
    assert.match(texto, campo, `falta ${campo}`);
  }
});

test('la plantilla incluye severidad y responsables', () => {
  const texto = fs.readFileSync(plantilla, 'utf8');
  assert.match(texto, /severidad/i);
  assert.match(texto, /responsable/i);
});

test('el README enlaza la operación y los scripts', () => {
  const texto = fs.readFileSync(readme, 'utf8');
  assert.match(texto, /## Operación y mantenimiento/i);
  assert.match(texto, /docs\/operacion\//);
  assert.match(texto, /ops\/README\.md/);
});
