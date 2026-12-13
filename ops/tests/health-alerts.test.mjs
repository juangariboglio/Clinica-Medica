// T24: alertas por correo, reenvio, recuperacion y estado (RF-11..13, 15).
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

const estadoBase = { fallos: 2, alertaActiva: false, ultimoCorreo: null };
const decisionAlerta = {
  accion: 'alertar',
  nuevoEstado: { fallos: 3, alertaActiva: true, ultimoCorreo: '2026-12-09T08:10:00' },
};

test('la alerta incluye hora, componentes y el ultimo error de cada uno', async () => {
  const r = await invoke(modulo, 'Format-AlertMail', [
    'alertar',
    '2026-12-09T08:10:00',
    ['health: DOWN (timeout)', 'api: exited', 'disco: 12,5% libre (<15%)'],
  ]);

  assert.match(r.asunto, /ALERTA/i);
  assert.match(r.cuerpo, /2026-12-09 08:10/);
  assert.match(r.cuerpo, /health: DOWN \(timeout\)/);
  assert.match(r.cuerpo, /api: exited/);
  assert.match(r.cuerpo, /disco: 12,5% libre/);
});

test('el reenvio y la recuperacion tienen asuntos y cuerpos distintos', async () => {
  const reenvio = await invoke(modulo, 'Format-AlertMail', [
    'reenviar',
    '2026-12-09T14:10:00',
    ['api: exited'],
  ]);
  assert.match(reenvio.asunto, /RECORDATORIO/i);
  assert.match(reenvio.cuerpo, /api: exited/);

  const recuperado = await invoke(modulo, 'Format-AlertMail', [
    'recuperar',
    '2026-12-09T15:00:00',
    [],
  ]);
  assert.match(recuperado.asunto, /RECUPERAD/i);
  assert.match(recuperado.cuerpo, /2026-12-09 15:00/);
});
test('si el correo falla se conserva el estado anterior para reintentar', async () => {
  const fallo = await invoke(modulo, 'Resolve-AlertState', [estadoBase, decisionAlerta, false]);
  assert.equal(fallo.fallos, 2);
  assert.equal(fallo.alertaActiva, false);
  assert.equal(fallo.ultimoCorreo, null);

  const exito = await invoke(modulo, 'Resolve-AlertState', [estadoBase, decisionAlerta, true]);
  assert.equal(exito.fallos, 3);
  assert.equal(exito.alertaActiva, true);
  assert.equal(exito.ultimoCorreo, '2026-12-09T08:10:00');

  const sinCorreo = await invoke(modulo, 'Resolve-AlertState', [
    estadoBase,
    { accion: 'ninguna', nuevoEstado: { fallos: 0, alertaActiva: false, ultimoCorreo: null } },
    false,
  ]);
  assert.equal(sinCorreo.fallos, 0);
});

test('health-check guarda estado y envia alertas sin bloquear el chequeo', () => {
  assert.ok(fs.existsSync(scriptPath), 'falta ops/health-check.ps1');
  const texto = fs.readFileSync(scriptPath, 'utf8');

  assert.match(texto, /estado-salud\.json/);
  assert.match(texto, /Read-StateJson/);
  assert.match(texto, /Write-StateJson/);
  assert.match(texto, /Get-NextAlertState/);
  assert.match(texto, /Resolve-AlertState/);
  assert.match(texto, /Format-AlertMail/);
  assert.match(texto, /Send-OpsAlert/);
  assert.match(texto, /Send-MailMessage/);
  assert.match(texto, /OPS_SMTP_PASSWORD/);
  assert.match(texto, /alertTo/);
  assert.match(texto, /smtpHost/);
  assert.match(texto, /smtpPort/);
  assert.match(texto, /useStartTls/);
  assert.match(texto, /\$decision\.accion/);
  assert.match(texto, /catch[\s\S]*Write-OpsLog/);
  assert.match(texto, /exit\s+0/);
});
