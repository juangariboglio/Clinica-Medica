const { describe, it } = require('node:test');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T23 de la spec 004 y release 0.4.0: antes de publicar, la version debe estar
// sincronizada en el backend, el escritorio y las imagenes; la publicacion real
// (commit, tag, release) queda pendiente de autorizacion de push.
const raiz = join(process.cwd(), '..');

function leer(relativa) {
  const ruta = join(raiz, relativa);
  assert.strictEqual(existsSync(ruta), true, `debe existir ${relativa}`);
  return readFileSync(ruta, 'utf8');
}

describe('T23 - version 0.4.0 sincronizada', () => {
  it('el pom declara 0.4.0 y ya no es un snapshot', () => {
    const pom = leer('api/pom.xml');
    assert.match(pom, /<artifactId>api<\/artifactId>\s*<version>0\.4\.0<\/version>/);
    assert.doesNotMatch(pom, /0\.0\.1-SNAPSHOT/);
  });

  it('desktop/package.json y su lock declaran 0.4.0', () => {
    const paquete = JSON.parse(leer('desktop/package.json'));
    const lock = JSON.parse(leer('desktop/package-lock.json'));
    assert.strictEqual(paquete.version, '0.4.0');
    assert.strictEqual(lock.version, '0.4.0');
    assert.strictEqual(lock.packages[''].version, '0.4.0');
  });

  it('las referencias al jar de la API usan api-0.4.0', () => {
    const preparar = leer('desktop/scripts/prepare.js');
    const config = leer('desktop/lib/config.js');
    assert.match(preparar, /api-0\.4\.0\.jar/);
    assert.match(config, /api-0\.4\.0\.jar/);
    assert.doesNotMatch(preparar, /0\.0\.1-SNAPSHOT/);
    assert.doesNotMatch(config, /0\.0\.1-SNAPSHOT/);
  });

  it('las imagenes del compose se etiquetan con APP_VERSION', () => {
    const compose = leer('docker-compose.yml');
    assert.match(compose, /image:\s*vollmed\/api:\$\{APP_VERSION:/);
    assert.match(compose, /image:\s*vollmed\/web:\$\{APP_VERSION:/);
  });
});

describe('T23 - release portable', () => {
  it('el workflow de release se dispara con tags v* y publica el ZIP', () => {
    const workflow = leer('.github/workflows/release-desktop.yml');
    assert.match(workflow, /tags:\s*[\s\S]*?'v\*'/);
    assert.match(workflow, /upload-artifact/);
    assert.match(workflow, /action-gh-release/);
    assert.match(workflow, /desktop\/release\/\*\.zip/);
  });

  it('la evidencia de la release documenta version, ZIP y QA de Docker', () => {
    const evidencia = leer('api/specs/004-devops/evidencias/release.md');
    assert.match(evidencia, /v0\.3\.0/);
    assert.match(evidencia, /ZIP/);
    assert.match(evidencia, /0\.3\.0/);
    assert.match(evidencia, /commit|tag/i);
    assert.match(evidencia, /PUBLICAD|publicad/i);
    assert.match(evidencia, /actions\/runs\/46724059565/);
    assert.match(evidencia, /Docker/i);
    assert.match(evidencia, /docker\.md/);
  });

  it('la evidencia no contiene secretos ni tokens', () => {
    const evidencia = leer('api/specs/004-devops/evidencias/release.md');
    assert.doesNotMatch(evidencia, /gho_[A-Za-z0-9]+/);
    assert.doesNotMatch(evidencia, /MYSQL_ROOT_PASSWORD=[^<\s]/);
  });
});
