// TESTS DE LOS ARGUMENTOS DE ARRANQUE DE redis-server.exe (T1).
// La funcion es pura: 'argsRedis' no lee ficheros ni arranca procesos.
// Cubre el RF-7 (arranque integrado del servicio de cache del shell).
import { describe, it } from 'node:test';
import assert from 'node:assert';

// NOTA: 'lib/cache-logica.js' se crea en esta misma tarea (TDD: primero el test).
// El shell es CommonJS: se importa el modulo completo y se desestructura.
import cacheLogica from '../lib/cache-logica.js';
const { clavesCache, argsRedis, mezclarConfig } = cacheLogica;

describe('argsRedis (argumentos para redis-server.exe)', () => {
  it('construye la lista de argumentos con puerto, password y directorio', () => {
    const args = argsRedis({
      puerto: 6399,
      password: 'secreta2026!',
      dirDatos: 'C:/ruta con espacios/data/redis'
    });
    assert.deepStrictEqual(args, [
      '--port', '6399',
      '--bind', '127.0.0.1',
      '--protected-mode', 'yes',
      '--requirepass', 'secreta2026!',
      '--dir', 'C:/ruta con espacios/data/redis',
      '--save', '',
      '--appendonly', 'no',
      '--maxmemory', '128mb',
      '--maxmemory-policy', 'allkeys-lru',
      '--databases', '16'
    ]);
  });

  it('usa 128 MB de maxmemory por defecto y admite otro valor', () => {
    const args128 = argsRedis({ puerto: 1, password: 'x', dirDatos: 'd' });
    const args64 = argsRedis({ puerto: 1, password: 'x', dirDatos: 'd', maxMemoriaMB: 64 });
    const en = (args, nombre) => args[args.indexOf(nombre) + 1];
    assert.strictEqual(en(args128, '--maxmemory'), '128mb');
    assert.strictEqual(en(args64, '--maxmemory'), '64mb');
  });
});

describe('mezclarConfig (redis.password en config.json)', () => {
  it('añade redis.password a un config viejo sin tocar lo demás (RF-9)', () => {
    const actual = {
      jwtSecret: 'abc123',
      mariadb: { passwordRoot: 'root1', passwordUsuario: 'user1' }
    };
    const mezclado = mezclarConfig(actual, 'clave-redis-nueva');
    assert.deepStrictEqual(mezclado, {
      jwtSecret: 'abc123',
      mariadb: { passwordRoot: 'root1', passwordUsuario: 'user1' },
      redis: { password: 'clave-redis-nueva' }
    });
  });

  it('es idempotente: si ya existe redis.password no la regenera', () => {
    const actual = { redis: { password: 'la-vieja' } };
    assert.deepStrictEqual(
      mezclarConfig(actual, 'otra-nueva'),
      { redis: { password: 'la-vieja' } }
    );
  });

  it('no muta el objeto recibido', () => {
    const actual = { mariadb: { passwordRoot: 'root1' } };
    mezclarConfig(actual, 'nueva');
    assert.deepStrictEqual(actual, { mariadb: { passwordRoot: 'root1' } });
  });
});

describe('clavesCache (contrato de claves que usara el backend)', () => {
  it('listado de medicos tiene clave fija (RF-1)', () => {
    assert.strictEqual(clavesCache.listadoMedicos(), 'medicos:listado');
  });

  it('disponibilidad: especialidad + fecha AAAA-MM-DD (cambiado en T3, opcion B1)', () => {
    assert.strictEqual(
      clavesCache.disponibilidad('CARDIOLOGIA', '2026-11-15'),
      'disponibilidad:CARDIOLOGIA:2026-11-15'
    );
  });

  it('registro de fallos por IP (RF-5)', () => {
    assert.strictEqual(clavesCache.loginFallos('192.168.0.5'), 'login:fail:192.168.0.5');
  });

  it('ticket de un solo uso del WebSocket (RF-6)', () => {
    assert.strictEqual(
      clavesCache.ticketWebSocket('ticket-60s'),
      'ws:ticket:ticket-60s'
    );
  });
});
