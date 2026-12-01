const { describe, it } = require('node:test');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T22 de la spec 004: QA real de Docker. Sin Docker en el host, se ejecuta a
// mano en GitHub Actions con este workflow y deja evidencia descargable.
const ruta = join(process.cwd(), '..', '.github', 'workflows', 'docker-qa.yml');

function leer() {
  assert.strictEqual(existsSync(ruta), true, 'debe existir .github/workflows/docker-qa.yml');
  return readFileSync(ruta, 'utf8');
}

describe('T22 - workflow manual de QA de Docker', () => {
  it('solo se dispara a mano en ubuntu y no en push ni PR', () => {
    const workflow = leer();
    assert.match(workflow, /workflow_dispatch:/);
    assert.doesNotMatch(workflow, /^\s{2}(push|pull_request):/m);
    assert.match(workflow, /runs-on:\s*ubuntu-latest/);
  });

  it('crea un .env con valores, permisos 0600 y valida el compose', () => {
    const workflow = leer();
    assert.match(workflow, /cat > \.env/);
    for (const variable of [
      'MYSQL_ROOT_PASSWORD',
      'MYSQL_DATABASE',
      'MYSQL_USER',
      'MYSQL_PASSWORD',
      'VOLLMED_DB_USERNAME',
      'VOLLMED_DB_PASSWORD',
      'VOLLMED_JWT_SECRET',
      'REDIS_PASSWORD',
    ]) {
      assert.match(workflow, new RegExp(`^\\s*${variable}=\\S+`, 'm'), `${variable} con valor`);
    }
    assert.match(workflow, /chmod 600 \.env/);
    assert.match(workflow, /stat -c '%a' \.env/);
    assert.match(workflow, /docker compose config -q/);
  });

  it('levanta el perfil demo y comprueba Flyway y el login', () => {
    const workflow = leer();
    assert.match(workflow, /docker compose --profile demo up/);
    assert.match(workflow, /SEED_LOGIN=/);
    assert.match(workflow, /SEED_PASSWORD_HASH=/);
    assert.match(workflow, /flyway_schema_history/);
    assert.match(workflow, /\/api\/login/);
    assert.match(workflow, /actuator\/health/);
  });

  it('prueba persistencia con down/up y borrado total con down -v', () => {
    const workflow = leer();
    const down = workflow.indexOf('docker compose --profile demo down >>');
    const downV = workflow.indexOf('docker compose --profile demo down -v');
    assert.notStrictEqual(down, -1, 'debe usar down');
    assert.notStrictEqual(downV, -1, 'debe usar down -v');
    assert.match(workflow, /qa_persistencia/);
    assert.ok(down < downV, 'primero down (conserva) y despues down -v (borra)');
  });

  it('publica la evidencia como artifact y limpia al final', () => {
    const workflow = leer();
    assert.match(workflow, /upload-artifact/);
    assert.match(workflow, /if:\s*always\(\)/);
    assert.match(workflow, /GITHUB_STEP_SUMMARY/);
  });

  it('no publica imagenes ni usa secretos del repositorio', () => {
    const workflow = leer();
    assert.doesNotMatch(workflow, /docker\s+push/);
    assert.doesNotMatch(workflow, /docker\s+login/);
    assert.doesNotMatch(workflow, /secrets\./);
    assert.match(workflow, /DOCKER_DEFAULT_PLATFORM=linux\/amd64/);
  });
});
