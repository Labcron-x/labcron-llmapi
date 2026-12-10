import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, getSetting, initDb, setSetting } from '../../db/index.js';
import { leerModelos, leerPrioridad } from '../../lib/orquestador-prioridad.js';
import {
  actualizarAjustesLocal, apagarMotorLocal, arrancarMotorLocal, borrarModeloLocal, cerrarMotorLocal,
  descargarModeloLocal, encenderMotorLocal, getAjustesLocal, getCatalogoLocal, getModelosLocales,
  getMotorPrioridadLocal, getServidorLocal, quantGguf,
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
const qwen = `${repo}:Q4_K_XL`;
const shardQwen = 'Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf';
const otro = 'equipo/otro:Q4_K_M';
const opciones = [
  'load-mode = mmap', 'lazy-mode = on', 'override-tensor = per_layer_token_embd=CPU',
  'temp = 1', 'top-p = 0.95', 'top-k = 20', 'min-p = 0',
  'cache-type-k = q8_0', 'cache-type-v = q8_0', 'spec-type = draft-mtp', 'spec-draft-n-max = 2',
];
const presetGlobal = (nivel: string, presupuesto: number) =>
  `version = 1\n\n[*]\nreasoning-effort = ${nivel}\nreasoning-budget = ${presupuesto}\n`;

describe('presets de llama.cpp', () => {
  let home: string;
  let ini: string;
  let cache: string;
  let flujo: ReadableStreamDefaultController<Uint8Array>;
  let config: string;
  const instalados = new Set<string>();
  const router = vi.fn<typeof fetch>();

  function rutaGguf(id: string) {
    const [repositorio, cuant] = id.split(':');
    const snapshot = path.join(cache, `models--${repositorio.replace('/', '--')}`, 'snapshots', 'sha');
    return id === qwen ? path.join(snapshot, 'UD-Q4_K_XL', shardQwen) : path.join(snapshot, `modelo-${cuant}.gguf`);
  }

  function instalarModelo(id: string) {
    const archivo = rutaGguf(id);
    mkdirSync(path.dirname(archivo), { recursive: true });
    writeFileSync(archivo, 'GGUF');
    if (id === qwen) writeFileSync(archivo.replace('-00001-of-', '-00002-of-'), 'GGUF');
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
    config = path.join(home, '.config', 'orquestar-agentes', 'config');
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
        if (readFileSync(ini, 'utf8').includes(`[${id}]\n`)) {
          return Response.json({ error: { message: `model name=${id} is not removable (not from cache)` } }, { status: 500 });
        }
        rmSync(rutaGguf(id));
        if (id === qwen) rmSync(rutaGguf(id).replace('-00001-of-', '-00002-of-'));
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
    expect(quantGguf(shardQwen)).toBe('Q4_K_XL');
    instalarModelo(qwen);
    instalarModelo(otro);
    const pendiente = `${repo}:Q8_0`;
    instalarModelo(pendiente);
    writeFileSync(path.join(cache, 'unfinished-downloads.json'), JSON.stringify({ downloads: [{ model: `${repo}:UD-Q8_0` }] }));

    const enDisco = await getModelosLocales();
    expect(enDisco.map(modelo => modelo.id)).toEqual(expect.arrayContaining([qwen, otro]));
    expect(enDisco).toHaveLength(2);
    await actualizarAjustesLocal({ razonamiento: 'medium' });
    await encenderMotorLocal();

    expect(readFileSync(ini, 'utf8')).toBe(presetGlobal('medium', 4096) + ['', `[${qwen}]`, ...opciones, ''].join('\n'));
    expect(simulacion.spawn.mock.lastCall?.[1].slice(-2)).toEqual(['--models-preset', ini]);
  });

  it('reconoce el modelo del catálogo cuando GET /models usa el id de llama.cpp', async () => {
    instalados.add(qwen);
    await encenderMotorLocal();

    const consultasAnteriores = llamadas('/models').length;
    const catalogo = await getCatalogoLocal();
    expect(llamadas('/models')).toHaveLength(consultasAnteriores + 1);
    expect(catalogo.find(modelo => modelo.id === qwen)).toMatchObject({
      estado: 'descargado', version: 'UD-Q4_K_XL',
    });
  });

  it('migra el modelo elegido al leerlo y normaliza una selección nueva al escribirla', async () => {
    const archivo = path.join(path.dirname(ini), 'modelo-elegido');
    setSetting('motor_local_modelo', `${repo}:ud-Q4_K_XL`);
    writeFileSync(archivo, `${repo}:ud-Q4_K_XL\n`);

    expect(getAjustesLocal().modelo).toBe(qwen);
    expect(getSetting('motor_local_modelo')).toBe(qwen);
    expect(readFileSync(archivo, 'utf8')).toBe(`${qwen}\n`);

    const liviano = `${repo}:IQ2_XXS`;
    expect((await actualizarAjustesLocal({ modelo: `${repo}:UD-IQ2_XXS` })).modelo).toBe(liviano);
    expect(getSetting('motor_local_modelo')).toBe(liviano);
    expect(readFileSync(archivo, 'utf8')).toBe(`${liviano}\n`);
  });

  it('activa local con el modelo elegido, sigue sus cambios y restaura la prioridad al apagar', async () => {
    const otrasLineas = 'LABCRON_KEY="fixture"\r\nAGY_MODELO=gemini-4-hydrogen\r\nLOCAL_RAZONAMIENTO=high\r\n';
    mkdirSync(path.dirname(config), { recursive: true });
    writeFileSync(config, otrasLineas
      + 'ORQ_PRIORIDAD="codex agy gemini-cli labcron" # orq-orden=codex local agy opencode gemini-cli labcron\r\n'
      + 'ORQ_DESACTIVADOS="local opencode"\r\n');
    const anterior = leerPrioridad(home);
    await actualizarAjustesLocal({ modelo: qwen });

    await encenderMotorLocal();
    expect(leerPrioridad(home)).toEqual(anterior.map(a => a.id === 'local' ? { ...a, activo: true } : a));
    expect(leerModelos(home).local).toBe(`llamacpp/${qwen}`);
    expect(JSON.parse(getSetting('orquestador_local_previo')!)).toEqual({ activo: false, modelo: null });
    expect(await getMotorPrioridadLocal()).toEqual({ nombre: 'llama.cpp', modelo: 'Qwen4 35B · Máxima calidad (UD-Q4_K_XL)' });
    expect(readFileSync(config, 'utf8')).toContain(otrasLineas);

    await actualizarAjustesLocal({ modelo: otro });
    expect(leerModelos(home).local).toBe(`llamacpp/${otro}`);
    expect(await getMotorPrioridadLocal()).toEqual({ nombre: 'llama.cpp', modelo: otro });

    await apagarMotorLocal();
    expect(leerPrioridad(home)).toEqual(anterior);
    expect(leerModelos(home).local).toBeNull();
    expect(getSetting('orquestador_local_previo')).toBeUndefined();
    expect(await getMotorPrioridadLocal()).toBeNull();
    expect(readFileSync(config, 'utf8')).toContain(otrasLineas);
  });

  it('recupera la prioridad pendiente al arrancar el router con el motor apagado', async () => {
    mkdirSync(path.dirname(config), { recursive: true });
    writeFileSync(config, `ORQ_PRIORIDAD="codex agy opencode gemini-cli labcron local"\nLOCAL_MODELO="llamacpp/${qwen}"\n`);
    const previo = { activo: false, modelo: 'strata/qwen4-35b-a3b-balanced' };
    setSetting('orquestador_local_previo', JSON.stringify(previo));

    vi.stubEnv('NODE_ENV', 'production');
    try {
      arrancarMotorLocal();
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(leerPrioridad(home).find(a => a.id === 'local')?.activo).toBe(previo.activo);
      expect(leerModelos(home).local).toBe(previo.modelo);
      expect(getSetting('orquestador_local_previo')).toBeUndefined();
    } finally {
      process.removeListener('exit', cerrarMotorLocal);
    }
  });

  it('preserva la prioridad al descargar con una sesión temporal hasta que se enciende explícitamente', async () => {
    await actualizarAjustesLocal({ modelo: qwen });
    await descargarModeloLocal(qwen);
    expect(getServidorLocal().estado).toBe('apagado');
    expect(await getMotorPrioridadLocal()).toBeNull();
    expect(existsSync(config)).toBe(false);
    expect(getSetting('orquestador_local_previo')).toBeUndefined();

    await encenderMotorLocal();
    expect(simulacion.spawn).toHaveBeenCalledTimes(1);
    expect(leerPrioridad(home).find(a => a.id === 'local')?.activo).toBe(true);
    expect(leerModelos(home).local).toBe(`llamacpp/${qwen}`);
  });

  it('escribe el preset global y pasa su ruta aunque ningún modelo tenga preset', async () => {
    instalarModelo(otro);
    writeFileSync(ini, 'preset anterior');

    await encenderMotorLocal();

    expect(readFileSync(ini, 'utf8')).toBe(presetGlobal('low', 1024));
    expect(simulacion.spawn.mock.lastCall?.[1].slice(-2)).toEqual(['--models-preset', ini]);
  });

  it('aplica un cambio de razonamiento al recargar el inventario sin reiniciar el motor', async () => {
    instalarModelo(qwen);
    await encenderMotorLocal();
    expect(readFileSync(ini, 'utf8')).toMatch(/^version = 1\n\n\[\*\]\nreasoning-effort = low\n/);
    router.mockImplementationOnce(async (_entrada, init) => {
      expect(init?.method ?? 'GET').toBe('GET');
      expect(readFileSync(ini, 'utf8')).toBe(presetGlobal('high', -1) + ['', `[${qwen}]`, ...opciones, ''].join('\n'));
      return Response.json({ data: [] });
    });

    expect((await actualizarAjustesLocal({ razonamiento: 'high' })).razonamiento).toBe('high');

    expect(getSetting('motor_local_razonamiento')).toBe('high');
    expect(llamadas('/models?reload=1')).toHaveLength(1);
    expect(getServidorLocal()).toMatchObject({ estado: 'encendido', error: null });
    expect(simulacion.spawn).toHaveBeenCalledTimes(1);
  });

  it.each([{ 'top-p\n[*]': 0.95 }, { temp: '1\nctx-size = 4096' }, { temp: '[1]' }])(
    'ignora el JSON completo si alguna opción es inválida (%j)', async invalida => {
      instalarModelo(qwen);
      writeFileSync(ini, 'preset anterior');
      simulacion.json.mockReturnValue(JSON.stringify({ version: 1, presets: { [repo]: { 'lazy-mode': 'on', ...invalida } } }));

      await encenderMotorLocal();

      expect(getServidorLocal()).toMatchObject({ estado: 'encendido', error: /Clave o valor inválido/ });
      expect(readFileSync(ini, 'utf8')).toBe(presetGlobal('low', 1024));
      expect(simulacion.spawn.mock.lastCall?.[1].slice(-2)).toEqual(['--models-preset', ini]);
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
      expect(simulacion.spawn).toHaveBeenCalledTimes(1);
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
    expect(simulacion.spawn.mock.lastCall?.[1].slice(-2)).toEqual(['--models-preset', ini]);
    expect(llamadas('/models?reload=1')).toHaveLength(2);
    expect(readFileSync(ini, 'utf8')).toBe(presetGlobal('low', 1024));
  });
});
