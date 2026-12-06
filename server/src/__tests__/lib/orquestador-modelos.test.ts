import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { leerModeloPredeterminado, listarModelos, olvidarModelos } from '../../lib/orquestador-modelos.js';

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-modelos-'));
  olvidarModelos();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(home, { recursive: true, force: true });
});

function skill(id: string, contenido: string) {
  const archivo = path.join(home, '.claude', 'skills', 'orquestar-agentes', 'agentes', `${id}.sh`);
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, contenido);
}

it('lee el MODELO_DEF de la skill como texto y devuelve null si no puede', () => {
  skill('agy', 'MODELO_DEF=${AGY_MODELO:-gemini-4-hydrogen-medium}\n');
  skill('gemini-cli', 'MODELO_DEF=${GEMINI_CLI_MODELO:-}\n');
  expect(leerModeloPredeterminado(home, 'agy')).toBe('gemini-4-hydrogen-medium');
  expect(leerModeloPredeterminado(home, 'gemini-cli')).toBeNull();
  expect(leerModeloPredeterminado(home, 'codex')).toBeNull();
});

it('devuelve las listas fijas y [] con error cuando el CLI no está en el PATH', async () => {
  expect(await listarModelos('codex')).toEqual({ modelos: ['@low', '@medium', '@high', '@xhigh'] });
  expect(await listarModelos('labcron')).toEqual({
    modelos: ['labcron/auto', 'labcron/auto:fast', 'labcron/auto:balanced', 'labcron/auto:smart', 'labcron/auto:reliable'],
  });
  expect(await listarModelos('gemini-cli')).toEqual({ modelos: [] });

  vi.stubEnv('PATH', '');
  const sinCli = await listarModelos('opencode');
  expect(sinCli.modelos).toEqual([]);
  expect(typeof sinCli.error).toBe('string');
});
