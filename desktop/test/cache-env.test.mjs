// VARIABLES DE ENTORNO PARA LA API SEGUN EL ESTADO DE LA CACHE (T5).
// Funcion pura 'variablesEntornoCache': decide que env vars recibe el jar.
// Si Redis esta disponible: cache activada + conexion 127.0.0.1.
// Si no: VOLLMED_CACHE_ENABLED=false y el backend usa SinCacheGateway (RF-3).
import { describe, it } from 'node:test';
import assert from 'node:assert';

import cacheLogica from '../lib/cache-logica.js';
const { variablesEntornoCache } = cacheLogica;

describe('variablesEntornoCache: con Redis disponible', () => {
  it('activa la cache y pasa host/puerto/password (RF-7)', () => {
    assert.deepStrictEqual(
      variablesEntornoCache(true, 6399, 'secreta2026!'),
      {
        VOLLMED_CACHE_ENABLED: 'true',
        VOLLMED_REDIS_HOST: '127.0.0.1',
        VOLLMED_REDIS_PORT: '6399',
        VOLLMED_REDIS_PASSWORD: 'secreta2026!',
      }
    );
  });
});

describe('variablesEntornoCache: sin Redis (modo degradado, RF-3)', () => {
  it('solo desactiva la cache; no inventa datos de conexion', () => {
    assert.deepStrictEqual(
      variablesEntornoCache(false, 6399, 'secreta2026!'),
      { VOLLMED_CACHE_ENABLED: 'false' }
    );
  });

  it('si faltan puerto o password trata como no disponible', () => {
    assert.deepStrictEqual(
      variablesEntornoCache(true, null, 'secreta'),
      { VOLLMED_CACHE_ENABLED: 'false' }
    );
    assert.deepStrictEqual(
      variablesEntornoCache(true, 6399, ''),
      { VOLLMED_CACHE_ENABLED: 'false' }
    );
  });
});
