const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T18 de la spec 004: perfil demo con el servicio seed. Contrato en lugar de
// `docker compose --profile demo up`, no disponible en este host (T20 lo
// verifica en CI).
const raiz = join(process.cwd(), '..');
const compose = readFileSync(join(raiz, 'docker-compose.yml'), 'utf8');
const envExample = readFileSync(join(raiz, '.env.example'), 'utf8');
const readme = readFileSync(join(raiz, 'README.md'), 'utf8');

function servicio(nombre) {
  const lineas = compose.split(/\r?\n/);
  const inicio = lineas.findIndex((linea) => linea === `  ${nombre}:`);
  assert.notStrictEqual(inicio, -1, `debe existir el servicio ${nombre}`);
  const salida = [lineas[inicio]];
  for (let posicion = inicio + 1; posicion < lineas.length; posicion += 1) {
    const linea = lineas[posicion];
    if (/^\S/.test(linea) || /^  \S/.test(linea)) {
      break;
    }
    salida.push(linea);
  }
  return salida.join('\n');
}

describe('T18 - servicio seed', () => {
  const seed = servicio('seed');

  it('solo existe en el perfil demo y usa la imagen oficial de MySQL 8.0', () => {
    assert.match(seed, /^\s+profiles:.*\bdemo\b/m, 'perfil demo');
    assert.match(seed, /^\s+image:\s*mysql:8\.0\s*$/m, 'imagen mysql:8.0');
  });

  it('no publica puertos, no se reinicia y usa la red interna', () => {
    assert.doesNotMatch(seed, /^\s+ports:/m, 'seed no publica puertos');
    assert.doesNotMatch(seed, /^\s+restart:/m, 'seed debe terminar, no reiniciarse');
    assert.match(seed, /networks:\s*\n\s+-\s+vollmed_internal/, 'red interna');
  });

  it('espera a db y a api sanos antes de insertar', () => {
    assert.match(
      seed,
      /depends_on:[\s\S]*?db:\s*\n\s+condition:\s*service_healthy/,
      'depende de db healthy'
    );
    assert.match(
      seed,
      /depends_on:[\s\S]*?api:\s*\n\s+condition:\s*service_healthy/,
      'depende de api healthy (Flyway ya aplico V1..V10)'
    );
  });

  it('toma la clave de root del entorno y no trae credenciales demo por defecto', () => {
    assert.match(
      seed,
      /MYSQL_PWD:\s*\$\{MYSQL_ROOT_PASSWORD:\?[^}]+\}/,
      'la clave de root viene del entorno'
    );
    assert.match(seed, /SEED_LOGIN:\s*\$\{SEED_LOGIN:-\}/, 'SEED_LOGIN sin valor fijo');
    assert.match(
      seed,
      /SEED_PASSWORD_HASH:\s*\$\{SEED_PASSWORD_HASH:-\}/,
      'SEED_PASSWORD_HASH sin valor fijo'
    );
    assert.doesNotMatch(
      seed,
      /\$2[aby]\$\d\d\$/,
      'no debe haber un hash bcrypt escrito en el repositorio'
    );
    assert.match(seed, /TZ:\s*\$\{TZ:-UTC\}/, 'zona horaria configurable');
  });

  it('no inserta nada si falta SEED_LOGIN o SEED_PASSWORD_HASH', () => {
    assert.match(seed, /-z\s+"\$\$\{SEED_LOGIN\}"/, 'valida SEED_LOGIN');
    assert.match(seed, /-z\s+"\$\$\{SEED_PASSWORD_HASH\}"/, 'valida SEED_PASSWORD_HASH');
    assert.match(seed, /exit 0/, 'termina con exito sin crear usuarios');
  });

  it('entrega el script como lista de un elemento para que sh -c no lo divida', () => {
    assert.match(
      seed,
      /command:\s*\n\s*-\s*\|/,
      'command debe ser una lista con el script completo'
    );
    assert.doesNotMatch(
      seed,
      /command:\s*\|/,
      'un command escalar multilinea se divide por espacios y sh -c solo recibe "set"'
    );
  });

  it('inserta un unico ROLE_ADMIN solo si el login no existe', () => {
    assert.match(seed, /mysql\s/, 'usa el cliente de MySQL');
    assert.match(seed, /INSERT\s+INTO\s+usuario/i, 'inserta en usuario');
    assert.match(seed, /ROLE_ADMIN/, 'rol de administrador');
    assert.match(seed, /FROM\s+DUAL/i, 'SELECT sin tabla');
    assert.match(seed, /WHERE\s+NOT\s+EXISTS/i, 'insercion idempotente');
    assert.match(seed, /login\s*=\s*'\$\$\{SEED_LOGIN\}'/, 'condicion por login');
  });

  it('deja que el shell expanda SEED_* en tiempo de ejecucion', () => {
    for (const nombre of ['SEED_LOGIN', 'SEED_PASSWORD_HASH']) {
      assert.match(
        seed,
        new RegExp(`\\$\\$\\{${nombre}\\}`),
        `${nombre} debe llegar al contenedor, no expandirse al leer el compose`
      );
      assert.doesNotMatch(
        seed,
        new RegExp(`(?<!\\$)\\$\\{${nombre}\\}`),
        `${nombre} no debe interpolarse al leer el compose`
      );
    }
  });
});

describe('T18 - documentacion del perfil demo', () => {
  it('documenta los SEED_* en .env.example sin credenciales reales', () => {
    assert.match(envExample, /SEED_LOGIN/, 'menciona SEED_LOGIN');
    assert.match(envExample, /SEED_PASSWORD_HASH/, 'menciona SEED_PASSWORD_HASH');
    assert.match(envExample, /htpasswd/, 'explica como generar el hash');
    assert.match(envExample, /\$\$/, 'explica el escape de $ como $$');
  });

  it('documenta el perfil demo en el README', () => {
    assert.match(readme, /--profile\s+demo/, 'indica como levantar el perfil');
    assert.match(readme, /htpasswd/, 'explica como generar el hash');
    assert.match(readme, /\$\$/, 'explica el escape de $ como $$');
  });
});
