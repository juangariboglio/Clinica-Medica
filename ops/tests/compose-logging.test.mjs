// T31: logging acotado en los cuatro servicios (RF-23).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const compose = fs.readFileSync(path.join(raiz, 'docker-compose.yml'), 'utf8');

function bloqueServicio(nombre) {
  const lineas = compose.split(/\r?\n/);
  const inicio = lineas.findIndex((l) => new RegExp('^  ' + nombre + ':\\s*$').test(l));
  if (inicio < 0) return null;
  const bloque = [];
  for (let i = inicio + 1; i < lineas.length; i++) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lineas[i]) || /^[A-Za-z]/.test(lineas[i])) break;
    bloque.push(lineas[i]);
  }
  return bloque.join('\n');
}

for (const servicio of ['api', 'db', 'redis', 'web']) {
  test(`${servicio} limita sus logs a json-file 10m x 3`, () => {
    const bloque = bloqueServicio(servicio);
    assert.ok(bloque, `falta el servicio ${servicio}`);
    assert.match(bloque, /^\s+logging:\s*$/m, 'falta logging');
    assert.match(bloque, /^\s+driver:\s*json-file\s*$/m, 'el driver debe ser json-file');
    assert.match(bloque, /^\s+max-size:\s*"10m"\s*$/m, 'max-size debe ser 10m');
    assert.match(bloque, /^\s+max-file:\s*"3"\s*$/m, 'max-file debe ser 3');
  });
}

test('ningun servicio usa otro driver de logs', () => {
  for (const servicio of ['api', 'db', 'redis', 'web']) {
    const bloque = bloqueServicio(servicio);
    const drivers = [...bloque.matchAll(/^\s+driver:\s*(\S+)\s*$/gm)].map((m) => m[1]);
    assert.deepEqual(drivers, ['json-file'], `${servicio} debe usar solo json-file`);
  }
});
