import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  strataActivo: vi.fn(() => false),
  alcanceMotorLocalEncendido: vi.fn<() => string | null>(() => null),
  getModelosLocales: vi.fn<() => Promise<{ id: string; estado: string }[]>>(async () => []),
}));

vi.mock('../../services/motor-strata.js', () => ({ strataActivo: mocks.strataActivo }));
vi.mock('../../services/motor-local.js', () => ({
  alcanceMotorLocalEncendido: mocks.alcanceMotorLocalEncendido,
  getModelosLocales: mocks.getModelosLocales,
}));

import { esIdModelo, leerModeloPredeterminado, listarModelos, olvidarModelos } from '../../lib/orquestador-modelos.js';

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-modelos-'));
  olvidarModelos();
  mocks.strataActivo.mockReturnValue(false);
  mocks.alcanceMotorLocalEncendido.mockReturnValue(null);
  mocks.getModelosLocales.mockResolvedValue([]);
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
  skill('local', 'MODELO_DEF=${LOCAL_MODELO:-strata/auto}\n');
  expect(leerModeloPredeterminado(home, 'agy')).toBe('gemini-4-hydrogen-medium');
  expect(leerModeloPredeterminado(home, 'gemini-cli')).toBeNull();
  expect(leerModeloPredeterminado(home, 'codex')).toBeNull();
  expect(leerModeloPredeterminado(home, 'local')).toBe('strata/auto');
});

it('devuelve las listas fijas y [] con error cuando el CLI no está en el PATH', async () => {
  expect(await listarModelos('codex')).toEqual({ modelos: ['@low', '@medium', '@high', '@xhigh'] });
  expect(await listarModelos('labcron')).toEqual({
    modelos: ['labcron/auto', 'labcron/auto:fast', 'labcron/auto:balanced', 'labcron/auto:smart', 'labcron/auto:reliable'],
  });
  expect(await listarModelos('gemini-cli')).toEqual({ modelos: [] });

  vi.stubEnv('PATH', '');
  expect(esIdModelo('local')).toBe(true);
  const sinCli = await listarModelos('opencode');
  expect(sinCli.modelos).toEqual([]);
  expect(typeof sinCli.error).toBe('string');
});

it('lista modelos de local según el motor encendido sin usar caché', async () => {
  const modelosStrata = [
    'strata/auto',
    'strata/qwen4-35b-a3b-compact',
    'strata/qwen4-35b-a3b-balanced',
    'strata/qwen4-35b-a3b-ultra',
  ];
  mocks.getModelosLocales.mockResolvedValue([
    { id: 'org/cargado:Q4_K_M', estado: 'cargado' },
    { id: 'org/descargado:Q8_0', estado: 'descargado' },
    { id: 'org/no:Q4_K_M', estado: 'no' },
    { id: 'org/descargando:Q4_K_M', estado: 'descargando' },
    { id: 'org/incompleto:Q4_K_M', estado: 'incompleto' },
    { id: 'org/error:Q4_K_M', estado: 'error' },
  ]);

  mocks.strataActivo.mockReturnValue(true);
  expect(await listarModelos('local')).toEqual({
    modelos: ['local/auto', ...modelosStrata],
  });

  mocks.strataActivo.mockReturnValue(false);
  mocks.alcanceMotorLocalEncendido.mockReturnValue('local-127.0.0.1:8080');
  expect(await listarModelos('local')).toEqual({
    modelos: ['local/auto', 'llamacpp/org/cargado:Q4_K_M', 'llamacpp/org/descargado:Q8_0'],
  });

  mocks.alcanceMotorLocalEncendido.mockReturnValue(null);
  expect(await listarModelos('local')).toEqual({
    modelos: ['local/auto', ...modelosStrata, 'llamacpp/org/cargado:Q4_K_M', 'llamacpp/org/descargado:Q8_0'],
  });
});

it('devuelve lista sin llamacpp/* y campo error si getModelosLocales falla', async () => {
  mocks.strataActivo.mockReturnValue(false);
  mocks.alcanceMotorLocalEncendido.mockReturnValue('local-127.0.0.1:8080');
  mocks.getModelosLocales.mockRejectedValue(new Error('llama.cpp no responde'));

  expect(await listarModelos('local')).toEqual({
    modelos: ['local/auto'],
    error: 'llama.cpp no responde',
  });

  mocks.alcanceMotorLocalEncendido.mockReturnValue(null);
  expect(await listarModelos('local')).toEqual({
    modelos: [
      'local/auto',
      'strata/auto',
      'strata/qwen4-35b-a3b-compact',
      'strata/qwen4-35b-a3b-balanced',
      'strata/qwen4-35b-a3b-ultra',
    ],
    error: 'llama.cpp no responde',
  });
});
