// Servidor web local: sirve el frontend compilado y hace de proxy hacia la API.
const fs = require('fs');
const path = require('path');
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

let server = null;

function start({ webPort, apiPort, distDir }) {
  const indexFile = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexFile)) {
    return Promise.reject(new Error(`No se encontro el frontend compilado en ${distDir}.`));
  }

  const apiTarget = `http://127.0.0.1:${apiPort}`;
  const app = express();

  // /api/xxx -> http://127.0.0.1:<apiPort>/xxx (se quita el prefijo /api).
  app.use(
    createProxyMiddleware({
      pathFilter: (pathname) => pathname.startsWith('/api'),
      target: apiTarget,
      changeOrigin: true,
      pathRewrite: { '^/api': '' },
    })
  );

  // /ws -> http://127.0.0.1:<apiPort>/ws con soporte de WebSocket.
  app.use(
    createProxyMiddleware({
      pathFilter: (pathname) => pathname.startsWith('/ws'),
      target: apiTarget,
      changeOrigin: true,
      ws: true,
    })
  );

  app.use(express.static(distDir));

  // Fallback de aplicacion de una sola pagina para las rutas de React Router.
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.sendFile(indexFile);
  });

  return new Promise((resolve, reject) => {
    server = app.listen(webPort, '127.0.0.1', () => {
      resolve({ port: webPort, server });
    });
    server.once('error', reject);
  });
}

function stop() {
  if (!server) return Promise.resolve();

  const current = server;
  server = null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    current.close(finish);
    // Si queda alguna conexion keep-alive o WebSocket abierta, se fuerza el cierre.
    setTimeout(() => {
      if (typeof current.closeAllConnections === 'function') {
        current.closeAllConnections();
      }
      finish();
    }, 2000);
  });
}

module.exports = { start, stop };
