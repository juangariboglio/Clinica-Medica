// T18: plantilla de configuracion sin secretos ni umbrales y README de ops.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const jsonPath = path.join(raiz, 'ops', 'operacion.example.json');
const readmePath = path.join(raiz, 'ops', 'README.md');

function leerJson() {
  assert.ok(fs.existsSync(jsonPath), 'falta ops/operacion.example.json');
  return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
}

function claves(obj, prefijo = '') {
  const salida = [];
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [clave, valor] of Object.entries(obj)) {
      salida.push(prefijo + clave);
      salida.push(...claves(valor, `${prefijo}${clave}.`));
    }
  }
  return salida;
}

test('la plantilla JSON es valida y tiene las secciones esperadas', () => {
  const cfg = leerJson();
  for (const seccion of ['paths', 'schedule', 'mail']) {
    assert.ok(cfg[seccion] && typeof cfg[seccion] === 'object', `falta ${seccion}`);
  }
  assert.equal(typeof cfg.paths.backupDir, 'string');
  assert.equal(typeof cfg.paths.logsDir, 'string');
  assert.equal(cfg.schedule.backupTime, '20:00');
  assert.equal(cfg.schedule.summaryTime, '08:00');
  assert.ok(Array.isArray(cfg.mail.to) && cfg.mail.to.length > 0);
});

test('la plantilla no contiene contrasenas ni umbrales configurables', () => {
  const cfg = leerJson();
  const todo = claves(cfg);
  for (const clave of todo) {
    assert.doesNotMatch(clave, /password|secret|token|clave|contrasena/i, `clave sensible: ${clave}`);
    assert.doesNotMatch(clave, /threshold|umbral|thresholds/i, `clave de umbral: ${clave}`);
  }
});

test('el README de ops documenta requisitos, tareas y las variables secretas', () => {
  assert.ok(fs.existsSync(readmePath), 'falta ops/README.md');
  const texto = fs.readFileSync(readmePath, 'utf8');
  assert.match(texto, /PowerShell 5\.1/);
  assert.match(texto, /7-Zip/i);
  assert.match(texto, /Docker/i);
  for (const variable of ['OPS_BACKUP_PASSWORD', 'OPS_SMTP_PASSWORD', 'OPS_SMOKE_PASSWORD']) {
    assert.match(texto, new RegExp(variable), `falta ${variable}`);
  }
  assert.match(texto, /install-tasks\.ps1/);
  assert.match(texto, /operacion\.example\.json/);
});
