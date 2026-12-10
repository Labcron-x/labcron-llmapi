import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, initDb, setSetting } from '../../db/index.js';
import {
  apagarMotorLocal, borrarModeloLocal, descargarModeloLocal, encenderMotorLocal, getServidorLocal,
} from '../../services/motor-local.js';

const simulacion = vi.hoisted(() => ({ spawn: vi.fn(), json: vi.fn<() => string | undefined>() }));
vi.mock('node:child_process', async importar => ({
  ...(await importar<typeof import('node:child_process')>()), spawn: simulacion.spawn,
}));
vi.mock('node:fs/promises', async importar => {
  const fs = await importar<typeof import('node:fs/promises')>();
  return {
    ...fs,
    readFile: (archivo: string, encoding: BufferEncoding) => {
      const json = archivo.endsWith('presets-llamacpp.json') ? simulacion.json() : undefined;
      return json === undefined ? fs.readFile(archivo, encoding) : Promise.resolve(json);
    },
  };
});

const repo = 'unsloth/Qwen4-35B-A3B-GGUF';
const qwen = `${repo}:UD-Q4_K_XL`;
const otro = 'equipo/otro:Q4_K_M';
const opciones = [
  'load-mode = mmap', 'lazy-mode = on', 'override-tensor = per_layer_token_embd=CPU',
  'temp = 1', 'top-p = 0.95', 'top-k = 20', 'min-p = 0',
  'cache-type-k = q8_0', 'cache-type-v = q8_0', 'spec-type = draft-mtp', 'spec-draft-n-max = 2',
];

