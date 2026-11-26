// LOGICA PURA DE LA CONFIGURACION DE CORREO (spec 003, tarea T5).
// Sin I/O: la consumen lib/config.js (persistencia) y lib/backend.js (entorno
// del jar). El bloque email es aditivo: en config.json antiguos se completa sin
// regenerar secretos ni tocar Redis o MariaDB (RF-9).
'use strict';

const EMAIL_DEFECTO = {
  habilitado: false,
  host: '',
  puerto: 587,
  usuario: '',
  password: '',
  // STARTTLS o SSL. Cualquier otro valor se trata como STARTTLS: nunca texto plano.
  cifrado: 'STARTTLS',
  remitenteNombre: '',
  remitenteEmail: '',
  clinicaNombre: '',
  clinicaDireccion: '',
  horaRecordatorio: '18:00',
};

function emailPorDefecto() {
  return { ...EMAIL_DEFECTO };
}

function texto(valor) {
  return typeof valor === 'string' ? valor.trim() : '';
}

// Anade el bloque email completo. Respeta lo que ya exista (incluidas claves
// propias) y completa solo lo que falte. Idempotente y sin mutar la entrada.
function mezclarConfigEmail(actual) {
  const nuevo = JSON.parse(JSON.stringify(actual ?? {}));
  if (!nuevo.email || typeof nuevo.email !== 'object' || Array.isArray(nuevo.email)) {
    nuevo.email = emailPorDefecto();
    return nuevo;
  }
  for (const [clave, valor] of Object.entries(EMAIL_DEFECTO)) {
    if (nuevo.email[clave] === undefined || nuevo.email[clave] === null) {
      nuevo.email[clave] = valor;
    }
  }
  return nuevo;
}

// Variables de entorno del jar. El shell solo hace una comprobacion gruesa:
// habilitado + host + remitente. La validacion completa (formato de direccion,
// credenciales, TLS) es responsabilidad del backend, que deja el aviso en cola
// si algo no cuadra. Sin servidor o remitente no se activa el envio.
function variablesEntornoEmail(config) {
  const email = config && config.email;
  const configurado = Boolean(
    email &&
      email.habilitado === true &&
      texto(email.host) &&
      texto(email.remitenteEmail)
  );
  if (!configurado) {
    return { VOLLMED_EMAIL_ENABLED: 'false' };
  }

  return {
    VOLLMED_EMAIL_ENABLED: 'true',
    VOLLMED_EMAIL_HOST: texto(email.host),
    VOLLMED_EMAIL_PORT: String(email.puerto ?? 587),
    VOLLMED_EMAIL_USERNAME: email.usuario ?? '',
    VOLLMED_EMAIL_PASSWORD: email.password ?? '',
    VOLLMED_EMAIL_CIFRADO: email.cifrado === 'SSL' ? 'SSL' : 'STARTTLS',
    VOLLMED_EMAIL_REMITENTE_NOMBRE: email.remitenteNombre ?? '',
    VOLLMED_EMAIL_REMITENTE_EMAIL: texto(email.remitenteEmail),
    VOLLMED_EMAIL_CLINICA_NOMBRE: email.clinicaNombre ?? '',
    VOLLMED_EMAIL_CLINICA_DIRECCION: email.clinicaDireccion ?? '',
    VOLLMED_EMAIL_HORA_RECORDATORIO: email.horaRecordatorio || '18:00',
  };
}

module.exports = {
  emailPorDefecto,
  mezclarConfigEmail,
  variablesEntornoEmail,
};
