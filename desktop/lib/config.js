// Rutas y configuracion persistente de la aplicacion de escritorio.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { emailPorDefecto, mezclarConfigEmail } = require('./email-logica');

const CONFIG_VERSION = 1;

// En desarrollo se ejecuta con `npx electron .`: los datos viven en desktop/.dev-data.
// Empaquetada, el ejecutable y su carpeta data/ son hermanos (F3).
function getPaths({ isPackaged }) {
  const desktopDir = path.join(__dirname, '..');
  const dataDir = isPackaged
    ? path.join(path.dirname(process.execPath), 'data')
    : path.join(desktopDir, '.dev-data');

  const resourcesDir = isPackaged ? process.resourcesPath : path.join(desktopDir, '..', 'api');

  const paths = {
    desktopDir,
    dataDir,
    logDir: path.join(dataDir, 'logs'),
    configFile: path.join(dataDir, 'config.json'),
    mysqlDataDir: path.join(dataDir, 'mysql'),
    // Redis de la spec 002: binario en vendor/redis (lo descarga prepare.js);
    // sin el binario la app arranca en modo degradado, sin bloquear (RF-3).
    redisVendorDir: isPackaged
      ? path.join(process.resourcesPath, 'vendor', 'redis')
      : path.join(desktopDir, 'vendor', 'redis'),
    redisDataDir: path.join(dataDir, 'redis'),
    vendorDir: isPackaged
      ? path.join(process.resourcesPath, 'vendor', 'mariadb')
      : path.join(desktopDir, 'vendor', 'mariadb'),
    // Empaquetada, la JRE incluida en resources/jre debe ser la unica que se use:
    // la app no debe depender de un Java instalado en el equipo (F3).
    jreJava: isPackaged
      ? path.join(process.resourcesPath, 'jre', 'bin', 'java.exe')
      : null,
    jarFile: isPackaged
      ? path.join(resourcesDir, 'api', 'api.jar')
      : path.join(desktopDir, '..', 'api', 'target', 'api-0.0.1-SNAPSHOT.jar'),
    distDir: isPackaged
      ? path.join(resourcesDir, 'frontend', 'dist')
      : path.join(desktopDir, '..', 'api', 'frontend', 'dist'),
    splashFile: path.join(desktopDir, 'splash.html'),
  };

  paths.mariadbBinDir = path.join(paths.vendorDir, 'bin');
  paths.mysqld = path.join(paths.mariadbBinDir, 'mysqld.exe');
  paths.mysql = path.join(paths.mariadbBinDir, 'mysql.exe');
  paths.mysqladmin = path.join(paths.mariadbBinDir, 'mysqladmin.exe');
  paths.mysqlInstallDb = path.join(paths.mariadbBinDir, 'mysql_install_db.exe');
  paths.mariadbLog = path.join(paths.logDir, 'mariadb.log');
  paths.apiLog = path.join(paths.logDir, 'api.log');
  paths.redisServer = path.join(paths.redisVendorDir, 'redis-server.exe');
  paths.redisCli = path.join(paths.redisVendorDir, 'redis-cli.exe');
  paths.redisLog = path.join(paths.logDir, 'redis.log');

  return paths;
}

function ensureDirectories(paths) {
  for (const dir of [paths.dataDir, paths.logDir, paths.mysqlDataDir, paths.redisDataDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function randomSecret(bytes) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function createConfig() {
  return {
    version: CONFIG_VERSION,
    createdAt: new Date().toISOString(),
    dbInitialized: false,
    jwtSecret: randomSecret(48),
    database: {
      name: 'vollmed_api',
      user: 'vollmed',
      userPassword: randomSecret(32),
      rootPassword: randomSecret(32),
    },
    // Caché Redis (spec 002): password aleatoria propia de esta instalación
    redis: {
      password: randomSecret(32),
    },
    // Correo (spec 003): desactivado hasta que se configure el servidor SMTP.
    // Se edita a mano en data/config.json (ver README).
    email: emailPorDefecto(),
  };
}

function saveConfig(paths, config) {
  const json = JSON.stringify(config, null, 2);
  // El archivo contiene contrasenas y el secreto JWT: solo el usuario actual debe leerlo.
  fs.writeFileSync(paths.configFile, json + '\n', { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(paths.configFile, 0o600);
  } catch {
    // Windows no aplica permisos POSIX; la carpeta del usuario ya esta protegida por el sistema.
  }
}

function loadOrCreateConfig(paths) {
  if (!fs.existsSync(paths.configFile)) {
    const config = createConfig();
    saveConfig(paths, config);
    return config;
  }

  let config = JSON.parse(fs.readFileSync(paths.configFile, 'utf8'));
  if (!config.jwtSecret || config.jwtSecret.length < 32 || !config.database) {
    throw new Error('El archivo config.json esta incompleto o no es valido.');
  }
  // Config de una version anterior (v0.1.0): se ANADE redis.password sin
  // regenerar jwtSecret ni las claves de MariaDB (RF-9; funcion pura testeada
  // en test/cache-config.test.mjs).
  let cambios = false;
  if (!config.redis || !config.redis.password) {
    const { mezclarConfig } = require('./cache-logica');
    config = mezclarConfig(config, randomSecret(32));
    cambios = true;
  }

  // Config anterior a la spec 003: se ANADE el bloque email sin tocar secretos
  // ni bloques existentes (funcion pura testeada en test/email-config.test.mjs).
  const conEmail = mezclarConfigEmail(config);
  if (JSON.stringify(conEmail) !== JSON.stringify(config)) {
    config = conEmail;
    cambios = true;
  }

  if (cambios) {
    saveConfig(paths, config);
  }
  return config;
}

module.exports = {
  getPaths,
  ensureDirectories,
  loadOrCreateConfig,
  saveConfig,
};
