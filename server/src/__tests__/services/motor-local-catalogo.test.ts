import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, initDb, setSetting } from '../../db/index.js';
import { detectarHardware, getCatalogoLocal, memoriaUtilizableLocal } from '../../services/motor-local.js';

const execFile = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async importar => ({
  ...(await importar<typeof import('node:child_process')>()), execFile,
}));

const qwen = 'unsloth/Qwen4-35B-A3B-GGUF';
const mb = 1024 ** 2;

describe('encaje del catálogo local', () => {
  let cache: string;
  let ahora = Date.now();

  beforeEach(() => {
    initDb(':memory:');
    cache = mkdtempSync(path.join(os.tmpdir(), 'motor-local-catalogo-'));
    setSetting('motor_local_carpeta', cache);
    ahora += 10 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(ahora);
    vi.spyOn(os, 'platform').mockReturnValue('win32');
    vi.spyOn(os, 'arch').mockReturnValue('x64');
  });

  afterEach(() => {
    getDb().close();
    rmSync(cache, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it.each([
    { vram: 8192, ram: 16384, util: 20480, encajes: ['no', 'no', 'justo', 'si'], elegida: 'UD-IQ2_XXS' },
    { vram: 6144, ram: 16384, util: 18432, encajes: ['no', 'no', 'justo', 'si'], elegida: 'UD-IQ2_XXS' },
    { vram: 0, ram: 8192, util: 4096, encajes: ['no', 'no', 'no', 'no'], elegida: null },
    { vram: 0, ram: 18432, util: 14336, encajes: ['no', 'no', 'no', 'justo'], elegida: 'UD-IQ2_XXS' },
    { vram: 0, ram: 32768, util: 28672, encajes: ['justo', 'si', 'si', 'si'], elegida: 'UD-IQ4_XS' },
  ])('recomienda Qwen4 con $vram MB de VRAM y $ram MB de RAM', async ({ vram, ram, util, encajes, elegida }) => {
    vi.spyOn(os, 'totalmem').mockReturnValue(ram * mb);
    execFile.mockImplementation((programa: string, _args: string[], _opciones: unknown, responder: (
      error: null, resultado: { stdout: string; stderr: string },
    ) => void) => {
      const stdout = programa === 'nvidia-smi' && vram ? `NVIDIA, ${vram}, 581.01` : 'null';
      responder(null, { stdout, stderr: '' });
    });
    const hardware = await detectarHardware();
    expect(memoriaUtilizableLocal(hardware, true)).toBe(util);
    expect(memoriaUtilizableLocal(hardware)).toBe(vram ? vram + ram * 0.25 : ram * 0.6);

    const catalogo = await getCatalogoLocal();
    const variantes = catalogo.filter(modelo => modelo.id.startsWith(qwen + ':'));
    expect(variantes.map(modelo => modelo.encaja)).toEqual(encajes);
    expect(variantes.filter(modelo => modelo.paraTuPc).map(modelo => modelo.id)).toEqual(
      elegida ? [`${qwen}:${elegida}`] : [],
    );
    expect(catalogo.find(modelo => modelo.id === 'unsloth/gemma-4-31B-it-GGUF:UD-Q4_K_XL')).toMatchObject({
      encaja: 'no', paraTuPc: false,
    });
  });

  it('cuenta la memoria unificada de Mac una sola vez', async () => {
    vi.mocked(os.platform).mockReturnValue('darwin');
    vi.mocked(os.arch).mockReturnValue('arm64');
    vi.spyOn(os, 'totalmem').mockReturnValue(16384 * mb);
    const hardware = await detectarHardware();
    expect(hardware.gpus[0].vramMb).toBe(16384);
    expect(memoriaUtilizableLocal(hardware, true)).toBe(12288);
    expect(memoriaUtilizableLocal(hardware)).toBe(12288);
  });
});
