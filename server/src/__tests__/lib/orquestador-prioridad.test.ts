import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { guardarPrioridad, leerModelos, leerPrioridad } from '../../lib/orquestador-prioridad.js';

let home: string;
let archivo: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-prioridad-'));
  archivo = path.join(home, '.config', 'orquestar-agentes', 'config');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

it('devuelve el orden por defecto y permite guardar todos los agentes desactivados', () => {
  const agentes = leerPrioridad(home);
  expect(agentes).toEqual(['codex', 'agy', 'opencode', 'gemini-cli', 'labcron'].map(id => ({ id, activo: true })));
  expect(fs.existsSync(archivo)).toBe(false);

  const desactivados = agentes.map(agente => ({ ...agente, activo: false }));
  guardarPrioridad(home, desactivados);
  expect(leerPrioridad(home)).toEqual(desactivados);
  expect(fs.readFileSync(archivo, 'utf8')).toBe('ORQ_PRIORIDAD=""\nORQ_DESACTIVADOS="codex agy opencode gemini-cli labcron"\n');
  if (process.platform !== 'win32') expect(fs.statSync(archivo).mode & 0o777).toBe(0o600);
});

it('conserva los bytes de otras líneas y reconstruye el orden intercalado', () => {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const inicio = Buffer.concat([
    Buffer.from('# comentario '), Buffer.from([0x80, 0xff]),
    Buffer.from('\r\nLABCRON_KEY="fixture # clave"\r\n# ORQ_PRIORIDAD="agy"\n'),
  ]);
  const final = '\r\nseleccionar() {\r\n  ORQ_PRIORIDAD="agy"\r\n  printf \'%s\\n\' "$LABCRON_KEY"\r\n}\r\n'
    + 'OTRA_CLAVE=\'inicio\r\nORQ_DESACTIVADOS="codex"\r\nfin\'';
  fs.writeFileSync(archivo, Buffer.concat([inicio, Buffer.from(
    `export ORQ_PRIORIDAD='gemini-cli codex labcron' # comentario existente\r\nORQ_DESACTIVADOS="agy opencode"${final}`,
  )]));
  const inicial = leerPrioridad(home);
  expect(inicial.map(a => a.id)).toEqual(['gemini-cli', 'codex', 'labcron', 'agy', 'opencode']);
  const [gemini, codex, labcron, agy, opencode] = inicial;
  const agentes = [codex, agy, gemini, labcron, opencode];
  guardarPrioridad(home, agentes);

  expect(fs.readFileSync(archivo)).toEqual(Buffer.concat([inicio, Buffer.from(
    'export ORQ_PRIORIDAD="codex gemini-cli labcron" # comentario existente # orq-orden=codex agy gemini-cli labcron opencode\r\n'
    + `ORQ_DESACTIVADOS="agy opencode"${final}`,
  )]));
  expect(leerPrioridad(home)).toEqual(agentes);
  guardarPrioridad(home, inicial);
  expect(leerPrioridad(home)).toEqual(inicial);
  expect(fs.readFileSync(archivo, 'latin1')).not.toContain('orq-orden');
});

it('lee, escribe y vacía el modelo de un agente sin tocar funciones ni comentarios', () => {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, [
    '# comentario',
    'AGY_MODELO="gemini-4-hydrogen-low" # elegido',
    'tarea() {',
    '  AGY_MODELO="dentro"',
    '}',
    'LABCRON_KEY="k"',
    '',
  ].join('\r\n'));
  expect(leerModelos(home)).toEqual({
    codex: null, agy: 'gemini-4-hydrogen-low', opencode: null, 'gemini-cli': null, labcron: null,
  });

  const cambiados = leerPrioridad(home).map(agente => ({
    ...agente, modelo: agente.id === 'agy' ? 'gemini-4-hydrogen-high' : null,
  }));
  guardarPrioridad(home, cambiados);
  const texto = fs.readFileSync(archivo, 'utf8');
  expect(texto).toContain('AGY_MODELO="gemini-4-hydrogen-high" # elegido');
  expect(texto).toContain('  AGY_MODELO="dentro"');
  expect(texto).toContain('tarea() {');
  expect(texto).toContain('LABCRON_KEY="k"');
  expect(leerModelos(home).agy).toBe('gemini-4-hydrogen-high');

  const vaciados = leerPrioridad(home).map(agente => ({
    ...agente, modelo: agente.id === 'agy' ? '' : undefined,
  }));
  guardarPrioridad(home, vaciados);
  expect(fs.readFileSync(archivo, 'utf8')).toContain('# AGY_MODELO="gemini-4-hydrogen-high" # elegido');
  expect(leerModelos(home).agy).toBeNull();
});

it('mantiene el archivo anterior si falla el renombrado', () => {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, 'LABCRON_KEY=fixture');
  vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('No se pudo renombrar'); });

  expect(() => guardarPrioridad(home, leerPrioridad(home))).toThrow('No se pudo renombrar');
  expect(fs.readFileSync(archivo, 'utf8')).toBe('LABCRON_KEY=fixture');
  expect(fs.readdirSync(path.dirname(archivo))).toEqual(['config']);
});
