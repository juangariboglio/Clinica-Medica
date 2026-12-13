// T26: plan de tareas programadas e idempotencia con schtasks (RF-1, 10, 14, 23; RNF-9).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './harness.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const modulo = 'lib/common.psm1';
const installPath = path.join(raiz, 'ops', 'install-tasks.ps1');
const commonPath = path.join(raiz, 'ops', 'lib', 'common.psm1');
const opsRoot = 'C:\\Clinica\\ops';

test('el plan registra backup, health, rotacion y resumen', async () => {
  const plan = await invoke(modulo, 'Get-OpsTaskPlan', [opsRoot, '20:00', '08:00']);
  assert.equal(plan.length, 4);
  assert.deepEqual(
    plan.map((t) => t.nombre),
    [
      'ClinicaMedica\\Backup',
      'ClinicaMedica\\Health',
      'ClinicaMedica\\LogRotation',
      'ClinicaMedica\\Summary',
    ]
  );

  const porNombre = Object.fromEntries(plan.map((t) => [t.nombre, t]));
  assert.equal(porNombre['ClinicaMedica\\Backup'].script, 'C:\\Clinica\\ops\\backup.ps1');
  assert.match(porNombre['ClinicaMedica\\Backup'].script, /backup\.ps1$/);
  assert.equal(porNombre['ClinicaMedica\\Backup'].frecuencia, 'daily');
  assert.equal(porNombre['ClinicaMedica\\Backup'].hora, '20:00');

  assert.match(porNombre['ClinicaMedica\\Health'].script, /health-check\.ps1$/);
  assert.equal(porNombre['ClinicaMedica\\Health'].frecuencia, 'minute');
  assert.equal(porNombre['ClinicaMedica\\Health'].intervaloMinutos, 5);

  assert.match(porNombre['ClinicaMedica\\LogRotation'].script, /log-rotate\.ps1$/);
  assert.equal(porNombre['ClinicaMedica\\LogRotation'].frecuencia, 'daily');

  assert.match(porNombre['ClinicaMedica\\Summary'].script, /health-check\.ps1$/);
  assert.equal(porNombre['ClinicaMedica\\Summary'].frecuencia, 'daily');
  assert.equal(porNombre['ClinicaMedica\\Summary'].hora, '08:00');
});

test('respeta los horarios configurados y usa valores por defecto si faltan', async () => {
  const plan = await invoke(modulo, 'Get-OpsTaskPlan', [opsRoot, '21:30', '07:45']);
  const porNombre = Object.fromEntries(plan.map((t) => [t.nombre, t]));
  assert.equal(porNombre['ClinicaMedica\\Backup'].hora, '21:30');
  assert.equal(porNombre['ClinicaMedica\\Summary'].hora, '07:45');

  const defecto = await invoke(modulo, 'Get-OpsTaskPlan', [opsRoot, '', '']);
  const porDefecto = Object.fromEntries(defecto.map((t) => [t.nombre, t]));
  assert.equal(porDefecto['ClinicaMedica\\Backup'].hora, '20:00');
  assert.equal(porDefecto['ClinicaMedica\\Summary'].hora, '08:00');
});

test('cada tarea se crea con /Create /F y ejecuta PowerShell sobre el script', async () => {
  const plan = await invoke(modulo, 'Get-OpsTaskPlan', [opsRoot, '20:00', '08:00']);
  const lineas = await Promise.all(plan.map((t) => invoke(modulo, 'Get-SchTasksCommandLine', [t])));

  for (const [i, linea] of lineas.entries()) {
    assert.match(linea, /^\/Create \/F /, 'debe ser idempotente');
    assert.match(linea, /\/TN "ClinicaMedica\\/);
    assert.match(linea, /\/TR "powershell\.exe .*-File \\".+\.ps1\\""/);
    assert.match(linea, /\/RU SYSTEM \/RL HIGHEST$/);
    assert.ok(
      linea.includes(`/TN "${plan[i].nombre}"`),
      `la tarea ${plan[i].nombre} debe coincidir con su /TN`
    );
  }

  const backup = lineas.find((l) => l.includes('Backup'));
  assert.match(backup, /\/SC DAILY \/ST 20:00 /);

  const health = lineas.find((l) => l.includes('ClinicaMedica\\Health'));
  assert.match(health, /\/SC MINUTE \/MO 5 \/ST 00:02 /);
  assert.match(health, /health-check\.ps1/);
});

test('install-tasks usa el plan y no duplica tareas al ejecutarse dos veces', () => {
  assert.ok(fs.existsSync(installPath), 'falta ops/install-tasks.ps1');
  const script = fs.readFileSync(installPath, 'utf8');
  const comun = fs.readFileSync(commonPath, 'utf8');
  const todo = script + '\n' + comun;

  assert.match(script, /Get-OpsTaskPlan/);
  assert.match(script, /Get-SchTasksCommandLine/);
  assert.match(script, /schtasks/);
  assert.match(script, /Start-Process/);
  assert.match(script, /-Wait/);
  assert.match(script, /operacion\.json/);
  assert.match(script, /backupTime/);
  assert.match(script, /summaryTime/);
  assert.match(script, /exit\s+0/);
  assert.match(script, /exit\s+1/);
  assert.match(todo, /\/Create \/F/);
});
