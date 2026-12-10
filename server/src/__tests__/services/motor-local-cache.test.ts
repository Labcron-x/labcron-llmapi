import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, initDb, setSetting } from '../../db/index.js';
import { actualizarAjustesLocal, getAjustesLocal, getModelosLocales } from '../../services/motor-local.js';

describe('motor local apagado', () => {
  let cache: string;

  beforeEach(() => {
    initDb(':memory:');
    cache = mkdtempSync(path.join(os.tmpdir(), 'motor-local-cache-'));
    setSetting('motor_local_carpeta', cache);
  });

  afterEach(() => {
    getDb().close();
    rmSync(cache, { recursive: true, force: true });
  });

  it('lista una vez los GGUF completos por repo y cuant y detecta visión en el snapshot', async () => {
    function archivo(relativa: string, contenido = '') {
      const ruta = path.join(cache, relativa);
      mkdirSync(path.dirname(ruta), { recursive: true });
      writeFileSync(ruta, contenido);
    }

    const qwen = 'models--unsloth--Qwen3.5-9B-GGUF';
    archivo(`${qwen}/snapshots/sha/Qwen3.5-9B-Q4_K_M.gguf`);
    archivo(`${qwen}/snapshots/sha/mmproj-BF16.gguf`);
    archivo(`${qwen}/snapshots/sha-anterior/Qwen3.5-9B-Q4_K_M.gguf`);
    archivo(`${qwen}/snapshots/sha-anterior/Qwen3.5-9B-Q8_0.gguf`);
    archivo('models--ggml-org--gpt-oss-20b-GGUF/snapshots/sha/gpt-oss-20b-MXFP4.gguf');
    archivo('models--ggml-org--NVIDIA-Nemotron-3.5-Lightning-30B-A3B-GGUF/snapshots/sha/Nemotron-Q4_0.gguf');
    const coder = 'models--ggml-org--Qwen3-Coder-30B-A3B-Instruct-GGUF/snapshots/sha';
    archivo(`${coder}/Q4_K_M/coder-Q4_K_M-00001-of-00002.gguf`);
    archivo(`${coder}/Q4_K_M/coder-Q4_K_M-00002-of-00002.gguf`);
    archivo(`${coder}/coder-Q6_K-00001-of-00002.gguf`);
    archivo(`${coder}/coder-Q5_K_M.gguf`);
    archivo('.locks/models--ggml-org--otro/snapshots/sha/otro-Q4_0.gguf');
    archivo('unfinished-downloads.json', JSON.stringify({ downloads: [{
      model: 'ggml-org/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q5_K_M', sidecars: ['mmproj'], partials: [],
    }] }));

    const esperado = (id: string, vision = false) => ({ id, estado: 'descargado', progreso: null, vision, error: null });
    const modelos = await getModelosLocales();
    expect(modelos).toEqual(expect.arrayContaining([
      esperado('unsloth/Qwen3.5-9B-GGUF:Q4_K_M', true),
      esperado('unsloth/Qwen3.5-9B-GGUF:Q8_0'),
      esperado('ggml-org/gpt-oss-20b-GGUF:MXFP4'),
      esperado('ggml-org/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-GGUF:Q4_0'),
      esperado('ggml-org/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q4_K_M'),
    ]));
    expect(modelos).toHaveLength(5);
  });

  it('desactiva autoarranque y router por defecto y respeta ambos ajustes guardados', async () => {
    expect(getAjustesLocal()).toEqual({ autoArranque: false, contexto: 8192, enRouter: false, modelo: null, razonamiento: 'low' });
    await actualizarAjustesLocal({ autoArranque: true, enRouter: true });
    expect(getAjustesLocal()).toEqual({ autoArranque: true, contexto: 8192, enRouter: true, modelo: null, razonamiento: 'low' });
    await actualizarAjustesLocal({ autoArranque: false, enRouter: false });
    expect(getAjustesLocal()).toEqual({ autoArranque: false, contexto: 8192, enRouter: false, modelo: null, razonamiento: 'low' });
  });
});
