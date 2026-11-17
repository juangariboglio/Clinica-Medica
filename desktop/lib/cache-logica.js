// LOGICA PURA DEL SERVICIO DE CACHE (Spec 002, tarea T1).
// Sin I/O: estas funciones no leen ficheros ni lanzan procesos; las consumen
// lib/cache.js (proceso) y lib/config.js (persistencia). Contratos de claves
// compartidos con el backend (infra/cache del plan 002).
'use strict';

const PREFIJO_CLAVES = {
  medicos: 'medicos',
  disponibilidad: 'disponibilidad',
  login: 'login:fail',
  ticket: 'ws:ticket'
};

const MESES_DIAS = 'fecha en formato AAAA-MM-DD (la calcula el llamador con la fecha local)';

// --- Claves (contrato con el backend) -----------------------------------------

const clavesCache = {
  listadoMedicos() {
    return `${PREFIJO_CLAVES.medicos}:listado`;
  },

  detalleMedico(id) {
    return `${PREFIJO_CLAVES.medicos}:detalle:${id}`;
  },

  // RF-1: clave de disponibilidad. Decidido en T3 (opcion B1): la unica lectura
  // real de disponibilidad es elegir un medico libre para una fecha, y se hace
  // por ESPECIALIDAD + fecha local (no por id de medico). El id cacheado se
  // devuelve a partir de esta clave.
  disponibilidad(especialidad, fecha) {
    if (!especialidad || typeof especialidad !== 'string') {
      throw new Error('disponibilidad: falta la especialidad');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) {
      throw new Error(`Fecha invalida para la clave de disponibilidad: ${MESES_DIAS}`);
    }
    return `${PREFIJO_CLAVES.disponibilidad}:${especialidad}:${fecha}`;
  },

  loginFallos(ip) {
    return `${PREFIJO_CLAVES.login}:${ip}`;
  },

  // Nueva en T2: el bloqueo vive en su propia clave (contador y bloqueo
  // separados, para que cada uno tenga su TTL correcto).
  loginBloqueo(ip) {
    return `login:block:${ip}`;
  },

  ticketWebSocket(valor) {
    return `${PREFIJO_CLAVES.ticket}:${valor}`;
  }
};

// --- Argumentos de arranque de redis-server.exe -------------------------------

function esValidoNumero(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0;
}

// Devuelve el array de argumentos tal como quiere spawn (cada opcion separada).
// Sin persistencia: la cache es transitoria (RF-4/RF-9: reinicio = cold start).
function argsRedis(dados) {
  const { puerto, password, dirDatos, maxMemoriaMB = 128 } = dados || {};
  if (!esValidoNumero(puerto)) throw new Error('argsRedis: falta el puerto');
  if (!password || typeof password !== 'string') throw new Error('argsRedis: falta el password');
  if (!dirDatos || typeof dirDatos !== 'string') throw new Error('argsRedis: falta el directorio');
  if (!esValidoNumero(maxMemoriaMB)) throw new Error('argsRedis: maxmemory invalido');

  return [
    '--port', String(puerto),
    '--bind', '127.0.0.1',
    '--protected-mode', 'yes',
    '--requirepass', password,
    '--dir', dirDatos,               // sin espacios aqui: se comparte con spawnSync
    '--save', '',                    // sin ficheros .rdb en disco
    '--appendonly', 'no',
    '--maxmemory', `${maxMemoriaMB}mb`,
    '--maxmemory-policy', 'allkeys-lru',
    '--databases', '16'
  ];
}

// --- Mezcla de config.json (anadir redis.password sin regenerar lo demas) ------

function mezclarConfig(actual, passwordRedis) {
  const nuevo = JSON.parse(JSON.stringify(actual ?? {}));   // copia profunda, sin mutar
  if (!passwordRedis) return nuevo;                         // no inventa contrasenas

  if (!nuevo.redis) {
    nuevo.redis = { password: passwordRedis };
  } else if (!nuevo.redis.password) {
    nuevo.redis.password = passwordRedis;                   // completa solo si falta
  }
  return nuevo; // idempotente: si ya existe password, se queda la vieja
}

// --- Variables de entorno de la API segun el estado de la cache ---------------

// Con Redis arriba: activa la cache y pasa la conexion (localhost, puerto
// dinamico, password del config.json). Sin Redis: solo desactiva la cache y
// el backend usa SinCacheGateway (RF-3) sin inventar datos de conexion.
function variablesEntornoCache(disponible, puerto, password) {
  if (!disponible || !puerto || !password) {
    return { VOLLMED_CACHE_ENABLED: 'false' };
  }
  return {
    VOLLMED_CACHE_ENABLED: 'true',
    VOLLMED_REDIS_HOST: '127.0.0.1',
    VOLLMED_REDIS_PORT: String(puerto),
    VOLLMED_REDIS_PASSWORD: password,
  };
}

module.exports = {
  clavesCache,
  argsRedis,
  mezclarConfig,
  variablesEntornoCache,
  TTL_SEGURIDAD_SEGUNDOS: 600,   // RF-10: expira a los 10 min aunque nadie invalide
  FALLOS_LOGIN_MAXIMOS: 10,      // RF-5: mismo limite de hoy (10 fallos / 15 min)
  VENTANA_LOGIN_SEGUNDOS: 900,
  TTL_TICKET_SEGUNDOS: 60        // RF-6: ticket de un solo uso, 60 s (como hoy)
};
