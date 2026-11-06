#!/usr/bin/env node
// F3 - Prepara los recursos que se empaquetan en el ZIP portable.
//
// Deja listo desktop/build/:
//   - build/api.jar          copia del jar de Spring Boot (api/target)
//   - build/frontend/dist    copia del frontend compilado (api/frontend/dist)
//   - build/jre/             JRE 17 recortada con jlink (solo los modulos necesarios)
// Y deja vendor/mariadb con MariaDB 11.4.13 portable (descarga + SHA-256 + extraccion).
//
// Uso:
//   node scripts/prepare.js            (reutiliza lo que ya exista)
//   node scripts/prepare.js --force    (regenera la JRE aunque exista)
//
// En CI se compilan antes el jar y el dist; este script falla con un mensaje claro
// indicando el comando si faltan.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { spawnSync } = require('child_process');

const desktopDir = path.join(__dirname, '..');
const repoRoot = path.join(desktopDir, '..');
const apiDir = path.join(repoRoot, 'api');

const buildDir = path.join(desktopDir, 'build');
const stagedJar = path.join(buildDir, 'api.jar');
const stagedDist = path.join(buildDir, 'frontend', 'dist');
const jreDir = path.join(buildDir, 'jre');

const sourceJar = path.join(apiDir, 'target', 'api-0.0.1-SNAPSHOT.jar');
const sourceDist = path.join(apiDir, 'frontend', 'dist');

const vendorDir = path.join(desktopDir, 'vendor');
const mariadbDir = path.join(vendorDir, 'mariadb');
const mariadbZip = path.join(vendorDir, 'mariadb-11.4.13-winx64.zip');

const MARIADB_VERSION = '11.4.13';
const MARIADB_ZIP_NAME = `mariadb-${MARIADB_VERSION}-winx64.zip`;
const MARIADB_URL =
  `https://archive.mariadb.org/mariadb-${MARIADB_VERSION}/winx64-packages/${MARIADB_ZIP_NAME}`;
const MARIADB_SHA256 =
  'd62986d433eeebfde218560b276103831604a61e929e87f1a17f5aebd80257e2';

// Modulos que necesita Spring Boot (web, JPA/Hibernate, Flyway, driver MariaDB, JWT,
// logging, WebSocket). Se probo el jar con esta lista antes de empaquetar; si algun dia
// falta algo, anade el modulo y documenta el porque. No se usa ALL-MODULE-PATH: la JRE
// recortada pesa ~55 MB frente a ~180 MB del JDK completo.
const JLINK_MODULES = [
  'java.base',
  'java.compiler',
  'java.desktop',
  'java.instrument',
  'java.logging',
  'java.management',
  'java.naming',
  'java.net.http',
  'java.prefs',
  'java.rmi',
  'java.scripting',
  'java.security.jgss',
  'java.security.sasl',
  'java.sql',
  'java.sql.rowset',
  'java.transaction.xa',
  'java.xml',
  'java.xml.crypto',
  'jdk.crypto.cryptoki',
  'jdk.crypto.ec',
  'jdk.httpserver',
  'jdk.jfr',
  'jdk.management',
  'jdk.unsupported',
  'jdk.zipfs',
];

const force = process.argv.includes('--force');
const isWindows = process.platform === 'win32';

function log(message) {
  console.log(`[prepare] ${message}`);
}

function fail(message) {
  console.error(`\n[prepare] ERROR: ${message}\n`);
  process.exit(1);
}

function mb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function tail(text, lines) {
  const parts = String(text).split(/\r?\n/);
  return parts.slice(-lines).join('\n');
}

// --- 1. Comprobaciones de los artefactos compilados -------------------------------

function ensureSourceArtifacts() {
  if (!fs.existsSync(sourceJar)) {
    fail(
      `No se encontro el jar de la API en:\n  ${sourceJar}\n\n` +
        'Compilalo primero con:\n  cd api\n  .\\mvnw.cmd package -DskipTests'
    );
  }
  if (!fs.existsSync(path.join(sourceDist, 'index.html'))) {
    fail(
      `No se encontro el frontend compilado en:\n  ${sourceDist}\n\n` +
        'Compilalo primero con:\n  cd api\\frontend\n  npm install\n  npm run build'
    );
  }
  log(`Jar de origen: ${sourceJar} (${mb(fs.statSync(sourceJar).size)})`);
}

