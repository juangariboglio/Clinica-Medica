// Arranque, comprobacion y parada de la API Spring Boot.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { runMysql, DEMO_PASSWORD_HASH } = require('./database');
const { variablesEntornoCache } = require('./cache-logica');
const { variablesEntornoEmail } = require('./email-logica');

function timestamp() {
  return new Date().toISOString();
}

function appendLog(logFile, message) {
  try {
    fs.appendFileSync(logFile, `[${timestamp()}] ${message}\n`, 'utf8');
  } catch {
    // El log es auxiliar: no debe impedir el arranque.
  }
}

function pipeOutput(child, logFile, label) {
  const stream = fs.createWriteStream(logFile, { flags: 'a' });
  const write = (chunk) => stream.write(chunk);
  child.stdout.on('data', write);
  child.stderr.on('data', write);
  child.on('error', (error) => write(`[${timestamp()}] ERROR ${error.message}\n`));
  child.on('close', () => stream.end());
  appendLog(logFile, `${label} (pid ${child.pid})`);
}

function probeLogin(port) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ login: 'comprobacion.arranque', clave: 'comprobacion' });
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/login',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: 3000,
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      }
    );
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
    request.end(body);
  });
}

async function waitForApi(port, child, timeoutMs = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) {
      throw new Error(`La API se cerro durante el arranque (codigo ${child.exitCode}).`);
    }
    try {
      const status = await probeLogin(port);
      if ([200, 400, 401].includes(status)) return;
    } catch {
      // Aun no escucha: se reintenta.
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  throw new Error('La API no respondio en /login en 90 segundos.');
}

async function seedDemoUser(paths, config, dbPort) {
  const { database } = config;
  const countResult = await runMysql(
    paths,
    dbPort,
    database.user,
    database.userPassword,
    "SELECT COUNT(*) FROM usuario WHERE login = 'recepcion.e2e';",
    database.name
  );
  if (countResult.trim() !== '0') {
    return;
  }

  // Mismo hash BCrypt validado en F0 para la clave Vollmed2026!.
  const sql = `INSERT INTO usuario (login, clave, rol)
    SELECT 'recepcion.e2e', '${DEMO_PASSWORD_HASH}', 'ROLE_ADMIN'
    FROM DUAL
    WHERE NOT EXISTS (SELECT 1 FROM usuario WHERE login = 'recepcion.e2e');`;
  await runMysql(paths, dbPort, database.user, database.userPassword, sql, database.name);
  appendLog(paths.apiLog, 'Usuario demo recepcion.e2e creado.');
}

function resolveJava(paths) {
  const executable = process.platform === 'win32' ? 'java.exe' : 'java';

  // Empaquetada (F3): se usa SIEMPRE la JRE incluida en resources/jre, nunca el Java
  // del sistema, para que el ZIP funcione sin Java instalado.
  if (paths && paths.jreJava && fs.existsSync(paths.jreJava)) {
    return paths.jreJava;
  }

  if (process.env.JAVA_HOME) {
    const candidate = path.join(process.env.JAVA_HOME, 'bin', executable);
    if (fs.existsSync(candidate)) return candidate;
  }

  if (process.platform === 'win32') {
    try {
      // `where java` suele devolver primero el lanzador de Oracle (javapath), que
      // crea un proceso hijo. Preferimos el java.exe real del JDK para poder pararlo.
      const candidates = execFileSync('where.exe', ['java'], { encoding: 'utf8' })
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const direct = candidates.find((candidate) => !/common files[\\/]oracle/i.test(candidate));
      if (direct) return direct;
    } catch {
      // Sin `where` disponible se usa el java del PATH.
    }
  }

  return 'java';
}

async function start({ paths, config, apiPort, webPort, dbPort, redis }) {
  const { database } = config;
  const args = [
    '-jar', paths.jarFile,
    '--spring.profiles.active=desktop',
    `--server.port=${apiPort}`,
    `--app.websocket.allowed-origins=http://127.0.0.1:${webPort}`,
  ];

  // Cache Redis (spec 002): si el servicio no esta disponible, la funcion
  // pura devuelve solo VOLLMED_CACHE_ENABLED=false (modo degradado, RF-3).
  const redisDisponible = Boolean(redis && redis.disponible);
  const env = {
    ...process.env,
    VOLLMED_DB_URL: `jdbc:mariadb://127.0.0.1:${dbPort}/${database.name}`,
    VOLLMED_DB_USERNAME: database.user,
    VOLLMED_DB_PASSWORD: database.userPassword,
    VOLLMED_JWT_SECRET: config.jwtSecret,
    ...variablesEntornoCache(
      redisDisponible,
      redisDisponible ? redis.port : null,
      redisDisponible ? config.redis.password : null
    ),
    // Correo (spec 003): sin servidor o remitente se pasa enabled=false y el
    // backend queda en modo "solo cola".
    ...variablesEntornoEmail(config),
  };

  appendLog(paths.apiLog, `Arrancando API en el puerto ${apiPort}.`);
  const child = spawn(resolveJava(paths), args, {
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipeOutput(child, paths.apiLog, 'API Spring Boot');

  const spawnError = new Promise((resolve, reject) => {
    child.once('error', (error) => {
      reject(new Error(`No se pudo ejecutar Java: ${error.message}`));
    });
  });

  const backendState = { port: apiPort, process: child, logFile: paths.apiLog };

  try {
    await Promise.race([waitForApi(apiPort, child), spawnError]);
    await seedDemoUser(paths, config, dbPort);
  } catch (error) {
    await stop(backendState);
    throw error;
  }

  return backendState;
}

function waitForExit(child, timeoutMs) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

async function stop(state) {
  const child = state && state.process;
  if (!child || child.exitCode !== null) {
    return;
  }

  if (state.logFile) {
    appendLog(state.logFile, 'Solicitando parada ordenada de la API (SIGTERM).');
  }

  if (process.platform === 'win32') {
    // En Windows no existe SIGTERM real: taskkill /T /F termina tambien el arbol
    // de procesos para no dejar ningun java huerfano.
    await new Promise((resolve) => {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
      });
      killer.on('close', resolve);
      killer.on('error', resolve);
    });
    await waitForExit(child, 5000);
    return;
  }

  child.kill('SIGTERM');
  if (await waitForExit(child, 15000)) {
    return;
  }

  child.kill('SIGKILL');
  await waitForExit(child, 5000);
}

module.exports = {
  start,
  stop,
};
