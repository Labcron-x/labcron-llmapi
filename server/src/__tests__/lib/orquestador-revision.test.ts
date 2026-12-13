import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { leerAgotados, parsearRevision, quitarAgotado } from '../../lib/orquestador-revision.js';

let home: string;
let dir: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'revision-'));
  dir = path.join(home, '.local', 'share', 'orquestar-agentes', 'agotados');
  fs.mkdirSync(dir, { recursive: true });
  delete process.env.ORQ_AGOTADOS;
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

it('lista los agentes agotados vigentes, ordenados, e ignora vencidos y desconocidos', () => {
  const ahora = 1_800_000_000_000;
  fs.writeFileSync(path.join(dir, 'agy'), String(ahora / 1000 + 7200));
  fs.writeFileSync(path.join(dir, 'codex'), `${ahora / 1000 + 60}\n`);
  fs.writeFileSync(path.join(dir, 'opencode'), String(ahora / 1000 - 10));
  fs.writeFileSync(path.join(dir, 'otro'), String(ahora / 1000 + 100));
  fs.writeFileSync(path.join(dir, 'labcron'), 'basura');
  expect(leerAgotados(home, ahora)).toEqual([
    { agente: 'codex', hasta: ahora + 60_000 },
    { agente: 'agy', hasta: ahora + 7_200_000 },
  ]);
});

it('sin carpeta de agotados devuelve una lista vacía', () => {
  fs.rmSync(dir, { recursive: true });
  expect(leerAgotados(home)).toEqual([]);
});

it('quita la marca de un agente conocido y rechaza nombres desconocidos', () => {
  fs.writeFileSync(path.join(dir, 'agy'), String(Math.floor(Date.now() / 1000) + 3600));
  expect(quitarAgotado(home, 'agy')).toBe(true);
  expect(fs.existsSync(path.join(dir, 'agy'))).toBe(false);
  expect(quitarAgotado(home, 'agy')).toBe(true);
  expect(quitarAgotado(home, '../config')).toBe(false);
});

it('lee las filas de revisar.sh --tsv y descarta lo que no es una fila', () => {
  const salida = [
    '✔\tConfiguración\t/c/Users/x/.config/orquestar-agentes/config\t0',
    '!\tCopia T1\tya integrada, sigue en disco\t1',
    '✘\tRouter compilado\tcompilado abc ≠ código def → orq labcron-llm actualizar\t0',
    '  ✔  Configuración   salida vieja sin tabuladores',
    '',
  ].join('\r\n');
  expect(parsearRevision(salida)).toEqual([
    { estado: 'ok', nombre: 'Configuración', detalle: '/c/Users/x/.config/orquestar-agentes/config', arreglable: false },
    { estado: 'aviso', nombre: 'Copia T1', detalle: 'ya integrada, sigue en disco', arreglable: true },
    { estado: 'falla', nombre: 'Router compilado', detalle: 'compilado abc ≠ código def → orq labcron-llm actualizar', arreglable: false },
  ]);
});
