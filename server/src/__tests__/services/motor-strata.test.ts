import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decrypt } from '../../lib/crypto.js';
import { getDb, getSetting, initDb, setSetting } from '../../db/index.js';
import {
  apagarStrata, arrancarStrata, actualizarAjustesStrata, encenderStrata,
  evaluarPaquetes, getEstadoStrata, instalarStrata,
} from '../../services/motor-strata.js';

const fakes = vi.hoisted(() => ({
  spawn: vi.fn(), execFile: vi.fn(), localEncendido: vi.fn(), apagarLocal: vi.fn(),
  platform: vi.fn(() => 'win32'), arch: vi.fn(() => 'x64'), homedir: vi.fn(() => ''),
  totalmem: vi.fn(() => 32 * 1024 ** 3), freemem: vi.fn(() => 24 * 1024 ** 3), cpus: vi.fn(() => []),
  files: new Map<string, string>(),
}));
vi.mock('node:fs', async importar => {
  const actual = await importar<typeof import('node:fs')>();
  const existsSync = vi.fn((file: string | Buffer | URL) => fakes.files.has(String(file)) || actual.existsSync(file));
  const writeFileSync = vi.fn((file: string | Buffer | URL, data: string | NodeJS.ArrayBufferView) => { fakes.files.set(String(file), String(data)); });
  const readFileSync = vi.fn((file: string | Buffer | URL, options?: BufferEncoding | { encoding?: BufferEncoding }) => {
    const value = fakes.files.get(String(file));
    if (value !== undefined) return typeof options === 'string' || options?.encoding ? value : Buffer.from(value);
    return actual.readFileSync(file, options as BufferEncoding);
  });
  const mkdirSync = vi.fn();
  const rmSync = vi.fn((target: string | Buffer | URL) => { const prefix = String(target); for (const file of fakes.files.keys()) if (file.startsWith(prefix)) fakes.files.delete(file); });
  return { ...actual, existsSync, writeFileSync, readFileSync, mkdirSync, rmSync,
    default: { ...actual.default, existsSync, writeFileSync, readFileSync, mkdirSync, rmSync } };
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
  detectarHardware: async () => ({ ramTotalMb: 32768, ramLibreMb: 24576, cpuNucleos: 8, gpus: [] }),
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
function installTree(home: string) {
  const root = path.join(home, 'localappdata', 'Strata', 'terminal', 'current');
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
    fakes.files.clear();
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
    root = path.join(home, 'localappdata', 'Strata', 'terminal', 'current');
    vi.stubEnv('LOCALAPPDATA', path.join(home, 'localappdata'));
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
    setSetting('strata_paquete', 'balanced');
    let finishHealth!: () => void;
    fetchMock.mockImplementation(async input => String(input).endsWith('/health')
      ? new Promise<Response>(resolve => { finishHealth = () => resolve(Response.json({ status: 'ok' })); })
      : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:balanced' }] }));
    encenderStrata();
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
    expect(argv).toEqual([path.join(root, 'strata.py'), 'launch', '--family', 'qwen4-35b-a3b', '--model', 'balanced', '--yes', '--restart', '--no-tui', '--access', 'local', '--port', '3012', '--api-key-env', 'LABCRON_STRATA_KEY', '--output', 'json']);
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

  it('apaga llama.cpp antes de lanzar, y corta enseguida si launch falla', async () => {
    installTree(home);
    fakes.localEncendido.mockReturnValue('http://127.0.0.1:3011/v1');
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    encenderStrata(); await settleTask();
    expect(fakes.apagarLocal).toHaveBeenCalledOnce();
    await apagarStrata();
    fetchMock.mockClear();
    fakes.spawn.mockImplementationOnce(() => {
      const failed = proceso();
      queueMicrotask(() => { failed.stderr.write('launch failed detail'); failed.exitCode = 9; failed.emit('close', 9); });
      return failed;
    });
    fetchMock.mockRejectedValue(new Error('health must not be polled after launch failure'));
    encenderStrata(); await settleTask();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:3012/health');
    expect((await getEstadoStrata()).servidor).toMatchObject({ estado: 'error', error: expect.stringContaining('código 9') });
    expect((await getEstadoStrata()).servidor.error).toContain('launch failed detail');
  });

  it('apaga sin esperar close si launch ya terminó y pausa los modelos registrados', async () => {
    installTree(home);
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    encenderStrata(); await settleTask();
    const scope = 'http://127.0.0.1:3012/v1';
    const models = getDb().prepare("SELECT id, enabled FROM models WHERE platform = 'custom' AND endpoint_scope = ?").all((await import('../../lib/endpoint-scope.js')).endpointScopeForBaseUrl(scope)) as { id: number; enabled: number }[];
    expect(models).toHaveLength(1); expect(models[0].enabled).toBe(1);
    launchProc!.exitCode = 0; launchProc!.emit('close', 0);
    await expect(apagarStrata()).resolves.toBeUndefined();
    expect(launchProc!.kill).not.toHaveBeenCalled();
    expect(getDb().prepare('SELECT enabled FROM models WHERE id = ?').get(models[0].id)).toEqual({ enabled: 0 });
    expect(fakes.spawn.mock.calls.some(call => call[1]?.includes('--stop'))).toBe(true);
  });

  it('autoarranca y rechaza cambiar paquete con Strata encendido', async () => {
    installTree(home); setSetting('strata_auto_arranque', '1');
    fetchMock.mockImplementation(async input => String(input).endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    await arrancarStrata(); await settleTask();
    expect(fakes.spawn.mock.calls.some(call => call[1]?.includes('--family'))).toBe(true);
    await expect(actualizarAjustesStrata({ paquete: 'balanced' })).rejects.toThrow('Apaga Strata');
  });

  it('calcula recomendado y encaje para 6 GB + 32 GB, 24 GB y sin GPU', () => {
    const seis = evaluarPaquetes(32, 6); expect(seis.recomendado).toBe('compact'); expect(seis.paquetes.map(p => p.encaja)).toEqual(['justo', 'no', 'no']);
    const veinticuatro = evaluarPaquetes(32, 24); expect(veinticuatro.recomendado).toBe('balanced'); expect(veinticuatro.paquetes[1].encaja).toBe('si');
    const sinGpu = evaluarPaquetes(32, null); expect(sinGpu.recomendado).toBe('compact'); expect(sinGpu.paquetes[0].encaja).toBe('justo');
  });

  it('rechaza encendido cuando la plataforma no está soportada', () => {
    fakes.platform.mockReturnValue('linux');
    expect(() => encenderStrata()).toThrow('no está instalado o no es compatible');
  });
});
