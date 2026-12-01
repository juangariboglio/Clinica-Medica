const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T21 de la spec 004: documentacion de operacion. Un operador debe poder
// levantar el entorno siguiendo solo el README, sin depender de la evidencia.
const raiz = join(process.cwd(), '..');
const readme = readFileSync(join(raiz, 'README.md'), 'utf8');
const desktop = readFileSync(join(raiz, 'desktop', 'README.md'), 'utf8');

describe('T21 - README raiz: operacion de Docker', () => {
  it('tiene una seccion de Docker con requisitos y el .env con permisos 0600', () => {
    assert.match(readme, /^## Docker Compose\s*$/m, 'debe existir la seccion Docker Compose');
    assert.match(readme, /Docker (Desktop|Engine)/i, 'debe indicar Docker Desktop o Engine');
    assert.match(readme, /Compose v2|docker compose version/i, 'debe exigir Compose v2');
    assert.match(readme, /cp\s+\.env\.example\s+\.env/, 'debe explicar como crear el .env');
    assert.match(readme, /chmod\s+600\s+\.env/, 'debe indicar los permisos 0600');
    assert.match(readme, /8 variables obligatorias/i, 'debe remitir a las 8 obligatorias');
    assert.match(readme, /\.env.*no se versiona|no se versiona.*\.env/s, 'el .env no va a Git');
  });

  it('explica el arranque, los puertos y la espera de salud', () => {
    assert.match(readme, /docker compose up -d --build/, 'debe mostrar el arranque');
    assert.match(readme, /docker compose ps/, 'debe mostrar como comprobar el estado');
    assert.match(readme, /127\.0\.0\.1:8080|127\.0\.0\.1:\$\{WEB_PORT:-8080\}/, 'URL local');
    for (const variable of ['WEB_PORT', 'API_PORT', 'DB_PORT', 'REDIS_PORT']) {
      assert.match(readme, new RegExp(variable), `debe documentar ${variable}`);
    }
    assert.match(readme, /solo `web`|únicamente `web`|solo web|unicamente web/i, 'solo web se publica');
    assert.match(readme, /service_healthy|healthy|sano/i, 'debe explicar la espera de salud');
  });

  it('documenta el perfil demo, el hash y el escape de $', () => {
    assert.match(readme, /--profile demo/, 'debe mostrar el perfil demo');
    assert.match(readme, /htpasswd/, 'debe explicar htpasswd');
    assert.match(readme, /\$\$/, 'debe explicar el escape de $ como $$');
    assert.match(readme, /ROLE_ADMIN/, 'debe indicar el rol del usuario demo');
  });

  it('distingue down de down -v y advierte de la perdida de datos', () => {
    assert.match(readme, /docker compose down(?! -v)/, 'debe documentar down');
    assert.match(readme, /docker compose down -v/, 'debe documentar down -v');
    assert.match(readme, /destruye|borra|elimina/i, 'debe advertir que borra datos');
    assert.match(readme, /vollmed_mysql_data/, 'debe nombrar el volumen de MySQL');
    assert.match(readme, /vollmed_api_data/, 'debe nombrar el volumen de la API');
  });

  it('incluye diagnostico y la semantica de los 3 reintentos', () => {
    assert.match(readme, /docker compose logs/, 'debe mostrar los logs');
    assert.match(readme, /actuator\/health/, 'debe mostrar el health');
    assert.match(readme, /on-failure:3/, 'debe explicar la politica de reinicio');
    assert.match(readme, /3 reintentos/i, 'debe indicar los 3 reintentos');
    assert.match(readme, /4 arranques/i, 'debe aclarar que son 4 arranques');
    assert.match(readme, /docker compose restart api/, 'debe explicar como reiniciar');
  });
});

describe('T21 - README del escritorio', () => {
  it('mantiene el ZIP como canal y aclara que Docker no incluye la app portable', () => {
    assert.match(desktop, /ZIP/, 'debe seguir mencionando el ZIP');
    assert.match(desktop, /Docker/i, 'debe mencionar Docker');
    assert.match(
      desktop,
      /no incluye|no forma parte|sigue siendo|se sigue distribuyendo/i,
      'debe aclarar que el ZIP sigue siendo el canal'
    );
  });
});
