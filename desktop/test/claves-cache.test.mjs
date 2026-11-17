// CONTRATO DE CLAVES DE CACHE (T1).
// Backend y shell deben usar EXACTAMENTE las mismas claves; este fichero fija el
// contrato observable en logs/QA de la version portable. Cubre RF-1 (medicos y
// disponibilidad), RF-5 (fallos de login por IP) y RF-6 (ticket del WebSocket).
// La fecha de disponibilidad la calcula EL LLAMADOR con "hoy" local (el shell no
// cuenta dias); aqui solo se comprueba el formato de la clave.
import { describe, it } from 'node:test';
import assert from 'node:assert';

import cacheLogica from '../lib/cache-logica.js';
const { clavesCache } = cacheLogica;

describe('clavesCache: claves de catalogo (RF-1)', () => {
  it('listado de medicos: clave fija', () => {
    assert.strictEqual(clavesCache.listadoMedicos(), 'medicos:listado');
  });

  it('disponibilidad: especialidad + fecha AAAA-MM-DD (cambiado en T3, opcion B1)', () => {
    assert.strictEqual(
      clavesCache.disponibilidad('CARDIOLOGIA', '2026-11-15'),
      'disponibilidad:CARDIOLOGIA:2026-11-15'
    );
  });

  it('disponibilidad: rechaza especialidad o fecha invalidas', () => {
    assert.throws(() => clavesCache.disponibilidad('', '2026-11-15'), /especialidad/i);
    assert.throws(() => clavesCache.disponibilidad('CARDIOLOGIA', '15/11/2026'), /fecha/i);
    assert.throws(() => clavesCache.disponibilidad('CARDIOLOGIA', null), /fecha/i);
  });
});

describe('clavesCache: seguridad (RF-5, RF-6)', () => {
  it('fallos de login por IP', () => {
    assert.strictEqual(clavesCache.loginFallos('10.0.0.8'), 'login:fail:10.0.0.8');
  });

  it('bloqueo de login por IP (clave separada del contador, nueva en T2)', () => {
    assert.strictEqual(clavesCache.loginBloqueo('10.0.0.8'), 'login:block:10.0.0.8');
  });

  it('ticket del websocket de un solo uso', () => {
    assert.strictEqual(
      clavesCache.ticketWebSocket('abc-123'),
      'ws:ticket:abc-123'
    );
  });
});
