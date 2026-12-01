const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T16 de la spec 004: plantilla de entorno, .env fuera de Git y los servicios
// db/redis del compose. Contrato en lugar de `docker compose up`, que no esta
// disponible en este host (la verificacion real es T20 en CI).
const raiz = join(process.cwd(), '..');

const envExample = readFileSync(join(raiz, '.env.example'), 'utf8');
const gitignore = readFileSync(join(raiz, '.gitignore'), 'utf8');
const compose = readFileSync(join(raiz, 'docker-compose.yml'), 'utf8');

const OBLIGATORIAS = [
  'MYSQL_ROOT_PASSWORD',
  'MYSQL_DATABASE',
  'MYSQL_USER',
  'MYSQL_PASSWORD',
  'VOLLMED_DB_USERNAME',
  'VOLLMED_DB_PASSWORD',
  'VOLLMED_JWT_SECRET',
  'REDIS_PASSWORD',
];

const OPCIONALES = new Map([
  ['WEB_PORT', '8080'],
  ['API_PORT', '8080'],
  ['DB_PORT', '3306'],
  ['REDIS_PORT', '6379'],
]);

function variables(texto) {
  const mapa = new Map();
  for (const linea of texto.split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith('#')) {
      continue;
    }
    const coincidencia = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(limpia);
    assert.ok(coincidencia, `linea de entorno invalida: ${limpia}`);
    const [, nombre, valor] = coincidencia;
    assert.ok(!mapa.has(nombre), `variable duplicada: ${nombre}`);
    mapa.set(nombre, valor.trim());
  }
  return mapa;
}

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

function sinPuertosPublicados(bloque, nombre) {
  assert.doesNotMatch(
    bloque,
    /^\s+ports:/m,
    `${nombre} no debe publicar puertos al host (RF-16)`
  );
}

describe('T16 - .env.example', () => {
  const valores = variables(envExample);

  it('declara las 8 obligatorias sin valores', () => {
    for (const nombre of OBLIGATORIAS) {
      assert.ok(valores.has(nombre), `falta ${nombre}`);
      assert.strictEqual(valores.get(nombre), '', `${nombre} debe quedar vacia`);
    }
  });

  it('sugiere los puertos opcionales con sus valores por defecto', () => {
    for (const [nombre, valor] of OPCIONALES) {
      assert.ok(valores.has(nombre), `falta el opcional ${nombre}`);
      assert.strictEqual(valores.get(nombre), valor, `${nombre} debe valer ${valor}`);
    }
  });

  it('no incluye credenciales de ejemplo ni valores reales', () => {
    assert.doesNotMatch(envExample, /Vollmed2026|changeme|cambiar|example-secret/i);
    for (const nombre of OBLIGATORIAS) {
      assert.strictEqual(valores.get(nombre), '', `${nombre} no debe traer valor`);
    }
  });
});

describe('T16 - .gitignore', () => {
  const patrones = gitignore
    .split(/\r?\n/)
    .map((linea) => linea.trim())
    .filter((linea) => linea && !linea.startsWith('#'));

  it('ignora .env y .env.* pero conserva el ejemplo', () => {
    assert.ok(patrones.includes('.env'), 'debe ignorar .env');
    assert.ok(patrones.includes('.env.*'), 'debe ignorar .env.*');
    assert.ok(patrones.includes('!.env.example'), 'debe re-incluir .env.example');
  });

  it('aplica la negacion despues del patron que excluye el ejemplo', () => {
    assert.ok(
      patrones.indexOf('!.env.example') > patrones.indexOf('.env.*'),
      'la negacion debe ir al final para tener efecto'
    );
  });
});

describe('T16 - compose: db y redis', () => {
  it('nombra el proyecto y define ambos servicios con imagenes oficiales', () => {
    assert.match(compose, /^name:\s*vollmed\s*$/m, 'name: vollmed');
    assert.match(servicio('db'), /^\s+image:\s*mysql:8\.0\s*$/m, 'MySQL 8.0');
    assert.match(servicio('redis'), /^\s+image:\s*redis:7-alpine\s*$/m, 'Redis oficial y minimo');
  });

  it('db usa las credenciales del entorno y un healthcheck real', () => {
    const db = servicio('db');
    for (const nombre of [
      'MYSQL_ROOT_PASSWORD',
      'MYSQL_DATABASE',
      'MYSQL_USER',
      'MYSQL_PASSWORD',
    ]) {
      assert.match(
        db,
        new RegExp(`\\$\\{${nombre}:\\?[^}]+\\}`),
        `${nombre} debe venir del entorno y no aceptar vacio`
      );
    }
    assert.match(db, /MYSQL_TCP_PORT:\s*\$\{DB_PORT:-3306\}/, 'puerto interno por DB_PORT');
    assert.match(db, /healthcheck:/, 'debe tener healthcheck');
    assert.match(db, /mysqladmin\s+ping/, 'healthcheck con mysqladmin ping');
    assert.match(db, /interval:\s*\d+s/);
    assert.match(db, /timeout:\s*\d+s/);
    assert.match(db, /retries:\s*\d+/);
    assert.match(db, /start_period:\s*\d+s/);
  });

  it('redis exige clave, no persiste y tiene healthcheck con PING', () => {
    const redis = servicio('redis');
    assert.match(
      redis,
      /REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:\?[^}]+\}/,
      'la clave viene del entorno'
    );
    assert.match(redis, /--requirepass/, 'arranca con requirepass');
    assert.match(redis, /--appendonly\s*\n\s*-\s*"no"/, 'appendonly desactivado');
    assert.match(redis, /--save\s*\n\s*-\s*""/, 'sin snapshots RDB');
    assert.match(redis, /healthcheck:/, 'debe tener healthcheck');
    assert.match(redis, /redis-cli/, 'healthcheck con redis-cli');
    assert.match(redis, /ping/, 'healthcheck con ping');
    assert.match(redis, /\$\$REDIS_PASSWORD/, 'usa la clave sin escribirla');
    assert.match(redis, /interval:\s*\d+s/);
    assert.match(redis, /timeout:\s*\d+s/);
    assert.match(redis, /retries:\s*\d+/);
  });

  it('no publica puertos internos ni monta volumenes en Redis', () => {
    const db = servicio('db');
    const redis = servicio('redis');
    sinPuertosPublicados(db, 'db');
    sinPuertosPublicados(redis, 'redis');
    assert.doesNotMatch(redis, /volumes:/, 'Redis no usa volumen (RF-20)');
    assert.doesNotMatch(redis, /vollmed_api_data|vollmed_mysql_data/, 'Redis no persiste');
  });

  it('declara los volumenes y la red interna, y une db/redis a esa red', () => {
    assert.match(compose, /^volumes:\s*$/m, 'debe declarar volumes');
    assert.match(compose, /^  vollmed_mysql_data:\s*$/m, 'volumen de MySQL');
    assert.match(compose, /^  vollmed_api_data:\s*$/m, 'volumen de la API');
    assert.match(
      servicio('db'),
      /vollmed_mysql_data:\/var\/lib\/mysql/,
      'MySQL persiste en su volumen'
    );
    assert.match(compose, /^  vollmed_internal:\s*$/m, 'red interna');
    for (const nombre of ['db', 'redis']) {
      assert.match(
        servicio(nombre),
        /networks:\s*\n\s+-\s+vollmed_internal/,
        `${nombre} debe estar en la red interna`
      );
    }
  });
});
