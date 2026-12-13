const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T19 de la spec 004: validacion de las variables obligatorias, del puerto
// publicado y de las etiquetas de imagen. Contrato en lugar de
// `docker compose config/up`, no disponible en este host (T20 lo verifica en CI).
const raiz = join(process.cwd(), '..');
const compose = readFileSync(join(raiz, 'docker-compose.yml'), 'utf8');
const envExample = readFileSync(join(raiz, '.env.example'), 'utf8');
const readme = readFileSync(join(raiz, 'README.md'), 'utf8');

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

describe('T19 - variables obligatorias (RF-18)', () => {
  it('las 8 exigen valor con ${VAR:?mensaje} y el mensaje nombra la variable', () => {
    for (const nombre of OBLIGATORIAS) {
      const coincidencia = new RegExp(`\\$\\{${nombre}:\\?([^}]*)\\}`).exec(compose);
      assert.ok(coincidencia, `${nombre} debe usar :? y no un valor por defecto`);
      assert.match(
        coincidencia[1],
        new RegExp(nombre),
        `el mensaje de ${nombre} debe nombrar la variable`
      );
    }
  });

  it('ninguna obligatoria acepta un valor por defecto con :-', () => {
    for (const nombre of OBLIGATORIAS) {
      assert.doesNotMatch(
        compose,
        new RegExp(`\\$\\{${nombre}:-`),
        `${nombre} no debe tener valor por defecto`
      );
    }
  });
});

describe('T19 - WEB_PORT y puertos (RF-16)', () => {
  it('WEB_PORT es opcional, vale 8080 por defecto y solo publica web', () => {
    assert.match(
      compose,
      /"127\.0\.0\.1:\$\{WEB_PORT:-8080\}:8080"/,
      'web publica 127.0.0.1:${WEB_PORT:-8080}:8080'
    );
    assert.match(envExample, /^WEB_PORT=8080$/m, 'WEB_PORT=8080 en .env.example');
    assert.doesNotMatch(compose, /\$\{WEB_PORT:\?/, 'WEB_PORT no debe ser obligatorio');
    assert.doesNotMatch(compose, /\$\{WEB_PORT:-[^8]/, 'el default debe ser 8080');
  });

  it('los puertos internos tienen los defaults de la spec', () => {
    assert.match(servicio('db'), /MYSQL_TCP_PORT:\s*\$\{DB_PORT:-3306\}/);
    assert.match(servicio('redis'), /--port\s*\n\s*-\s*\$\{REDIS_PORT:-6379\}/);
    assert.match(servicio('api'), /SERVER_PORT:\s*\$\{API_PORT:-8080\}/);
    assert.match(servicio('web'), /API_PORT:\s*\$\{API_PORT:-8080\}/);
  });

  it('solo web declara ports y el binding es local', () => {
    const publicados = compose.match(/^\s+ports:/gm) || [];
    assert.strictEqual(publicados.length, 1, 'solo web declara ports');
    for (const nombre of ['db', 'redis', 'api', 'seed']) {
      assert.doesNotMatch(servicio(nombre), /^\s+ports:/m, `${nombre} no publica puertos`);
    }
  });

  it('documenta el fallo por puerto ocupado indicando el puerto', () => {
    assert.match(readme, /WEB_PORT/, 'el README menciona WEB_PORT');
    assert.match(readme, /ocupad/i, 'el README explica el puerto ocupado');
    assert.match(
      readme,
      /port is already allocated|failed to bind|Bind for/i,
      'el README muestra el error de Docker'
    );
  });
});

describe('T19 - etiquetas de imagen (RF-23)', () => {
  it('api y web toman la etiqueta de APP_VERSION', () => {
    // T27 parametrizo la etiqueta: el release decide la version en .env.
    assert.match(servicio('api'), /^\s+image:\s*vollmed\/api:\$\{APP_VERSION:/m);
    assert.match(servicio('web'), /^\s+image:\s*vollmed\/web:\$\{APP_VERSION:/m);
  });

  it('no se depende de latest en el compose', () => {
    assert.doesNotMatch(compose, /:latest\b/, 'el compose no usa latest');
  });

  it('documenta como crear la etiqueta estable para ambas imagenes', () => {
    assert.match(
      readme,
      /docker tag vollmed\/api:0\.4\.0 vollmed\/api:estable/,
      'tag estable de la API'
    );
    assert.match(
      readme,
      /docker tag vollmed\/web:0\.4\.0 vollmed\/web:estable/,
      'tag estable del frontend'
    );
    assert.match(readme, /estable/, 'el README menciona la etiqueta estable');
  });
});
