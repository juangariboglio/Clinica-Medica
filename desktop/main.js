// Proceso principal de Electron: arranca MariaDB, la API y el servidor web locales.
const fs = require('fs');
const path = require('path');
const net = require('net');
const { app, BrowserWindow, dialog, shell } = require('electron');
const { getPaths, ensureDirectories, loadOrCreateConfig } = require('./lib/config');
const database = require('./lib/database');
const cache = require('./lib/cache');
const backend = require('./lib/backend');
const web = require('./lib/web');

const state = {
  paths: null,
  config: null,
  dbPort: null,
  redisPort: null,
  apiPort: null,
  webPort: null,
  db: null,
  redis: null,
  backend: null,
  web: null,
  mainWindow: null,
  splashWindow: null,
  isShuttingDown: false,
  cleaned: false,
};

app.setName('Clínica Médica Vollmed');
const startedAt = Date.now();

function log(message) {
  console.log(message);
  if (!state.paths) return;
  try {
    fs.appendFileSync(
      path.join(state.paths.logDir, 'desktop.log'),
      `[${new Date().toISOString()}] ${message}\n`,
      'utf8'
    );
  } catch {
    // El log no debe romper el arranque.
  }
}

function elapsed() {
  return `${((Date.now() - startedAt) / 1000).toFixed(1)} s`;
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function choosePorts() {
  const ports = new Set();
  while (ports.size < 4) {
    ports.add(await findFreePort());
  }
  const [webPort, apiPort, dbPort, redisPort] = [...ports];
  return { webPort, apiPort, dbPort, redisPort };
}

function setSplashStatus(text) {
  const win = state.splashWindow;
  if (!win || win.isDestroyed()) return;
  const safe = JSON.stringify(text);
  win.webContents.executeJavaScript(
    `document.getElementById('estado').textContent = ${safe};`
  ).catch(() => {});
}

function createSplash() {
  return new BrowserWindow({
    width: 460,
    height: 340,
    frame: false,
    resizable: false,
    show: false,
    backgroundColor: '#f4f8f6',
    title: 'Clínica Médica Vollmed',
  });
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
}

function createMainWindow() {
  const origin = `http://127.0.0.1:${state.webPort}`;
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: 'Clínica Médica Vollmed',
    backgroundColor: '#f4f8f6',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin)) {
      event.preventDefault();
      openExternal(url);
    }
  });

  win.once('ready-to-show', () => {
    win.show();
    if (state.splashWindow && !state.splashWindow.isDestroyed()) {
      state.splashWindow.close();
    }
    state.splashWindow = null;
  });

  win.on('closed', () => {
    state.mainWindow = null;
    if (!state.isShuttingDown) app.quit();
  });

  win.webContents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      dialog.showMessageBox(win, {
        type: 'error',
        title: 'No se pudo cargar la aplicación',
        message: 'La ventana principal no pudo cargarse.',
        detail: `${description} (${code})\n${url}\n\nLogs: ${state.paths.logDir}`,
      });
    }
  });

  win.loadURL(origin);
  state.mainWindow = win;
}

function focusExistingWindow() {
  const win = state.mainWindow || state.splashWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

async function shutdown() {
  // Orden: API -> servidor web -> Redis -> base de datos.
  try {
    await backend.stop(state.backend);
  } catch (error) {
    console.error('Error al parar la API:', error);
  }

  try {
    await web.stop();
  } catch (error) {
    console.error('Error al parar el servidor web:', error);
  }

  try {
    await cache.stop(state.redis, state.paths);
  } catch (error) {
    console.error('Error al parar Redis:', error);
  }

  try {
    await database.stop(state.db, state.paths, state.config);
  } catch (error) {
    console.error('Error al parar MariaDB:', error);
  }
}

async function showStartupError(error) {
  const detail = [
    error && error.message ? error.message : String(error),
    '',
    `Logs: ${state.paths ? state.paths.logDir : 'desconocido'}`,
    'Revisa mariadb.log y api.log para ver el detalle.',
  ].join('\n');

  await dialog.showMessageBox({
    type: 'error',
    title: 'No se pudo iniciar Clínica Médica',
    message: 'La aplicación no pudo arrancar sus servicios locales.',
    detail,
    buttons: ['Cerrar'],
  });
}

async function boot() {
  state.paths = getPaths({ isPackaged: app.isPackaged });
  ensureDirectories(state.paths);
  log(`Arranque de la aplicacion (datos en ${state.paths.dataDir}).`);

  state.splashWindow = createSplash();
  await state.splashWindow.loadFile(state.paths.splashFile);
  state.splashWindow.show();

  try {
    state.config = loadOrCreateConfig(state.paths);

    const ports = await choosePorts();
    state.webPort = ports.webPort;
    state.apiPort = ports.apiPort;
    state.dbPort = ports.dbPort;
    state.redisPort = ports.redisPort;
    log(`Puertos: web=${state.webPort}, api=${state.apiPort}, mariadb=${state.dbPort}, redis=${state.redisPort}.`);

    setSplashStatus('Iniciando la base de datos…');
    state.db = await database.start({
      paths: state.paths,
      config: state.config,
      port: state.dbPort,
    });

    setSplashStatus('Iniciando el servicio de caché…');
    // SI Redis falla, cache.start NO lanza: devuelve disponible=false y la
    // app sigue (el backend arrancara con la cache desactivada, RF-3).
    state.redis = await cache.start({
      paths: state.paths,
      config: state.config,
      port: state.redisPort,
    });
    log(state.redis.disponible
      ? `Cache Redis activa en 127.0.0.1:${state.redisPort}.`
      : 'Cache Redis no disponible: modo degradado sin cache.');

    setSplashStatus('Iniciando la API…');
    state.backend = await backend.start({
      paths: state.paths,
      config: state.config,
      apiPort: state.apiPort,
      webPort: state.webPort,
      dbPort: state.dbPort,
      redis: state.redis,
    });

    setSplashStatus('Preparando la interfaz…');
    state.web = await web.start({
      webPort: state.webPort,
      apiPort: state.apiPort,
      distDir: state.paths.distDir,
    });

    setSplashStatus('Abriendo la aplicación…');
    createMainWindow();
    log(`Servicios listos en ${elapsed()}. Interfaz: http://127.0.0.1:${state.webPort}`);
  } catch (error) {
    log(`Fallo de arranque: ${error && error.message ? error.message : error}`);
    await showStartupError(error);
    state.isShuttingDown = true;
    await shutdown();
    state.cleaned = true;
    app.quit();
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusExistingWindow();
  });

  app.whenReady().then(boot);

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', (event) => {
    if (state.cleaned) return;

    event.preventDefault();
    if (state.isShuttingDown) return;

    state.isShuttingDown = true;
    log('Cerrando servicios...');
    // Red de seguridad: nunca dejar el proceso principal colgado.
    const safety = setTimeout(() => {
      console.error('Cierre de seguridad: se fuerza la salida.');
      app.exit(1);
    }, 30000);

    shutdown().finally(() => {
      clearTimeout(safety);
      log('Servicios detenidos.');
      state.cleaned = true;
      app.quit();
    });
  });
}
