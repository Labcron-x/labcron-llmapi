import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

import { esIdModelo, leerModeloPredeterminado, listarModelos, olvidarModelos, parsearAgy, parsearOpencodeVerbose } from '../../lib/orquestador-modelos.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-modelos-'));
  olvidarModelos();
  mocks.strataActivo.mockReturnValue(false);
  mocks.alcanceMotorLocalEncendido.mockReturnValue(null);
  mocks.getModelosLocales.mockResolvedValue([]);
  vi.spyOn(os, 'homedir').mockReturnValue(home);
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

function crearCodexCache(modelos: string[], configToml?: string) {
  const codexDir = path.join(home, '.codex');
  fs.mkdirSync(codexDir, { recursive: true });
  
  const cacheData = {
    models: modelos.map((slug, i) => ({
      slug,
      display_name: `Model ${i + 1}`,
      visibility: 'list',
      supported_reasoning_levels: [
        { effort: 'low' },
        { effort: 'medium' },
        { effort: 'high' },
      ],
    })),
  };
  fs.writeFileSync(path.join(codexDir, 'models_cache.json'), JSON.stringify(cacheData, null, 2));
  
  if (configToml) {
    fs.writeFileSync(path.join(codexDir, 'config.toml'), configToml);
  }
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

it('devuelve modelos de codex desde models_cache.json y config.toml', async () => {
  crearCodexCache(['gpt-6.2-sol', 'gpt-6.1-terra'], `model = "gpt-6.2-sol"\n[profiles.labcron]\nmodel = "auto:smart"\n`);
  const resultado = await listarModelos('codex');
  expect(resultado.modelos).toEqual(['gpt-6.2-sol', 'gpt-6.1-terra']);
  expect(resultado.predeterminadoCli).toBe('gpt-6.2-sol');
  expect(resultado.razonamientos).toBeDefined();
  expect(resultado.razonamientos?.['gpt-6.2-sol']).toContain('low');
  expect(resultado.error).toBeUndefined();
});

it('devuelve error cuando no hay models_cache.json para codex', async () => {
  const resultado = await listarModelos('codex');
  expect(resultado.modelos).toEqual([]);
  expect(resultado.error).toBe('No se encontró ~/.codex/models_cache.json.');
});

it('devuelve las listas fijas y [] con error cuando el CLI no está en el PATH', async () => {
  vi.stubEnv('PATH', '');
  expect(await listarModelos('labcron')).toEqual({
    modelos: ['labcron/auto', 'labcron/auto:fast', 'labcron/auto:balanced', 'labcron/auto:smart', 'labcron/auto:reliable'],
  });
  expect(await listarModelos('gemini-cli')).toEqual({ modelos: [] });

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

it('parsea la salida real de agy agrupando los esfuerzos por familia', () => {
  const salida = fs.readFileSync(path.join(fixtures, 'agy-models.txt'), 'utf8');
  const { modelos, razonamientos } = parsearAgy(salida);
  expect(modelos).toEqual([
    'gemini-4-hydrogen-high',
    'gemini-4-hydrogen-xhigh',
    'gemini-4-hydrogen-medium',
    'gemini-4-hydrogen-low',
  ]);
  expect(razonamientos).toEqual({ 'gemini-4-hydrogen': ['high', 'xhigh', 'medium', 'low'] });
});

it('parsea opencode --verbose con variantes e ignora el bloque JSON roto', () => {
  const salida = fs.readFileSync(path.join(fixtures, 'opencode-models-verbose.txt'), 'utf8');
  const { modelos, razonamientos } = parsearOpencodeVerbose(salida);
  expect(modelos).toEqual(['opencode/big-pickle', 'opencode/deepseek-v4.1-flash-free', 'opencode/roto']);
  expect(razonamientos).toEqual({ 'opencode/deepseek-v4.1-flash-free': ['low', 'high', 'max'] });
});
