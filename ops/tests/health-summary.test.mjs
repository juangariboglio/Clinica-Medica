// T25: resumen diario por correo, 5xx del log y cola por SQL (RF-14, RF-16).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './harness.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const modulo = 'lib/health-logic.psm1';
const scriptPath = path.join(raiz, 'ops', 'health-check.ps1');
const ejemploPath = path.join(raiz, 'ops', 'operacion.example.json');

const backup = { fecha: '2026-12-09T20:00:00', resultado: 'OK', fresco: true };
const disco = { porcentaje: 17.86, ruta: 'C:\\' };

test('el resumen incluye salud, backup, disco, 5xx y pendientes', async () => {
  const r = await invoke(modulo, 'Format-SummaryMail', [
    '2026-12-10T08:00:00',
    'OK',
    backup,
    disco,
    4,
    2,
  ]);

  assert.match(r.asunto, /RESUMEN/i);
  assert.match(r.cuerpo, /2026-12-10 08:00/);
  assert.match(r.cuerpo, /Salud: OK/);
  assert.match(r.cuerpo, /2026-12-09 20:00/);
  assert.match(r.cuerpo, /resultado: OK/);
  assert.match(r.cuerpo, /17,86% libre/);
  assert.match(r.cuerpo, /5xx de hoy: 4/);
  assert.match(r.cuerpo, /pendientes: 2/);
});

test('si la base no responde el resumen dice "no disponible" y envia el resto', async () => {
  const r = await invoke(modulo, 'Format-SummaryMail', [
    '2026-12-10T08:00:00',
    'FALLO',
    backup,
    disco,
    0,
    null,
  ]);

  assert.match(r.cuerpo, /Salud: FALLO/);
  assert.match(r.cuerpo, /pendientes: no disponible/);
  assert.match(r.cuerpo, /5xx de hoy: 0/);
});

test('sin backup registrado el resumen lo informa y no falla', async () => {
  const r = await invoke(modulo, 'Format-SummaryMail', [
    '2026-12-10T08:00:00',
    'OK',
    { fecha: null, resultado: 'SIN DATOS', fresco: false },
    disco,
    0,
    0,
  ]);

  assert.match(r.cuerpo, /sin backup/i);
});

test('cuenta solo respuestas 5xx del log de api', async () => {
  const log = [
    '2026-12-10 07:00:00 INFO GET /api/consultas 200 12ms',
    '2026-12-10 07:01:00 WARN GET /api/medicos 404 3ms',
    '2026-12-10 07:02:00 ERROR POST /api/consultas 500 40ms',
    '2026-12-10 07:03:00 ERROR GET /api/pacientes status=503',
    '{"nivel":"ERROR","status":502,"ruta":"/api/login"}',
    '2026-12-10 07:04:00 ERROR GET /api/health 502 8ms',
  ].join('\n');

  assert.equal(await invoke(modulo, 'Count-Http5xx', [log]), 4);
  assert.equal(await invoke(modulo, 'Count-Http5xx', ['']), 0);
});

test('el resumen no se repite el mismo dia y se reintenta si fallo el correo', async () => {
  assert.equal(
    await invoke(modulo, 'Test-SummaryAlreadySent', ['2026-12-10T08:00:05', '2026-12-10T09:00:00']),
    true
  );
  assert.equal(
    await invoke(modulo, 'Test-SummaryAlreadySent', ['2026-12-09T08:00:05', '2026-12-10T09:00:00']),
    false
  );
  assert.equal(await invoke(modulo, 'Test-SummaryAlreadySent', [null, '2026-12-10T09:00:00']), false);
});

test('health-check arma un unico resumen diario con SMTP de operacion.json', () => {
  assert.ok(fs.existsSync(scriptPath), 'falta ops/health-check.ps1');
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /estado-backup\.json/);
  assert.match(texto, /Format-SummaryMail/);
  assert.match(texto, /Test-SummaryDue/);
  assert.match(texto, /Test-SummaryAlreadySent/);
  assert.match(texto, /ultimoResumen/);
  assert.match(texto, /summaryTime/);
  assert.match(texto, /compose logs[^\r\n]*\bapi\b/);
  assert.match(texto, /Count-Http5xx/);
  assert.match(texto, /envios_email/);
  assert.match(texto, /PENDIENTE/);
  assert.match(texto, /MYSQL_DATABASE/);
  assert.match(texto, /OPS_SMTP_PASSWORD/);
  assert.match(texto, /Send-OpsMail/);
  assert.match(texto, /'to'/);
});

test('operacion.example.json no guarda la contrasena SMTP', () => {
  const ejemplo = JSON.parse(fs.readFileSync(ejemploPath, 'utf8'));
  assert.equal(ejemplo.mail.password, undefined);
  assert.equal(ejemplo.mail.smtpPassword, undefined);
  assert.ok(ejemplo.mail.to.length > 0, 'el resumen necesita destinatarios en mail.to');
});
