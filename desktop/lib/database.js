// Arranque, inicializacion y parada de la MariaDB portable.
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { saveConfig } = require('./config');

const DEMO_PASSWORD_HASH = '$2a$10$QS6yGGQJLXSg7wZsHeVrDe8KbxQzIcigj25HBi5iqPEz3ZSwNO3LW';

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

function runProcess(file, args, options = {}) {
  const { env, input, timeoutMs = 30000 } = options;

  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let finished = false;

    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

    const timer = setTimeout(() => {
      if (!finished) {
        child.kill();
        reject(new Error(`Tiempo de espera agotado ejecutando ${path.basename(file)}.`));
      }
    }, timeoutMs);

    child.on('error', (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(new Error(`No se pudo ejecutar ${path.basename(file)}: ${error.message}`));
    });

    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });

    if (input !== undefined) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

function isInitialized(paths) {
  return (
    fs.existsSync(path.join(paths.mysqlDataDir, 'ibdata1')) &&
    fs.existsSync(path.join(paths.mysqlDataDir, 'mysql'))
  );
}

function mysqlEnv(password) {
  const env = { ...process.env };
  if (password) {
    // Evita pasar la contrasena en la linea de comandos.
    env.MYSQL_PWD = password;
  } else {
    delete env.MYSQL_PWD;
  }
  return env;
}

async function runMysql(paths, port, user, password, sql, database) {
  const args = [
    '--protocol=TCP',
    '-h', '127.0.0.1',
    '-P', String(port),
    '-u', user,
    '--default-character-set=utf8mb4',
    '--skip-column-names',
  ];
  if (database) args.push(database);

  const result = await runProcess(paths.mysql, args, {
    env: mysqlEnv(password),
    input: sql,
    timeoutMs: 30000,
  });

  if (result.code !== 0) {
    throw new Error(`mysql.exe fallo (${result.code}): ${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

function waitForServer(port, child, timeoutMs = 60000) {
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
        finish(new Error(`MariaDB termino durante el arranque (codigo ${child.exitCode}).`));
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
        finish(new Error('MariaDB no acepto conexiones en 60 segundos.'));
      }
    };

    const timer = setInterval(tryConnect, 400);
    tryConnect();
  });
}

function launchServer(paths, port, password) {
  const args = [
    `--basedir=${paths.vendorDir}`,
    `--datadir=${paths.mysqlDataDir}`,
    `--port=${port}`,
    '--bind-address=127.0.0.1',
    '--character-set-server=utf8mb4',
    '--collation-server=utf8mb4_unicode_ci',
    '--skip-name-resolve',
    '--console',
  ];

  const child = spawn(paths.mysqld, args, {
    env: mysqlEnv(password),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipeOutput(child, paths.mariadbLog, 'MariaDB');
  return child;
}

function sqlString(value) {
  return `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

async function configureFirstBoot(paths, port, config) {
  const { database } = config;
  const sql = [
    `ALTER USER 'root'@'localhost' IDENTIFIED BY ${sqlString(database.rootPassword)};`,
    // mysql_install_db.exe tambien crea root@127.0.0.1; si se deja sin clave,
    // tapa al root@localhost y mysqladmin no puede autenticarse por TCP.
    `CREATE USER IF NOT EXISTS 'root'@'127.0.0.1' IDENTIFIED BY ${sqlString(database.rootPassword)};`,
    `ALTER USER 'root'@'127.0.0.1' IDENTIFIED BY ${sqlString(database.rootPassword)};`,
    `GRANT ALL PRIVILEGES ON *.* TO 'root'@'127.0.0.1' WITH GRANT OPTION;`,
    `CREATE DATABASE IF NOT EXISTS ${database.name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
    `CREATE USER IF NOT EXISTS '${database.user}'@'localhost' IDENTIFIED BY ${sqlString(database.userPassword)};`,
    `CREATE USER IF NOT EXISTS '${database.user}'@'127.0.0.1' IDENTIFIED BY ${sqlString(database.userPassword)};`,
    `GRANT ALL PRIVILEGES ON ${database.name}.* TO '${database.user}'@'localhost';`,
    `GRANT ALL PRIVILEGES ON ${database.name}.* TO '${database.user}'@'127.0.0.1';`,
    `GRANT SHUTDOWN ON *.* TO '${database.user}'@'localhost';`,
    `GRANT SHUTDOWN ON *.* TO '${database.user}'@'127.0.0.1';`,
    'FLUSH PRIVILEGES;',
  ].join('\n');

  await runMysql(paths, port, 'root', '', sql);
}

async function start({ paths, config, port }) {
  const state = { port, process: null };

  if (!isInitialized(paths)) {
    appendLog(paths.mariadbLog, 'Primera ejecucion: inicializando MariaDB portable.');
    const init = await runProcess(
      paths.mysqlInstallDb,
      [`--datadir=${paths.mysqlDataDir}`, `--port=${port}`],
      { timeoutMs: 120000 }
    );
    appendLog(paths.mariadbLog, init.stdout);
    appendLog(paths.mariadbLog, init.stderr);
    if (init.code !== 0) {
      throw new Error('No se pudo inicializar MariaDB (mysql_install_db.exe). Revisa los logs.');
    }

    state.process = launchServer(paths, port, '');
    try {
      await waitForServer(port, state.process);
      await configureFirstBoot(paths, port, config);
      config.dbInitialized = true;
      saveConfig(paths, config);
      appendLog(paths.mariadbLog, 'Base de datos y usuario de la aplicacion creados.');
    } catch (error) {
      await stop(state, paths, config);
      throw error;
    }
  } else {
    state.process = launchServer(paths, port, config.database.rootPassword);
    try {
      await waitForServer(port, state.process);
      if (!config.dbInitialized) {
        // Por si el cierre ocurrio entre la inicializacion y el guardado de la configuracion.
        await configureFirstBoot(paths, port, config);
        config.dbInitialized = true;
        saveConfig(paths, config);
      }
    } catch (error) {
      await stop(state, paths, config);
      throw error;
    }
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

async function stop(state, paths, config) {
  if (!state || !state.process || state.process.exitCode !== null) {
    return;
  }

  const args = [
    '--protocol=TCP',
    '-h', '127.0.0.1',
    '-P', String(state.port),
    '-u', 'root',
    'shutdown',
  ];

  appendLog(paths.mariadbLog, 'Solicitando parada de MariaDB con mysqladmin shutdown.');
  try {
    await runProcess(paths.mysqladmin, args, {
      env: mysqlEnv(config.database.rootPassword),
      timeoutMs: 15000,
    });
  } catch (error) {
    appendLog(paths.mariadbLog, `mysqladmin no respondio: ${error.message}`);
  }

  if (await waitForExit(state.process, 15000)) {
    return;
  }

  appendLog(paths.mariadbLog, 'MariaDB no cerro a tiempo: terminando el proceso.');
  state.process.kill();
  if (await waitForExit(state.process, 5000)) {
    return;
  }

  await runProcess('taskkill', ['/pid', String(state.process.pid), '/T', '/F'], {
    timeoutMs: 10000,
  }).catch(() => {});
}

module.exports = {
  DEMO_PASSWORD_HASH,
  start,
  stop,
  runMysql,
};
