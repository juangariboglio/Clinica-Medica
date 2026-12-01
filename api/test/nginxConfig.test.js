const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T15 de la spec 004: imagen del frontend y configuracion de Nginx. Contrato en
// lugar de `docker build`/handshake reales, que no estan disponibles en este
// host (la verificacion con el handshake es T20 en CI).
const frontend = join(process.cwd(), 'frontend');

const dockerfile = readFileSync(join(frontend, 'Dockerfile'), 'utf8');
const nginx = readFileSync(join(frontend, 'nginx.conf'), 'utf8');
const dockerignore = readFileSync(join(frontend, '.dockerignore'), 'utf8');

const lineasDockerfile = dockerfile
  .split(/\r?\n/)
  .map((linea) => linea.trim())
  .filter(Boolean);

// Quita comentarios para que las aserciones no se cumplan por una explicacion.
const lineasNginx = nginx
  .split(/\r?\n/)
  .map((linea) => linea.replace(/#.*$/, '').trim())
  .filter(Boolean);

function etapa(nombre) {
  const indice = lineasDockerfile.findIndex((linea) =>
    new RegExp(`^FROM\\s+\\S+\\s+AS\\s+${nombre}$`, 'i').test(linea)
  );
  assert.notStrictEqual(indice, -1, `debe existir la etapa ${nombre}`);
  const siguiente = lineasDockerfile.findIndex(
    (linea, posicion) => posicion > indice && /^FROM\s/i.test(linea)
  );
  return lineasDockerfile.slice(indice, siguiente === -1 ? undefined : siguiente);
}

function bloqueNginx(patron) {
  const inicio = lineasNginx.findIndex((linea) => new RegExp(patron).test(linea));
  assert.notStrictEqual(inicio, -1, `debe existir el bloque ${patron}`);
  const salida = [];
  let nivel = 0;
  for (let posicion = inicio; posicion < lineasNginx.length; posicion += 1) {
    const linea = lineasNginx[posicion];
    nivel += (linea.match(/{/g) || []).length;
    nivel -= (linea.match(/}/g) || []).length;
    salida.push(linea);
    if (posicion > inicio && nivel === 0) {
      break;
    }
  }
  return salida.join('\n');
}

describe('T15 - imagen del frontend', () => {
  it('compila con Node 22 y sirve con nginx unprivileged', () => {
    const etapas = lineasDockerfile.filter((linea) => /^FROM\s/i.test(linea));
    assert.strictEqual(etapas.length, 2, 'debe tener exactamente dos etapas');
    assert.match(etapas[0], /^FROM\s+node:22-alpine\s+AS\s+build$/i, 'build con Node 22');
    assert.match(
      etapas[1],
      /^FROM\s+nginxinc\/nginx-unprivileged:1\.27-alpine\s+AS\s+runtime$/i,
      'runtime nginx unprivileged (no root)'
    );
  });

  it('instala con npm ci y construye con npm run build', () => {
    const build = etapa('build');
    assert.ok(
      build.some((linea) => /^RUN\s+npm ci$/.test(linea)),
      'debe usar npm ci (reproducible)'
    );
    assert.ok(
      build.some((linea) => /^RUN\s+npm run build$/.test(linea)),
      'debe ejecutar tsc && vite build'
    );
    assert.ok(
      build.some((linea) => /^COPY\s+package\.json\s+package-lock\.json\s+\.\//.test(linea)),
      'copia los manifiestos antes del codigo para cachear npm'
    );
  });

  it('copia dist y la configuracion al runtime, exponiendo 8080', () => {
    assert.ok(
      lineasDockerfile.some((linea) =>
        /^COPY\s+--from=build\s+\/app\/dist\s+\/usr\/share\/nginx\/html$/.test(linea)
      ),
      'sirve el dist compilado'
    );
    assert.ok(
      lineasDockerfile.some((linea) =>
        /^COPY\s+nginx\.conf\s+\/etc\/nginx\/templates\/default\.conf\.template$/.test(linea)
      ),
      'copia nginx.conf como plantilla para expandir API_PORT al arrancar'
    );
    assert.ok(
      lineasDockerfile.some((linea) => /^ENV\s+API_PORT=8080$/.test(linea)),
      'define API_PORT=8080 por defecto para la plantilla'
    );
    assert.ok(
      lineasDockerfile.some((linea) => /^EXPOSE\s+8080$/.test(linea)),
      'expone 8080'
    );
  });

  it('corre como usuario no root', () => {
    const usuarios = lineasDockerfile.filter((linea) => /^USER\s+/.test(linea));
    assert.ok(usuarios.length > 0, 'debe declarar USER');
    assert.match(usuarios[usuarios.length - 1], /^USER\s+101\b/, 'usa el UID 101 de la imagen');
    assert.doesNotMatch(usuarios[usuarios.length - 1], /root/, 'no corre como root');
  });

  it('no incluye secretos ni el servidor de desarrollo', () => {
    assert.doesNotMatch(dockerfile, /^COPY\s+\.env/m, 'no copia .env');
    assert.doesNotMatch(dockerfile, /npm run dev|npm start|vite(?! build)/, 'no arranca Vite');
    assert.doesNotMatch(dockerfile, /VITE_API|SECRET|PASSWORD|TOKEN/, 'sin secretos');
  });
});

describe('T15 - nginx.conf', () => {
  it('escucha en 8080, oculta la version y sirve la SPA con fallback', () => {
    assert.ok(lineasNginx.includes('listen 8080;'), 'listen 8080');
    assert.ok(lineasNginx.includes('server_tokens off;'), 'server_tokens off');
    assert.ok(
      lineasNginx.includes('root /usr/share/nginx/html;'),
      'root del dist'
    );
    const raiz = bloqueNginx('^location\\s+/\\s*\\{');
    assert.match(raiz, /try_files\s+\$uri\s+\$uri\/\s+\/index\.html;/, 'fallback SPA');
  });

  it('reenvia /api sin el prefijo, con Host y X-Forwarded-*', () => {
    const api = bloqueNginx('^location\\s+/api/\\s*\\{');
    assert.match(
      api,
      /proxy_pass\s+http:\/\/api:\$\{API_PORT\}\/;/,
      'proxy_pass con API_PORT y barra final (quita /api/)'
    );
    assert.doesNotMatch(api, /proxy_pass\s+http:\/\/api:\d+/, 'no fija el puerto');
    assert.match(api, /proxy_set_header\s+Host\s+\$host;/, 'conserva el Host');
    assert.match(api, /proxy_set_header\s+X-Forwarded-For\s+\$proxy_add_x_forwarded_for;/);
    assert.match(api, /proxy_set_header\s+X-Forwarded-Proto\s+\$scheme;/);
    assert.match(api, /proxy_set_header\s+X-Forwarded-Host\s+\$host;/);
    assert.match(api, /proxy_connect_timeout\s+\d+s;/, 'timeout de conexion finito');
    assert.match(api, /proxy_read_timeout\s+\d+s;/, 'timeout de lectura finito');
    assert.match(api, /proxy_send_timeout\s+\d+s;/, 'timeout de escritura finito');
  });

  it('proxya /ws con upgrade, buffering off, X-Forwarded-* y 1 hora', () => {
    const ws = bloqueNginx('^location\\s+/ws\\b');
    assert.match(ws, /proxy_pass\s+http:\/\/api:\$\{API_PORT\};/, 'mismo backend y API_PORT');
    assert.match(ws, /proxy_http_version\s+1\.1;/, 'HTTP/1.1 para WebSocket');
    assert.match(ws, /proxy_set_header\s+Upgrade\s+\$http_upgrade;/, 'Upgrade');
    assert.match(ws, /proxy_set_header\s+Connection\s+"?upgrade"?:?/i, 'Connection upgrade');
    assert.match(ws, /proxy_buffering\s+off;/, 'sin buffering');
    assert.match(ws, /proxy_read_timeout\s+1h;/, 'lectura de 1 hora');
    assert.match(ws, /proxy_send_timeout\s+1h;/, 'escritura de 1 hora');
    assert.match(ws, /proxy_set_header\s+Host\s+\$host;/, 'Host');
    assert.match(ws, /proxy_set_header\s+X-Forwarded-For\s+\$proxy_add_x_forwarded_for;/);
    assert.match(ws, /proxy_set_header\s+X-Forwarded-Proto\s+\$scheme;/);
    assert.match(ws, /proxy_set_header\s+X-Forwarded-Host\s+\$host;/);
  });
});

describe('T15 - contexto de build del frontend', () => {
  it('.dockerignore excluye node_modules, dist y .env sin perder el codigo', () => {
    const ignorados = dockerignore
      .split(/\r?\n/)
      .map((linea) => linea.trim())
      .filter((linea) => linea && !linea.startsWith('#'))
      .map((linea) => linea.replace(/\/$/, ''));

    for (const ruta of ['node_modules', 'dist', '.env']) {
      assert.ok(ignorados.includes(ruta), `.dockerignore debe excluir ${ruta}`);
    }
    for (const ruta of ['package.json', 'package-lock.json', 'src', 'nginx.conf']) {
      assert.ok(!ignorados.includes(ruta), `${ruta} es necesario para construir la imagen`);
    }
  });
});
