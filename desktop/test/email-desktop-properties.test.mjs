// CONTRATO ENTRE EL SHELL Y EL JAR (spec 003, RF-9 y RF-15).
// Evita la deriva entre las variables VOLLMED_EMAIL_* que genera
// lib/email-logica.js y las propiedades app.email.* del perfil desktop.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

import emailLogica from '../lib/email-logica.js';
const { variablesEntornoEmail } = emailLogica;

const RUTA = new URL('../../api/src/main/resources/application-desktop.properties', import.meta.url);

function propiedades() {
  return readFileSync(RUTA, 'utf8');
}

// Devuelve { 'app.email.enabled': '${VOLLMED_EMAIL_ENABLED:false}', ... }
function mapaPropiedades() {
  const mapa = new Map();
  for (const linea of propiedades().split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith('#')) continue;
    const corte = limpia.indexOf('=');
    if (corte <= 0) continue;
    mapa.set(limpia.slice(0, corte).trim(), limpia.slice(corte + 1).trim());
  }
  return mapa;
}

const CONFIG = {
  email: {
    habilitado: true,
    host: 'smtp.clinica.local',
    puerto: 465,
    usuario: 'avisos',
    password: 'clave',
    cifrado: 'SSL',
    remitenteNombre: 'Clinica Voll',
    remitenteEmail: 'avisos@clinica.local',
    clinicaNombre: 'Clinica Voll',
    clinicaDireccion: 'Calle Mayor 1',
    horaRecordatorio: '18:30',
  },
};

describe('application-desktop.properties: propiedades app.email.*', () => {
  it('declara todas las propiedades que el backend necesita', () => {
    const mapa = mapaPropiedades();
    for (const clave of [
      'app.email.enabled',
      'app.email.host',
      'app.email.puerto',
      'app.email.usuario',
      'app.email.password',
      'app.email.cifrado',
      'app.email.remitente.nombre',
      'app.email.remitente.direccion',
      'app.email.clinica.nombre',
      'app.email.clinica.direccion',
      'app.email.hora-recordatorio',
    ]) {
      assert.ok(mapa.has(clave), `falta ${clave}`);
    }
  });

  it('cada variable VOLLMED_EMAIL_* del shell tiene su propiedad en el perfil', () => {
    const mapa = mapaPropiedades();
    const declaradas = [...mapa.values()].join('\n');
    for (const variable of Object.keys(variablesEntornoEmail(CONFIG))) {
      assert.ok(declaradas.includes(`\${${variable}:`), `${variable} no aparece en application-desktop.properties`);
    }
  });

  it('el envío queda desactivado por defecto y el recordatorio a las 18:00', () => {
    const mapa = mapaPropiedades();
    assert.strictEqual(mapa.get('app.email.enabled'), '${VOLLMED_EMAIL_ENABLED:false}');
    assert.strictEqual(mapa.get('app.email.hora-recordatorio'), '${VOLLMED_EMAIL_HORA_RECORDATORIO:18:00}');
  });

  it('el cifrado por defecto es STARTTLS, nunca texto plano', () => {
    const mapa = mapaPropiedades();
    assert.strictEqual(mapa.get('app.email.cifrado'), '${VOLLMED_EMAIL_CIFRADO:STARTTLS}');
  });
});
