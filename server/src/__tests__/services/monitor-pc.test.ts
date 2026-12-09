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

  it('velocidad del router: Σ salida / Σ duración del último minuto; el historial guarda una muestra cada 2,5 s', async () => {
    fakes.monitor.mockResolvedValue({ encendido: false });
    const filas = { salida: 0, ms: 0 };
    const ventanas: string[] = [];
    fakes.db.prepare.mockImplementation(() => ({
      get: (ventana: string) => { ventanas.push(ventana); return { ...filas }; },
      all: () => [],
    }));
    const reloj = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');

    // Sin respuestas en el último minuto: 0 (y ya hay muestra desde la primera consulta).
    const m1 = await leerMonitorPc();
    expect(ventanas.at(-1)).toBe('-60 seconds');
    expect(m1.router.tokS).toBe(0);
    expect(m1.historial.routerTokS).toEqual([0]);

    // 1 s después, otra pestaña: 300 tokens en 6 s de respuestas → 50 t/s, sin muestra nueva en el historial.
    reloj.mockReturnValue(1_001_000);
    Object.assign(filas, { salida: 300, ms: 6_000 });
    const m2 = await leerMonitorPc();
    expect(m2.router.tokS).toBe(50);
    expect(m2.historial.routerTokS).toEqual([0]);

    // 3 s después la cifra se mantiene (sigue dentro del minuto) y entra al historial.
    reloj.mockReturnValue(1_004_000);
    const m3 = await leerMonitorPc();
    expect(m3.router.tokS).toBe(50);
    expect(m3.historial.routerTokS).toEqual([0, 50]);
    // Strata apagado: su línea sigue en 0.
    expect(m3.historial.tokS.length).toBeGreaterThanOrEqual(3);
    expect(m3.historial.tokS.every(v => v === 0)).toBe(true);
    reloj.mockRestore();
  });

  it('sin nvidia-smi deja la GPU vacía', async () => {
    fakes.execFile.mockImplementation((_c: string, _a: string[], _o: unknown, cb: (e: Error) => void) => cb(new Error('ENOENT')));
    fakes.monitor.mockResolvedValue({ encendido: false });
    const { leerMonitorPc } = await import('../../services/monitor-pc.js');
    expect((await leerMonitorPc()).hardware).toMatchObject({ gpu: null, gpuUso: null, vramTotalMb: null });
  });
});