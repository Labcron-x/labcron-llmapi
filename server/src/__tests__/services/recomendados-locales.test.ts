import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const internet = vi.fn<typeof fetch>();
const fsMock = vi.hoisted(() => ({
  mkdir: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));

const mockBuscarArchivosLocal = vi.fn();
const mockDetectarHardware = vi.fn();
const mockGetCatalogoLocal = vi.fn();
const mockGetModelosLocales = vi.fn();
const mockMemoriaUtilizableLocal = vi.fn();

vi.mock('../../services/motor-local.js', async importar => ({
  idLlamaCpp: (await importar<typeof import('../../services/motor-local.js')>()).idLlamaCpp,
  buscarArchivosLocal: (...args: unknown[]) => mockBuscarArchivosLocal(...args),
  detectarHardware: (...args: unknown[]) => mockDetectarHardware(...args),
  getCatalogoLocal: (...args: unknown[]) => mockGetCatalogoLocal(...args),
  getModelosLocales: (...args: unknown[]) => mockGetModelosLocales(...args),
  memoriaUtilizableLocal: (...args: unknown[]) => mockMemoriaUtilizableLocal(...args),
  backendSugerido: () => 'cpu',
  calcularEncaje: (ramMinMb: number, memoriaUtilizableMb: number) =>
    ramMinMb <= memoriaUtilizableMb * 0.8 ? 'si' : ramMinMb <= memoriaUtilizableMb ? 'justo' : 'no',
}));

vi.mock('node:fs/promises', async importar => ({
  ...(await importar<typeof import('node:fs/promises')>()),
  mkdir: fsMock.mkdir,
  readFile: fsMock.readFile,
  writeFile: fsMock.writeFile,
}));

vi.mock('../../db/index.js', () => ({
  getDb: () => ({ prepare: () => ({ get: () => undefined, all: () => [] }), transaction: (fn: () => void) => fn, close: () => undefined }),
  getSetting: () => undefined,
  setSetting: () => undefined,
}));

vi.mock('../../lib/endpoint-scope.js', () => ({
  endpointScopeForBaseUrl: () => 'test-scope',
}));

function respuestaHF(modelos: any[]) {
  return new Response(JSON.stringify(modelos), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function simularAutores(modelos: any[]) {
  internet.mockImplementation(async input => {
    const autor = new URL(String(input)).searchParams.get('author');
    return respuestaHF(modelos.filter(modelo => modelo.id.startsWith(`${autor}/`)));
  });
}

describe('recomendados-locales', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('fetch', internet);
    internet.mockReset();
    mockBuscarArchivosLocal.mockReset();
    fsMock.mkdir.mockReset().mockResolvedValue(undefined);
    fsMock.readFile.mockReset().mockRejectedValue(new Error('ENOENT'));
    fsMock.writeFile.mockReset().mockResolvedValue(undefined);
    mockDetectarHardware.mockResolvedValue({
      ramTotalMb: 16384, ramLibreMb: 8192, cpuNucleos: 8,
      gpus: [{ nombre: 'RTX 4060', vramMb: 8192, tipo: 'nvidia' }],
    });
    mockGetModelosLocales.mockResolvedValue([]);
    mockMemoriaUtilizableLocal.mockReturnValue(5000);
    mockGetCatalogoLocal.mockResolvedValue([
      { id: 'ggml-org/Qwen3.5-0.8B-GGUF:Q4_0', ramMinMb: 1802, nombre: 'Qwen3.5 0.8B' },
      { id: 'unsloth/Qwen3.5-2B-GGUF:Q4_K_M', ramMinMb: 3255, nombre: 'Qwen3.5 2B' },
    ]);
    mockBuscarArchivosLocal.mockResolvedValue([
      { id: 'repo/Q4_K_M', quant: 'Q4_K_M', tamanoMb: 2048 },
      { id: 'repo/Q4_0', quant: 'Q4_0', tamanoMb: 1800 },
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function hfModelo(id: string, overrides: Record<string, unknown> = {}) {
    return {
      id,
      pipeline_tag: 'text-generation',
      gguf: { chat_template: '{{prompt}} tools {{end}}', context_length: 16384 },
      downloads: 100,
      likes: 10,
      created_at: new Date().toISOString(),
      trendingScore: 100,
      ...overrides,
    };
  }

  it('filtra modelos sin tools, viejos y sin quant', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');

    const modelos = [
      hfModelo('ggml-org/ModeloSinTools-GGUF', {
        gguf: { chat_template: '{{prompt}} sin tools', context_length: 4096 },
      }),
      hfModelo('ggml-org/ModeloViejo-GGUF', {
        created_at: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString(),
      }),
      hfModelo('ggml-org/ModeloOk-GGUF'),
    ];

    simularAutores(modelos);
    mockBuscarArchivosLocal.mockImplementation((repo: string) => {
      if (repo.includes('ModeloSinTools')) return Promise.resolve([]);
      return Promise.resolve([{ quant: 'Q4_K_M', tamanoMb: 2048, id: repo + ':Q4_K_M' }]);
    });

    const result = await getRecomendadosLocal({ forzar: true });
    const ids = result.modelos.map(m => m.id);
    expect(ids).toContain('ggml-org/ModeloOk-GGUF:Q4_K_M');
    expect(ids).not.toContain('ggml-org/ModeloViejo-GGUF');
    expect(ids).not.toContain('ggml-org/ModeloSinTools-GGUF');
  });

  it('consulta trendingScore y ordena con ese campo cuando está disponible', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');
    const modelos = [
      hfModelo('ggml-org/TendenciaBaja-GGUF', { trendingScore: 1, downloads: 10000 }),
      hfModelo('ggml-org/TendenciaAlta-GGUF', { trendingScore: 2, downloads: 1 }),
    ];
    simularAutores(modelos);
    mockGetCatalogoLocal.mockResolvedValue([]);

    const result = await getRecomendadosLocal({ forzar: true });

    expect(result.modelos.map(modelo => modelo.repo)).toEqual([
      'ggml-org/TendenciaAlta-GGUF', 'ggml-org/TendenciaBaja-GGUF',
    ]);
    for (const [input] of internet.mock.calls) {
      expect(new URL(String(input)).searchParams.getAll('expand[]')).toContain('trendingScore');
    }
  });

  it('excluye repos cuyo nombre no termina en -GGUF', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');
    simularAutores([
      hfModelo('ggml-org/Qwen4-35B-A3B-GGUF'),
      hfModelo('ggml-org/Qwen4-35B-A3B-GGUF-old'),
    ]);
    mockGetCatalogoLocal.mockResolvedValue([]);

    const result = await getRecomendadosLocal({ forzar: true });

    expect(result.modelos.map(modelo => modelo.repo)).toEqual(['ggml-org/Qwen4-35B-A3B-GGUF']);
    expect(mockBuscarArchivosLocal).toHaveBeenCalledTimes(1);
  });

  it('recalcula encaje y estado local en cada respuesta sin guardar esos campos en caché', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');
    const id = 'unsloth/ModeloDinamico-GGUF:Q4_K_M';
    const idDescargado = 'unsloth/ModeloDescargado-GGUF:Q4_K_M';
    simularAutores([
      hfModelo('unsloth/ModeloDinamico-GGUF'),
      hfModelo('unsloth/ModeloDescargado-GGUF'),
    ]);
    mockGetCatalogoLocal.mockResolvedValue([]);
    mockBuscarArchivosLocal.mockImplementation((repo: string) => Promise.resolve([{
      quant: 'Q4_K_M', tamanoMb: 1024,
      id: repo === 'unsloth/ModeloDinamico-GGUF' ? id : idDescargado,
    }]));
    mockGetModelosLocales.mockResolvedValue([
      { id: id.toUpperCase(), estado: 'descargando', progreso: 37, vision: false, error: null },
      { id: idDescargado, estado: 'descargado', progreso: null, vision: false, error: null },
    ]);

    const descargando = await getRecomendadosLocal({ forzar: true });
    expect(descargando.modelos).toContainEqual(expect.objectContaining({ id, estado: 'descargando', progreso: 37, error: null }));
    expect(descargando.modelos).toContainEqual(expect.objectContaining({ id: idDescargado, estado: 'descargado', progreso: null }));
    const persistida = JSON.parse(String(fsMock.writeFile.mock.calls[0][1]));
    expect(persistida.modelos[0]).not.toHaveProperty('estado');
    expect(persistida.modelos[0]).not.toHaveProperty('progreso');
    expect(persistida.modelos[0]).not.toHaveProperty('error');
    expect(persistida.modelos[0]).not.toHaveProperty('encaja');

    mockGetModelosLocales.mockResolvedValue([{
      id, estado: 'error', progreso: null, vision: false, error: 'falló la descarga',
    }, { id: idDescargado, estado: 'descargado', progreso: null, vision: false, error: null }]);
    mockMemoriaUtilizableLocal.mockReturnValue(2000);
    const conError = await getRecomendadosLocal();

    expect(internet).toHaveBeenCalledTimes(3);
    expect(conError.modelos).toContainEqual(expect.objectContaining({
      id, encaja: 'no', estado: 'error', progreso: null, error: 'falló la descarga',
    }));
  });

  it('deduplica por autor preferido (ggml-org > unsloth > bartowski)', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');

    const modelos = [
      hfModelo('ggml-org/MismoModelo-GGUF', { downloads: 50, likes: 5 }),
      hfModelo('unsloth/MismoModelo-GGUF', { downloads: 1000, likes: 100 }),
      hfModelo('bartowski/MismoModelo-GGUF', { downloads: 100, likes: 10 }),
      hfModelo('unsloth/OtroModelo-GGUF', { downloads: 200, likes: 20 }),
    ];

    simularAutores(modelos);
    mockBuscarArchivosLocal.mockResolvedValue([
      { quant: 'Q4_K_M', tamanoMb: 2048, id: 'x:Q4_K_M' },
    ]);
    mockGetCatalogoLocal.mockResolvedValue([]);

    const result = await getRecomendadosLocal({ forzar: true });
    const repos = result.modelos.map(m => m.repo);
    expect(repos).toContain('ggml-org/MismoModelo-GGUF');
    expect(repos).toContain('unsloth/OtroModelo-GGUF');
    expect(repos).not.toContain('unsloth/MismoModelo-GGUF');
    expect(repos).not.toContain('bartowski/MismoModelo-GGUF');
  });

  it('excluye los modelos del catálogo fijo', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');

    const modelos = [
      hfModelo('ggml-org/Qwen3.5-0.8B-GGUF'),
      hfModelo('unsloth/Qwen3.5-2B-GGUF'),
      hfModelo('unsloth/NuevoModelo-GGUF'),
    ];

    simularAutores(modelos);
    mockBuscarArchivosLocal.mockResolvedValue([
      { quant: 'Q4_K_M', tamanoMb: 2048, id: 'x:Q4_K_M' },
    ]);

    const result = await getRecomendadosLocal({ forzar: true });
    const ids = result.modelos.map(m => m.id);
    expect(ids).toContain('unsloth/NuevoModelo-GGUF:Q4_K_M');
    expect(ids).not.toContain('ggml-org/Qwen3.5-0.8B-GGUF');
    expect(ids).not.toContain('unsloth/Qwen3.5-2B-GGUF');
  });

  it('máximo 12 modelos', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');

    const modelos = Array.from({ length: 20 }, (_, i) =>
      hfModelo(`unsloth/Modelo${i}-GGUF`, { likes: 20 - i, downloads: 200 - i * 10 }),
    );

    simularAutores(modelos);
    mockGetCatalogoLocal.mockResolvedValue([]);
    mockBuscarArchivosLocal.mockImplementation((repo: string) =>
      Promise.resolve([{ quant: 'Q4_K_M', tamanoMb: 1024, id: repo + ':Q4_K_M' }]));

    const result = await getRecomendadosLocal({ forzar: true });
    expect(result.modelos.length).toBeLessThanOrEqual(12);
  });

  it('error de HF conserva la lista anterior', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');

    simularAutores([hfModelo('unsloth/ModeloA-GGUF')]);
    mockGetCatalogoLocal.mockResolvedValue([]);
    mockBuscarArchivosLocal.mockImplementation((repo: string) =>
      Promise.resolve([{ quant: 'Q4_K_M', tamanoMb: 1024, id: repo + ':Q4_K_M' }]));

    const antes = await getRecomendadosLocal({ forzar: true });
    expect(antes.modelos.length).toBeGreaterThan(0);

    internet.mockRejectedValue(new Error('Network error'));
    const despues = await getRecomendadosLocal({ forzar: true });
    expect(despues.modelos.length).toBeGreaterThanOrEqual(antes.modelos.length);
  });

  it('cache de 24h sin red', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');

    simularAutores([hfModelo('unsloth/ModeloCache-GGUF')]);
    mockGetCatalogoLocal.mockResolvedValue([]);
    mockBuscarArchivosLocal.mockImplementation((repo: string) =>
      Promise.resolve([{ quant: 'Q4_K_M', tamanoMb: 1024, id: repo + ':Q4_K_M' }]));

    const result1 = await getRecomendadosLocal({ forzar: true });
    expect(result1.fecha).toBeDefined();

    const callCount = internet.mock.calls.length;
    const result2 = await getRecomendadosLocal();
    expect(internet.mock.calls.length).toBe(callCount);
    expect(result2).toEqual(result1);
  });

  it('usa el id de llama.cpp para vincular un recomendado de la caché anterior con su instalación', async () => {
    const { getRecomendadosLocal } = await import('../../services/recomendados-locales.js');
    const repo = 'unsloth/ModeloCache-GGUF';
    const id = `${repo}:Q4_K_M`;
    const publicado = new Date().toISOString();
    fsMock.readFile.mockResolvedValue(JSON.stringify({
      fecha: publicado,
      modelos: [{ id: `${repo}:UD-Q4_K_M`, repo, quant: 'Q4_K_M', ramMinMb: 2048, publicado }],
    }));
    mockGetModelosLocales.mockResolvedValue([{ id, estado: 'descargado', progreso: null, error: null }]);

    const lista = await getRecomendadosLocal();

    expect(lista.modelos).toMatchObject([{ id, estado: 'descargado' }]);
    expect(internet).not.toHaveBeenCalled();
  });
});
