// T10: nombre de backup con fecha fija y validacion estricta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { invoke } from './harness.mjs';

const modulo = 'lib/backup-logic.psm1';

test('genera el sello con fecha fija sin Get-Date', async () => {
  const sello = await invoke(modulo, 'Get-BackupStamp', ['2026-12-09T20:00:00']);
  assert.equal(sello, '2026-12-09_2000');
});

test('agrega -2, -3 cuando el nombre ya existe', async () => {
  const existentes = ['2026-12-09_2000', '2026-12-09_2000-2'];
  const sello = await invoke(modulo, 'Get-BackupStamp', ['2026-12-09T20:00:00', '', existentes]);
  assert.equal(sello, '2026-12-09_2000-3');
});

test('acepta un sufijo explicito', async () => {
  const sello = await invoke(modulo, 'Get-BackupStamp', ['2026-12-09T20:00:00', '2']);
  assert.equal(sello, '2026-12-09_2000-2');
});

test('reconoce nombres validos, con o sin sufijo', async () => {
  assert.equal(await invoke(modulo, 'Test-BackupName', ['2026-12-09_2000']), true);
  assert.equal(await invoke(modulo, 'Test-BackupName', ['2026-12-09_2000-2']), true);
});

test('rechaza fechas y horas imposibles', async () => {
  for (const nombre of ['2026-13-40_9999', '2026-02-30_1200', '2026-12-09_2400', 'basura', '2026-12-09_20', '2026-12-09_200000']) {
    assert.equal(await invoke(modulo, 'Test-BackupName', [nombre]), false, nombre);
  }
});

function sello(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

test('la retencion deja los cubos 7 diarios, 4 semanales y 12 mensuales', async () => {
  const diarios = [];
  for (let dia = 3; dia <= 9; dia++) diarios.push(sello(`2026-12-${String(dia).padStart(2, '0')}T20:00:00`));

  const semanales = ['2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'].map((f) => `${f}_2000`);

  const mensuales = [];
  for (let mes = 12; mes >= 1; mes--) {
    const anio = mes === 12 ? 2025 : 2026;
    mensuales.push(`${anio}-${String(mes).padStart(2, '0')}-01_2000`);
  }

  const extra = [
    '2026-12-05_2300', // duplicado del mismo dia (el original del dia queda fuera)
    '2025-06-15_2000', // mas viejo que los 12 meses
    '2024-06-15_2000',
  ];
  const invalidos = ['basura', '2026-13-40_9999'];

  const items = [...diarios, ...semanales, ...mensuales, ...extra, ...invalidos];
  const plan = await invoke(modulo, 'Get-RetentionPlan', [items, '2026-12-09T23:00:00']);

  const conservar = new Set(plan.conservar);
  const borrar = new Set(plan.borrar);

  assert.equal(conservar.size, 23, `conservar: ${conservar.size}`);
  assert.equal(borrar.size, 3, `borrar: ${borrar.size}`);
  assert.ok(borrar.has('2025-06-15_2000'));
  assert.ok(borrar.has('2024-06-15_2000'));
  assert.ok(borrar.has('2026-11-01_2000'), 'Nov ya esta cubierto por el cubo semanal');
  assert.ok(conservar.has('2026-12-05_2300'), 'se conserva el mas nuevo del dia');
  for (const nombre of invalidos) {
    assert.ok(!conservar.has(nombre), `invalido conservado: ${nombre}`);
    assert.ok(!borrar.has(nombre), `invalido borrado: ${nombre}`);
  }
  for (const nombre of conservar) {
    assert.ok(!borrar.has(nombre), `en ambos cubos: ${nombre}`);
  }
});

test('nunca borra el ultimo backup valido', async () => {
  const plan = await invoke(modulo, 'Get-RetentionPlan', [['2020-01-01_1200'], '2026-12-09T23:00:00']);
  assert.deepEqual(plan.borrar, []);
  assert.deepEqual(plan.conservar, ['2020-01-01_1200']);
});

test('un backup de 23 h es fresco y uno de 25 h no', async () => {
  assert.equal(await invoke(modulo, 'Test-BackupFresh', ['2026-12-08T23:00:00', '2026-12-09T22:00:00', 24]), true);
  assert.equal(await invoke(modulo, 'Test-BackupFresh', ['2026-12-08T20:00:00', '2026-12-09T22:00:00', 24]), false);
});

test('sin backup previo no hay frescura', async () => {
  assert.equal(await invoke(modulo, 'Test-BackupFresh', [null, '2026-12-09T22:00:00', 24]), false);
  assert.equal(await invoke(modulo, 'Test-BackupFresh', ['', '2026-12-09T22:00:00', 24]), false);
});
