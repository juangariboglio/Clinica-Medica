// Puente Node -> PowerShell para probar la lógica pura de ops/lib.
// Envía {module, function, args} como JSON base64 a eval.ps1 y devuelve el JSON.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const evalScript = path.join(aqui, 'eval.ps1');

const candidatos = process.env.OPS_PWSH ? [process.env.OPS_PWSH] : ['pwsh', 'powershell'];
let resuelto = null;

function ejecutar(exe, payload) {
  return new Promise((resolve, reject) => {
    const hijo = spawn(
      exe,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', evalScript, '-Payload', payload],
      { windowsHide: true }
    );
    let salida = '';
    let error = '';
    hijo.stdout.setEncoding('utf8');
    hijo.stderr.setEncoding('utf8');
    hijo.stdout.on('data', (dato) => { salida += dato; });
    hijo.stderr.on('data', (dato) => { error += dato; });
    hijo.on('error', reject);
    hijo.on('close', (codigo) => resolve({ codigo, salida, error }));
  });
}

// Invoca una función exportada por un módulo ubicado en ops/<moduleFile>.
// Ejemplo: invoke('lib/backup-logic.psm1', 'Test-BackupName', ['2026-12-09_2000'])
export async function invoke(moduleFile, functionName, args = []) {
  const cuerpo = JSON.stringify({ module: moduleFile.replaceAll('\\', '/'), function: functionName, args });
  const payload = Buffer.from(cuerpo, 'utf8').toString('base64');

  const orden = resuelto ? [resuelto, ...candidatos.filter((c) => c !== resuelto)] : candidatos;
  let ultimoError = null;

  for (const exe of orden) {
    let respuesta;
    try {
      respuesta = await ejecutar(exe, payload);
    } catch (err) {
      ultimoError = err;
      continue; // ejecutable ausente: probar el siguiente
    }

    const texto = respuesta.salida.trim();
    if (!texto) {
      ultimoError = new Error(`sin salida de ${exe}: ${respuesta.error.trim()}`);
      continue;
    }

    let parsed;
    try {
      parsed = JSON.parse(texto);
    } catch {
      ultimoError = new Error(`salida no JSON de ${exe}: ${texto.slice(0, 200)}`);
      continue;
    }

    resuelto = exe;
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    return parsed.result;
  }

  throw ultimoError || new Error('no se encontro PowerShell (pwsh ni powershell)');
}
