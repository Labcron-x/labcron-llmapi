import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { guardarPrioridad, leerModelos, leerPrioridad, validarPrioridad } from '../../lib/orquestador-prioridad.js';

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
  expect(agentes).toEqual([
    ...['codex', 'agy', 'opencode', 'gemini-cli', 'labcron'].map(id => ({ id, activo: true })),
    { id: 'local', activo: false, razonamiento: 'low' },
  ]);
  expect(fs.existsSync(archivo)).toBe(false);

  const desactivados = agentes.map(agente => ({ ...agente, activo: false }));
  guardarPrioridad(home, desactivados);
  expect(leerPrioridad(home)).toEqual(desactivados);
  expect(fs.readFileSync(archivo, 'utf8')).toBe('ORQ_PRIORIDAD=""\nORQ_DESACTIVADOS="codex agy opencode gemini-cli labcron local"\n'
    + 'LOCAL_RAZONAMIENTO="low"\n');
  if (process.platform !== 'win32') expect(fs.statSync(archivo).mode & 0o777).toBe(0o600);
});

it('conserva los bytes de otras líneas y reconstruye el orden intercalado', () => {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const inicio = Buffer.concat([
    Buffer.from('# comentario '), Buffer.from([0x80, 0xff]),
    Buffer.from('\r\nLABCRON_KEY="fixture # clave"\r\nLOCAL_RAZONAMIENTO="off"\r\n# ORQ_PRIORIDAD="agy"\n'),
  ]);
  const final = '\r\nseleccionar() {\r\n  ORQ_PRIORIDAD="agy"\r\n  printf \'%s\\n\' "$LABCRON_KEY"\r\n}\r\n'
    + 'OTRA_CLAVE=\'inicio\r\nORQ_DESACTIVADOS="codex"\r\nfin\'';
  fs.writeFileSync(archivo, Buffer.concat([inicio, Buffer.from(
    `export ORQ_PRIORIDAD='gemini-cli codex labcron' # comentario existente\r\nORQ_DESACTIVADOS="agy opencode"${final}`,
  )]));
  const inicial = leerPrioridad(home);
  expect(inicial.map(a => a.id)).toEqual(['gemini-cli', 'codex', 'labcron', 'agy', 'opencode', 'local']);
  const [gemini, codex, labcron, agy, opencode, local] = inicial;
  const agentes = [codex, agy, gemini, labcron, opencode, local];
  guardarPrioridad(home, agentes);

  expect(fs.readFileSync(archivo)).toEqual(Buffer.concat([inicio, Buffer.from(
    'export ORQ_PRIORIDAD="codex gemini-cli labcron" # comentario existente # orq-orden=codex agy gemini-cli labcron opencode local\r\n'
    + `ORQ_DESACTIVADOS="agy opencode local"${final}`,
  )]));
  expect(leerPrioridad(home)).toEqual(agentes);
  guardarPrioridad(home, inicial);
  expect(leerPrioridad(home)).toEqual(inicial);
  expect(fs.readFileSync(archivo, 'latin1')).not.toContain('orq-orden');
});

it('agrega local apagado al final de un orden intercalado anterior', () => {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, 'ORQ_PRIORIDAD="codex opencode gemini-cli labcron" # orq-orden=codex agy opencode gemini-cli labcron\n'
    + 'ORQ_DESACTIVADOS="agy"\n');

  expect(leerPrioridad(home)).toEqual([
    ...['codex', 'agy', 'opencode', 'gemini-cli', 'labcron'].map(id => ({ id, activo: id !== 'agy' })),
    { id: 'local', activo: false, razonamiento: 'low' },
  ]);
});

it('mantiene activos a los otros agentes faltantes y guarda local activo con su modelo', () => {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const otrasLineas = '# Conservar\r\nAGY_MODELO="gemini-4-hydrogen-low" # elegido\r\n';
  fs.writeFileSync(archivo, `ORQ_PRIORIDAD="agy"\r\nORQ_DESACTIVADOS="codex"\r\n${otrasLineas}`);

  const inicial = leerPrioridad(home);
  expect(inicial).toEqual([
    ...['agy', 'opencode', 'gemini-cli', 'labcron', 'codex'].map(id => ({ id, activo: id !== 'codex' })),
    { id: 'local', activo: false, razonamiento: 'low' },
  ]);
  const modelo = 'strata/qwen4-35b-a3b-balanced';
  const agentes = [{ id: 'local', activo: true, modelo } as const, ...inicial.slice(0, -1)];
  expect(validarPrioridad(agentes)).toEqual(agentes);
  guardarPrioridad(home, agentes);

  expect(fs.readFileSync(archivo, 'utf8')).toBe('ORQ_PRIORIDAD="local agy opencode gemini-cli labcron"\r\n'
    + `ORQ_DESACTIVADOS="codex"\r\n${otrasLineas}LOCAL_MODELO="${modelo}"\r\n`);
  expect(leerPrioridad(home)).toEqual([{ id: 'local', activo: true, razonamiento: 'low' }, ...inicial.slice(0, -1)]);
  expect(leerModelos(home).local).toBe(modelo);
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
    codex: null, agy: 'gemini-4-hydrogen-low', opencode: null, 'gemini-cli': null, labcron: null, local: null,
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
