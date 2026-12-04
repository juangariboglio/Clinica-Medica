const { describe, it } = require('node:test');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert');

// T1 de la spec 004: el workflow de CI existe con los disparadores, la exclusion de
// borradores, la concurrencia y el limite de tiempo. Todavia no valida los pasos de los
// jobs (eso llega en T2-T5 y T20).
const rutaWorkflow = join(process.cwd(), '..', '.github', 'workflows', 'ci.yml');

function leerWorkflow() {
  assert.strictEqual(existsSync(rutaWorkflow), true, 'debe existir .github/workflows/ci.yml');
  return readFileSync(rutaWorkflow, 'utf8');
}

// Devuelve el nombre de cada job y sus lineas, sin depender de una libreria YAML.
function seccionDeJobs(texto) {
  const lineas = texto.split(/\r?\n/);
  const inicio = lineas.findIndex((linea) => /^jobs:\s*$/.test(linea));
  assert.notStrictEqual(inicio, -1, 'el workflow debe declarar "jobs:"');

  const jobs = {};
  let actual = null;
  for (let i = inicio + 1; i < lineas.length; i += 1) {
    const linea = lineas[i];
    if (/^\S/.test(linea) && linea.trim() !== '') break;
    const cabecera = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(linea);
    if (cabecera) {
      actual = cabecera[1];
      jobs[actual] = [];
      continue;
    }
    if (actual && linea.trim() !== '') jobs[actual].push(linea);
  }
  return jobs;
}

function cuerpoDelJob(nombre) {
  const jobs = seccionDeJobs(leerWorkflow());
  assert.ok(jobs[nombre], `debe existir el job ${nombre}`);
  return jobs[nombre].join('\n');
}

describe('T1 - esqueleto del workflow de CI', () => {
  it('se dispara con push a main, pull request hacia main y manualmente', () => {
    const texto = leerWorkflow();

    assert.match(texto, /^on:\s*$/m, 'debe declarar el bloque "on:"');
    assert.match(texto, /^ {2}push:\s*$/m, 'debe dispararse con push');
    assert.match(texto, /^ {2}pull_request:\s*$/m, 'debe dispararse con pull_request');
    assert.match(texto, /^ {2}workflow_dispatch:\s*$/m, 'debe poder lanzarse manualmente');
    assert.match(texto, /branches:\s*\n\s*- main/, 'push y pull_request deben apuntar a main');
    assert.match(texto, /ready_for_review/, 'debe reaccionar cuando un PR pasa a revision');
  });

  it('no se dispara con tags v*', () => {
    const texto = leerWorkflow();
    assert.doesNotMatch(texto, /^\s*tags:\s*$/m, 'el CI no debe declarar disparador por tags');
  });

  it('excluye los pull request en borrador', () => {
    const jobs = seccionDeJobs(leerWorkflow());
    const nombres = Object.keys(jobs);
    assert.ok(nombres.length > 0, 'debe declarar al menos un job');
    for (const nombre of nombres) {
      const cuerpo = jobs[nombre].join('\n');
      assert.match(
        cuerpo,
        /if:\s*\$\{\{\s*!github\.event\.pull_request\.draft\s*\}\}/,
        `el job ${nombre} debe saltarse los borradores`
      );
    }
  });

  it('declara los cuatro jobs del pipeline con sistema operativo y limite de 30 minutos', () => {
    const jobs = seccionDeJobs(leerWorkflow());
    assert.deepStrictEqual(Object.keys(jobs).sort(), ['backend', 'desktop', 'docker', 'frontend']);
    for (const [nombre, lineas] of Object.entries(jobs)) {
      const cuerpo = lineas.join('\n');
      assert.match(cuerpo, /runs-on:\s*ubuntu-latest/, `el job ${nombre} debe correr en ubuntu-latest`);
      assert.match(cuerpo, /timeout-minutes:\s*30/, `el job ${nombre} debe limitarse a 30 minutos`);
      assert.match(cuerpo, /steps:\s*\n\s*- /, `el job ${nombre} debe declarar pasos`);
    }
  });

  it('cancela ejecuciones anteriores de la misma rama', () => {
    const texto = leerWorkflow();
    assert.match(texto, /^concurrency:\s*$/m, 'debe declarar concurrencia');
    assert.match(texto, /group:.*github\.ref/, 'el grupo debe incluir la rama o ref');
    assert.match(texto, /cancel-in-progress:\s*true/, 'debe cancelar la ejecucion anterior');
  });
});

