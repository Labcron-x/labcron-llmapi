import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsReal from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decrypt } from '../../lib/crypto.js';
import { getDb, getSetting, initDb, setSetting } from '../../db/index.js';
import {
  adoptarStrataEnCurso, apagarStrata, actualizarAjustesStrata, desinstalarModeloStrata, encenderStrata,
  evaluarOtroModelo, evaluarPaquetes, getEstadoStrata, instalarStrata, leerMonitorStrata, reiniciarCachesStrata,
} from '../../services/motor-strata.js';

const fakes = vi.hoisted(() => ({
  spawn: vi.fn(), execFile: vi.fn(), localEncendido: vi.fn(), apagarLocal: vi.fn(),
  platform: vi.fn(() => 'win32'), arch: vi.fn(() => 'x64'), homedir: vi.fn(() => ''),
  totalmem: vi.fn(() => 32 * 1024 ** 3), freemem: vi.fn(() => 24 * 1024 ** 3), cpus: vi.fn(() => []),
  files: new Map<string, string>(),
  discos: new Map<string, number>(),           // raíz de unidad -> bytes libres
  carpetas: new Map<string, number>(),         // carpeta -> bytes guardados (un solo archivo simulado)
  listados: new Map<string, { name: string; size: number }[]>(),  // carpeta -> archivos con su tamaño
  // PC simulada: sin GPU por defecto (solo Compact es recomendado). Las pruebas que guardan Balanced ponen una
  // GPU de 24 GB, porque un paquete guardado que no cabe se cambia por el recomendado.
  gpus: [] as { nombre: string; tipo: 'nvidia'; vramMb: number }[],
}));
const LOCALAPPDATA = 'C:\\fake\\localappdata';
const CARPETA_C = path.join(LOCALAPPDATA, 'Strata', 'Strata-data');
vi.mock('node:fs', async importar => {
  const actual = await importar<typeof import('node:fs')>();
  const existsSync = vi.fn((file: string | Buffer | URL) => /^[A-Za-z]:\\$/.test(String(file)) ? fakes.discos.has(String(file)) : fakes.files.has(String(file)) || actual.existsSync(file));
  const statfsSync = vi.fn((target: string) => {
    const libres = fakes.discos.get(String(target));
    if (libres === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return { bsize: 1000, bavail: libres / 1000, bfree: libres / 1000, blocks: 2e12 / 1000, files: 0, ffree: 0, type: 0 };
  });
  const readdirSync = vi.fn((dir: string, options?: unknown) => {
    const listado = fakes.listados.get(String(dir));
    if (listado) return listado.map(({ name }) => ({ name, isDirectory: () => false, isFile: () => true }));
    // Rutas de unidad (C:\ a Z:\) nunca van al disco real: la PC de pruebas puede tener un Strata-data de verdad.
    if (!fakes.carpetas.has(String(dir)) && /^[A-Za-z]:\\/.test(String(dir))) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    if (!fakes.carpetas.has(String(dir))) return actual.readdirSync(dir, options as { withFileTypes: true });
    return [{ name: 'modelo.strata', isDirectory: () => false, isFile: () => true }];
  });
  const statSync = vi.fn((file: string, options?: unknown) => {
    for (const [dir, listado] of fakes.listados) for (const entrada of listado) if (path.join(dir, entrada.name) === String(file)) return { size: entrada.size };
    const carpeta = [...fakes.carpetas.keys()].find(dir => path.join(dir, 'modelo.strata') === String(file));
    return carpeta !== undefined ? { size: fakes.carpetas.get(carpeta) } : actual.statSync(file, options as undefined);
  });
  const writeFileSync = vi.fn((file: string | Buffer | URL, data: string | NodeJS.ArrayBufferView) => { fakes.files.set(String(file), String(data)); });
  const readFileSync = vi.fn((file: string | Buffer | URL, options?: BufferEncoding | { encoding?: BufferEncoding }) => {
    const value = fakes.files.get(String(file));
    if (value !== undefined) return typeof options === 'string' || options?.encoding ? value : Buffer.from(value);
    return actual.readFileSync(file, options as BufferEncoding);
  });
  const mkdirSync = vi.fn();
  const rmSync = vi.fn((target: string | Buffer | URL) => { const prefix = String(target); for (const file of fakes.files.keys()) if (file.startsWith(prefix)) fakes.files.delete(file); fakes.carpetas.delete(prefix); });
  return { ...actual, existsSync, writeFileSync, readFileSync, mkdirSync, rmSync, statfsSync, readdirSync, statSync,
    default: { ...actual.default, existsSync, writeFileSync, readFileSync, mkdirSync, rmSync, statfsSync, readdirSync, statSync } };
});
vi.mock('node:child_process', async importar => ({ ...(await importar<typeof import('node:child_process')>()), spawn: fakes.spawn, execFile: fakes.execFile }));
vi.mock('node:os', async importar => {
  const actual = await importar<typeof import('node:os')>();
  return { ...actual, platform: fakes.platform, arch: fakes.arch, homedir: fakes.homedir, totalmem: fakes.totalmem, freemem: fakes.freemem, cpus: fakes.cpus,
    default: { ...actual.default, platform: fakes.platform, arch: fakes.arch, homedir: fakes.homedir, totalmem: fakes.totalmem, freemem: fakes.freemem, cpus: fakes.cpus } };
});
vi.mock('../../services/motor-local.js', () => ({
  alcanceMotorLocalEncendido: fakes.localEncendido,
  apagarMotorLocal: fakes.apagarLocal,
  detectarHardware: async () => ({ ramTotalMb: 32768, ramLibreMb: 24576, cpuNucleos: 8, gpus: fakes.gpus }),
  puntajesModeloLocal: () => ({ sizeLabel: 'Medium', intelligenceRank: 89, speedRank: 15 }),
}));

function proceso(codigoAutomatico?: number) {
  const proc = Object.assign(new EventEmitter(), {
    pid: 4371, stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null as number | null,
    signalCode: null as NodeJS.Signals | null, kill: vi.fn(() => { proc.exitCode = 0; queueMicrotask(() => proc.emit('close', 0)); return true; }),
    unref: vi.fn(),
  });
  if (codigoAutomatico !== undefined) queueMicrotask(() => { proc.exitCode = codigoAutomatico; proc.emit('close', codigoAutomatico); });
  return proc;
}
function installTree(_home?: string) {
  const root = path.join(LOCALAPPDATA, 'Strata', 'terminal', 'current');
  fakes.files.set(path.join(root, 'python', 'python.exe'), 'python mock');
  fakes.files.set(path.join(root, 'strata.py'), '# mock');
  fakes.files.set(path.join(root, 'VERSION'), 'test-version');
  return root;
}
async function settleTask() {
  await vi.waitFor(async () => expect((await getEstadoStrata()).tarea).toBeNull(), { timeout: 3000 });
}

describe('motor Strata', () => {
  let home: string;
  let root: string;
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
  let launchProc: ReturnType<typeof proceso> | undefined;

  beforeEach(() => {
    home = path.join(os.tmpdir(), `strata-test-${randomUUID()}`);
    fakes.files.clear(); fakes.carpetas.clear(); fakes.listados.clear(); fakes.gpus = []; reiniciarCachesStrata();
    fakes.discos = new Map([['C:\\', 100e9]]);
    fakes.homedir.mockReturnValue(home);
    fakes.platform.mockReturnValue('win32'); fakes.arch.mockReturnValue('x64');
    fakes.localEncendido.mockReturnValue(null); fakes.apagarLocal.mockResolvedValue(undefined);
    fakes.execFile.mockImplementation((_exe: string, _args: string[], _options: unknown, callback: (error: Error | null, result: { stdout: string; stderr: string }) => void) => callback(null, { stdout: '', stderr: '' }));
    fakes.spawn.mockReset().mockImplementation((exe: string, args: string[]) => {
      if (exe === 'powershell.exe') { installTree(home); return proceso(0); }
      if (args.includes('--stop')) return proceso(0);
      launchProc = proceso();
      const credential = fakes.spawn.mock.calls.at(-1)?.[2]?.env?.LABCRON_STRATA_KEY;
      if (credential) queueMicrotask(() => launchProc?.stdout.write(`key=${credential}\n`));
      return launchProc;
    });
    root = path.join(LOCALAPPDATA, 'Strata', 'terminal', 'current');
    vi.stubEnv('LOCALAPPDATA', LOCALAPPDATA);
    vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64)); vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('PYTHONHOME', 'must-be-removed'); vi.stubEnv('PYTHONPATH', 'must-be-removed');
    initDb(':memory:');
    fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    vi.stubGlobal('fetch', fetchMock);
    launchProc = undefined;
  });

  afterEach(async () => {
    try { await apagarStrata(); } catch { /* Tests may finish before Strata reached its running state. */ }
    getDb().close?.();
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('instala con fetch y procesos simulados, y marca error ante código distinto de cero', async () => {
    fetchMock.mockResolvedValueOnce(new Response('installer mock'));
    instalarStrata();
    await settleTask();
    expect((await getEstadoStrata()).instalado).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/releases/latest/download/install.ps1'), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(fakes.spawn).toHaveBeenCalledWith('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(home, '.labcron', 'strata', 'install.ps1')], expect.objectContaining({ windowsHide: true, env: expect.objectContaining({ STRATA_NO_PATH: '1' }) }));
    fakes.spawn.mockImplementationOnce(() => {
      const failed = proceso();
      queueMicrotask(() => { failed.stderr.write('installer failed'); failed.exitCode = 5; failed.emit('close', 5); });
      return failed;
    });
    instalarStrata();
    await settleTask();
    expect((await getEstadoStrata()).servidor).toMatchObject({ estado: 'error', error: expect.stringContaining('código 5') });
    expect((await getEstadoStrata()).servidor.error).toContain('installer failed');
    expect(fs.existsSync(path.join(home, '.labcron', 'strata', 'install.ps1'))).toBe(true);
  });

  it('usa Python embebido, pasa la clave solo por env, espera health y registra el paquete elegido', async () => {
    installTree(home);
    fakes.gpus = [{ nombre: 'GPU de prueba', tipo: 'nvidia', vramMb: 24576 }];
    setSetting('strata_paquete', 'balanced');
    let finishHealth!: () => void;
    fetchMock.mockImplementation(async input => String(input).endsWith('/health')
      ? new Promise<Response>(resolve => { finishHealth = () => resolve(Response.json({ status: 'ok' })); })
      : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:balanced' }] }));
    await encenderStrata();
    await vi.waitFor(() => expect(launchProc).toBeDefined());
    await vi.waitFor(() => expect(finishHealth).toBeTypeOf('function'));
    const duringLaunch = await getEstadoStrata();
    const secretDuringLaunch = fakes.spawn.mock.calls.find(call => call[1]?.includes('--family'))![2].env.LABCRON_STRATA_KEY as string;
    expect(JSON.stringify(duringLaunch)).not.toContain(secretDuringLaunch);
    expect(duringLaunch.tarea?.registro.join('\n')).not.toContain(secretDuringLaunch);
    finishHealth();
    await settleTask();
    const spawnCall = fakes.spawn.mock.calls.find(call => call[1]?.includes('--family'))!;
    const [executable, argv, options] = spawnCall;
    expect(executable).toBe(path.join(root, 'python', 'python.exe'));
    expect(argv).toEqual([path.join(root, 'strata.py'), 'launch', '--family', 'qwen4-35b-a3b', '--model', 'balanced', '--data-dir', CARPETA_C, '--yes', '--restart', '--no-tui', '--access', 'local', '--port', '3012', '--api-key-env', 'LABCRON_STRATA_KEY', '--output', 'json']);
    const secret = options.env.LABCRON_STRATA_KEY as string;
    expect(argv).not.toContain(secret);
    expect(options).toMatchObject({ windowsHide: true, env: { PYTHONUTF8: '1', PYTHONNOUSERSITE: '1' } });
    expect(options.env).not.toHaveProperty('PYTHONHOME'); expect(options.env).not.toHaveProperty('PYTHONPATH');
    const state = await getEstadoStrata();
    expect(state).toMatchObject({ instalado: true, version: 'test-version', servidor: { estado: 'encendido' }, modelo: { paquete: 'balanced', id: 'strata/Qwen4-35B-A3B:balanced' } });
    expect(JSON.stringify(state)).not.toContain(secret);
    const saved = JSON.parse(getSetting('strata_api_key')!) as { encrypted: string; iv: string; authTag: string };
    expect(state.tarea?.registro.join('\n') ?? '').not.toContain(decrypt(saved.encrypted, saved.iv, saved.authTag));
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:3012/health', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:3012/v1/models', expect.objectContaining({ signal: expect.any(AbortSignal), headers: { Authorization: `Bearer ${secret}` } }));
  });

  it('traduce las métricas de Strata al contrato del monitor', async () => {
    installTree(home);
    setSetting('strata_puerto', '3013');
    fetchMock.mockResolvedValueOnce(Response.json({ status: 'ok' }));
    await encenderStrata(); await settleTask();
    const clave = fakes.spawn.mock.lastCall?.[2].env.LABCRON_STRATA_KEY;
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const ahora = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(ahora);
    fetchMock.mockResolvedValueOnce(Response.json({
      engine: { model: 'Qwen4-35B-A3B-Balanced.strata', max_context: 131072, backend: 'cuda' },
      live: { state: 'idle', queued: 0, prompt_read: null, prompt_total: null, generated: null, max_tokens: null, elapsed_s: null, tok_s: null, reused: null },
      requests: [{
        id: '9954e99b1b63', time: 1796650671.341503, duration_s: 5.4, finish: 'stop',
        prompt_tokens: 24, reused: 0, output_tokens: 47, prompt_ms: 1036.9, decode_tok_s: 10.8,
      }],
      totals: { requests: 2, prompt_tokens: 47, output_tokens: 48 },
      hardware: {
        gpu_util: 4, gpu_mem_used: 7912931328, gpu_mem_total: 8546942976, gpu_temp: 33,
        gpu_power: 10.072, gpu_power_limit: 155, cpu: 5.8, ram_used: 55934660608, ram_total: 68523798528,
      },
      hardware_static: { gpu_name: 'NVIDIA GeForce RTX 5060' },
      history: { gpu_util: [0, 3, 14], tok_s: [0, 0, 10.8] },
    }));

    expect(await leerMonitorStrata()).toEqual({
      encendido: true,
      actualizado: ahora,
      modelo: { nombre: 'Qwen4-35B-A3B-Balanced.strata', contextoMax: 131072, backend: 'cuda' },
      vivo: { estado: 'idle', enCola: 0, promptLeido: null, promptTotal: null, generados: null, maxTokens: null, reusados: null, segundos: null, tokS: null },
      hardware: {
        gpu: 'NVIDIA GeForce RTX 5060', gpuUso: 4, vramUsadaMb: 7546, vramTotalMb: 8151,
        gpuTempC: 33, gpuW: 10.1, gpuWMax: 155, cpuUso: 5.8, ramUsadaMb: 53343, ramTotalMb: 65349,
      },
      historial: { tokS: [0, 0, 10.8], gpuUso: [0, 3, 14] },
      peticiones: [{
        id: '9954e99b1b63', hora: 1796650671341.503, fin: 'stop', promptTokens: 24, reusados: 0,
        salida: 47, prefillTokS: 23.1, decodeTokS: 10.8, segundos: 5.4,
      }],
      totales: { peticiones: 2, promptTokens: 47, salidaTokens: 48 },
    });
    expect(timeout).toHaveBeenCalledWith(2500);
    expect(fetchMock).toHaveBeenLastCalledWith('http://127.0.0.1:3013/metrics', {
      headers: { Authorization: `Bearer ${clave}` }, signal: expect.any(AbortSignal),
    });
  });

  it('sanea tipos y números no finitos y conserva los datos más recientes del monitor', async () => {
    installTree(home);
    fetchMock.mockResolvedValueOnce(Response.json({ status: 'ok' }));
    await encenderStrata(); await settleTask();
    const serie = Array.from({ length: 65 }, (_, i) => i);
    const peticiones = Array.from({ length: 10 }, (_, i) => ({ id: String(i), time: 200 - i, prompt_ms: 0 }));
    fetchMock.mockResolvedValueOnce(new Response(`{
      "engine":{"model":false,"max_context":1e400,"backend":123},
      "live":{"state":"busy","queued":"3","prompt_read":1e400,"generated":"12","prompt_total":0},
      "hardware":{"gpu_util":-1e400,"gpu_mem_used":"1048576","gpu_power":0},
      "hardware_static":{"gpu_name":["GPU"]},
      "history":{"tok_s":[${serie.join(',')},"99",null,1e400],"gpu_util":null},
      "requests":[
        {"id":1,"time":1e308,"finish":false,"prompt_tokens":40,"reused":10,"output_tokens":"47","prompt_ms":1200,"decode_tok_s":1e400,"duration_s":null},
        ${peticiones.map(peticion => JSON.stringify(peticion)).join(',')}
      ],
      "totals":{"requests":"2","prompt_tokens":1e400}
    }`));

    const monitor = await leerMonitorStrata();
    expect(monitor).toMatchObject({
      encendido: true,
      modelo: { nombre: '', contextoMax: 0, backend: null },
      vivo: { estado: 'idle', enCola: 0, promptLeido: null, generados: null, promptTotal: 0 },
      hardware: { gpu: null, gpuUso: null, vramUsadaMb: null, gpuW: 0 },
      historial: { tokS: serie.slice(-60), gpuUso: [] },
      totales: { peticiones: 0, promptTokens: 0, salidaTokens: 0 },
    });
    if (!monitor.encendido) throw new Error('El monitor debe estar encendido.');
    expect(monitor.peticiones.map(peticion => peticion.id)).toEqual(['', ...peticiones.slice(0, 9).map(peticion => peticion.id)]);
    expect(monitor.peticiones[0]).toEqual({
      id: '', hora: 0, fin: null, promptTokens: 40, reusados: 10, salida: 0, prefillTokS: 25, decodeTokS: null, segundos: 0,
    });
    expect(monitor.peticiones[1].prefillTokS).toBeNull();
  });

  it('apaga llama.cpp antes de lanzar, y corta enseguida si launch falla', async () => {
    installTree(home);
    fakes.localEncendido.mockReturnValue('http://127.0.0.1:3011/v1');
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await encenderStrata(); await settleTask();
    expect(fakes.apagarLocal).toHaveBeenCalledOnce();
    await apagarStrata();
    fetchMock.mockClear();
    fakes.spawn.mockImplementationOnce(() => {
      const failed = proceso();
      queueMicrotask(() => { failed.stderr.write('launch failed detail'); failed.exitCode = 9; failed.emit('close', 9); });
      return failed;
    });
    fetchMock.mockRejectedValue(new Error('health must not be polled after launch failure'));
    await encenderStrata(); await settleTask();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:3012/health');
    expect((await getEstadoStrata()).servidor).toMatchObject({ estado: 'error', error: expect.stringContaining('código 9') });
    expect((await getEstadoStrata()).servidor.error).toContain('launch failed detail');
  });

  it('apaga sin esperar close si launch ya terminó y pausa los modelos registrados', async () => {
    installTree(home);
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await encenderStrata(); await settleTask();
    const scope = 'http://127.0.0.1:3012/v1';
    const models = getDb().prepare("SELECT id, enabled FROM models WHERE platform = 'custom' AND endpoint_scope = ?").all((await import('../../lib/endpoint-scope.js')).endpointScopeForBaseUrl(scope)) as { id: number; enabled: number }[];
    expect(models).toHaveLength(1); expect(models[0].enabled).toBe(1);
    launchProc!.exitCode = 0; launchProc!.emit('close', 0);
    await expect(apagarStrata()).resolves.toBeUndefined();
    expect(launchProc!.kill).not.toHaveBeenCalled();
    expect(getDb().prepare('SELECT enabled FROM models WHERE id = ?').get(models[0].id)).toEqual({ enabled: 0 });
    expect(fakes.spawn.mock.calls.some(call => call[1]?.includes('--stop'))).toBe(true);
  });

  it('adopta un Strata que ya sirve en su puerto (reinicio del router) y no adopta si no responde', async () => {
    installTree(home);
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(adoptarStrataEnCurso()).resolves.toBe(false);
    expect((await getEstadoStrata()).servidor.estado).toBe('apagado');
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await expect(adoptarStrataEnCurso()).resolves.toBe(true);
    const estado = await getEstadoStrata();
    expect(estado.servidor.estado).toBe('encendido');
    expect(estado.modelo).toMatchObject({ id: 'strata/Qwen4-35B-A3B:compact', familia: 'qwen4-35b-a3b' });
    expect(fakes.spawn.mock.calls.some(call => call[1]?.includes('launch') && !call[1]?.includes('--stop'))).toBe(false);
    await expect(adoptarStrataEnCurso()).resolves.toBe(false);
    await apagarStrata();
    expect(fakes.spawn.mock.calls.some(call => call[1]?.includes('--stop'))).toBe(true);
    expect((await getEstadoStrata()).servidor.estado).toBe('apagado');
  });

  it('sin «Usar en el router» deja el modelo fuera del router y lo suma o quita al momento', async () => {
    installTree(home); setSetting('strata_en_router', '0');
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await encenderStrata(); await settleTask();
    const enabled = () => (getDb().prepare("SELECT enabled FROM models WHERE platform = 'custom' AND model_id = 'strata/Qwen4-35B-A3B:compact'").get() as { enabled: number }).enabled;
    expect((await getEstadoStrata()).ajustes.enRouter).toBe(false);
    expect(enabled()).toBe(0);
    expect((await actualizarAjustesStrata({ enRouter: true })).ajustes.enRouter).toBe(true);
    expect(enabled()).toBe(1);
    await actualizarAjustesStrata({ enRouter: false });
    expect(enabled()).toBe(0);
    await expect(actualizarAjustesStrata({ paquete: 'balanced' })).rejects.toThrow('Apaga Strata');
  });

  it('calcula recomendado y encaje para 6 GB + 32 GB, 24 GB y sin GPU', () => {
    const seis = evaluarPaquetes(32, 6); expect(seis.recomendado).toBe('compact'); expect(seis.paquetes.map(p => p.encaja)).toEqual(['justo', 'no', 'no']);
    const veinticuatro = evaluarPaquetes(32, 24); expect(veinticuatro.recomendado).toBe('balanced'); expect(veinticuatro.paquetes[1].encaja).toBe('si');
    const sinGpu = evaluarPaquetes(32, null); expect(sinGpu.recomendado).toBe('compact'); expect(sinGpu.paquetes[0].encaja).toBe('justo');
  });

  it('otros modelos: catálogo hasta 64 GB, encaje según la RAM y Gyro con tarjeta + RAM', async () => {
    const estado = await getEstadoStrata();
    expect(estado.modelos.map(m => m.id)).toEqual(['qwen4-35b-a3b', 'inkling-2-mini', 'ornith', 'qwen36', 'ling-3.2-air', 'gyro', 'qwen', 'swift', 'coder', 'unsloth', 'hy4-flash']);
    expect(estado.ajustes.modelo).toBe('qwen4-35b-a3b');
    // 8 GB de tarjeta + 32 GB de RAM (la PC del usuario)
    const ornith = evaluarOtroModelo('ornith', 32, 8);
    expect(ornith.paquetes.map(p => [p.id, p.encaja])).toEqual([['Q4_K_M', 'si'], ['Q5_K_M', 'si'], ['Q6_K', 'justo']]);
    expect(evaluarOtroModelo('qwen', 64, 8).paquetes.find(p => p.id === 'IQ3_S')?.encaja).not.toBe('no');
    expect(evaluarOtroModelo('qwen', 32, 8).paquetes.find(p => p.id === 'IQ3_S')?.encaja).toBe('no');
    expect(ornith.recomendado).toBe('Q5_K_M');
    expect(evaluarOtroModelo('qwen36', 32, 8).paquetes[0].encaja).toBe('justo');
    expect(evaluarOtroModelo('gyro', 32, 8).paquetes[0]).toMatchObject({ encaja: 'si', memoriaTotal: true });
    // 6 GB de tarjeta + 16 GB de RAM
    const inkling = evaluarOtroModelo('inkling-2-mini', 16, 6);
    expect(inkling.paquetes.map(p => p.encaja)).toEqual(['si', 'si', 'justo', 'no', 'no']);
    expect(inkling.recomendado).toBe('GSQ-RCO-IQ3_S');
    expect(evaluarOtroModelo('gyro', 16, 6).paquetes[0].encaja).toBe('no');
    expect(evaluarOtroModelo('ling-3.2-air', 16, 6).paquetes[0].encaja).toBe('justo');
  });

  it('lista los modelos con archivos y los desinstala con Strata apagado (solo su carpeta y su marca)', async () => {
    installTree();
    const inkling = path.win32.join(CARPETA_C, 'models', 'inkling-2-mini');
    fakes.carpetas.set(inkling, 19.4e9);
    setSetting('strata_descargados', JSON.stringify(['inkling-2-mini:SQ-20', 'ornith:Q4_K_M']));
    expect((await getEstadoStrata()).instalados).toEqual([{ modelo: 'inkling-2-mini', nombre: 'Inkling-2-Mini', tamano: 'modelo', gb: 19.4 }]);
    await expect(desinstalarModeloStrata('../x')).rejects.toThrow('Strata no tiene ese modelo.');
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await encenderStrata(); await settleTask();
    await expect(desinstalarModeloStrata('inkling-2-mini')).rejects.toThrow('Apaga Strata para desinstalar un modelo.');
    await apagarStrata();
    reiniciarCachesStrata();
    const estado = await desinstalarModeloStrata('inkling-2-mini');
    expect(fs.rmSync).toHaveBeenCalledWith(inkling, expect.objectContaining({ recursive: true, force: true }));
    expect(estado.instalados).toEqual([]);
    expect(JSON.parse(getSetting('strata_descargados')!)).toEqual(['ornith:Q4_K_M', 'qwen4-35b-a3b:compact']);
  });

  it('con dos tamaños bajados desinstala solo uno y deja lo compartido; el último se lleva la carpeta', async () => {
    installTree();
    const dir = path.win32.join(CARPETA_C, 'models', 'qwen4-35b-a3b');
    const archivos = (nombres: [string, number][]) => fakes.listados.set(dir, nombres.map(([name, size]) => ({ name, size })));
    archivos([
      ['Qwen4-35B-A3B-Compact.strata', 11.5e9], ['Qwen4-35B-A3B-Compact.strata.done', 71],
      ['Qwen4-35B-A3B-Balanced.strata', 22e9], ['Qwen4-35B-A3B-Balanced.strata.done', 71],
      ['Qwen4-35B-A3B-PLE-Q4.gguf', 11.5e9], ['Qwen4-35B-A3B-Vision.strata', 0.9e9],
    ]);
    setSetting('strata_descargados', JSON.stringify(['qwen4-35b-a3b:compact', 'qwen4-35b-a3b:balanced']));
    expect((await getEstadoStrata()).instalados).toEqual([
      { modelo: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', tamano: 'Qwen4-35B-A3B-Compact', gb: 11.5 },
      { modelo: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', tamano: 'Qwen4-35B-A3B-Balanced', gb: 22 },
    ]);
    await expect(desinstalarModeloStrata('qwen4-35b-a3b', 'Qwen4-35B-A3B-Ultra')).rejects.toThrow('Ese tamaño no está descargado.');
    vi.mocked(fs.rmSync).mockClear();
    await desinstalarModeloStrata('qwen4-35b-a3b', 'Qwen4-35B-A3B-Balanced');
    const borrados = vi.mocked(fs.rmSync).mock.calls.map(c => path.basename(String(c[0])));
    expect(borrados.sort()).toEqual(['Qwen4-35B-A3B-Balanced.strata', 'Qwen4-35B-A3B-Balanced.strata.done']);
    expect(JSON.parse(getSetting('strata_descargados')!)).toEqual(['qwen4-35b-a3b:compact']);
    // Queda solo Compact: quitarlo borra la carpeta entera (también PLE y visión).
    archivos([['Qwen4-35B-A3B-Compact.strata', 11.5e9], ['Qwen4-35B-A3B-PLE-Q4.gguf', 11.5e9], ['Qwen4-35B-A3B-Vision.strata', 0.9e9]]);
    reiniciarCachesStrata();
    expect((await getEstadoStrata()).instalados).toEqual([{ modelo: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', tamano: 'Qwen4-35B-A3B-Compact', gb: 23.9 }]);
    vi.mocked(fs.rmSync).mockClear();
    await desinstalarModeloStrata('qwen4-35b-a3b', 'Qwen4-35B-A3B-Compact');
    expect(fs.rmSync).toHaveBeenCalledWith(dir, expect.objectContaining({ recursive: true }));
    expect(JSON.parse(getSetting('strata_descargados')!)).toEqual([]);
  });

  it('cambia de modelo con el PUT: valida, vuelve al tamaño recomendado y lanza con su --family/--model', async () => {
    installTree();
    await expect(actualizarAjustesStrata({ modelo: 'modelo-que-no-existe' })).rejects.toThrow('no tiene ese modelo');
    setSetting('strata_paquete', 'compact');
    const estado = await actualizarAjustesStrata({ modelo: 'ornith' });
    expect(estado.ajustes).toMatchObject({ modelo: 'ornith', paquete: 'Q5_K_M' });
    expect(estado.paquetes.map(p => p.id)).toEqual(['Q4_K_M', 'Q5_K_M', 'Q6_K']);
    expect(estado.modelo).toMatchObject({ familia: 'ornith', descargado: false });
    await expect(actualizarAjustesStrata({ paquete: 'balanced' })).rejects.toThrow('no es de este modelo');
    expect((await actualizarAjustesStrata({ paquete: 'Q4_K_M' })).ajustes.paquete).toBe('Q4_K_M');
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Ornith-1.5-35B-A3B:Q4_K_M' }] }));
    await encenderStrata(); await settleTask();
    const argv = fakes.spawn.mock.calls.find(call => call[1]?.includes('--family'))![1] as string[];
    expect(argv.slice(1, 6)).toEqual(['launch', '--family', 'ornith', '--model', 'Q4_K_M']);
    const encendido = await getEstadoStrata();
    expect(encendido.modelo).toMatchObject({ familia: 'ornith', paquete: 'Q4_K_M', descargado: true });
    await expect(actualizarAjustesStrata({ modelo: 'qwen4-35b-a3b' })).rejects.toThrow('Apaga Strata para cambiar de modelo');
  });

  it('listos: junta lo marcado como descargado y los Qwen4 con su .done; «Recomendado» solo si cabe', async () => {
    fakes.gpus = [{ nombre: 'GPU de prueba', tipo: 'nvidia', vramMb: 8192 }];
    const carpeta = await fsReal.mkdtemp(path.join(os.tmpdir(), 'strata-listos-'));
    try {
      const qwen4 = path.join(carpeta, 'models', 'qwen4-35b-a3b');
      await fsReal.mkdir(qwen4, { recursive: true });
      await fsReal.writeFile(path.join(qwen4, 'Qwen4-35B-A3B-Compact.strata.done'), '');
      setSetting('strata_carpeta', carpeta);
      setSetting('strata_descargados', JSON.stringify(['ornith:Q4_K_M', 'nada:X', 'ornith:no-existe']));
      const { listos } = await getEstadoStrata();
      expect(listos).toEqual(expect.arrayContaining([
        { modelo: 'ornith', nombre: 'Ornith-1.5-35B-A3B', paquete: 'Q4_K_M', encaja: 'si' },
        { modelo: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', paquete: 'compact', encaja: 'justo' },
      ]));
      expect(listos).toHaveLength(2);
    } finally {
      await fsReal.rm(carpeta, { recursive: true, force: true });
    }
    const sinMemoria = evaluarOtroModelo('qwen36', 16, 6);
    expect(sinMemoria.paquetes[0]).toMatchObject({ encaja: 'no', recomendado: false });
  });

  it('rechaza encendido cuando la plataforma no está soportada', async () => {
    fakes.platform.mockReturnValue('linux');
    await expect(encenderStrata()).rejects.toThrow('no está instalado o no es compatible');
  });

  it('elige solo un disco con espacio y lo fija al encender', async () => {
    installTree();
    fakes.discos = new Map([['C:\\', 20e9], ['D:\\', 117e9], ['E:\\', 118e9]]); reiniciarCachesStrata();
    const antes = (await getEstadoStrata()).almacenamiento;
    expect(antes).toMatchObject({ carpeta: 'E:\\Strata-data', automatica: true, libresGb: 118, necesariosGb: 31.4, alcanza: true });
    expect(antes.opciones).toEqual([
      { carpeta: CARPETA_C, libresGb: 20, alcanza: false },
      { carpeta: 'D:\\Strata-data', libresGb: 117, alcanza: true },
      { carpeta: 'E:\\Strata-data', libresGb: 118, alcanza: true },
    ]);
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await encenderStrata(); await settleTask();
    const argv = fakes.spawn.mock.calls.find(call => call[1]?.includes('--family'))![1] as string[];
    expect(argv[argv.indexOf('--data-dir') + 1]).toBe('E:\\Strata-data');
    expect(getSetting('strata_carpeta')).toBe('E:\\Strata-data');
    fakes.discos.set('D:\\', 500e9); reiniciarCachesStrata();
    expect((await getEstadoStrata()).almacenamiento).toMatchObject({ carpeta: 'E:\\Strata-data', automatica: false });
  });

  it('detecta la marca de descarga del paquete en la carpeta elegida con Strata apagado', async () => {
    fakes.gpus = [{ nombre: 'GPU de prueba', tipo: 'nvidia', vramMb: 24576 }];
    const carpeta = await fsReal.mkdtemp(path.join(os.tmpdir(), 'strata-descarga-'));
    try {
      const modelos = path.join(carpeta, 'models', 'qwen4-35b-a3b');
      await fsReal.mkdir(modelos, { recursive: true });
      setSetting('strata_carpeta', carpeta);
      setSetting('strata_paquete', 'balanced');

      expect((await getEstadoStrata()).modelo).toEqual({ id: null, familia: 'qwen4-35b-a3b', paquete: 'balanced', descargado: false });
      await fsReal.writeFile(path.join(modelos, 'Qwen4-35B-A3B-Compact.strata.done'), '');
      expect((await getEstadoStrata()).modelo.descargado).toBe(false);
      await fsReal.writeFile(path.join(modelos, 'Qwen4-35B-A3B-Balanced.strata.done'), '');
      expect((await getEstadoStrata()).modelo.descargado).toBe(true);
    } finally {
      await fsReal.rm(carpeta, { recursive: true, force: true });
    }
  });

  it('no arranca nada si ningún disco alcanza, y descuenta lo ya descargado', async () => {
    installTree();
    fakes.discos = new Map([['C:\\', 10e9], ['D:\\', 20e9]]); reiniciarCachesStrata();
    const estado = await getEstadoStrata();
    expect(estado.almacenamiento).toMatchObject({ carpeta: 'D:\\Strata-data', alcanza: false, necesariosGb: 31.4 });
    await expect(encenderStrata()).rejects.toThrow('No hay espacio: hacen falta 31.4 GB y hay 20 GB libres en D:\\Strata-data');
    expect(fakes.spawn).not.toHaveBeenCalled();
    expect((await getEstadoStrata()).tarea).toBeNull();
    fakes.carpetas.set(CARPETA_C, 23.4e9);
    reiniciarCachesStrata();
    expect((await getEstadoStrata()).almacenamiento).toMatchObject({ carpeta: CARPETA_C, necesariosGb: 8, alcanza: true });
  });

  it('cuenta solo las piezas terminadas de un .part con varias conexiones', async () => {
    installTree();
    const pieza = 32 * 1024 * 1024;
    fakes.listados.set(CARPETA_C, [
      { name: 'listo.strata', size: 1e9 },
      { name: 'modelo.gguf.part', size: 20e9 },             // inflado: una conexión ya escribió cerca del final
      { name: 'modelo.gguf.part.chunks', size: 200 },
    ]);
    const chunks = path.join(CARPETA_C, 'modelo.gguf.part.chunks');
    fakes.files.set(chunks, JSON.stringify({ v: 1, total: 22e9, chunk: pieza, done: [[0, 50], [600, 650]] }));
    const esperado = 1e9 + 100 * pieza;                       // 1 GB terminado + 100 piezas = 4,36 GB
    expect((await getEstadoStrata()).almacenamiento.necesariosGb).toBe(Math.round((23.4 - esperado / 1e9 + 8) * 10) / 10);
    fakes.files.set(chunks, '{"v": 1, "total": 22e9, "chu');  // a medio escribir: se queda con la última lectura
    reiniciarCachesStrata(); fakes.files.set(chunks, JSON.stringify({ v: 1, total: 22e9, chunk: pieza, done: [[0, 50], [600, 650]] }));
    await getEstadoStrata();
    fakes.files.set(chunks, '{"v": 1, "total": 22e9, "chu');
    await new Promise(resolve => setTimeout(resolve, 3100));
    expect((await getEstadoStrata()).almacenamiento.necesariosGb).toBe(Math.round((23.4 - esperado / 1e9 + 8) * 10) / 10);
  });

  it('sin piezas anotadas todavía, cuenta el tamaño del .part que va creciendo', async () => {
    installTree();
    fakes.listados.set(CARPETA_C, [
      { name: 'modelo.strata.part', size: 3.5e9 },
      { name: 'modelo.strata.part.chunks', size: 61 },
    ]);
    fakes.files.set(path.join(CARPETA_C, 'modelo.strata.part.chunks'), JSON.stringify({ v: 1, total: 19.4e9, chunk: 33554432, done: [] }));
    expect((await getEstadoStrata()).almacenamiento.necesariosGb).toBe(Math.round((23.4 - 3.5 + 8) * 10) / 10);
  });

  it('cambia de carpeta con el PUT, vuelve a automática y lo rechaza con Strata encendido', async () => {
    installTree();
    fakes.discos = new Map([['C:\\', 100e9], ['D:\\', 117e9]]); reiniciarCachesStrata();
    expect((await actualizarAjustesStrata({ carpeta: 'D:\\Strata-data' })).almacenamiento).toMatchObject({ carpeta: 'D:\\Strata-data', automatica: false });
    expect((await actualizarAjustesStrata({ carpeta: null })).almacenamiento).toMatchObject({ carpeta: CARPETA_C, automatica: true });
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await encenderStrata(); await settleTask();
    await expect(actualizarAjustesStrata({ carpeta: 'D:\\Strata-data' })).rejects.toThrow('Apaga Strata para cambiar de carpeta');
    await expect(actualizarAjustesStrata({ carpeta: CARPETA_C })).resolves.toBeTruthy();
  });

  it('espera más de 60 min mientras la descarga avanza y muestra cuánto lleva', async () => {
    installTree();
    vi.useFakeTimers();
    try {
      let lista = false;
      const CARPETA_MODELO = path.win32.join(CARPETA_C, 'models', 'qwen4-35b-a3b');
      fetchMock.mockImplementation(async input => {
        if (!String(input).endsWith('/health')) return Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] });
        // La carpeta del modelo crece; el resto de la carpeta de Strata (otros modelos, 30 GB) no cuenta en el avance.
        const modelo = Math.min((fakes.carpetas.get(CARPETA_MODELO) ?? 0) + 20e6, 23.4e9);
        fakes.carpetas.set(CARPETA_MODELO, modelo);
        fakes.carpetas.set(CARPETA_C, 30e9 + modelo);
        return new Response(null, { status: lista ? 200 : 503 });
      });
      await encenderStrata();
      await vi.advanceTimersByTimeAsync(90 * 60_000);
      const estado = await getEstadoStrata();
      expect(estado.servidor.estado).toBe('arrancando');
      expect(estado.descarga?.totalGb).toBe(23.4);
      expect(estado.descarga!.descargadosGb).toBeGreaterThan(15);
      expect(estado.descarga!.descargadosGb).toBeLessThan(23.4);
      lista = true;
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await getEstadoStrata()).servidor.estado).toBe('encendido');
      expect((await getEstadoStrata()).descarga).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('marca error y corta launch si en 20 min nada avanza', async () => {
    installTree();
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation(async () => new Response(null, { status: 503 }));
      await encenderStrata();
      await vi.advanceTimersByTimeAsync(19 * 60_000);
      expect((await getEstadoStrata()).servidor.estado).toBe('arrancando');
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect((await getEstadoStrata()).servidor).toMatchObject({ estado: 'error', error: expect.stringContaining('no avanza desde hace 20 minutos') });
      expect(launchProc!.kill).toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
