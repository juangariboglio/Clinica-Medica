// T5: política de backup y restauración con RPO/RTO, cifrado, retención y drill.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..', '..');
const archivo = path.join(raiz, 'docs', 'operacion', 'backup-restore.md');

function leer() {
  assert.ok(fs.existsSync(archivo), 'falta docs/operacion/backup-restore.md');
  return fs.readFileSync(archivo, 'utf8');
}

test('existe el documento de backup y restauración', () => {
  leer();
});

test('define RPO 24 h y RTO 4 h', () => {
  const texto = leer();
  assert.match(texto, /RPO\s*24\s*h/i);
  assert.match(texto, /RTO\s*4\s*h/i);
});

test('define backup local y copia externa cifrada en el USB', () => {
  const texto = leer();
  assert.match(texto, /backups\//);
  assert.match(texto, /USB/i);
  assert.match(texto, /AES-256/i);
  assert.match(texto, /7-Zip/i);
  assert.match(texto, /OPS_BACKUP_PASSWORD/);
});

test('define la retención 7/4/12 y el máximo de 12 meses', () => {
  const texto = leer();
  assert.match(texto, /7\s*diarios/i);
  assert.match(texto, /4\s*semanales/i);
  assert.match(texto, /12\s*mensuales/i);
  assert.match(texto, /12\s*meses/i);
});

test('incluye verificación y drill trimestral', () => {
  const texto = leer();
  assert.match(texto, /SHA-256/i);
  assert.match(texto, /7z t/i);
  assert.match(texto, /trimestral/i);
  assert.match(texto, /drill/i);
});

test('referencia los scripts de backup y restore', () => {
  const texto = leer();
  assert.match(texto, /backup\.ps1/);
  assert.match(texto, /restore\.ps1/);
});
