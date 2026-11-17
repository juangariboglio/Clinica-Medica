// MEZCLA DE config.json PARA anadir redis.password (T1).
// Funcion pura 'mezclarConfig': mantiene las claves de la v0.1.0 (jwtSecret,
// mariadb...) y solo anade la de redis si falta. Cubre RF-9 (empezar de cero
// limpio) y el caso limite del config existente sin clave de redis.
import { describe, it } from 'node:test';
import assert from 'node:assert';

import cacheLogica from '../lib/cache-logica.js';
const { mezclarConfig } = cacheLogica;

describe('mezclarConfig: config existente SIN clave de redis', () => {
  it('anade redis.password y conserva jwtSecret y mariadb intactos', () => {
    const actual = {
      jwtSecret: 'abc123',
      mariadb: { passwordRoot: 'root1', passwordUsuario: 'user1' }
    };
    const mezclado = mezclarConfig(actual, 'claro-nueva');
    assert.deepStrictEqual(mezclado, {
      jwtSecret: 'abc123',
      mariadb: { passwordRoot: 'root1', passwordUsuario: 'user1' },
      redis: { password: 'claro-nueva' }
    });
  });

  it('si el config ya tiene una seccion redis SIN password, la complete', () => {
    const actual = {
      jwtSecret: 'abc',
      redis: { nota: 'sin password todavia' }
    };
    assert.deepStrictEqual(
      mezclarConfig(actual, 'nueva'),
      { jwtSecret: 'abc', redis: { nota: 'sin password todavia', password: 'nueva' } }
    );
  });
});

describe('mezclarConfig: config ya actualizado (v0.1.1)', () => {
  it('es idempotente: no regenera la password existente', () => {
    const actual = { jwtSecret: 'abc', redis: { password: 'la-vieja' } };
    assert.deepStrictEqual(
      mezclarConfig(actual, 'otra-nueva'),
      { jwtSecret: 'abc', redis: { password: 'la-vieja' } }
    );
  });
});

describe('mezclarConfig: pureza', () => {
  it('no muta el objeto recibido ni devuelve referencias compartidas', () => {
    const actual = { mariadb: { passwordRoot: 'root1' } };
    const mezclado = mezclarConfig(actual, 'nueva');
    assert.deepStrictEqual(actual, { mariadb: { passwordRoot: 'root1' } });
    assert.notStrictEqual(mezclado, actual);
    assert.notStrictEqual(mezclado.mariadb, actual.mariadb);
  });

  it('responde vacia si no se pasa password nueva (no inventa)', () => {
    const actual = { jwtSecret: 'abc' };
    assert.deepStrictEqual(mezclarConfig(actual), { jwtSecret: 'abc' });
    assert.deepStrictEqual(mezclarConfig(actual, ''), { jwtSecret: 'abc' });
  });
});
