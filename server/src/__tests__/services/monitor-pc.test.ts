import { beforeEach, describe, expect, it, vi } from 'vitest';

const fakes = vi.hoisted(() => ({ execFile: vi.fn(), monitor: vi.fn(), db: { prepare: vi.fn() } }));
vi.mock('../../db/index.js', () => ({ getDb: () => fakes.db }));
vi.mock('node:child_process', () => ({ execFile: fakes.execFile }));
vi.mock('../../services/motor-strata.js', () => ({ leerMonitorStrata: fakes.monitor }));

const peticion = (id: string) => ({ id, hora: 1, fin: 'stop', promptTokens: 10, reusados: 0, salida: 5, prefillTokS: 50, decodeTokS: 20, segundos: 1 });
const strata = (ids: string[]) => ({
  encendido: true, actualizado: 1,
  modelo: { nombre: 'qwen', contextoMax: 1000, backend: null },
  vivo: { estado: 'generating', enCola: 0, promptLeido: 100, promptTotal: 100, generados: 50, maxTokens: 200, reusados: 0, segundos: 1, tokS: 30 },
  hardware: {}, historial: { tokS: [10, 30], gpuUso: [] },
  peticiones: ids.map(peticion), totales: { peticiones: ids.length, promptTokens: 0, salidaTokens: 0 },
});

beforeEach(() => {
  fakes.execFile.mockImplementation((_cmd: string, _args: string[], _opts: unknown, cb: (e: Error | null, r?: { stdout: string; stderr: string }) => void) =>
    cb(null, { stdout: 'NVIDIA GeForce RTX 2060, 5, 5530, 6144, 48, 5.53, 170.00\n', stderr: '' }));
  fakes.db.prepare.mockReset();
});

describe('monitor de la PC', () => {
  it('mide GPU, CPU y RAM con Strata apagado, sin peticiones', async () => {
    fakes.monitor.mockResolvedValue({ encendido: false });
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');
    const m = await leerMonitorPc();
    expect(m.hardware).toMatchObject({ gpu: 'NVIDIA GeForce RTX 2060', gpuUso: 5, vramUsadaMb: 5530, vramTotalMb: 6144, gpuTempC: 48, gpuW: 5.5, gpuWMax: 170 });
    expect(m.hardware.ramTotalMb).toBeGreaterThan(0);
    expect(m.hardware.cpuUso).not.toBeUndefined();
    expect(m.strata).toEqual({ encendido: false, tokS: null, contexto: null });
    expect(m.peticiones).toEqual([]);
    expect(m.historial.gpuUso).toEqual([5]);
  });

  it('con Strata encendido toma velocidad, contexto y peticiones, y las guarda al apagarlo', async () => {
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');
    fakes.monitor.mockResolvedValue(strata(['a', 'b']));
    const on = await leerMonitorPc();
    expect(on.strata).toEqual({ encendido: true, tokS: 30, contexto: 15 });
    expect(on.historial.tokS).toEqual([10, 30]);
    fakes.monitor.mockResolvedValue(strata(['c']));
    expect((await leerMonitorPc()).peticiones.map(p => p.id)).toEqual(['c', 'a', 'b']);
    fakes.monitor.mockRejectedValue(new Error('Strata no responde.'));
    const off = await leerMonitorPc();
    expect(off.strata.encendido).toBe(false);
    expect(off.peticiones.map(p => p.id)).toEqual(['c', 'a', 'b']);
  });

  it('mide la velocidad del router: primera llamada sin muestra, luego calcula tokS', async () => {
    fakes.monitor.mockResolvedValue({ encendido: false });
    fakes.db.prepare.mockImplementation((sql: string) => {
      if (sql.includes('MAX(id)')) {
        return { get: () => ({ id: 100 }) };
      }
      if (sql.includes('SUM(output_tokens)')) {
        return { all: () => [] };
      }
      return { all: () => [] };
    });
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');
    const m1 = await leerMonitorPc();
    expect(m1.router.tokS).toBeNull();
  });

  it('la velocidad del router muestra 0 cuando no hay nuevas filas', async () => {
    fakes.monitor.mockResolvedValue({ encendido: false });
    fakes.db.prepare.mockImplementation((sql: string) => {
      if (sql.includes('MAX(id)')) {
        return { get: () => ({ id: 100 }) };
      }
      if (sql.includes('SUM(output_tokens)')) {
        return { all: () => [] };
      }
      return { all: () => [] };
    });
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');
    await leerMonitorPc();
    fakes.db.prepare.mockImplementation((sql: string) => {
      if (sql.includes('MAX(id)')) {
        return { get: () => ({ id: 100 }) };
      }
      if (sql.includes('SUM(output_tokens)')) {
        return { all: () => [] };
      }
      return { all: () => [] };
    });
    const m2 = await leerMonitorPc();
    expect(m2.router.tokS).toBe(0);
  });

  it('la velocidad del router calcula tokS con nuevas filas', async () => {
    fakes.monitor.mockResolvedValue({ encendido: false });
    fakes.db.prepare.mockImplementation((sql: string) => {
      if (sql.includes('MAX(id)')) {
        if (sql.includes('SUM(output_tokens)')) {
          return { all: () => [{ total: 100, count: 1 }] };
        }
        return { get: () => ({ id: 100 }) };
      }
      if (sql.includes('SUM(output_tokens)')) {
        return { all: () => [{ total: 100, count: 1 }] };
      }
      return { all: () => [] };
    });
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');
    await leerMonitorPc();
    fakes.db.prepare.mockImplementation((sql: string) => {
      if (sql.includes('MAX(id)')) {
        if (sql.includes('SUM(output_tokens)')) {
          return { all: () => [{ total: 100, count: 1 }] };
        }
        return { get: () => ({ id: 101 }) };
      }
      if (sql.includes('SUM(output_tokens)')) {
        return { all: () => [{ total: 100, count: 1 }] };
      }
      return { all: () => [] };
    });
    const m2 = await leerMonitorPc();
    expect(m2.router.tokS).not.toBeNull();
    expect(m2.router.tokS).toBeGreaterThan(0);
  });

  it('sin nvidia-smi deja la GPU vacía', async () => {
    fakes.execFile.mockImplementation((_c: string, _a: string[], _o: unknown, cb: (e: Error) => void) => cb(new Error('ENOENT')));
    fakes.monitor.mockResolvedValue({ encendido: false });
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');
    expect((await leerMonitorPc()).hardware).toMatchObject({ gpu: null, gpuUso: null, vramTotalMb: null });
  });
});