// --- 2. MariaDB portable (descarga + SHA-256 + extraccion) ------------------------

function download(url, destination) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        resolve(download(new URL(response.headers.location, url).toString(), destination));
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`La descarga respondio con HTTP ${response.statusCode}.`));
        return;
      }
      const temp = `${destination}.part`;
      const file = fs.createWriteStream(temp);
      response.pipe(file);
      file.on('finish', () => file.close(() => {
        fs.renameSync(temp, destination);
        resolve();
      }));
      file.on('error', reject);
    });
    request.on('error', reject);
    request.setTimeout(120000, () => request.destroy(new Error('Tiempo de descarga agotado.')));
  });
}

function verifySha256(file, expected) {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (hash !== expected) {
    fail(
      `El SHA-256 de ${path.basename(file)} no coincide.\n` +
        `  esperado: ${expected}\n  obtenido: ${hash}\n` +
        'Borra el archivo y vuelve a ejecutar para descargarlo de nuevo.'
    );
  }
  log(`SHA-256 verificado: ${hash}`);
}

function extractZip(zipFile, destinationDir) {
  // bsdtar (incluido en Windows 10+) es mucho mas rapido que Expand-Archive.
  const tar = spawnSync('tar', ['-xf', zipFile, '-C', destinationDir], { stdio: 'inherit' });
  if (tar.status === 0) return;

  log('tar no disponible: se usa Expand-Archive (mas lento).');
  const ps = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath '${zipFile}' -DestinationPath '${destinationDir}' -Force`,
    ],
    { stdio: 'inherit' }
  );
  if (ps.status !== 0) fail('No se pudo extraer el ZIP de MariaDB.');
}

async function ensureMariaDb() {
  const mysqld = path.join(mariadbDir, 'bin', 'mysqld.exe');
  if (fs.existsSync(mysqld)) {
    log(`MariaDB ${MARIADB_VERSION} ya extraida en vendor/mariadb.`);
    return;
  }

  // En una instalacion limpia (CI) vendor/ no existe porque esta gitignored.
  fs.mkdirSync(vendorDir, { recursive: true });

  if (!fs.existsSync(mariadbZip)) {
    log(`Descargando MariaDB ${MARIADB_VERSION}...\n  ${MARIADB_URL}`);
    await download(MARIADB_URL, mariadbZip);
  } else {
    log(`ZIP de MariaDB ya presente: ${path.basename(mariadbZip)}`);
  }

  verifySha256(mariadbZip, MARIADB_SHA256);

  log('Extrayendo MariaDB en vendor/mariadb...');
  fs.rmSync(mariadbDir, { recursive: true, force: true });
  extractZip(mariadbZip, vendorDir);

  const extracted = path.join(vendorDir, `mariadb-${MARIADB_VERSION}-winx64`);
  if (!fs.existsSync(path.join(extracted, 'bin', 'mysqld.exe'))) {
    fail(`La extraccion no produjo ${path.join(extracted, 'bin', 'mysqld.exe')}.`);
  }
  fs.renameSync(extracted, mariadbDir);
  log(`MariaDB lista (${mb(dirSize(mariadbDir))}).`);
}

// --- 3. JRE recortada con jlink ---------------------------------------------------

function findJlink() {
  const exe = isWindows ? 'jlink.exe' : 'jlink';
  const candidates = [];

  if (process.env.JAVA_HOME) {
    candidates.push(path.join(process.env.JAVA_HOME, 'bin', exe));
  }

  const which = spawnSync(isWindows ? 'where.exe' : 'which', ['jlink'], { encoding: 'utf8' });
  if (which.status === 0 && which.stdout) {
    for (const line of which.stdout.split(/\r?\n/)) {
      if (line.trim()) candidates.push(line.trim());
    }
  }

  if (isWindows) {
    candidates.push('C:\\Program Files\\Java\\jdk-17\\bin\\jlink.exe');
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  fail('No se encontro jlink. Instala un JDK 17 y define JAVA_HOME o anade su bin al PATH.');
}

function createJre() {
  const javaExe = path.join(jreDir, 'bin', isWindows ? 'java.exe' : 'java');
  if (fs.existsSync(javaExe) && !force) {
    log('La JRE ya existe en build/jre (usa --force para regenerarla).');
    return;
  }

  const jlink = findJlink();
  log(`Creando la JRE con jlink (${jlink})...`);
  fs.rmSync(jreDir, { recursive: true, force: true });

  const args = [
    '--add-modules', JLINK_MODULES.join(','),
    '--output', jreDir,
    '--strip-debug',
    '--no-header-files',
    '--no-man-pages',
    '--compress=2',
  ];

  const result = spawnSync(jlink, args, { stdio: 'inherit' });
  if (result.status !== 0) {
    fail('jlink fallo. Comprueba que el JDK es la version 17 y que los modulos existen.');
  }
  if (!fs.existsSync(javaExe)) {
    fail('jlink termino sin error pero no genero build/jre/bin/java.exe.');
  }
  log(`JRE creada (${mb(dirSize(jreDir))}).`);
}

// --- 4. Copia de los artefactos a build/ -----------------------------------------

function stageArtifacts() {
  fs.mkdirSync(buildDir, { recursive: true });

  log('Copiando api.jar a build/api.jar...');
  fs.copyFileSync(sourceJar, stagedJar);

  log('Copiando frontend/dist a build/frontend/dist...');
  fs.rmSync(stagedDist, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(stagedDist), { recursive: true });
  fs.cpSync(sourceDist, stagedDist, { recursive: true });
}

// --- 5. Prueba del jar con la JRE creada -----------------------------------------

function smokeTest() {
  const javaExe = path.join(jreDir, 'bin', isWindows ? 'java.exe' : 'java');
  log('Probando el jar con la JRE creada (arranque sin base de datos)...');

  const args = [
    '-jar', stagedJar,
    '--spring.profiles.active=desktop',
    '--server.port=0',
    '--spring.main.banner-mode=off',
  ];

  // Apunta a un puerto cerrado: la app debe cargar todas las clases y fallar solo al
  // conectar con la base de datos. Asi se detecta cualquier modulo que falte.
  const env = {
    ...process.env,
    VOLLMED_DB_URL: 'jdbc:mariadb://127.0.0.1:1/vollmed_api',
    VOLLMED_DB_USERNAME: 'prueba',
    VOLLMED_DB_PASSWORD: 'prueba',
    VOLLMED_JWT_SECRET: 'prueba-de-empaquetado-f3-0123456789abcdef',
  };

  const result = spawnSync(javaExe, args, { encoding: 'utf8', env, timeout: 180000 });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;

  if (result.error && result.error.code === 'ETIMEDOUT') {
    log('El jar siguio arrancado tras 3 minutos: se considera correcto (los modulos cargan).');
    return;
  }

  const moduleError = output.match(
    /NoClassDefFoundError|ClassNotFoundException|NoSuchMethodError|NoSuchFieldError|UnsupportedClassVersionError|java\.lang\.module|module .* not found|Unable to make .* accessible/i
  );
  if (moduleError) {
    fail(
      `El jar no arranca con la JRE creada; puede faltar un modulo ("${moduleError[0]}").\n` +
        `Anade el modulo que falte a JLINK_MODULES en scripts/prepare.js.\n\n` +
        `Ultimas lineas de salida:\n${tail(output, 40)}`
    );
  }

  const reached = /APPLICATION FAILED TO START|Started ApiApplication|Communications link failure|Connection refused|Unable to obtain connection|Failed to initialize pool|HikariPool/i.test(
    output
  );
  if (!reached) {
    fail(
      'No se pudo confirmar que el jar arranca con la JRE creada.\n\n' +
        `Ultimas lineas de salida:\n${tail(output, 40)}`
    );
  }

  log('Correcto: el jar carga todos los modulos y solo falla al conectar con la BD.');
}

// --- 6. Resumen ------------------------------------------------------------------

function printSummary() {
  log('Recursos preparados:');
  log(`  build/api.jar        ${mb(fs.statSync(stagedJar).size)}`);
  log(`  build/frontend/dist  ${mb(dirSize(stagedDist))}`);
  log(`  build/jre            ${mb(dirSize(jreDir))}`);
  log(`  vendor/mariadb       ${mb(dirSize(mariadbDir))}`);
  log('Listo. Ahora: npm run dist');
}

async function main() {
  ensureSourceArtifacts();
  await ensureMariaDb();
  createJre();
  stageArtifacts();
  smokeTest();
  printSummary();
}

main().catch((error) => fail(error && error.message ? error.message : String(error)));
