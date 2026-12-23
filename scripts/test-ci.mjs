import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import process from 'node:process';

const excluidos = new Set(['harness.test.mjs', 'smoke.test.mjs', 'modulos.smoke.test.mjs']);
const archivos = (await readdir(new URL('../test/', import.meta.url)))
  .filter(nombre => nombre.endsWith('.test.mjs') && !excluidos.has(nombre))
  .sort()
  .map(nombre => join('test', nombre));

const proceso = spawn(process.execPath, ['--test', '--test-force-exit', ...archivos], {
  stdio: 'inherit',
  shell: false
});
proceso.on('exit', codigo => process.exit(codigo ?? 1));