describe('presets de llama.cpp', () => {
  let home: string;
  let ini: string;
  let cache: string;
  let flujo: ReadableStreamDefaultController<Uint8Array>;
  const instalados = new Set<string>();
  const router = vi.fn<typeof fetch>();

  function rutaGguf(id: string) {
    const [repositorio, cuant] = id.split(':');
    return path.join(cache, `models--${repositorio.replace('/', '--')}`, 'snapshots', 'sha', `modelo-${cuant}.gguf`);
  }

  function instalarModelo(id: string) {
    const archivo = rutaGguf(id);
    mkdirSync(path.dirname(archivo), { recursive: true });
    writeFileSync(archivo, 'GGUF');
    instalados.add(id);
  }

  function llamadas(ruta: string) {
    return router.mock.calls.filter(([url]) => String(url).endsWith(ruta));
  }

  beforeEach(async () => {
    home = mkdtempSync(path.join(os.tmpdir(), 'motor-local-presets-'));
    const raiz = path.join(home, '.labcron', 'motor-local');
    ini = path.join(raiz, 'presets.ini');
    cache = path.join(raiz, 'modelos');
    vi.spyOn(os, 'homedir').mockReturnValue(home);
    vi.spyOn(os, 'platform').mockReturnValue('win32');
    vi.spyOn(os, 'arch').mockReturnValue('x64');
    vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
    const libre = createServer().listen(0, '127.0.0.1');
    await new Promise<void>(resolve => libre.once('listening', resolve));
    vi.stubEnv('LABCRON_MOTOR_LOCAL_PUERTO', String((libre.address() as { port: number }).port));
    await new Promise<void>(resolve => libre.close(() => resolve()));

    initDb(':memory:');
    const binarios = path.join(raiz, 'b13023-cpu');
    mkdirSync(binarios, { recursive: true });
    writeFileSync(path.join(binarios, 'llama-server.exe'), '');
    setSetting('motor_local_version', 'b13023');
    setSetting('motor_local_backend', 'cpu');
    simulacion.spawn.mockReset().mockImplementation(() => new EventEmitter());
    simulacion.json.mockReset();
    instalados.clear();
    router.mockReset().mockImplementation(async (entrada, init) => {
      const url = new URL(String(entrada));
      if (url.pathname === '/health') return new Response();
      if (url.pathname === '/models/sse') {
        return new Response(new ReadableStream<Uint8Array>({ start(controller) { flujo = controller; } }));
      }
      if (init?.method === 'POST') return Response.json({ success: true });
      if (init?.method === 'DELETE') {
        const id = url.searchParams.get('model')!;
        if (simulacion.spawn.mock.lastCall?.[1].includes('--models-preset') && id === qwen) {
          return Response.json({ error: { message: `model name=${id} is not removable (not from cache)` } }, { status: 500 });
        }
        rmSync(rutaGguf(id));
        instalados.delete(id);
        return Response.json({ success: true });
      }
      return Response.json({ data: [...instalados].map(id => ({ id })) });
    });
    vi.stubGlobal('fetch', router);
  });

  afterEach(async () => {
    await apagarMotorLocal();
    getDb().close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(home, { recursive: true, force: true });
  });

  it('escribe las once opciones solo para el Qwen instalado y pasa la ruta al proceso', async () => {
    instalarModelo(qwen);
    instalarModelo(otro);
    const pendiente = `${repo}:Q8_0`;
    instalarModelo(pendiente);
    writeFileSync(path.join(cache, 'unfinished-downloads.json'), JSON.stringify({ downloads: [{ model: pendiente }] }));

    await encenderMotorLocal();

    expect(readFileSync(ini, 'utf8')).toBe(['version = 1', '', `[${qwen}]`, ...opciones, ''].join('\n'));
    expect(simulacion.spawn.mock.lastCall?.[1].slice(-2)).toEqual(['--models-preset', ini]);
  });

  it('borra el archivo anterior y omite el argumento si no hay modelos con preset', async () => {
    instalarModelo(otro);
    writeFileSync(ini, 'preset anterior');

    await encenderMotorLocal();

    expect(existsSync(ini)).toBe(false);
    expect(simulacion.spawn.mock.lastCall?.[1]).not.toContain('--models-preset');
  });

  it.each([{ 'top-p\n[*]': 0.95 }, { temp: '1\nctx-size = 4096' }, { temp: '[1]' }])(
    'ignora el JSON completo si alguna opción es inválida (%j)', async invalida => {
      instalarModelo(qwen);
      writeFileSync(ini, 'preset anterior');
      simulacion.json.mockReturnValue(JSON.stringify({ version: 1, presets: { [repo]: { 'lazy-mode': 'on', ...invalida } } }));

      await encenderMotorLocal();

      expect(getServidorLocal()).toMatchObject({ estado: 'encendido', error: /Clave o valor inválido/ });
      expect(existsSync(ini)).toBe(false);
      expect(simulacion.spawn.mock.lastCall?.[1]).not.toContain('--models-preset');
    },
  );

  it.each(['sin descargas', 'con otra descarga', 'sesión temporal'])(
    'actualiza el INI al terminar la descarga en una sesión %s', async condicion => {
      if (condicion !== 'sesión temporal') await encenderMotorLocal();
      if (condicion === 'con otra descarga') await descargarModeloLocal(otro);
      await descargarModeloLocal(qwen);
      await vi.waitFor(() => expect(llamadas('/models/sse')).toHaveLength(1));

      instalarModelo(qwen);
      flujo.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ model: qwen, event: 'download_finished' })}\n\n`));

      await vi.waitFor(() => expect(llamadas('/v1/models')).toHaveLength(2));
      expect(llamadas('/models?reload=1')).toHaveLength(1);
      expect(readFileSync(ini, 'utf8')).toContain(`[${qwen}]`);
      if (condicion === 'sin descargas') {
        expect(simulacion.spawn).toHaveBeenCalledTimes(2);
        expect(simulacion.spawn.mock.lastCall?.[1].slice(-2)).toEqual(['--models-preset', ini]);
      } else {
        expect(simulacion.spawn).toHaveBeenCalledTimes(1);
      }
    },
  );

  it('recarga después de borrar el último modelo con preset de una sesión que arrancó con el archivo', async () => {
    instalarModelo(qwen);
    instalarModelo(otro);
    await encenderMotorLocal();

    expect(await borrarModeloLocal(otro)).toBe(true);
    expect(simulacion.spawn).toHaveBeenCalledTimes(1);
    expect(await borrarModeloLocal(qwen)).toBe(true);

    expect(simulacion.spawn).toHaveBeenCalledTimes(2);
    expect(simulacion.spawn.mock.lastCall?.[1]).not.toContain('--models-preset');
    expect(llamadas('/models?reload=1')).toHaveLength(2);
    expect(existsSync(ini)).toBe(false);
  });
});
