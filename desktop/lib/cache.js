// Arranque y parada del servicio de cache Redis (spec 002, RF-7/RF-8/RF-9).
// MISMA FILOSOFIA QUE database.js pero SIN BLOQUEAR: si Redis no puede
// arrancar (binario ausente, puerto ocupado, exe corrupto), la app sigue
// funcionando y el backend arranca con la cache desactivada (RF-3).
// La cache es transitoria: sin persistencia de disco (RF-9, --save "").
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { argsRedis } = require('./cache-logica');

function timestamp() {
  return new Date().toISOString();
}

function appendLog(logFile, message) {
  try {
    fs.appendFileSync(logFile, `[${timestamp()}] ${message}\n`, 'utf8');
  } catch {
    // Si el log no se puede escribir, no debe impedir el arranque.
  }
}

function pipeOutput(child, logFile, label) {
  const stream = fs.createWriteStream(logFile, { flags: 'a' });
  const write = (prefix, chunk) => stream.write(`[${timestamp()}] ${prefix}${chunk}`);
  child.stdout.on('data', (chunk) => write('', chunk));
  child.stderr.on('data', (chunk) => write('', chunk));
  child.on('error', (error) => write('ERROR ', `${error.message}\n`));
  child.on('close', () => stream.end());
  appendLog(logFile, `${label} (pid ${child.pid})`);
}

// Espera TCP igual que database.js.waitForServer: Redis escucha antes de que
// el backend lo necesite. 15 s maximo (el plan lo fija).
function waitForServer(port, child, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let settled = false;

    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      if (error) reject(error);
      else resolve();
    };

    const tryConnect = () => {
      if (child.exitCode !== null) {
        finish(new Error(`Redis termino durante el arranque (codigo ${child.exitCode}).`));
        return;
      }

      const socket = net.connect({ host: '127.0.0.1', port });
      socket.setTimeout(1000);
      socket.once('connect', () => {
        socket.destroy();
        finish();
      });
      socket.once('timeout', () => socket.destroy());
      socket.once('error', () => socket.destroy());

      if (Date.now() - started > timeoutMs) {
        finish(new Error('Redis no acepto conexiones en 15 segundos.'));
      }
    };

    const timer = setInterval(tryConnect, 300);
    tryConnect();
  });
}

async function start({ paths, config, port }) {
  const state = { port, process: null, disponible: false, password: config.redis.password };

  if (!config.redis || !config.redis.password) {
    appendLog(paths.redisLog, 'config.json sin redis.password: la app arrancara SIN cache.');
    return state;
  }

  if (!fs.existsSync(paths.redisServer)) {
    // En desarrollo sin el paso de prepare.js (T6) o si el binario no viajo
    // en el ZIP: modo degradado, sin bloquear el arranque.
    appendLog(paths.redisLog, `No se encontro ${path.basename(paths.redisServer)}: la app arrancara SIN cache (modo degradado).`);
    return state;
  }

  const args = argsRedis({
    puerto: port,
    password: config.redis.password,
    dirDatos: paths.redisDataDir,
  });

  appendLog(paths.redisLog, `Arrancando Redis en 127.0.0.1:${port} (datos en ${paths.redisDataDir}).`);
  let child;
  try {
    child = spawn(paths.redisServer, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    appendLog(paths.redisLog, `No se pudo lanzar Redis: ${error.message}. La app seguira SIN cache.`);
    return state;
  }
  pipeOutput(child, paths.redisLog, 'Redis');

  try {
    await waitForServer(port, child);
    state.process = child;
    state.disponible = true;
    appendLog(paths.redisLog, `Redis listo en 127.0.0.1:${port}.`);
  } catch (error) {
    appendLog(paths.redisLog, `Redis no arranco: ${error.message}. La app seguira SIN cache.`);
    await stop(state, paths);
  }

  return state;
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

async function stop(state, paths) {
  const child = state && state.process;
  if (!child || child.exitCode !== null) {
    return;
  }

  // Parada ordenada con redis-cli (sin guardar dump: la cache es transitoria).
  if (paths && paths.redisCli && fs.existsSync(paths.redisCli)) {
    appendLog(paths.redisLog, 'Solicitando parada ordenada de Redis con redis-cli shutdown.');
    const cli = spawn(paths.redisCli, [
      '-h', '127.0.0.1',
      '-p', String(state.port),
      '-a', state.password,
      'shutdown', 'nosave',
    ], { windowsHide: true, stdio: 'ignore' });
    cli.on('error', () => {}); // si redis-cli falla, cae al kill directo
    if (await waitForExit(child, 10000)) {
      appendLog(paths.redisLog, 'Redis detenido.');
      return;
    }
  }

  appendLog(paths.redisLog, 'Redis no cerro a tiempo: terminando el proceso.');
  child.kill();
  if (await waitForExit(child, 5000)) {
    return;
  }

  await new Promise((resolve) => {
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      windowsHide: true,
    });
    killer.on('close', resolve);
    killer.on('error', resolve);
  });
  await waitForExit(child, 5000);
  appendLog(paths.redisLog, 'Redis detenido (forzado).');
}

module.exports = {
  start,
  stop,
};
