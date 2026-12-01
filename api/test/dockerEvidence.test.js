const { describe, it } = require('node:test');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T22 de la spec 004: evidencia del entorno Docker. Este host no tiene Docker,
// asi que la evidencia debe declarar el bloqueo y dejar el guion reproducible;
// los contratos de T14-T20 cubren la configuracion mientras tanto.
const ruta = join(process.cwd(), 'specs', '004-devops', 'evidencias', 'docker.md');

function leerEvidencia() {
  assert.strictEqual(existsSync(ruta), true, 'debe existir specs/004-devops/evidencias/docker.md');
  return readFileSync(ruta, 'utf8');
}

describe('T22 - evidencia de Docker', () => {
  it('declara el alcance RF-15 a RF-24 y que no se ejecuto por falta de Docker', () => {
    const evidencia = leerEvidencia();
    assert.match(evidencia, /RF-15/);
    assert.match(evidencia, /RF-24/);
    assert.match(evidencia, /no hay Docker|sin Docker|Docker no est[aá] disponible/i);
    assert.match(evidencia, /pendiente|no ejecutad/i);
  });

  it('cubre todas las comprobaciones que pide la tarea', () => {
    const evidencia = leerEvidencia();
    for (const termino of [
      'up',
      'Flyway V1-V10',
      'login',
      'down',
      'down -v',
      'WEB_PORT',
      '0600',
      'secretos',
      'tags `v*`',
    ]) {
      assert.ok(
        evidencia.toLowerCase().includes(termino.toLowerCase()),
        `la evidencia debe cubrir: ${termino}`
      );
    }
  });

  it('deja un guion reproducible para cuando haya Docker', () => {
    const evidencia = leerEvidencia();
    for (const comando of [
      'docker compose config -q',
      'docker compose up -d --build',
      'docker compose ps',
      'docker compose down',
      'docker compose down -v',
      'curl',
    ]) {
      assert.ok(evidencia.includes(comando), `debe incluir el comando: ${comando}`);
    }
  });

  it('advierte que down -v destruye los datos y nombra los volumenes', () => {
    const evidencia = leerEvidencia();
    assert.match(evidencia, /destruye|borra|elimina/i);
    assert.match(evidencia, /vollmed_mysql_data/);
    assert.match(evidencia, /vollmed_api_data/);
  });

  it('enlaza los contratos que cubren la configuracion mientras no hay Docker', () => {
    const evidencia = leerEvidencia();
    for (const archivo of [
      'dockerfile.test.js',
      'nginxConfig.test.js',
      'composeEnv.test.js',
      'composeServices.test.js',
      'composeSeed.test.js',
      'composeValidation.test.js',
      'ciWorkflow.test.js',
    ]) {
      assert.ok(evidencia.includes(archivo), `debe enlazar ${archivo}`);
    }
  });

  it('no contiene secretos reales ni tokens', () => {
    const evidencia = leerEvidencia();
    assert.doesNotMatch(evidencia, /gho_[A-Za-z0-9]+/);
    assert.doesNotMatch(evidencia, /Vollmed2026!/);
    assert.doesNotMatch(evidencia, /MYSQL_ROOT_PASSWORD=[^<\s]/);
  });
});
