const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T17 de la spec 004: api y web en Compose, orden de arranque por salud,
// puertos internos por variable y solo web publicado. Contrato en lugar de
// `docker compose up`, no disponible en este host (T20 lo verifica en CI).
const compose = readFileSync(join(process.cwd(), '..', 'docker-compose.yml'), 'utf8');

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

function sinPuertos(bloque, nombre) {
  assert.doesNotMatch(bloque, /^\s+ports:/m, `${nombre} no debe publicar puertos`);
}

describe('T17 - api en Compose', () => {
  const api = servicio('api');

  it('construye la imagen desde api/ y arranca el perfil production', () => {
    assert.match(api, /^\s+build:\s*\.\/api\s*$/m, 'build: ./api');
    assert.match(api, /SPRING_PROFILES_ACTIVE:\s*"?production"?/, 'perfil production');
  });

  it('conecta a db por la red interna con las credenciales del .env', () => {
    assert.match(
      api,
      /DATASOURCE_URL:\s*"?jdbc:mysql:\/\/db:\$\{DB_PORT:-3306\}\/\$\{MYSQL_DATABASE\}/,
      'URL con db, DB_PORT y MYSQL_DATABASE'
    );
    assert.match(api, /DATASOURCE_USERNAME:\s*\$\{VOLLMED_DB_USERNAME:\?[^}]+\}/);
    assert.match(api, /DATASOURCE_PASSWORD:\s*\$\{VOLLMED_DB_PASSWORD:\?[^}]+\}/);
    assert.match(api, /VOLLMED_JWT_SECRET:\s*\$\{VOLLMED_JWT_SECRET:\?[^}]+\}/);
  });

  it('configura WebSocket, archivos y cache Redis', () => {
    assert.match(
      api,
      /WEBSOCKET_ALLOWED_ORIGINS:\s*"?http:\/\/127\.0\.0\.1:\$\{WEB_PORT:-8080\}"?/,
      'origen exacto del frontend'
    );
    assert.match(api, /MONITORING_DISCO_RUTA:\s*\/app\/data/, 'volumen de datos');
    assert.match(api, /APP_CACHE_ENABLED:\s*"?true"?/, 'cache habilitada');
    assert.match(api, /SPRING_DATA_REDIS_HOST:\s*redis/);
    assert.match(api, /SPRING_DATA_REDIS_PORT:\s*\$\{REDIS_PORT:-6379\}/);
    assert.match(api, /SPRING_DATA_REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:\?[^}]+\}/);
  });

  it('escucha en API_PORT, persiste en su volumen y reinicia como maximo 3 veces', () => {
    assert.match(api, /SERVER_PORT:\s*\$\{API_PORT:-8080\}/, 'puerto interno por API_PORT');
    assert.match(api, /vollmed_api_data:\/app\/data/, 'volumen de la API');
    assert.match(api, /restart:\s*on-failure:3/, '3 reintentos (RF-19)');
  });

  it('espera a db y redis sanos', () => {
    assert.match(
      api,
      /depends_on:[\s\S]*?db:\s*\n\s+condition:\s*service_healthy/,
      'depende de db healthy'
    );
    assert.match(
      api,
      /depends_on:[\s\S]*?redis:\s*\n\s+condition:\s*service_healthy/,
      'depende de redis healthy'
    );
  });

  it('no publica puertos y usa la red interna', () => {
    sinPuertos(api, 'api');
    assert.match(api, /networks:\s*\n\s+-\s+vollmed_internal/);
  });
});

describe('T17 - web en Compose', () => {
  const web = servicio('web');

  it('construye el frontend y espera a la API sana', () => {
    assert.match(web, /^\s+build:\s*\.\/api\/frontend\s*$/m, 'build: ./api/frontend');
    assert.match(
      web,
      /depends_on:[\s\S]*?api:\s*\n\s+condition:\s*service_healthy/,
      'web espera api healthy'
    );
  });

  it('pasa API_PORT a la plantilla de Nginx y usa la red interna', () => {
    assert.match(web, /API_PORT:\s*\$\{API_PORT:-8080\}/);
    assert.match(web, /networks:\s*\n\s+-\s+vollmed_internal/);
  });

  it('es el unico servicio publicado y solo en 127.0.0.1:${WEB_PORT}', () => {
    assert.match(
      web,
      /^\s+ports:\s*\n\s+-\s*"?127\.0\.0\.1:\$\{WEB_PORT:-8080\}:8080"?\s*$/m,
      'publica 127.0.0.1:${WEB_PORT:-8080}:8080'
    );
    const publicados = compose.match(/^\s+ports:/gm) || [];
    assert.strictEqual(publicados.length, 1, 'solo web declara ports');
  });
});

describe('T17 - reglas comunes del compose', () => {
  it('las 8 variables obligatorias se validan con :?', () => {
    for (const nombre of [
      'MYSQL_ROOT_PASSWORD',
      'MYSQL_DATABASE',
      'MYSQL_USER',
      'MYSQL_PASSWORD',
      'VOLLMED_DB_USERNAME',
      'VOLLMED_DB_PASSWORD',
      'VOLLMED_JWT_SECRET',
      'REDIS_PASSWORD',
    ]) {
      assert.match(
        compose,
        new RegExp(`\\$\\{${nombre}:\\?[^}]+\\}`),
        `${nombre} debe abortar si falta o esta vacia`
      );
    }
  });

  it('todos los servicios aceptan TZ configurable', () => {
    for (const nombre of ['db', 'redis', 'api', 'web']) {
      assert.match(
        servicio(nombre),
        /TZ:\s*\$\{TZ:-UTC\}/,
        `${nombre} debe aceptar TZ`
      );
    }
  });
});
