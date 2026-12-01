const { describe, it } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T14 de la spec 004: imagen de la API, multi-stage, no root, volumen de datos,
// healthcheck y contexto acotado. Contrato en lugar de `docker build`, que no
// esta disponible en este host (la verificacion real es T20 en CI).
const raiz = process.cwd();
const dockerfile = readFileSync(join(raiz, 'Dockerfile'), 'utf8');
const lineas = dockerfile
  .split(/\r?\n/)
  .map((linea) => linea.trim())
  .filter(Boolean);

function instruccion(prefijo) {
  return lineas.filter((linea) => linea.startsWith(prefijo));
}

function etapa(nombre) {
  const indice = lineas.findIndex((linea) =>
    new RegExp(`^FROM\\s+\\S+\\s+AS\\s+${nombre}$`, 'i').test(linea)
  );
  assert.notStrictEqual(indice, -1, `debe existir la etapa ${nombre}`);
  const siguiente = lineas.findIndex(
    (linea, posicion) => posicion > indice && /^FROM\s/i.test(linea)
  );
  return lineas.slice(indice, siguiente === -1 ? undefined : siguiente);
}

describe('T14 - imagen de la API', () => {
  it('usa dos etapas: build con Maven/Temurin 17 y runtime JRE 17 alpine', () => {
    const etapas = instruccion('FROM ');
    assert.strictEqual(etapas.length, 2, 'debe tener exactamente dos etapas');

    const build = etapas[0];
    assert.match(build, /maven:3\.9/, 'la etapa build usa Maven 3.9');
    assert.match(build, /temurin-17/, 'la etapa build usa Temurin 17');
    assert.match(build, /\bAS\s+build\b/i, 'la etapa build debe llamarse build');

    const runtime = etapas[1];
    assert.match(
      runtime,
      /eclipse-temurin:17-jre-alpine\s+AS\s+runtime/i,
      'el runtime es JRE 17 alpine (base oficial y minima)'
    );
  });

  it('compila el jar en build sin ejecutar tests ni necesitar base de datos', () => {
    const build = etapa('build');
    assert.ok(
      build.some((linea) => /^COPY\s+pom\.xml\b/.test(linea)),
      'copie primero el pom'
    );
    assert.ok(
      build.some((linea) => /^COPY\s+src\b/.test(linea)),
      'copie el codigo'
    );
    const compilacion = build.find((linea) => /^RUN\s+mvn\b/.test(linea));
    assert.ok(compilacion, 'debe compilar con mvn');
    assert.match(compilacion, /-DskipTests\b/, 'no ejecuta los tests en la imagen');
    assert.match(compilacion, /\bpackage\b/, 'empaqueta el jar');
    assert.ok(
      build.some((linea) => /COPY\s+--from=build\s+.*target\/api-\*\.jar\s+\/app\/app\.jar/.test(linea)) ||
        lineas.some((linea) => /COPY\s+--from=build\s+.*target\/api-\*\.jar\s+\/app\/app\.jar/.test(linea)),
      'copia el jar empaquetado a /app/app.jar'
    );
  });

  it('crea el usuario vollmed con UID/GID 10001 y ejecuta como el', () => {
    const runtime = etapa('runtime');
    const creacion = runtime.find(
      (linea) => /^RUN\b/.test(linea) && /adduser/.test(linea)
    );
    assert.ok(creacion, 'debe crear el usuario');
    assert.match(creacion, /addgroup/, 'debe crear el grupo');
    assert.match(creacion, /-u\s+10001\b/, 'el UID debe ser 10001');
    assert.match(creacion, /-g\s+10001\b/, 'el GID debe ser 10001');
    assert.match(creacion, /vollmed/, 'el usuario debe llamarse vollmed');

    const usuarios = runtime.filter((linea) => /^USER\s+/.test(linea));
    assert.ok(usuarios.length > 0, 'debe declarar USER');
    const ultimo = usuarios[usuarios.length - 1];
    assert.match(ultimo, /^USER\s+(10001|vollmed)\b/, 'el proceso corre como 10001/vollmed');
    assert.doesNotMatch(ultimo, /^USER\s+root\b/, 'no debe volver a root');
  });

  it('usa /app/data como volumen de datos y ruta del indicador de disco', () => {
    const runtime = etapa('runtime');
    assert.ok(
      runtime.some((linea) => /^WORKDIR\s+\/app\s*$/.test(linea)),
      'debe trabajar en /app'
    );
    const preparacion = runtime.find(
      (linea) => /^RUN\b/.test(linea) && /mkdir/.test(linea)
    );
    assert.ok(preparacion, 'debe crear /app/data');
    assert.match(preparacion, /\/app\/data/, 'crea el directorio del volumen');
    assert.match(preparacion, /chown/, 'lo cede al usuario no root');
    assert.ok(
      runtime.some((linea) => /^VOLUME\s+.*\/app\/data/.test(linea)),
      'debe declarar /app/data como volumen'
    );
    assert.ok(
      runtime.some((linea) => /^ENV\b.*MONITORING_DISCO_RUTA=\/app\/data/.test(linea)),
      'el indicador de disco debe medir el volumen'
    );
  });

  it('declara un HEALTHCHECK con wget a /actuator/health', () => {
    const runtime = etapa('runtime');
    const healthcheck = runtime.find((linea) => /^HEALTHCHECK\b/.test(linea));
    assert.ok(healthcheck, 'debe declarar HEALTHCHECK');
    assert.match(healthcheck, /wget\b/, 'usa wget (busybox, sin paquetes extra)');
    assert.match(healthcheck, /\/actuator\/health/, 'consulta el health publico');
    assert.match(healthcheck, /--interval=\d+s/, 'define intervalo');
    assert.match(healthcheck, /--retries=\d+/, 'define reintentos');
    assert.match(healthcheck, /--start-period=\d+s/, 'da margen al arranque/Flyway');
    assert.doesNotMatch(
      healthcheck,
      /--tries\b/,
      'busybox wget de Alpine no soporta --tries: el reintento es del HEALTHCHECK'
    );

    // T13 midio 30,4 s con MySQL caido (connectionTimeout de Hikari); el timeout
    // del healthcheck tiene que superarlo para recibir el 503 y no cortar antes.
    const timeout = /--timeout=(\d+)s/.exec(healthcheck);
    assert.ok(timeout, 'define timeout');
    assert.ok(
      Number(timeout[1]) >= 35,
      `el timeout (${timeout[1]}s) debe superar los 30 s del health con MySQL caido`
    );
  });

  it('expone el puerto API_PORT con default 8080', () => {
    assert.ok(
      lineas.some((linea) => /^ARG\s+API_PORT=8080\b/.test(linea)),
      'declara API_PORT=8080 como build-arg'
    );
    assert.ok(
      lineas.some((linea) => /^EXPOSE\s+\$\{API_PORT:-8080\}\s*$/.test(linea)),
      'EXPOSE ${API_PORT:-8080}'
    );
  });

  it('arranca con java -jar /app/app.jar', () => {
    const entrypoint = instruccion('ENTRYPOINT ');
    assert.strictEqual(entrypoint.length, 1, 'un solo ENTRYPOINT');
    assert.match(entrypoint[0], /java.*-jar.*\/app\/app\.jar/, 'ejecuta el jar');
  });

  it('no incluye secretos ni credenciales en la imagen', () => {
    for (const variable of [
      'MYSQL_ROOT_PASSWORD',
      'MYSQL_PASSWORD',
      'VOLLMED_DB_PASSWORD',
      'VOLLMED_JWT_SECRET',
      'REDIS_PASSWORD',
    ]) {
      assert.ok(!dockerfile.includes(variable), `no debe contener ${variable}`);
    }
    assert.doesNotMatch(dockerfile, /^COPY\s+\.env/m, 'no copia .env');
    assert.doesNotMatch(dockerfile, /^COPY\s+\.\s+\./m, 'no copia todo el contexto');
  });

  it('acota el contexto con .dockerignore', () => {
    const ignorados = readFileSync(join(raiz, '.dockerignore'), 'utf8')
      .split(/\r?\n/)
      .map((linea) => linea.trim())
      .filter((linea) => linea && !linea.startsWith('#'))
      .map((linea) => linea.replace(/\/$/, ''));

    for (const ruta of ['target', '.env', 'specs', 'frontend/node_modules']) {
      assert.ok(ignorados.includes(ruta), `.dockerignore debe excluir ${ruta}`);
    }
    assert.ok(!ignorados.includes('pom.xml'), 'el pom es necesario para compilar');
    assert.ok(!ignorados.includes('src'), 'src es necesario para compilar');
  });
});