describe('T2 - job backend con MySQL real', () => {
  it('levanta un MySQL 8.0 oficial con healthcheck', () => {
    const cuerpo = cuerpoDelJob('backend');
    assert.match(cuerpo, /services:\s*\n\s+mysql:\s*\n\s+image:\s*mysql:8\.0/, 'debe usar mysql:8.0');
    // En GitHub Actions el healthcheck de un service va en "options", no en una
    // clave "healthcheck" (eso es de Compose).
    assert.match(cuerpo, /options:/, 'el servicio debe declarar opciones de Docker');
    assert.match(cuerpo, /--health-cmd=.*mysqladmin ping/, 'el healthcheck debe comprobar MySQL');
    assert.match(cuerpo, /--health-retries=\d+/, 'el healthcheck debe reintentar');
    assert.match(cuerpo, /ports:\s*\n\s+- ["']?3306:3306/, 'debe publicar 3306 para el runner');
  });

  it('crea las bases vollmed_api y vollmed_api_test', () => {
    const cuerpo = cuerpoDelJob('backend');
    assert.match(cuerpo, /CREATE DATABASE IF NOT EXISTS vollmed_api;/, 'debe crear vollmed_api');
    assert.match(
      cuerpo,
      /CREATE DATABASE IF NOT EXISTS vollmed_api_test;/,
      'debe crear vollmed_api_test'
    );
  });

  it('usa JDK 17 Temurin con cache de Maven', () => {
    const cuerpo = cuerpoDelJob('backend');
    assert.match(cuerpo, /uses:\s*actions\/setup-java@v\d+/, 'debe configurar Java');
    assert.match(cuerpo, /distribution:\s*temurin/, 'debe usar Temurin');
    assert.match(cuerpo, /java-version:\s*["']?17["']?/, 'debe usar Java 17');
    assert.match(cuerpo, /cache:\s*maven/, 'debe cachear Maven');
  });

  it('define TZ=UTC y variables de entorno ficticias, sin secretos reales', () => {
    const cuerpo = cuerpoDelJob('backend');
    assert.match(cuerpo, /TZ:\s*UTC/, 'debe fijar la zona horaria en UTC');
    for (const variable of [
      'VOLLMED_DB_URL',
      'VOLLMED_DB_USERNAME',
      'VOLLMED_DB_PASSWORD',
      'VOLLMED_JWT_SECRET',
    ]) {
      assert.match(cuerpo, new RegExp(`${variable}:`), `debe definir ${variable}`);
    }
    assert.doesNotMatch(cuerpo, /secrets\./, 'no debe exigir secretos del repositorio');
  });

  it('pasa la contrasena por MYSQL_PWD y nunca en la linea de comandos', () => {
    const cuerpo = cuerpoDelJob('backend');
    assert.match(cuerpo, /MYSQL_PWD:/, 'debe usar MYSQL_PWD para la contrasena');
    assert.doesNotMatch(cuerpo, /mysql\s+[^\n]*\s-p\w/, 'no debe exponer la contrasena con -p');
  });
});

describe('T3 - suite completa e integracion del backend', () => {
  it('da permisos de ejecucion al wrapper antes de usarlo', () => {
    const cuerpo = cuerpoDelJob('backend');
    const chmod = cuerpo.indexOf('chmod +x mvnw');
    const primeraEjecucion = cuerpo.indexOf('./mvnw');
    assert.notStrictEqual(chmod, -1, 'debe ejecutar chmod +x mvnw');
    assert.ok(chmod < primeraEjecucion, 'chmod debe ir antes de la primera ejecucion de mvnw');
  });

  it('ejecuta la suite completa desde api/ y no la omite', () => {
    const cuerpo = cuerpoDelJob('backend');
    assert.strictEqual(
      (cuerpo.match(/\.\/mvnw -B test/g) || []).length,
      2,
      'debe haber dos invocaciones: suite e IT'
    );
    assert.match(cuerpo, /working-directory:\s*api/, 'debe ejecutar desde api/');
    assert.doesNotMatch(cuerpo, /-DskipTests/i, 'el job de tests no debe saltear pruebas');
    assert.doesNotMatch(cuerpo, /continue-on-error/, 'un fallo de test debe poner el job en rojo');
  });

  it('ejecuta la IT de emails con -Dvollmed.it=true y -Dtest explicito', () => {
    const cuerpo = cuerpoDelJob('backend');
    assert.match(
      cuerpo,
      /\.\/mvnw -B test -Dvollmed\.it=true -Dtest=EncoladoEmailIntegrationIT/,
      'debe lanzar la IT con el flag y la clase'
    );
  });

  it('primero corre la suite general y despues la IT', () => {
    const cuerpo = cuerpoDelJob('backend');
    const suite = cuerpo.indexOf('./mvnw -B test');
    const integracion = cuerpo.indexOf('-Dvollmed.it=true');
    assert.notStrictEqual(suite, -1, 'debe existir la suite');
    assert.notStrictEqual(integracion, -1, 'debe existir la IT');
    assert.ok(suite < integracion, 'la suite debe correr antes que la IT');
  });
});

describe('T4 - job frontend', () => {
  it('usa Node 22 con cache de npm del frontend', () => {
    const cuerpo = cuerpoDelJob('frontend');
    assert.match(cuerpo, /uses:\s*actions\/setup-node@v\d+/, 'debe configurar Node');
    assert.match(cuerpo, /node-version:\s*["']?22["']?/, 'debe usar Node 22');
    assert.match(cuerpo, /cache:\s*npm/, 'debe cachear npm');
    assert.match(
      cuerpo,
      /cache-dependency-path:\s*api\/frontend\/package-lock\.json/,
      'debe cachear con el lock del frontend'
    );
  });

  it('instala con npm ci en api/frontend', () => {
    const cuerpo = cuerpoDelJob('frontend');
    assert.match(cuerpo, /working-directory:\s*api\/frontend/, 'debe trabajar en api/frontend');
    assert.match(cuerpo, /run:\s*npm ci/, 'debe instalar con npm ci');
    assert.doesNotMatch(cuerpo, /run:\s*npm install/, 'no debe usar npm install');
  });

  it('ejecuta los globs de tests del frontend desde api/', () => {
    const cuerpo = cuerpoDelJob('frontend');
    assert.match(
      cuerpo,
      /working-directory:\s*api\n\s+run:\s*node --test "test\/\*\*\/\*\.test\.mjs" "test\/\*\*\/\*\.test\.js" "frontend\/test\/componentes\/\*\*\/\*\.test\.mjs"/,
      'debe ejecutar los tests con los globs del release desde api/'
    );
    assert.doesNotMatch(cuerpo, /npm test/, 'el frontend no tiene script npm test');
  });

  it('compila el frontend con npm run build y no se detiene ante errores', () => {
    const cuerpo = cuerpoDelJob('frontend');
    assert.match(cuerpo, /run:\s*npm run build/, 'debe compilar con npm run build');
    assert.doesNotMatch(cuerpo, /continue-on-error/, 'un fallo debe poner el job en rojo');
  });

  it('respeta el orden instalar, testear y compilar', () => {
    const cuerpo = cuerpoDelJob('frontend');
    const instalar = cuerpo.indexOf('npm ci');
    const testear = cuerpo.indexOf('node --test');
    const compilar = cuerpo.indexOf('npm run build');
    assert.notStrictEqual(instalar, -1, 'debe instalar');
    assert.notStrictEqual(testear, -1, 'debe testear');
    assert.notStrictEqual(compilar, -1, 'debe compilar');
    assert.ok(instalar < testear, 'instalar antes de testear');
    assert.ok(testear < compilar, 'testear antes de compilar');
  });
});

describe('T5 - job desktop', () => {
  it('usa Node 22 con cache de npm del shell', () => {
    const cuerpo = cuerpoDelJob('desktop');
    assert.match(cuerpo, /uses:\s*actions\/setup-node@v\d+/, 'debe configurar Node');
    assert.match(cuerpo, /node-version:\s*["']?22["']?/, 'debe usar Node 22');
    assert.match(cuerpo, /cache:\s*npm/, 'debe cachear npm');
    assert.match(
      cuerpo,
      /cache-dependency-path:\s*desktop\/package-lock\.json/,
      'debe cachear con el lock del shell'
    );
  });

  it('evita descargar el binario de Electron', () => {
    const cuerpo = cuerpoDelJob('desktop');
    assert.match(
      cuerpo,
      /ELECTRON_SKIP_BINARY_DOWNLOAD:\s*["']?1["']?/,
      'debe omitir la descarga de Electron'
    );
  });

  it('instala con npm ci y ejecuta node --test en desktop/', () => {
    const cuerpo = cuerpoDelJob('desktop');
    assert.match(cuerpo, /working-directory:\s*desktop/, 'debe trabajar en desktop/');
    assert.match(cuerpo, /run:\s*npm ci/, 'debe instalar con npm ci');
    assert.match(cuerpo, /run:\s*node --test/, 'debe ejecutar node --test');
    assert.doesNotMatch(cuerpo, /run:\s*npm install/, 'no debe usar npm install');
  });

  it('no abre Electron ni una interfaz grafica', () => {
    const cuerpo = cuerpoDelJob('desktop');
    assert.doesNotMatch(cuerpo, /xvfb/i, 'no debe necesitar Xvfb');
    assert.doesNotMatch(cuerpo, /npm (run )?(start|dev)/, 'no debe arrancar la app');
    assert.doesNotMatch(cuerpo, /electron\s+\./, 'no debe lanzar Electron');
    assert.doesNotMatch(cuerpo, /continue-on-error/, 'un fallo debe poner el job en rojo');
  });

  it('instala antes de testear', () => {
    const cuerpo = cuerpoDelJob('desktop');
    const instalar = cuerpo.indexOf('npm ci');
    const testear = cuerpo.indexOf('node --test');
    assert.notStrictEqual(instalar, -1, 'debe instalar');
    assert.notStrictEqual(testear, -1, 'debe testear');
    assert.ok(instalar < testear, 'instalar antes de testear');
  });
});

describe('T20 - job docker y proteccion de main', () => {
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

  it('solo arranca cuando los otros tres jobs estan en verde', () => {
    const cuerpo = cuerpoDelJob('docker');
    for (const job of ['backend', 'frontend', 'desktop']) {
      assert.match(
        cuerpo,
        new RegExp(`needs:[\\s\\S]*?\\b${job}\\b`),
        `docker debe depender de ${job}`
      );
    }
  });

  it('genera un .env ficticio con valores y sin copiar el ejemplo vacio', () => {
    const cuerpo = cuerpoDelJob('docker');
    assert.match(cuerpo, /cat > \.env/, 'debe crear .env');
    assert.doesNotMatch(cuerpo, /cp\s+\.env\.example/, 'no debe copiar el ejemplo vacio');
    for (const variable of OBLIGATORIAS) {
      assert.match(
        cuerpo,
        new RegExp(`^\\s*${variable}=\\S+`, 'm'),
        `${variable} debe tener un valor ficticio no vacio`
      );
    }
    assert.match(cuerpo, /^\s*WEB_PORT=8080\s*$/m, 'WEB_PORT con valor');
    assert.match(cuerpo, /chmod\s+600\s+\.env/, 'el .env debe quedar con permisos 0600');
  });

  it('valida y construye con compose en linux/amd64, sin login ni push', () => {
    const cuerpo = cuerpoDelJob('docker');
    assert.match(cuerpo, /docker compose config -q/, 'debe validar el compose');
    assert.match(
      cuerpo,
      /DOCKER_DEFAULT_PLATFORM=linux\/amd64 docker compose build/,
      'debe construir para linux/amd64'
    );
    assert.doesNotMatch(cuerpo, /docker\s+login/, 'no debe autenticarse');
    assert.doesNotMatch(cuerpo, /docker\s+push/, 'no debe publicar imagenes');
    assert.doesNotMatch(cuerpo, /secrets\./, 'un fork debe poder correrlo sin secretos');
  });

  it('etiqueta las imagenes 0.3.0 y estable despues de construir', () => {
    const cuerpo = cuerpoDelJob('docker');
    const construir = cuerpo.indexOf('docker compose build');
    const etiquetaApi = cuerpo.indexOf('docker tag vollmed/api:0.3.0 vollmed/api:estable');
    const etiquetaWeb = cuerpo.indexOf('docker tag vollmed/web:0.3.0 vollmed/web:estable');
    assert.notStrictEqual(construir, -1, 'debe construir');
    assert.notStrictEqual(etiquetaApi, -1, 'debe etiquetar api como estable');
    assert.notStrictEqual(etiquetaWeb, -1, 'debe etiquetar web como estable');
    assert.ok(construir < etiquetaApi, 'primero construye y despues etiqueta');
    assert.ok(construir < etiquetaWeb, 'primero construye y despues etiqueta');
    assert.doesNotMatch(cuerpo, /:latest\b/, 'no debe depender de latest');
  });
});
