import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs, { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { getDb, getSetting, getUnifiedApiKey, initDb, setSetting } from '../../db/index.js';
import { decrypt } from '../../lib/crypto.js';
import { endpointScopeForBaseUrl, qualifiedModelMemberId } from '../../lib/endpoint-scope.js';
import { leerModelos, leerPrioridad } from '../../lib/orquestador-prioridad.js';
import {
  apagarMotorLocal, backendSugerido, cerrarMotorLocal, detectarHardware, encenderMotorLocal, getCatalogoLocal, nombresAssets,
} from '../../services/motor-local.js';
import { registerCustomModels } from '../../services/custom-model-register.js';
import { actualizarStrata, iniciarRevisionDiariaStrata, reiniciarCachesStrata } from '../../services/motor-strata.js';
import { customModelSeed } from '../../services/custom-model-seed.js';
import { mintDashboardToken } from '../helpers/auth.js';

const procesos = vi.hoisted(() => ({ execFile: vi.fn(), execFileSync: vi.fn(), spawn: vi.fn() }));
vi.mock('node:child_process', async importar => ({
  ...(await importar<typeof import('node:child_process')>()),
  ...procesos,
}));
vi.mock('../../lib/file-permissions.js', async importar => ({
  ...(await importar<typeof import('../../lib/file-permissions.js')>()),
  restrictToOwner: () => true,
}));

const B = 'b13023';
const TAG = 'https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/' + B;
const carpetaBinarios = `${B}-cpu`;
const nombreCpu = `llama-${B}-bin-win-cpu-x64.zip`;
const ARCHIVO = 'archivo simulado';
const digest = 'sha256:' + createHash('sha256').update(ARCHIVO).digest('hex');
const internet = vi.fn<typeof fetch>();
const fetchHttp = globalThis.fetch;
const id = 'equipo/modelo:Q4_K_M';
const segundoId = 'equipo/segundo:Q8_0';
const tercerId = 'ggml-org/Qwen3.8-27B-GGUF:Q4_K_M';
const etiqueta = 'Labcron local (llama.cpp)';

function nuevoProceso() {
  const proceso = Object.assign(new EventEmitter(), {
    pid: 8012, stderr: new PassThrough(), exitCode: null as number | null, signalCode: null as string | null,
    stdout: new PassThrough(), kill() { this.exitCode = 0; this.emit('close', 0); return true; }, unref() {},
  });
  return proceso;
}

describe('/api/local', () => {
  let home: string;
  let raiz: string;
  let servidor: Server;
  let origen: string;
  let token: string;
  let puerto: string;
  let hijo: ReturnType<typeof nuevoProceso> | undefined;
  let gpu: string;
  let videoControllers: string;
  const diezMinutos = 10 * 60_000;
  let ahora = Date.now();

  async function peticion(ruta: string, method = 'GET', body?: unknown, remota = false, autenticar = true) {
    const headers = new Headers();
    if (autenticar) headers.set('Authorization', `Bearer ${token}`);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (remota) headers.set('X-Forwarded-For', '127.0.0.1, 192.0.2.9');
    const respuesta = await fetchHttp(origen + '/api/local' + ruta, { method, headers, body: JSON.stringify(body) });
    return { status: respuesta.status, body: await respuesta.json() };
  }

  function prepararMotor() {
    const carpeta = path.join(raiz, carpetaBinarios, 'bin');
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(path.join(carpeta, 'llama-server.exe'), '');
    setSetting('motor_local_version', B);
    setSetting('motor_local_backend', 'cpu');
    return carpeta;
  }

  function release(hash = digest) {
    const browser_download_url = `https://github.com/ggml-org/llama.cpp/releases/download/${B}/${nombreCpu}`;
    return { assets: [{ name: nombreCpu, browser_download_url, digest: hash, size: ARCHIVO.length }] };
  }

  function terminarProceso(codigo: number | null, senal: string | null) {
    if (!hijo) return;
    hijo.exitCode = codigo;
    hijo.signalCode = senal;
    hijo.emit('exit', codigo, senal);
    hijo.emit('close', codigo, senal);
    hijo = undefined;
  }

  beforeEach(async () => {
    ahora += diezMinutos;
    vi.spyOn(Date, 'now').mockImplementation(() => ahora);
    home = mkdtempSync(path.join(os.tmpdir(), 'local-test-'));
    raiz = path.join(home, '.labcron', 'motor-local');
    vi.spyOn(os, 'homedir').mockReturnValue(home);
    vi.spyOn(os, 'platform').mockReturnValue('win32');
    vi.spyOn(os, 'arch').mockReturnValue('x64');
    vi.spyOn(os, 'totalmem').mockReturnValue(10_000 * 1024 ** 2);
    vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
    vi.stubEnv('NODE_ENV', 'test');
    const libre = createServer().listen(0, '127.0.0.1');
    await new Promise<void>(resolve => libre.once('listening', resolve));
    puerto = String((libre.address() as { port: number }).port);
    await new Promise<void>(resolve => libre.close(() => resolve()));
    vi.stubEnv('LABCRON_MOTOR_LOCAL_PUERTO', puerto);
    initDb(':memory:');
    token = mintDashboardToken();
    servidor = createApp().listen(0, '127.0.0.1');
    await new Promise<void>(resolve => servidor.once('listening', resolve));
    origen = 'http://127.0.0.1:' + (servidor.address() as { port: number }).port;
    gpu = '';
    videoControllers = 'null';
    hijo = undefined;
    procesos.execFile.mockImplementation((exe: string, args: string[], _opts: unknown, cb: (error: Error | null, result?: { stdout: string; stderr: string }) => void) => {
      const resolver = (stdout = '') => cb(null, { stdout, stderr: '' });
      if (exe === 'nvidia-smi' && gpu) return resolver(gpu);
      if (exe === 'powershell.exe') return resolver(videoControllers);
      if (exe === 'taskkill') {
        terminarProceso(null, 'SIGTERM');
        return resolver();
      }
      if (exe.endsWith('tar.exe') || exe === 'tar') {
        const carpeta = path.join(args[3], 'bin');
        mkdirSync(carpeta);
        writeFileSync(path.join(carpeta, 'llama-server.exe'), '');
        return resolver();
      }
      cb(new Error(`Comando simulado sin resultado: ${exe}`));
    });
    procesos.spawn.mockImplementation((_exe: string, args: string[]) => {
      const proceso = nuevoProceso();
      if (args.includes('--stop')) proceso.exitCode = 0;
      hijo = proceso;
      return proceso;
    });
    internet.mockReset();
    internet.mockImplementation(async () => { throw new Error('Fetch sin simular.'); });
    vi.stubGlobal('fetch', internet);
  });

  afterEach(async () => {
    await apagarMotorLocal();
    servidor.closeAllConnections();
    await new Promise<void>(resolve => servidor.close(() => resolve()));
    getDb().close?.();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    procesos.execFile.mockClear();
    procesos.execFileSync.mockClear();
    procesos.spawn.mockClear();
    rmSync(home, { recursive: true, force: true });
  });

  it('elige los backends según sistema y driver y detecta VRAM desconocida en Windows', async () => {
    const nvidia = (driver: string) => [{ tipo: 'nvidia' as const, nombre: 'NVIDIA', vramMb: 8192, driver }];
    expect(backendSugerido('win32-x64', nvidia('580.01'))).toBe('cuda-13.5');
    expect(backendSugerido('win32-x64', nvidia('550.00'))).toBe('cuda-12.4');
    expect(backendSugerido('win32-x64', nvidia('549.99'))).toBe('vulkan');
    expect(backendSugerido('win32-x64', [])).toBe('cpu');
    expect(backendSugerido('win32-arm64', nvidia('580.01'))).toBe('cpu');
    expect(backendSugerido('darwin-arm64', [])).toBe('metal');
    expect(backendSugerido('darwin-x64', [])).toBe('cpu');
    expect(backendSugerido('linux-x64', nvidia('550.00'))).toBe('vulkan');
    expect(backendSugerido('linux-x64', [])).toBe('cpu');
    expect(backendSugerido('linux-arm64', nvidia('580.01'))).toBe('cpu');

    gpu = 'NVIDIA GeForce RTX, 8192, 580.01';
    expect(await detectarHardware()).toMatchObject({ gpus: [{ tipo: 'nvidia', vramMb: 8192, driver: '580.01' }] });
    ahora += diezMinutos;
    gpu = '';
    videoControllers = JSON.stringify([{ Name: 'AMD Radeon', AdapterRAM: 0xffffffff, DriverVersion: '1.0' }]);
    expect(await detectarHardware()).toMatchObject({ gpus: [{ tipo: 'amd', vramMb: null }] });
    expect((await peticion('/estado')).body.motor.backendSugerido).toBe('vulkan');
    ahora += diezMinutos;
    vi.mocked(os.platform).mockReturnValue('darwin');
    vi.mocked(os.arch).mockReturnValue('arm64');
    expect(await detectarHardware()).toMatchObject({ gpus: [{ tipo: 'apple', vramMb: 10000 }] });
  });

  it('comparte la detección de GPU con el catálogo y la renueva tras diez minutos', async () => {
    gpu = 'NVIDIA GeForce RTX, 8192, 580.01';
    const ramLibre = vi.spyOn(os, 'freemem').mockReturnValue(4000 * 1024 ** 2);
    const cpu = vi.spyOn(os, 'cpus');
    const total = vi.mocked(os.totalmem);
    let responder = () => {};
    procesos.execFile.mockImplementationOnce((_exe, _args, _opts, cb) => {
      responder = () => cb(null, { stdout: gpu, stderr: '' });
    });
    const consultas = Promise.all([peticion('/estado'), peticion('/catalogo')]);
    try {
      await vi.waitFor(() => expect(cpu).toHaveBeenCalledTimes(2));
    } finally {
      responder();
    }
    const [primera, catalogo] = await consultas;
    expect(primera.body.hardware.gpus).toEqual([
      { nombre: 'NVIDIA GeForce RTX', tipo: 'nvidia', vramMb: 8192, driver: '580.01' },
    ]);
    expect(catalogo.status).toBe(200);
    ramLibre.mockReturnValue(3000 * 1024 ** 2);
    total.mockReturnValue(9000 * 1024 ** 2);
    cpu.mockReturnValue([]);
    ahora += diezMinutos - 1;
    expect((await peticion('/estado')).body.hardware).toEqual({
      ramTotalMb: 9000, ramLibreMb: 3000, cpuNucleos: 0, gpus: primera.body.hardware.gpus,
    });
    expect(procesos.execFile).toHaveBeenCalledTimes(1);
    expect(procesos.execFile.mock.calls[0][0]).toBe('nvidia-smi');
    ahora++;
    gpu = 'NVIDIA GeForce RTX, 8192, 581.01';
    expect((await peticion('/estado')).body.hardware.gpus[0].driver).toBe('581.01');
    expect(procesos.execFile).toHaveBeenCalledTimes(2);
  });

  it('selecciona los assets de b13023, incluidas las dos variantes de runtime CUDA', () => {
    expect(nombresAssets('win32-x64', 'cpu')).toEqual([nombreCpu]);
    expect(nombresAssets('win32-x64', 'vulkan')).toEqual([`llama-${B}-bin-win-vulkan-x64.zip`]);
    for (const version of ['12.4', '13.5']) {
      expect(nombresAssets('win32-x64', `cuda-${version}`)).toEqual([
        `llama-${B}-bin-win-cuda-${version}-x64.zip`, `cudart-llama-bin-win-cuda-${version}-x64.zip`,
      ]);
    }
    expect(nombresAssets('win32-arm64', 'cpu')).toEqual([`llama-${B}-bin-win-cpu-arm64.zip`]);
    expect(nombresAssets('darwin-arm64', 'metal')).toEqual([`llama-${B}-bin-macos-arm64.tar.gz`]);
    expect(nombresAssets('darwin-x64', 'cpu')).toEqual([`llama-${B}-bin-macos-x64.tar.gz`]);
    expect(nombresAssets('linux-x64', 'cpu')).toEqual([`llama-${B}-bin-ubuntu-x64.tar.gz`]);
    expect(nombresAssets('linux-x64', 'vulkan')).toEqual([`llama-${B}-bin-ubuntu-vulkan-x64.tar.gz`]);
    expect(nombresAssets('linux-arm64', 'cpu')).toEqual([`llama-${B}-bin-ubuntu-arm64.tar.gz`]);
    expect(nombresAssets('linux-x64', 'cuda-12.4')).toEqual([]);
    expect(nombresAssets('win32-x64', 'constructor')).toEqual([]);
  });

  it('rechaza instalaciones simultáneas y limpia un asset con SHA-256 incorrecto', async () => {
    let responder: (respuesta: Response) => void = () => {};
    internet.mockImplementationOnce(() => new Promise(resolve => { responder = resolve; }));
    internet.mockResolvedValueOnce(new Response(ARCHIVO));
    expect(await peticion('/motor/instalar', 'POST', { backend: 'metal' })).toMatchObject({ status: 400 });
    expect(await peticion('/motor/instalar', 'POST', { backend: 'cpu' })).toMatchObject({
      status: 202, body: { tarea: { tipo: 'instalar-motor', fase: 'descargando', progreso: 0, error: null } },
    });
    expect((await peticion('/motor/instalar', 'POST')).status).toBe(409);
    expect(internet).toHaveBeenCalledWith(TAG, expect.any(Object));
    responder(Response.json(release('sha256:' + '0'.repeat(64))));
    await vi.waitFor(async () => {
      const { body } = await peticion('/estado');
      expect(body.tarea?.error).toContain('SHA-256 no coincide');
      expect(body.motor.instalado).toBe(false);
      expect(readdirSync(raiz)).toEqual([]);
    });
    expect(getSetting('motor_local_version')).toBeUndefined();
    expect(procesos.execFile.mock.calls.some(([programa]) => String(programa).endsWith('tar.exe'))).toBe(false);
  });

  it('instala el archivo verificado y retira la versión anterior', async () => {
    const anterior = path.join(raiz, 'b100-cpu');
    mkdirSync(anterior, { recursive: true });
    setSetting('motor_local_version', 'b100');
    setSetting('motor_local_backend', 'cpu');
    internet.mockResolvedValueOnce(Response.json(release()));
    internet.mockResolvedValueOnce(new Response(ARCHIVO));
    expect((await peticion('/motor/instalar', 'POST', { backend: 'cpu' })).status).toBe(202);
    await vi.waitFor(async () => {
      expect((await peticion('/estado')).body).toMatchObject({
        motor: { instalado: true, version: B, backend: 'cpu' }, tarea: null,
      });
    });
    expect(readdirSync(raiz)).toEqual([carpetaBinarios]);
    expect(getSetting('motor_local_backend')).toBe('cpu');
  });

  it('exige sesión, permite lecturas remotas y bloquea cambios fuera de loopback', async () => {
    expect((await peticion('/estado', 'GET', undefined, false, false)).status).toBe(401);
    expect((await peticion('/estado', 'GET', undefined, true)).body.puedeGestionar).toBe(false);
    for (const [ruta, method] of [
      ['/motor/instalar', 'POST'], ['/servidor/encender', 'POST'], ['/servidor/apagar', 'POST'],
      ['/ajustes', 'PUT'], ['/modelos', 'POST'], ['/modelos', 'DELETE'],
    ]) {
      expect(await peticion(ruta, method, undefined, true)).toEqual({
        status: 403, body: { error: { message: 'Solo se puede gestionar desde la misma computadora donde corre Labcron.' } },
      });
    }
  });

  it('devuelve versión y backend nulos sin el binario del motor', async () => {
    gpu = 'NVIDIA GeForce RTX, 8192, 580.01';
    const esperado = { instalado: false, version: null, backend: null, backendSugerido: 'cuda-13.5' };
    expect((await peticion('/estado')).body.motor).toMatchObject(esperado);
    setSetting('motor_local_version', B);
    setSetting('motor_local_backend', 'cpu');
    expect((await peticion('/estado')).body.motor).toMatchObject(esperado);
  });

  it('valida ID, contexto, búsqueda y los repositorios de Hugging Face', async () => {
    expect(await peticion('/servidor/encender', 'POST')).toMatchObject({
      status: 409, body: { error: { message: 'Primero instala el motor.' } },
    });
    expect(await peticion('/modelos')).toEqual({ status: 200, body: { modelos: [] } });
    expect(await peticion('/modelos', 'POST', { id: '../path con espacios' })).toMatchObject({ status: 400 });
    expect(await peticion('/modelos?id=local.gguf', 'DELETE')).toMatchObject({ status: 400 });
    for (const contexto of [2047, 131073, 4096.1, '8192']) {
      expect((await peticion('/ajustes', 'PUT', { contexto })).status).toBe(400);
    }
    expect((await peticion('/ajustes', 'PUT', { autoArranque: false, contexto: 2048 })).body)
      .toEqual({ autoArranque: false, contexto: 2048, enRouter: false, modelo: null, razonamiento: 'low' });
    expect((await peticion('/ajustes', 'PUT', { enRouter: false })).body).toMatchObject({ enRouter: false });
    expect((await peticion('/ajustes', 'PUT', { enRouter: 'no' })).status).toBe(400);
    expect((await peticion('/ajustes', 'PUT', { contexto: 131072 })).status).toBe(200);
    // Modelo elegido: id válido lo guarda en ajuste y en modelo-elegido; inválido da 400 sin escribir.
    for (const modelo of ['../path con espacios', 'sin-barra', '', 123]) {
      expect((await peticion('/ajustes', 'PUT', { modelo })).status).toBe(400);
    }
    const archivoElegido = path.join(raiz, 'modelo-elegido');
    expect(fs.existsSync(archivoElegido)).toBe(false);
    expect((await peticion('/ajustes', 'PUT', { modelo: id })).body).toMatchObject({ modelo: id });
    expect((await peticion('/estado')).body.ajustes.modelo).toBe(id);
    expect(readFileSync(archivoElegido, 'utf8')).toBe(`${id}\n`);
    expect((await peticion('/ajustes', 'PUT', { modelo: '../path con espacios' })).status).toBe(400);
    expect(readFileSync(archivoElegido, 'utf8')).toBe(`${id}\n`);
    // Carpeta de los modelos: ruta absoluta sin «..»; null vuelve a la de por defecto.
    for (const carpeta of ['relativa/modelos', '/x/../y', 3]) {
      expect((await peticion('/ajustes', 'PUT', { carpeta })).status).toBe(400);
    }
    const otra = path.join(path.parse(process.cwd()).root, 'Labcron-modelos');
    expect((await peticion('/ajustes', 'PUT', { carpeta: otra })).status).toBe(200);
    expect((await peticion('/estado')).body.almacenamiento).toMatchObject({ carpeta: otra, automatica: false });
    expect((await peticion('/ajustes', 'PUT', { carpeta: null })).status).toBe(200);
    expect((await peticion('/estado')).body.almacenamiento).toMatchObject({ automatica: true });
    expect(await peticion('/buscar?q=a')).toMatchObject({ status: 400 });
    expect(await peticion('/buscar?q=' + 'a'.repeat(81))).toMatchObject({ status: 400 });
    expect(await peticion('/buscar/archivos?repo=' + encodeURIComponent(id))).toMatchObject({ status: 400 });
    expect(internet).not.toHaveBeenCalled();
  });

  it('calcula los tres niveles de encaje desde un catálogo temporal', async () => {
    const archivo = path.join(home, 'catalogo.json');
    writeFileSync(archivo, JSON.stringify({ version: 1, modelos: [
      { id, ramMinMb: 4800, nombre: 'Sí' },
      { id: segundoId, ramMinMb: 6000, nombre: 'Justo' },
      { id: 'equipo/grande:F16', ramMinMb: 6001, nombre: 'No' },
    ] }));
    expect((await getCatalogoLocal([archivo])).map(modelo => modelo.encaja)).toEqual(['si', 'justo', 'no']);
    expect(await getCatalogoLocal([path.join(home, 'ausente.json')])).toEqual([]);
    ahora += diezMinutos;
    gpu = 'NVIDIA GeForce RTX, 8192, 580.01';
    expect((await getCatalogoLocal([archivo])).map(modelo => modelo.encaja)).toEqual(['si', 'si', 'si']);
  });

  it('busca repositorios y agrupa shards por cuantización sin incluir mmproj', async () => {
    const mb = 1024 ** 2;
    internet.mockResolvedValueOnce(Response.json([{ id: 'equipo/modelo', downloads: 5, likes: 2 }]));
    internet.mockResolvedValueOnce(Response.json({ siblings: [
      { rfilename: 'Q4/modelo-Q4_K_M-00001-of-00002.gguf', size: 3 * mb },
      { rfilename: 'Q4/modelo-Q4_K_M-00002-of-00002.gguf', lfs: { size: 2 * mb } },
      { rfilename: 'modelo-IQ4_XS.gguf', size: 4 * mb },
      { rfilename: 'modelo-F16.gguf', size: 10 * mb },
      { rfilename: 'Q4/mmproj-F16.gguf', size: 99 * mb },
      { rfilename: 'Q4/DSpark_BF16.gguf', size: 99 * mb },
      { rfilename: 'Q4/Eagle3.Q8_0.gguf', size: 99 * mb },
      { rfilename: 'MTProjection-modelo-F16.gguf', size: mb },
    ] }));
    internet.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect((await peticion('/buscar?q=gemma+gguf')).body).toEqual({
      resultados: [{ repo: 'equipo/modelo', descargas: 5, likes: 2 }],
    });
    expect(internet).toHaveBeenCalledWith(
      'https://huggingface.co/api/models?search=gemma+gguf&filter=gguf&sort=downloads&direction=-1&limit=20', expect.any(Object),
    );
    expect((await peticion('/buscar/archivos?repo=equipo/modelo')).body).toEqual({ opciones: [
      { id: 'equipo/modelo:IQ4_XS', quant: 'IQ4_XS', tamanoMb: 4 },
      { id, quant: 'Q4_K_M', tamanoMb: 5 },
      { id: 'equipo/modelo:F16', quant: 'F16', tamanoMb: 11 },
    ] });
    expect(await peticion('/buscar?q=gemma')).toMatchObject({ status: 502 });
  });

  it('muestra solo los cuatro quants de Qwen3.8-27B sin contar sidecars', async () => {
    const repo = 'ggml-org/Qwen3.8-27B-GGUF';
    const archivos: [string, number][] = [
      ['.gitattributes', 2270], ['.src_sha', 144],
      ['Qwen3.8-27B-BF16.gguf', 53.8e9],
      ['Qwen3.8-27B-NVFP4.gguf', 19e9],
      ['Qwen3.8-27B-Q4_K_M.gguf', 19.4e9],
      ['Qwen3.8-27B-Q8_0.gguf', 28.6e9],
      ['README.md', 515], ['convert.log', 886_000],
      ['dflash-Qwen3.8-27B-BF16.gguf', 3.86e9],
      ['dflash-Qwen3.8-27B-Q4_0.gguf', 1.09e9],
      ['dflash-Qwen3.8-27B-Q8_0.gguf', 2.06e9],
      ['mmproj-Qwen3.8-27B-BF16.gguf', 931e6],
      ['mmproj-Qwen3.8-27B-Q8_0.gguf', 629e6],
      ['mtp-Qwen3.8-27B-BF16.gguf', 5.95e9],
      ['mtp-Qwen3.8-27B-Q4_0.gguf', 1.68e9],
      ['mtp-Qwen3.8-27B-Q8_0.gguf', 3.16e9],
    ];
    internet.mockResolvedValueOnce(Response.json({ siblings: archivos.map(([rfilename, size]) => ({ rfilename, size })) }));
    expect(await peticion('/buscar/archivos?repo=' + encodeURIComponent(repo))).toEqual({ status: 200, body: { opciones: [
      { id: repo + ':NVFP4', quant: 'NVFP4', tamanoMb: Math.round(19e9 / 1024 ** 2) },
      { id: repo + ':Q4_K_M', quant: 'Q4_K_M', tamanoMb: Math.round(19.4e9 / 1024 ** 2) },
      { id: repo + ':Q8_0', quant: 'Q8_0', tamanoMb: Math.round(28.6e9 / 1024 ** 2) },
      { id: repo + ':BF16', quant: 'BF16', tamanoMb: Math.round(53.8e9 / 1024 ** 2) },
    ] } });
  });

  it('arranca con argumentos exactos y sincroniza modelos y visión solo en su endpoint', async () => {
    const carpeta = prepararMotor();
    const otro = 'http://127.0.0.1:9001/v1';
    const propio = `http://127.0.0.1:${puerto}/v1`;
    registerCustomModels(getDb(), otro, 'otra-key', 'Otro', undefined, [{ modelId: id, displayName: 'Otro modelo' }]);
    let modelos: { id: string; status: { value: string }; architecture?: { input_modalities: string[] } }[] = [
      { id, status: { value: 'unloaded' }, architecture: { input_modalities: ['text', 'image'] } },
    ];
    const encoder = new TextEncoder();
    let flujo: ReadableStreamDefaultController<Uint8Array>;
    let suscripciones = 0;
    function enviar(event: string, model: string, data?: unknown) {
      flujo.enqueue(encoder.encode('data: ' + JSON.stringify({ event, model, data }) + '\n\n'));
    }
    internet.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/health') return Response.json({ status: 'ok' });
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + readFileSync(path.join(raiz, 'api-key'), 'utf8').trim());
      if (url.pathname === '/models/sse') {
        suscripciones++;
        return new Response(new ReadableStream({ start(controller) { flujo = controller; } }));
      }
      if (init?.method === 'POST') {
        expect([segundoId, tercerId]).toContain(JSON.parse(String(init.body)).model);
        return Response.json({ success: true });
      }
      if (init?.method === 'DELETE') {
        expect(url.searchParams.get('model')).toBe(id);
        modelos = modelos.filter(modelo => modelo.id !== id);
        return Response.json({ success: true });
      }
      expect(['/models', '/v1/models']).toContain(url.pathname);
      return Response.json({ data: modelos });
    });
    expect((await peticion('/servidor/encender', 'POST')).body.servidor.estado).toBe('encendido');
    const archivoKey = path.join(raiz, 'api-key');
    const key = readFileSync(archivoKey, 'utf8').trim();
    expect(key).toMatch(/^labcron-local-[A-Za-z0-9_-]{43}$/);
    const [binario, argumentos, opciones] = procesos.spawn.mock.lastCall!;
    expect(binario).toBe(path.join(carpeta, 'llama-server.exe'));
    expect(argumentos).toEqual([
      '--host', '127.0.0.1', '--port', puerto, '--api-key-file', archivoKey,
      '--models-max', '1', '--ctx-size', '8192', '--no-webui',
      '--models-preset', path.join(raiz, 'presets.ini'),
    ]);
    expect(opciones.windowsHide).toBe(true);
    expect(opciones.cwd).toBe(carpeta);
    expect(opciones.env.LLAMA_CACHE).toBe(path.join(raiz, 'modelos'));
    const credencial = getDb().prepare('SELECT label, encrypted_key, iv, auth_tag FROM api_keys WHERE base_url = ?')
      .get(propio) as { label: string; encrypted_key: string; iv: string; auth_tag: string };
    expect(credencial.label).toBe(etiqueta);
    expect(credencial.encrypted_key).not.toBe(key);
    expect(decrypt(credencial.encrypted_key, credencial.iv, credencial.auth_tag)).toBe(key);
    const filas = (baseUrl: string) => getDb().prepare(
      'SELECT model_id, display_name, supports_vision, context_window FROM models WHERE endpoint_scope = ? ORDER BY id',
    ).all(endpointScopeForBaseUrl(baseUrl));
    expect(filas(propio)).toEqual([{ model_id: id, display_name: id, supports_vision: 1, context_window: 8192 }]);
    const estado = await peticion('/estado');
    expect(estado.body.proveedor).toEqual({ registrado: true, modelos: 1 });
    expect(JSON.stringify(estado.body)).not.toContain(key);

    expect((await peticion('/modelos', 'POST', { id: segundoId })).status).toBe(202);
    expect((await peticion('/modelos', 'POST', { id: segundoId })).status).toBe(202);
    expect((await peticion('/modelos', 'POST', { id: tercerId })).status).toBe(202);
    expect(suscripciones).toBe(1);
    enviar('download_progress', segundoId, { progress: { primera: { done: 3, total: 3 }, segunda: { done: 1, total: 5 } } });
    expect((await peticion('/modelos')).body.modelos).toContainEqual({
      id: segundoId, estado: 'descargando', progreso: 50, vision: false, error: null,
    });
    modelos.push({ id: segundoId, status: { value: 'loaded' } });
    enviar('download_finished', segundoId);
    await vi.waitFor(() => expect(filas(propio)).toHaveLength(2));
    expect((await peticion('/modelos')).body.modelos).toContainEqual({
      id: segundoId, estado: 'cargado', progreso: null, vision: false, error: null,
    });
    modelos.push({ id: tercerId, status: { value: 'incomplete' } });
    enviar('download_failed', tercerId, { error: 'Descarga interrumpida. ' + key });
    expect((await peticion('/estado')).body.servidor).toMatchObject({ estado: 'encendido', error: null });
    expect((await peticion('/modelos')).body.modelos).toContainEqual({
      id: tercerId, estado: 'error', progreso: null, vision: false, error: 'Descarga interrumpida. [redactado]',
    });
    const catalogo = (await peticion('/catalogo')).body.modelos;
    expect(catalogo).toContainEqual(expect.objectContaining({
      id: tercerId, estado: 'error', error: 'Descarga interrumpida. [redactado]',
    }));
    expect(catalogo.filter((modelo: { id: string }) => modelo.id !== tercerId).length).toBeGreaterThan(0);
    expect(catalogo.every((modelo: { id: string; error: unknown }) => modelo.id === tercerId || modelo.error === null)).toBe(true);

    expect(await peticion('/modelos', 'POST', { id: tercerId })).toMatchObject({ status: 202 });
    expect((await peticion('/modelos')).body.modelos).toContainEqual({
      id: tercerId, estado: 'descargando', progreso: null, vision: false, error: null,
    });
    expect((await peticion('/catalogo')).body.modelos).toContainEqual(expect.objectContaining({
      id: tercerId, estado: 'descargando', error: null,
    }));

    expect(await peticion('/modelos?id=' + encodeURIComponent(id), 'DELETE')).toEqual({ status: 200, body: { ok: true } });
    expect(filas(propio)).toEqual([{ model_id: segundoId, display_name: segundoId, supports_vision: 0, context_window: 8192 }]);
    expect((await peticion('/ajustes', 'PUT', { contexto: 4096 })).body.contexto).toBe(4096);
    expect(procesos.spawn.mock.lastCall?.[1]).toContain('4096');
    expect(filas(propio)).toEqual([{ model_id: segundoId, display_name: segundoId, supports_vision: 0, context_window: 4096 }]);
    expect(filas(otro)).toEqual([{ model_id: id, display_name: 'Otro modelo', supports_vision: 0, context_window: null }]);
    expect(readFileSync(archivoKey, 'utf8').trim()).toBe(key);
    expect((await peticion('/servidor/apagar', 'POST')).body.servidor.estado).toBe('apagado');
    expect(procesos.execFile).toHaveBeenCalledWith('taskkill', ['/PID', '8012', '/T', '/F'], expect.any(Object), expect.any(Function));
  });

  it('siembra puntajes por parámetros totales y activos y conserva los puntajes editados', async () => {
    prepararMotor();
    const semilla = customModelSeed(getDb());
    const esperados = [
      { model_id: 'ggml-org/Qwen3.5-0.8B-GGUF:Q4_0', size_label: 'Small', intelligence_rank: 110, speed_rank: 3 },
      { model_id: 'ggml-org/gpt-oss-20b-GGUF:MXFP4', size_label: 'Medium', intelligence_rank: 89, speed_rank: 15 },
      { model_id: 'ggml-org/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q4_K_M', size_label: 'Medium', intelligence_rank: 89, speed_rank: 6 },
      { model_id: 'ggml-org/gemma-3n-E4B-GGUF:Q4_K_M', size_label: 'Small', intelligence_rank: 100, speed_rank: 6 },
      { model_id: 'equipo-20B/modelo:Q4_4B', size_label: semilla.sizeLabel, intelligence_rank: semilla.intelligenceRank, speed_rank: semilla.speedRank },
    ];
    internet.mockImplementation(async () => Response.json({ data: esperados.map(modelo => ({ id: modelo.model_id })) }));
    const alcance = endpointScopeForBaseUrl(`http://127.0.0.1:${puerto}/v1`);
    const filas = () => getDb().prepare(
      'SELECT model_id, size_label, intelligence_rank, speed_rank FROM models WHERE endpoint_scope = ? ORDER BY id',
    ).all(alcance);
    await encenderMotorLocal();
    expect(filas()).toEqual(esperados);

    const editado = { ...esperados[0], size_label: 'Large', intelligence_rank: 75, speed_rank: 15 };
    getDb().prepare('UPDATE models SET size_label = ?, intelligence_rank = ?, speed_rank = ? WHERE endpoint_scope = ? AND model_id = ?')
      .run(editado.size_label, editado.intelligence_rank, editado.speed_rank, alcance, editado.model_id);
    expect((await peticion('/ajustes', 'PUT', { contexto: 4096 })).status).toBe(200);
    expect(filas()).toEqual([editado, ...esperados.slice(1)]);
  });

  it('pausa los modelos activos y reanuda solo los que pausó el motor', async () => {
    prepararMotor();
    setSetting('local_en_router', '1');
    const propio = `http://127.0.0.1:${puerto}/v1`;
    const otro = 'http://127.0.0.1:9001/v1';
    const ajeno = registerCustomModels(getDb(), otro, 'otra-key', 'Otro', undefined, [{ modelId: id, displayName: null }])
      .registered[0].modelDbId;
    internet.mockImplementation(async () => Response.json({ data: [{ id }, { id: segundoId }] }));
    const filas = () => getDb().prepare('SELECT id, enabled FROM models WHERE endpoint_scope = ? ORDER BY id')
      .all(endpointScopeForBaseUrl(propio)) as { id: number; enabled: number }[];
    await encenderMotorLocal();
    const [activo, manual] = filas();
    expect(filas().map(modelo => modelo.enabled)).toEqual([1, 1]);
    getDb().prepare('UPDATE models SET enabled = 0 WHERE id = ?').run(manual.id);

    await apagarMotorLocal();
    expect(filas().map(modelo => modelo.enabled)).toEqual([0, 0]);
    const tercero = registerCustomModels(getDb(), propio, undefined, undefined, undefined, [{ modelId: tercerId, displayName: null }])
      .registered[0].modelDbId;
    await apagarMotorLocal();
    expect(filas().map(modelo => modelo.enabled)).toEqual([0, 0, 0]);
    expect(JSON.parse(getSetting('motor_local_pausados')!)).toEqual([activo.id, tercero]);
    expect(getDb().prepare('SELECT enabled FROM models WHERE id = ?').get(ajeno)).toEqual({ enabled: 1 });

    internet.mockImplementation(async () => Response.json({ data: [{ id }, { id: segundoId }, { id: tercerId }] }));
    await encenderMotorLocal();
    expect(filas().map(modelo => modelo.enabled)).toEqual([1, 0, 1]);
    expect(JSON.parse(getSetting('motor_local_pausados')!)).toEqual([]);
  });

  it('permite borrar un fallo del POST aunque el motor no tenga el modelo', async () => {
    prepararMotor();
    internet.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/health') return Response.json({ status: 'ok' });
      if (init?.method === 'POST') {
        const key = readFileSync(path.join(raiz, 'api-key'), 'utf8').trim();
        return Response.json({ error: { message: 'Descarga rechazada. ' + key } }, { status: 400 });
      }
      if (init?.method === 'DELETE') {
        return Response.json({ error: { message: `model name=${id} is not found` } }, { status: 500 });
      }
      return Response.json({ data: [] });
    });
    expect(await peticion('/modelos', 'POST', { id })).toMatchObject({ status: 202 });
    expect((await peticion('/estado')).body.servidor).toMatchObject({ estado: 'apagado', error: null });
    expect(hijo).toBeUndefined();
    expect((await peticion('/modelos')).body.modelos).toEqual([
      { id, estado: 'error', progreso: null, vision: false, error: 'Descarga rechazada. [redactado]' },
    ]);
    expect(await peticion('/modelos?id=' + encodeURIComponent(id), 'DELETE')).toEqual({ status: 200, body: { ok: true } });
    expect(hijo).toBeUndefined();
    expect((await peticion('/modelos')).body.modelos).toEqual([]);
  });

  it.each(['completada', 'fallida', 'cancelada', 'encendido manual'])(
    'gestiona la sesión temporal con una descarga %s', async resultado => {
      prepararMotor();
      let flujo: ReadableStreamDefaultController<Uint8Array> | undefined;
      const carpeta = path.join(raiz, 'modelos', 'models--equipo--modelo', 'snapshots', 'sha');
      const archivo = path.join(carpeta, 'modelo-Q4_K_M.gguf');
      const enviar = (event: string, data?: unknown) => {
        flujo!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ event, model: id, data })}\n\n`));
      };
      internet.mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === '/models/sse') {
          return new Response(new ReadableStream({ start(controller) { flujo = controller; } }));
        }
        if (init?.method === 'DELETE') {
          if (resultado === 'cancelada') enviar('download_failed', { stopped: true });
          if (fs.existsSync(archivo)) rmSync(archivo);
          return Response.json({ success: true });
        }
        if (init?.method === 'POST') return Response.json({ success: true });
        return Response.json({ data: fs.existsSync(archivo) ? [{ id }] : [] });
      });

      expect(await peticion('/modelos', 'POST', { id })).toEqual({ status: 202, body: { ok: true } });
      const temporal = hijo;
      expect(temporal).toBeDefined();
      expect((await peticion('/estado')).body.servidor.estado).toBe('apagado');
      expect((await peticion('/modelos')).body.modelos).toMatchObject([{ id, estado: 'descargando' }]);
      await vi.waitFor(() => expect(flujo).toBeDefined());

      if (resultado === 'cancelada') {
        expect(await peticion('/modelos?id=' + encodeURIComponent(id), 'DELETE')).toEqual({ status: 200, body: { ok: true } });
      } else if (resultado === 'fallida') {
        enviar('download_failed', { error: 'Descarga interrumpida.' });
      } else {
        if (resultado === 'encendido manual') {
          expect((await peticion('/servidor/encender', 'POST')).body.servidor.estado).toBe('encendido');
        }
        mkdirSync(carpeta, { recursive: true });
        writeFileSync(archivo, 'GGUF');
        enviar('download_finished');
      }

      if (resultado === 'encendido manual') {
        await vi.waitFor(async () => expect((await peticion('/modelos')).body.modelos).toMatchObject([{ id, estado: 'descargado' }]));
        expect(hijo).toBe(temporal);
        expect((await peticion('/estado')).body.servidor.estado).toBe('encendido');
        return;
      }

      await vi.waitFor(() => expect(hijo).toBeUndefined());
      expect((await peticion('/estado')).body.servidor.estado).toBe('apagado');
      if (resultado === 'fallida') {
        expect((await peticion('/modelos')).body.modelos).toMatchObject([{ id, estado: 'error', error: 'Descarga interrumpida.' }]);
      } else if (resultado === 'completada') {
        expect((await peticion('/modelos')).body.modelos).toMatchObject([{ id, estado: 'descargado' }]);
        expect(await peticion('/modelos?id=' + encodeURIComponent(id), 'DELETE')).toEqual({ status: 200, body: { ok: true } });
        expect(hijo).toBeUndefined();
        expect((await peticion('/modelos')).body.modelos).toEqual([]);
      }
    },
  );

  it('detecta un puerto ocupado y muestra el stderr reciente si muere el proceso', async () => {
    prepararMotor();
    setSetting('local_en_router', '1');
    setSetting('motor_local_modelo', 'unsloth/Qwen4-35B-A3B-GGUF:Q4_K_XL');
    vi.stubEnv('LABCRON_MOTOR_LOCAL_PUERTO', new URL(origen).port);
    const ocupado = registerCustomModels(getDb(), origen + '/v1', 'key-ocupado', etiqueta, undefined, [{ modelId: id, displayName: null }])
      .registered[0].modelDbId;
    const habilitado = getDb().prepare('SELECT enabled FROM models WHERE id = ?');
    expect((await peticion('/servidor/encender', 'POST')).body.servidor).toMatchObject({
      estado: 'error', error: `El puerto ${new URL(origen).port} está ocupado.`,
    });
    expect(procesos.spawn).not.toHaveBeenCalled();
    expect(habilitado.get(ocupado)).toEqual({ enabled: 0 });
    expect(JSON.parse(getSetting('motor_local_pausados')!)).toEqual([ocupado]);
    vi.stubEnv('LABCRON_MOTOR_LOCAL_PUERTO', puerto);
    internet.mockResolvedValueOnce(Response.json({ status: 'ok' })).mockResolvedValueOnce(Response.json({ data: [{ id }] }));
    expect((await peticion('/servidor/encender', 'POST')).body.servidor.estado).toBe('encendido');
    const prioridad = () => fetchHttp(origen + '/api/labcron/orquestador-prioridad', {
      headers: { Authorization: `Bearer ${token}` },
    }).then(res => res.json());
    expect((await prioridad()).agentes.at(-1)).toMatchObject({
      id: 'local', activo: true, motor: { nombre: 'llama.cpp', modelo: 'Qwen4 35B · Máxima calidad (UD-Q4_K_XL)' },
    });
    const alcance = endpointScopeForBaseUrl(`http://127.0.0.1:${puerto}/v1`);
    const modelo = getDb().prepare('SELECT id FROM models WHERE endpoint_scope = ?').get(alcance) as { id: number };
    expect(habilitado.get(modelo.id)).toEqual({ enabled: 1 });
    const key = readFileSync(path.join(raiz, 'api-key'), 'utf8').trim();
    hijo!.stderr.write('Error de prueba\n' + key + '\n');
    terminarProceso(1, null);
    const { body } = await peticion('/estado');
    expect(body.servidor).toMatchObject({ estado: 'error', error: expect.stringContaining('Error de prueba') });
    expect(JSON.stringify(body)).not.toContain(key);
    expect(habilitado.get(modelo.id)).toEqual({ enabled: 0 });
    expect(JSON.parse(getSetting('motor_local_pausados')!)).toEqual([modelo.id]);
    expect((await prioridad()).agentes.at(-1)).toMatchObject({ id: 'local', activo: false, modelo: null, motor: null });
    expect(getSetting('orquestador_local_previo')).toBeUndefined();
  });

  it('mantiene el servidor encendido si falla el intento de apagarlo', async () => {
    prepararMotor();
    internet.mockImplementation(async () => Response.json({ data: [] }));
    expect((await peticion('/servidor/encender', 'POST')).body.servidor.estado).toBe('encendido');
    procesos.execFile.mockImplementationOnce((_exe, _args, _opts, cb) => cb(new Error('No se pudo detener.')));
    expect((await peticion('/servidor/apagar', 'POST')).body.servidor).toMatchObject({
      estado: 'encendido', error: 'No se pudo detener.',
    });
    expect(await peticion('/modelos')).toEqual({ status: 200, body: { modelos: [] } });
    expect(internet.mock.lastCall?.[0]).toBe(`http://127.0.0.1:${puerto}/models`);
    expect((await peticion('/servidor/apagar', 'POST')).body.servidor.estado).toBe('apagado');
  });

  it('termina síncronamente el árbol en el cierre de Labcron', async () => {
    prepararMotor();
    const config = path.join(home, '.config', 'orquestar-agentes', 'config');
    mkdirSync(path.dirname(config), { recursive: true });
    writeFileSync(config, 'ORQ_DESACTIVADOS="local"\nLOCAL_MODELO="strata/qwen4-35b-a3b-balanced"\n');
    internet.mockResolvedValueOnce(Response.json({ status: 'ok' })).mockResolvedValueOnce(Response.json({ data: [] }));
    expect((await peticion('/servidor/encender', 'POST')).body.servidor.estado).toBe('encendido');
    expect(leerModelos(home).local).toBe('local/auto');
    procesos.execFileSync.mockImplementationOnce(() => terminarProceso(null, 'SIGTERM'));
    cerrarMotorLocal();
    expect(procesos.execFileSync).toHaveBeenCalledWith('taskkill', ['/PID', '8012', '/T', '/F'], expect.any(Object));
    expect(leerPrioridad(home).at(-1)).toMatchObject({ id: 'local', activo: false });
    expect(leerModelos(home).local).toBe('strata/qwen4-35b-a3b-balanced');
    expect(getSetting('orquestador_local_previo')).toBeUndefined();
  });

  it('devuelve recomendados vacíos si Hugging Face falla', async () => {
    internet.mockRejectedValue(new Error('Network error'));
    const respuesta = await peticion('/recomendados?forzar=1');
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ fecha: null, modelos: [] });
  });

  it('incluye encaje y estado en los modelos recomendados', async () => {
    const repo = 'ggml-org/Recomendado-GGUF';
    internet.mockImplementation(async input => {
      const url = new URL(String(input));
      if (url.pathname === '/api/models' && url.searchParams.get('author') === 'ggml-org') {
        return Response.json([{
          id: repo,
          createdAt: new Date().toISOString(),
          downloads: 10,
          likes: 2,
          trendingScore: 5,
          pipeline_tag: 'text-generation',
          gguf: { chat_template: 'tools', context_length: 8192 },
        }]);
      }
      if (url.pathname === `/api/models/${repo}`) {
        return Response.json({ siblings: [{ rfilename: 'Recomendado-Q4_K_M.gguf', size: 2 * 1024 ** 3 }] });
      }
      if (url.pathname === '/api/models') return Response.json([]);
      throw new Error(`Fetch no simulado: ${url}`);
    });

    const respuesta = await peticion('/recomendados?forzar=1');
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.modelos).toContainEqual(expect.objectContaining({
      repo,
      encaja: expect.any(String),
      estado: 'no',
      progreso: null,
      error: null,
    }));
  });

  it('bloquea cambios de Strata que llegan fuera de loopback', async () => {
    const respuesta = await peticion('/strata/encender', 'POST', undefined, true);
    expect(respuesta.status).toBe(403);
  });

  function strataInstalado(libresGb: number) {
    reiniciarCachesStrata();
    vi.spyOn(fs, 'statfsSync').mockReturnValue({ bsize: 1000, bavail: libresGb * 1e6, bfree: libresGb * 1e6, blocks: 2e9, files: 0, ffree: 0, type: 0 } as unknown as fs.StatsFs);
    vi.stubEnv('LOCALAPPDATA', path.join(home, 'localappdata'));
    const strata = path.join(home, 'localappdata', 'Strata', 'terminal', 'current');
    mkdirSync(path.join(strata, 'python'), { recursive: true });
    writeFileSync(path.join(strata, 'python', 'python.exe'), 'python simulado');
    writeFileSync(path.join(strata, 'strata.py'), '# simulada');
  }

  it('entrega sin caché la clave con la que arranca Strata solo a una sesión local', async () => {
    const ruta = '/strata/clave';
    expect((await peticion(ruta, 'GET', undefined, false, false)).status).toBe(401);
    expect(await peticion(ruta, 'GET', undefined, true)).toEqual({
      status: 403,
      body: { error: { message: 'Solo se puede gestionar desde la misma computadora donde corre Labcron.' } },
    });

    const respuesta = await fetchHttp(origen + '/api/local' + ruta, { headers: { Authorization: `Bearer ${token}` } });
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    const body = await respuesta.json();
    expect(body).toEqual({ clave: expect.any(String) });
    expect(body.clave).not.toBe('');

    strataInstalado(200);
    internet.mockResolvedValueOnce(Response.json({ status: 'ok' }))
      .mockResolvedValueOnce(Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    try {
      expect((await peticion('/strata/encender', 'POST')).status).toBe(202);
      await vi.waitFor(async () => expect((await peticion('/strata')).body.servidor.estado).toBe('encendido'));
      expect(procesos.spawn.mock.lastCall?.[2].env.LABCRON_STRATA_KEY).toBe(body.clave);
    } finally {
      await peticion('/strata/apagar', 'POST');
    }
  });

  it('exige sesión y devuelve el monitor apagado sin consultar a Strata', async () => {
    const ruta = '/strata/monitor';
    expect((await peticion(ruta, 'GET', undefined, false, false)).status).toBe(401);
    expect(await peticion(ruta)).toEqual({ status: 200, body: { encendido: false } });
    strataInstalado(200);
    expect(await peticion(ruta)).toEqual({ status: 200, body: { encendido: false } });
    expect(internet).not.toHaveBeenCalled();
  });

  it('devuelve el monitor sin la clave y responde 502 si falla la consulta', async () => {
    const ruta = '/strata/monitor';
    strataInstalado(200);
    internet.mockResolvedValueOnce(Response.json({ status: 'ok' }))
      .mockResolvedValueOnce(Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    try {
      expect((await peticion('/strata/encender', 'POST')).status).toBe(202);
      await vi.waitFor(async () => expect((await peticion('/strata')).body.servidor.estado).toBe('encendido'));
      const clave = procesos.spawn.mock.lastCall?.[2].env.LABCRON_STRATA_KEY;
      internet.mockResolvedValueOnce(Response.json({ engine: { model: 'Qwen', backend: clave }, api_key: clave }));
      const monitor = await peticion(ruta);
      expect(monitor).toMatchObject({ status: 200, body: { encendido: true, modelo: { nombre: 'Qwen', backend: '[redactado]' } } });
      expect(monitor.body).not.toHaveProperty('api_key');
      expect(JSON.stringify(monitor.body)).not.toContain(clave);

      internet.mockRejectedValueOnce(new Error('Red caída. ' + clave));
      expect(await peticion(ruta)).toEqual({ status: 502, body: { error: { message: 'Strata no responde.' } } });
      internet.mockRejectedValueOnce(new DOMException('Se agotó el plazo.', 'TimeoutError'));
      expect(await peticion(ruta)).toEqual({ status: 502, body: { error: { message: 'Strata no responde.' } } });
      internet.mockResolvedValueOnce(new Response('JSON inválido ' + clave));
      expect(await peticion(ruta)).toEqual({ status: 502, body: { error: { message: 'Strata no responde.' } } });
      internet.mockResolvedValueOnce(Response.json({ error: clave }, { status: 401 }));
      expect(await peticion(ruta)).toEqual({ status: 502, body: { error: { message: 'Strata rechazó la clave de Labcron.' } } });
    } finally {
      await peticion('/strata/apagar', 'POST');
    }
  });

  it('acepta la carpeta del modelo por PUT y rechaza rutas inválidas', async () => {
    strataInstalado(200);
    for (const carpeta of ['relativa\\Strata-data', 'D:\\Strata\\..\\Windows', '/tmp/strata', 5]) {
      expect((await peticion('/strata/ajustes', 'PUT', { carpeta })).status).toBe(400);
    }
    const cambio = await peticion('/strata/ajustes', 'PUT', { carpeta: 'D:\\Strata-data' });
    expect(cambio.status).toBe(200);
    expect(cambio.body.almacenamiento).toMatchObject({ carpeta: 'D:\\Strata-data', automatica: false, alcanza: true });
    const automatica = await peticion('/strata/ajustes', 'PUT', { carpeta: null });
    expect(automatica.body.almacenamiento.automatica).toBe(true);
  });

  it('acepta solo los tres niveles de razonamiento de llama.cpp', async () => {
    for (const razonamiento of ['low', 'medium', 'high']) {
      expect(await peticion('/ajustes', 'PUT', { razonamiento })).toMatchObject({ status: 200, body: { razonamiento } });
    }
    for (const razonamiento of ['off', 'xhigh', null, 1]) {
      expect((await peticion('/ajustes', 'PUT', { razonamiento })).status).toBe(400);
    }
    expect((await peticion('/estado')).body.ajustes.razonamiento).toBe('high');
  });

  it('guarda los niveles válidos de Strata y actualiza solo LOCAL_RAZONAMIENTO en el orquestador', async () => {
    const config = path.join(home, '.config', 'orquestar-agentes', 'config');
    const otrasLineas = [
      "export ORQ_PRIORIDAD = 'codex local' # comentario",
      'ORQ_DESACTIVADOS=agy',
      "LOCAL_MODELO='strata/qwen4-35b-a3b-balanced'",
      'LABCRON_KEY="fixture"',
      '',
    ].join('\r\n');
    mkdirSync(path.dirname(config), { recursive: true });
    writeFileSync(config, otrasLineas + "LOCAL_RAZONAMIENTO='low'\r\n");
    expect(await peticion('/strata')).toMatchObject({ status: 200, body: { ajustes: { razonamiento: 'low' } } });
    for (const razonamiento of ['high', 'off', 'low']) {
      expect(await peticion('/strata/ajustes', 'PUT', { razonamiento }))
        .toMatchObject({ status: 200, body: { ajustes: { razonamiento } } });
      expect((await peticion('/strata')).body.ajustes.razonamiento).toBe(razonamiento);
      expect(readFileSync(config, 'utf8')).toBe(otrasLineas + `LOCAL_RAZONAMIENTO="${razonamiento}"\r\n`);
    }
    expect((await peticion('/strata/ajustes', 'PUT', { razonamiento: 'xhigh' })).status).toBe(400);
    expect((await peticion('/strata')).body.ajustes.razonamiento).toBe('low');
  });

  it('guarda el razonamiento de Strata y emite un aviso si falla la escritura en el orquestador', async () => {
    vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('No se pudo guardar la configuración'); });
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await peticion('/strata/ajustes', 'PUT', { razonamiento: 'high' }))
      .toMatchObject({ status: 200, body: { ajustes: { razonamiento: 'high' } } });
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('configuración del orquestador'), expect.any(Error));
  });

  it('aplica el razonamiento por defecto solo al endpoint de Strata en Chat Completions y Responses', async () => {
    const strata = 'http://127.0.0.1:3012/v1';
    const otro = 'http://127.0.0.1:3013/v1';
    const modelId = 'strata/Qwen4-35B-A3B:compact';
    for (const base of [strata, otro]) {
      registerCustomModels(getDb(), base, 'test-key', 'Strata (local)', undefined, [{ modelId, displayName: null }]);
    }
    internet.mockImplementation(async () => Response.json({
      id: 'chatcmpl-strata', object: 'chat.completion', created: 123, model: modelId,
      choices: [{ index: 0, message: { role: 'assistant', content: 'Hola' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    }));
    const headers = { Authorization: `Bearer ${getUnifiedApiKey()}`, 'Content-Type': 'application/json' };

    async function enviar(ruta: string, base: string, opciones: Record<string, unknown> = {}) {
      internet.mockClear();
      const model = qualifiedModelMemberId('custom', modelId, base);
      const input = ruta === 'responses' ? { input: 'Hola' } : { messages: [{ role: 'user', content: 'Hola' }] };
      const respuesta = await fetchHttp(`${origen}/v1/${ruta}`, { method: 'POST', headers, body: JSON.stringify({ model, ...input, ...opciones }) });
      expect(respuesta.status, await respuesta.text()).toBe(200);
      expect(internet).toHaveBeenCalledTimes(1);
      expect(String(internet.mock.lastCall?.[0])).toBe(`${base}/chat/completions`);
      return JSON.parse(String(internet.mock.lastCall?.[1]?.body));
    }

    expect(await enviar('chat/completions', strata)).toHaveProperty('reasoning_effort', 'low');
    expect(await enviar('responses', strata)).toHaveProperty('reasoning_effort', 'low');
    expect((await peticion('/strata/ajustes', 'PUT', { razonamiento: 'high' })).status).toBe(200);
    expect(await enviar('responses', strata)).toHaveProperty('reasoning_effort', 'high');
    expect(await enviar('chat/completions', strata, { reasoning_effort: 'none' })).toHaveProperty('reasoning_effort', 'none');
    expect(await enviar('responses', strata, { reasoning: { effort: 'xhigh' } })).toHaveProperty('reasoning_effort', 'xhigh');
    expect((await peticion('/strata/ajustes', 'PUT', { razonamiento: 'off' })).status).toBe(200);
    expect(await enviar('chat/completions', strata)).toHaveProperty('reasoning_effort', 'none');
    expect(await enviar('chat/completions', otro)).not.toHaveProperty('reasoning_effort');
    expect(await enviar('responses', otro, { reasoning: { effort: 'xhigh' } })).toHaveProperty('reasoning_effort', 'high');
  });

  const feedActualizaciones = {
    schema_version: 1,
    ok: true,
    feed: { source: 'https://github.com/Niko1221/Strata/releases/latest/download', sequence: 154, generated_at: '2026-12-08T18:15:42Z' },
    engine: { installed: null, status: 'not-used', download_bytes: 0 },
    shape_engines: [
      { shape: 'inkling2', installed: '0.1.73', offered: '0.1.73', status: 'current', download_bytes: 0 },
      { shape: 'q4_lite', installed: '0.1.77', offered: '0.1.77', status: 'current', download_bytes: 0 },
    ],
    control: { installed: '0.1.75.2', offered: '0.1.78', status: 'available', download_bytes: 63667055 },
    app: { installed: null, offered: '0.2.29', status: 'unknown-installed', download_bytes: 104398241 },
  };

  it('consulta las actualizaciones de Strata y resume los componentes disponibles', async () => {
    strataInstalado(200);
    procesos.execFile.mockImplementationOnce((_exe, _args, _opts, cb) => cb(null, JSON.stringify(feedActualizaciones), ''));
    const respuesta = await peticion('/strata/actualizaciones');
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toMatchObject({ hayActualizacion: true, descargaBytes: 63667055, revisado: expect.any(String) });
    expect(respuesta.body.componentes).toEqual([
      expect.objectContaining({ id: 'control', nombre: 'Strata', instalado: '0.1.75.2', disponible: '0.1.78', estado: 'disponible' }),
      expect.objectContaining({ id: 'inkling2', nombre: 'Motor inkling2', estado: 'al-dia' }),
      expect.objectContaining({ id: 'q4_lite', nombre: 'Motor q4_lite', estado: 'al-dia' }),
    ]);
    expect((await peticion('/strata')).body.actualizaciones).toMatchObject({ hayActualizacion: true });
  });

  it('responde 502 si el actualizador de Strata falla', async () => {
    strataInstalado(200);
    procesos.execFile.mockImplementationOnce((_exe, _args, _opts, cb) => cb(null, JSON.stringify({ ok: false }), ''));
    expect(await peticion('/strata/actualizaciones')).toEqual({
      status: 502, body: { error: { message: 'Strata no pudo consultar las actualizaciones.' } },
    });
  });

  it('apaga, actualiza y vuelve a encender Strata al aplicar actualizaciones', async () => {
    strataInstalado(200);
    internet.mockImplementation(async input => String(input).endsWith('/health')
      ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    const llamadas: string[][] = [];
    procesos.spawn.mockImplementation((_exe, args) => {
      llamadas.push(args);
      const proceso = nuevoProceso();
      if (args.includes('--stop')) proceso.exitCode = 0;
      if (args.includes('update')) queueMicrotask(() => { proceso.exitCode = 0; proceso.emit('close', 0); });
      hijo = proceso;
      return proceso;
    });
    expect((await peticion('/strata/encender', 'POST')).status).toBe(202);
    await vi.waitFor(async () => expect((await peticion('/strata')).body.servidor.estado).toBe('encendido'));
    const antes = llamadas.length;
    expect((await peticion('/strata/actualizar', 'POST')).status).toBe(202);
    await vi.waitFor(async () => {
      const body = (await peticion('/strata')).body;
      expect(body.servidor.estado).toBe('encendido');
      expect(body.tarea).toBeNull();
    });
    const durante = llamadas.slice(antes);
    expect(durante.some(args => args.includes('update'))).toBe(true);
    expect(durante.some(args => args.includes('--stop'))).toBe(true);
    expect((await peticion('/strata/apagar', 'POST')).status).toBe(200);
  });

  it('rechaza aplicar actualizaciones si hay una tarea en curso', async () => {
    strataInstalado(200);
    let updateProc: ReturnType<typeof nuevoProceso> | undefined;
    procesos.spawn.mockImplementation((_exe, args) => {
      const proceso = nuevoProceso();
      if (args.includes('--stop')) proceso.exitCode = 0;
      if (args.includes('update')) updateProc = proceso;
      hijo = proceso;
      return proceso;
    });
    expect((await peticion('/strata/actualizar', 'POST')).status).toBe(202);
    const segundo = await peticion('/strata/actualizar', 'POST');
    expect(segundo.status).toBe(409);
    expect(segundo.body.error.message).toBe('Ya hay una tarea en curso.');
    updateProc!.exitCode = 0;
    updateProc!.emit('close', 0);
    await vi.waitFor(async () => expect((await peticion('/strata')).body.tarea).toBeNull());
  });

  it('revisa las actualizaciones a los 2 minutos y cada 24 horas y guarda el resultado', async () => {
    strataInstalado(200);
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    let consultas = 0;
    procesos.execFile.mockImplementation((exe, args, _opts, cb) => {
      if (args.includes('--check')) { consultas++; return cb(null, JSON.stringify(feedActualizaciones), ''); }
      if (exe === 'nvidia-smi') return cb(null, { stdout: gpu, stderr: '' });
      if (exe === 'powershell.exe') return cb(null, { stdout: videoControllers, stderr: '' });
      cb(new Error(`Comando simulado sin resultado: ${exe}`));
    });
    try {
      iniciarRevisionDiariaStrata();
      expect(consultas).toBe(0);
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(consultas).toBe(1);
      await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
      expect(consultas).toBe(2);
    } finally {
      vi.useRealTimers();
    }
    expect((await peticion('/strata')).body.actualizaciones).toMatchObject({ hayActualizacion: true });
  });

  it('no revisa a diario mientras hay una tarea en curso', async () => {
    strataInstalado(200);
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    let updateProc: ReturnType<typeof nuevoProceso> | undefined;
    let consultas = 0;
    procesos.execFile.mockImplementation((_exe, args, _opts, cb) => {
      if (args.includes('--check')) { consultas++; return cb(null, JSON.stringify(feedActualizaciones), ''); }
      cb(null, { stdout: '', stderr: '' });
    });
    procesos.spawn.mockImplementation((_exe, args) => {
      const proceso = nuevoProceso();
      if (args.includes('--stop')) proceso.exitCode = 0;
      if (args.includes('update')) updateProc = proceso;
      hijo = proceso;
      return proceso;
    });
    try {
      iniciarRevisionDiariaStrata();
      actualizarStrata();
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(consultas).toBe(0);
      updateProc!.exitCode = 0;
      updateProc!.emit('close', 0);
      await vi.advanceTimersByTimeAsync(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('responde 409 sin arrancar nada si no hay espacio para el modelo', async () => {
    strataInstalado(12);
    const respuesta = await peticion('/strata/encender', 'POST');
    expect(respuesta.status).toBe(409);
    expect(respuesta.body.error.message).toContain('No hay espacio');
    expect((await peticion('/strata')).body.servidor.estado).toBe('apagado');
  });

  it('responde 409 al cambiar el paquete por PUT mientras Strata está encendido', async () => {
    strataInstalado(200);
    const strata = path.join(home, 'localappdata', 'Strata', 'terminal', 'current');
    mkdirSync(path.join(strata, 'python'), { recursive: true });
    writeFileSync(path.join(strata, 'python', 'python.exe'), 'python simulado');
    writeFileSync(path.join(strata, 'strata.py'), '# simulada');
    internet.mockImplementation(async input => String(input).endsWith('/health')
      ? Response.json({ status: 'ok' }) : Response.json({ data: [{ id: 'strata/Qwen4-35B-A3B:compact' }] }));
    expect((await peticion('/strata/encender', 'POST')).status).toBe(202);
    await vi.waitFor(async () => expect((await peticion('/strata')).body.servidor.estado).toBe('encendido'));
    const cambio = await peticion('/strata/ajustes', 'PUT', { paquete: 'balanced' });
    expect(cambio.status).toBe(409);
    expect(cambio.body.error.message).toContain('Apaga Strata');
    expect((await peticion('/strata/apagar', 'POST')).status).toBe(200);
  });
});
