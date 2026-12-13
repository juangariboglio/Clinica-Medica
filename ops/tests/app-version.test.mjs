// T27: APP_VERSION obligatoria en Compose, .env.example y CI (RF-17..19, RNF-12).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const leer = (relativa) => fs.readFileSync(path.join(raiz, relativa), 'utf8');

test('api y web usan APP_VERSION obligatoria, sin etiquetas fijas', () => {
  const compose = leer('docker-compose.yml');
  assert.match(compose, /image:\s*vollmed\/api:\$\{APP_VERSION:\?[^}]+\}/);
  assert.match(compose, /image:\s*vollmed\/web:\$\{APP_VERSION:\?[^}]+\}/);
  assert.doesNotMatch(compose, /image:\s*vollmed\/api:(?!\$\{APP_VERSION)/);
  assert.doesNotMatch(compose, /image:\s*vollmed\/web:(?!\$\{APP_VERSION)/);
});

test('.env.example documenta APP_VERSION con un valor de ejemplo', () => {
  const ejemplo = leer('.env.example');
  const linea = ejemplo
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('APP_VERSION='));
  assert.ok(linea, 'falta APP_VERSION en .env.example');
  assert.match(linea, /^APP_VERSION=\d+\.\d+\.\d+$/);
});

test('el .env efimero del job docker de CI incluye APP_VERSION', () => {
  const ci = leer('.github/workflows/ci.yml');
  const bloque = ci.match(/Crear \.env ficticio[\s\S]*?chmod 600 \.env/);
  assert.ok(bloque, 'no se encontro el bloque del .env efimero');
  assert.match(bloque[0], /^\s*APP_VERSION=\d+\.\d+\.\d+\s*$/m);
});

test('docker-qa tambien define APP_VERSION para compose', () => {
  const qa = leer('.github/workflows/docker-qa.yml');
  assert.match(qa, /APP_VERSION:\s*\d+\.\d+\.\d+/);
  assert.match(qa, /APP_VERSION=\$\{APP_VERSION\}/);
});
