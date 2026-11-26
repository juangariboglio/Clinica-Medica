// CONFIGURACION DE CORREO EN EL SHELL (spec 003, T5).
// Funciones puras: 'mezclarConfigEmail' anade el bloque email a un config
// antiguo sin tocar secretos ni otros bloques, y 'variablesEntornoEmail'
// decide que variables VOLLMED_EMAIL_* recibe el jar. Sin servidor o sin
// remitente el correo queda desactivado (modo solo cola, RF-9).
import { describe, it } from 'node:test';
import assert from 'node:assert';

import emailLogica from '../lib/email-logica.js';
const { emailPorDefecto, mezclarConfigEmail, variablesEntornoEmail } = emailLogica;

const EMAIL_DEFECTO = {
  habilitado: false,
  host: '',
  puerto: 587,
  usuario: '',
  password: '',
  cifrado: 'STARTTLS',
  remitenteNombre: '',
  remitenteEmail: '',
  clinicaNombre: '',
  clinicaDireccion: '',
  horaRecordatorio: '18:00',
};

function configCompleto() {
  return {
    version: 1,
    jwtSecret: 'secreto-que-no-se-toca',
    database: { name: 'vollmed_api', user: 'vollmed', userPassword: 'user-pass' },
    redis: { password: 'redis-pass' },
  };
}

describe('emailPorDefecto', () => {
  it('devuelve un bloque nuevo cada vez (sin referencias compartidas)', () => {
    const uno = emailPorDefecto();
    const otro = emailPorDefecto();
    assert.deepStrictEqual(uno, EMAIL_DEFECTO);
    assert.notStrictEqual(uno, otro);
  });
});

describe('mezclarConfigEmail: config antiguo sin bloque email', () => {
  it('anade el bloque con valores por defecto y conserva el resto intacto', () => {
    const actual = configCompleto();
    const mezclado = mezclarConfigEmail(actual);

    assert.deepStrictEqual(mezclado, { ...configCompleto(), email: EMAIL_DEFECTO });
    assert.strictEqual(mezclado.jwtSecret, actual.jwtSecret);
    assert.deepStrictEqual(mezclado.database, actual.database);
    assert.deepStrictEqual(mezclado.redis, actual.redis);
  });

  it('no muta el objeto recibido ni comparte referencias', () => {
    const actual = configCompleto();
    const mezclado = mezclarConfigEmail(actual);

    assert.deepStrictEqual(actual, configCompleto());
    assert.notStrictEqual(mezclado, actual);
    assert.notStrictEqual(mezclado.email, EMAIL_DEFECTO);
  });
});

describe('mezclarConfigEmail: config ya actualizado', () => {
  it('es idempotente y respeta los valores que ya tenia el usuario', () => {
    const actual = {
      jwtSecret: 'abc',
      email: {
        habilitado: true,
        host: 'smtp.clinica.local',
        puerto: 465,
        cifrado: 'SSL',
        usuario: 'avisos',
        password: 'clave-secreta',
        remitenteNombre: 'Clinica Voll',
        remitenteEmail: 'avisos@clinica.local',
        clinicaNombre: 'Clinica Voll',
        clinicaDireccion: 'Calle Mayor 1',
        horaRecordatorio: '17:30',
      },
    };

    assert.deepStrictEqual(mezclarConfigEmail(actual), actual);
  });

  it('completa solo las claves que faltan sin sobrescribir las existentes', () => {
    const actual = {
      jwtSecret: 'abc',
      email: { habilitado: true, host: 'smtp.clinica.local', nota: 'propia' },
    };
    const mezclado = mezclarConfigEmail(actual);

    assert.deepStrictEqual(mezclado.email, {
      ...EMAIL_DEFECTO,
      habilitado: true,
      host: 'smtp.clinica.local',
      nota: 'propia',
    });
  });
});

describe('variablesEntornoEmail: correo configurado', () => {
  it('activa el envio y mapea todos los datos a VOLLMED_EMAIL_* (RF-9, RF-15)', () => {
    const config = {
      email: {
        habilitado: true,
        host: 'smtp.clinica.local',
        puerto: 465,
        usuario: 'avisos',
        password: 'clave con espacios!',
        cifrado: 'SSL',
        remitenteNombre: 'Clinica Voll',
        remitenteEmail: 'avisos@clinica.local',
        clinicaNombre: 'Clinica Voll',
        clinicaDireccion: 'Calle Mayor 1, Madrid',
        horaRecordatorio: '18:30',
      },
    };

    assert.deepStrictEqual(variablesEntornoEmail(config), {
      VOLLMED_EMAIL_ENABLED: 'true',
      VOLLMED_EMAIL_HOST: 'smtp.clinica.local',
      VOLLMED_EMAIL_PORT: '465',
      VOLLMED_EMAIL_USERNAME: 'avisos',
      VOLLMED_EMAIL_PASSWORD: 'clave con espacios!',
      VOLLMED_EMAIL_CIFRADO: 'SSL',
      VOLLMED_EMAIL_REMITENTE_NOMBRE: 'Clinica Voll',
      VOLLMED_EMAIL_REMITENTE_EMAIL: 'avisos@clinica.local',
      VOLLMED_EMAIL_CLINICA_NOMBRE: 'Clinica Voll',
      VOLLMED_EMAIL_CLINICA_DIRECCION: 'Calle Mayor 1, Madrid',
      VOLLMED_EMAIL_HORA_RECORDATORIO: '18:30',
    });
  });
});

describe('variablesEntornoEmail: sin servidor o sin remitente (modo solo cola)', () => {
  it('solo desactiva el envio; no inventa datos de conexion', () => {
    const config = {
      email: {
        ...EMAIL_DEFECTO,
        habilitado: true,
        host: '',
        remitenteEmail: 'avisos@clinica.local',
      },
    };
    assert.deepStrictEqual(variablesEntornoEmail(config), { VOLLMED_EMAIL_ENABLED: 'false' });
  });

  it('sin remitente tambien queda desactivado', () => {
    const config = {
      email: {
        ...EMAIL_DEFECTO,
        habilitado: true,
        host: 'smtp.clinica.local',
        remitenteEmail: '   ',
      },
    };
    assert.deepStrictEqual(variablesEntornoEmail(config), { VOLLMED_EMAIL_ENABLED: 'false' });
  });

  it('con habilitado=false queda desactivado aunque haya servidor', () => {
    const config = {
      email: {
        ...EMAIL_DEFECTO,
        habilitado: false,
        host: 'smtp.clinica.local',
        remitenteEmail: 'avisos@clinica.local',
      },
    };
    assert.deepStrictEqual(variablesEntornoEmail(config), { VOLLMED_EMAIL_ENABLED: 'false' });
  });

  it('sin bloque email (config antiguo) queda desactivado', () => {
    assert.deepStrictEqual(variablesEntornoEmail({ jwtSecret: 'abc' }), {
      VOLLMED_EMAIL_ENABLED: 'false',
    });
    assert.deepStrictEqual(variablesEntornoEmail(null), {
      VOLLMED_EMAIL_ENABLED: 'false',
    });
  });
});

describe('variablesEntornoEmail: cifrado', () => {
  it('un cifrado desconocido cae en STARTTLS, nunca en texto plano', () => {
    const config = {
      email: {
        ...EMAIL_DEFECTO,
        habilitado: true,
        host: 'smtp.clinica.local',
        remitenteEmail: 'avisos@clinica.local',
        cifrado: 'ninguno',
      },
    };
    assert.strictEqual(variablesEntornoEmail(config).VOLLMED_EMAIL_CIFRADO, 'STARTTLS');
  });
});
