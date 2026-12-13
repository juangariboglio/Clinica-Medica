// T3: SLA con severidades, tiempos, horario, canales y escalamiento.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');
const archivo = path.join(raiz, 'docs', 'operacion', 'sla.md');

function leer() {
  assert.ok(fs.existsSync(archivo), 'falta docs/operacion/sla.md');
  return fs.readFileSync(archivo, 'utf8');
}

test('existe el SLA', () => {
  leer();
});

test('define las severidades S1 a S4', () => {
  const texto = leer();
  for (const severidad of ['S1', 'S2', 'S3', 'S4']) {
    assert.match(texto, new RegExp(`\\b${severidad}\\b`), `falta ${severidad}`);
  }
});

test('reproduce los tiempos de RNF-3', () => {
  const texto = leer();
  assert.match(texto, /1 h/);
  assert.match(texto, /4 h/);
  assert.match(texto, /1 d[ií]a h[aá]bil/);
  assert.match(texto, /5 d[ií]as/);
  assert.match(texto, /pr[oó]ximo release/i);
});

test('define horario de soporte y fuera de horario', () => {
  const texto = leer();
  assert.match(texto, /lunes a viernes/i);
  assert.match(texto, /08:00/);
  assert.match(texto, /18:00/);
  assert.match(texto, /mejor esfuerzo/i);
});

test('define canales y escalamiento L1, L2 y L3', () => {
  const texto = leer();
  for (const rol of ['L1', 'L2', 'L3']) {
    assert.match(texto, new RegExp(`\\b${rol}\\b`), `falta ${rol}`);
  }
  assert.match(texto, /tel[eé]fono|whatsapp/i);
  assert.match(texto, /correo|ticket/i);
});
