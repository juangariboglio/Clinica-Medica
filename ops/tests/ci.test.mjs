// T33: el job desktop de CI ejecuta las suites de ops (RNF-12).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const ci = fs.readFileSync(path.join(raiz, '.github', 'workflows', 'ci.yml'), 'utf8');

function bloqueJob(nombre) {
  const lineas = ci.split(/\r?\n/);
  const inicio = lineas.findIndex((l) => new RegExp('^  ' + nombre + ':\\s*$').test(l));
  if (inicio < 0) return null;
  const bloque = [];
  for (let i = inicio + 1; i < lineas.length; i++) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lineas[i])) break;
    bloque.push(lineas[i]);
  }
  return bloque.join('\n');
}

test('el job desktop incluye un paso que ejecuta los tests de ops', () => {
  const desktop = bloqueJob('desktop');
  assert.ok(desktop, 'falta el job desktop');

  const paso = desktop.match(/- name:[^\n]*ops[^\n]*\n[\s\S]*?(?=\n      - name:|\n  [A-Za-z]|$)/i);
  assert.ok(paso, 'no hay un paso de tests de ops en el job desktop');
  assert.match(paso[0], /working-directory:\s*ops/);
  assert.match(paso[0], /run:.*node --test/);
  assert.match(paso[0], /tests/);
  assert.match(paso[0], /test\.mjs/);
  assert.match(paso[0], /test\.js/);
});

test('no se crea un job nuevo para ops y el job docker sigue dependiendo de desktop', () => {
  const desdeJobs = ci.slice(ci.indexOf('\njobs:'));
  const jobs = [...desdeJobs.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map((m) => m[1]);
  assert.deepEqual(jobs, ['backend', 'frontend', 'desktop', 'docker']);
  assert.match(bloqueJob('docker'), /needs:\s*\[[^\]]*desktop/);
});
