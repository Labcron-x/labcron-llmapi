import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import { connectDb, getDb } from '../../db/index.js';
import { carpetasOrquestador, comandoTerminal } from '../../lib/orquestador-terminal.js';
import { olvidarModelos } from '../../lib/orquestador-modelos.js';
import { labcronRouter } from '../../routes/labcron.js';

vi.mock('node:child_process', async (original) => ({
  ...await original<typeof import('node:child_process')>(),
  spawn: vi.fn(),
}));

const prompt = 'orquestar-agentes Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.';
const promptCodex = 'orquestar-codex Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.';
const keyFalsa = 'sk-fixture-orquestador-t10';
let home: string;
let cwd: string;
let server: Server;
let base: string;

function guardar(relativa: string, datos: string) {
  const file = path.join(home, relativa);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, datos);
  return file;
}

function crearCodexCache(modelos: string[] = ['gpt-6.2-sol', 'gpt-6.1-terra'], modeloDefecto = 'gpt-6.2-sol') {
  const codexDir = path.join(home, '.codex');
  fs.mkdirSync(codexDir, { recursive: true });
  const cacheData = {
    models: modelos.map((slug) => ({
      slug,
      display_name: `Model ${slug}`,
      visibility: 'list',
      supported_reasoning_levels: [
        { effort: 'low' },
        { effort: 'medium' },
        { effort: 'high' },
      ],
    })),
  };
  fs.writeFileSync(path.join(codexDir, 'models_cache.json'), JSON.stringify(cacheData, null, 2));
  fs.writeFileSync(path.join(codexDir, 'config.toml'), `model = "${modeloDefecto}"\n`);
}

function iniciar(data: unknown, externa = false) {
  return fetch(base + '/iniciar-orquestador', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(externa && { 'X-Test-Remote': '1' }) },
    body: JSON.stringify(data),
  });
}

beforeEach(async () => {
  connectDb(':memory:').exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE profiles (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO settings VALUES ('unified_api_key', 'freellmapi-fixture');
    INSERT INTO profiles VALUES (1, 'programador'), (2, 'revision');
  `);
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'orquestador-t10-'));
  vi.spyOn(os, 'homedir').mockReturnValue(home);
  vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(home, '.claude'));
  vi.stubEnv('CODEX_HOME', path.join(home, '.codex'));
  cwd = path.join(home, 'proyectos', 'Proyecto con espacios');
  fs.mkdirSync(cwd, { recursive: true });
  vi.mocked(spawn).mockReset();
  vi.mocked(spawn).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    queueMicrotask(() => {
      child.emit('spawn');
      child.emit('exit', 0);
    });
    return child as unknown as ReturnType<typeof spawn>;
  });
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.defineProperty(req.socket, 'remoteAddress', { configurable: true,
      value: req.headers['x-test-remote'] ? '192.0.2.100' : '127.0.0.1' });
    next();
  }, labcronRouter);
  await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('No se inició el servidor de pruebas.');
  base = `http://127.0.0.1:${addr.port}`;
});

afterEach(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  getDb().close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('rutas del orquestador', () => {
  it('abre una sesión nueva de Codex solo en loopback y con una carpeta de la lista o la personal', async () => {
    const nuevo = (datos: unknown, externa = false) => fetch(base + '/codex-nuevo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(externa && { 'X-Test-Remote': '1' }) },
      body: JSON.stringify(datos),
    });
    expect((await nuevo({ cwd }, true)).status).toBe(403);
    expect(spawn).not.toHaveBeenCalled();

    const fueraDeLista = path.join(home, 'otra carpeta');
    fs.mkdirSync(fueraDeLista);
    const respuesta = await nuevo({ cwd: fueraDeLista, comando: 'no-usar', args: ['no-usar'] });
    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toEqual({ ok: true });

    getDb().prepare('INSERT INTO settings VALUES (?, ?)').run('orquestador_codex_perfil', '2');
    expect((await nuevo({ cwd })).status).toBe(200);
    expect((await nuevo({})).status).toBe(200);

    const llamadas = vi.mocked(spawn).mock.calls;
    expect(llamadas).toHaveLength(3);
    expect(llamadas.map(([, , options]) => options?.cwd)).toEqual([home, cwd, home]);
    const lanzador = process.platform === 'win32' ? 'cmd.exe'
      : process.platform === 'darwin' ? 'osascript' : 'x-terminal-emulator';
    for (const [i, [file, args, options]] of llamadas.entries()) {
      const comando = args.join(' ').replace(/['\\]/g, '');
      expect(path.basename(file)).toBe(lanzador);
      expect(comando).toContain('codex -c model_provider=orq_labcron');
      expect(comando).toContain(`model_providers.orq_labcron.base_url=${base}/v1`);
      expect(comando).toContain('model_providers.orq_labcron.env_key=LABCRON_KEY');
      expect(comando).toContain(i === 0 ? '-m auto:smart' : '-m auto:revision');
      expect(comando).not.toMatch(/\bresume\b|--profile|no-usar/);
      expect(options?.env?.LABCRON_KEY).toBe('freellmapi-fixture');
    }

    vi.mocked(spawn).mockImplementationOnce(() => {
      const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
      queueMicrotask(() => child.emit('error', new Error('detalle interno')));
      return child as unknown as ReturnType<typeof spawn>;
    });
    const fallo = await nuevo({});
    expect(fallo.status).toBe(500);
    expect(await fallo.json()).toEqual({ error: { message: 'No se pudo abrir la terminal de Codex.' } });
  });

  it('guarda la prioridad global y rechaza listas inválidas sin modificar la configuración', async () => {
    const archivo = guardar('.config/orquestar-agentes/config', '# Conservar\r\nLABCRON_KEY="fixture"');
    const url = base + '/orquestador-prioridad';
    const put = (agentes: unknown) => fetch(url, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentes }),
    });
    const { agentes: iniciales } = await (await fetch(url)).json();
    // «local» (Strata sin router) aparece apagado mientras el config no lo nombre.
    expect(iniciales).toEqual([
      ...['codex', 'agy', 'opencode', 'gemini-cli', 'labcron'].map(id =>
        ({ id, activo: true, modelo: null, predeterminado: null })),
      { id: 'local', activo: false, modelo: null, predeterminado: null, razonamiento: 'low', motor: null },
    ]);
    const [codex, agy, opencode, gemini, labcron, local] = iniciales;
    const agentes = [gemini, { ...agy, activo: false }, codex, labcron, { ...opencode, activo: false }, local];
    const guardada = await put(agentes);
    expect(guardada.status).toBe(200);
    expect(await guardada.json()).toEqual({ agentes });
    expect(await (await fetch(url)).json()).toEqual({ agentes });

    const config = fs.readFileSync(archivo);
    expect(config.toString()).toBe('# Conservar\r\nLABCRON_KEY="fixture"\r\n'
      + 'ORQ_PRIORIDAD="gemini-cli codex labcron" # orq-orden=gemini-cli agy codex labcron opencode local\r\n'
      + 'ORQ_DESACTIVADOS="agy opencode local"\r\nLOCAL_RAZONAMIENTO="low"\r\n');
    for (const lista of [null, [], [codex, agy, opencode, gemini, codex],
      [codex, agy, opencode, gemini, { id: 'otro', activo: true }],
      [codex, agy, opencode, gemini, { id: '$(comando)', activo: true }],
      [codex, agy, opencode, gemini, { id: 'labcron', activo: 'true' }],
      [codex, agy, opencode, gemini, { ...labcron, modelo: 'x'.repeat(121) }],
      [codex, agy, opencode, gemini, { ...labcron, modelo: 'dos palabras' }]]) {
      const respuesta = await put(lista);
      expect(respuesta.status).toBe(400);
      expect(await respuesta.json()).toEqual({ error: { message: 'Prioridad de agentes inválida.' } });
      expect(fs.readFileSync(archivo)).toEqual(config);
    }
  });

  it('lee, valida y guarda el razonamiento solo para local', async () => {
    const config = [
      '# Conservar',
      'ORQ_PRIORIDAD="codex agy opencode gemini-cli labcron"',
      'ORQ_DESACTIVADOS="local"',
      'seleccionar() {',
      '  LOCAL_RAZONAMIENTO="xhigh"',
      '}',
      '',
    ].join('\r\n');
    const archivo = guardar('.config/orquestar-agentes/config', config);
    const url = base + '/orquestador-prioridad';
    const get = async () => (await (await fetch(url)).json()).agentes;
    const put = (agentes: unknown) => fetch(url, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentes }),
    });
    const agentes = await get();
    const otros = agentes.slice(0, -1);
    const local = { id: 'local', activo: false };
    expect(agentes.at(-1)).toMatchObject({ ...local, razonamiento: 'low' });
    expect(otros.every((a: object) => !('razonamiento' in a))).toBe(true);

    const alto = await put([...otros, { ...local, razonamiento: 'high' }]);
    expect(alto.status).toBe(200);
    expect((await alto.json()).agentes.at(-1)).toMatchObject({ ...local, razonamiento: 'high' });
    expect((await get()).at(-1)).toMatchObject({ razonamiento: 'high' });
    expect(fs.readFileSync(archivo, 'utf8')).toBe(config + 'LOCAL_RAZONAMIENTO="high"\r\n');

    const anterior = config + "export LOCAL_RAZONAMIENTO='invalido' # elegido\r\n";
    fs.writeFileSync(archivo, anterior);
    expect((await get()).at(-1)).toMatchObject({ razonamiento: 'low' });
    expect((await put([...otros, local])).status).toBe(200);
    expect((await put([...otros, { ...local, razonamiento: 'invalido' }])).status).toBe(400);
    expect((await put([{ ...otros[0], razonamiento: 'low' }, ...otros.slice(1), local])).status).toBe(400);
    expect(fs.readFileSync(archivo, 'utf8')).toBe(anterior);

    expect((await put([...otros, { ...local, razonamiento: 'xhigh' }])).status).toBe(200);
    expect((await get()).at(-1)).toMatchObject({ razonamiento: 'xhigh' });
    expect(fs.readFileSync(archivo, 'utf8')).toBe(config + 'export LOCAL_RAZONAMIENTO="xhigh" # elegido\r\n');
  });

  it('guarda y vacía el modelo de un agente sin tocar el resto del archivo', async () => {
    const archivo = guardar('.config/orquestar-agentes/config', [
      '# Conservar',
      'ORQ_PRIORIDAD="codex agy opencode gemini-cli labcron"',
      'AGY_MODELO="gemini-4-hydrogen-low" # elegido',
      'seleccionar() {',
      '  AGY_MODELO="dentro"',
      '}',
      '',
    ].join('\r\n'));
    const url = base + '/orquestador-prioridad';
    const get = async () => (await (await fetch(url)).json()).agentes;
    const put = (agentes: unknown) => fetch(url, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentes }),
    });
    const iniciales = await get();
    expect(iniciales.find((a: { id: string }) => a.id === 'agy'))
      .toMatchObject({ modelo: 'gemini-4-hydrogen-low', predeterminado: null });

    const cambiados = iniciales.map((a: { id: string }) =>
      a.id === 'agy' ? { ...a, modelo: 'gemini-4-hydrogen-high' } : a);
    expect((await put(cambiados)).status).toBe(200);
    const texto = fs.readFileSync(archivo, 'utf8');
    expect(texto).toContain('AGY_MODELO="gemini-4-hydrogen-high" # elegido');
    expect(texto).toContain('  AGY_MODELO="dentro"');
    expect(texto).toContain('seleccionar()');

    const vaciados = (await get()).map((a: { id: string }) => a.id === 'agy' ? { ...a, modelo: null } : a);
    expect((await put(vaciados)).status).toBe(200);
    expect(fs.readFileSync(archivo, 'utf8')).toContain('# AGY_MODELO="gemini-4-hydrogen-high" # elegido');
    expect((await get()).find((a: { id: string }) => a.id === 'agy')).toMatchObject({ modelo: null });
  });

  it('lista los modelos de cada agente solo en loopback y avisa si el CLI falta', async () => {
    olvidarModelos();
    const url = (id: string) => base + '/orquestador-modelos/' + id;
    expect((await fetch(url('agy'), { headers: { 'X-Test-Remote': '1' } })).status).toBe(403);
    expect((await fetch(url('otro'))).status).toBe(404);
    // Codex lee modelos desde models_cache.json; si no existe, devuelve error
    expect(await (await fetch(url('codex'))).json()).toEqual({
      modelos: [], razonamientos: {},
      error: expect.any(String),
    });
    expect(await (await fetch(url('labcron'))).json()).toEqual({
      modelos: ['labcron/auto', 'labcron/auto:fast', 'labcron/auto:balanced', 'labcron/auto:smart', 'labcron/auto:reliable'],
    });
    expect(await (await fetch(url('gemini-cli'))).json()).toEqual({ modelos: [] });
    vi.stubEnv('PATH', '');
    expect(await (await fetch(url('agy'))).json()).toEqual({ modelos: [], error: expect.any(String) });
  });

  it('lee modelos de codex desde models_cache.json cuando existe', async () => {
    olvidarModelos();
    const url = (id: string) => base + '/orquestador-modelos/' + id;
    crearCodexCache(['gpt-6.2-sol', 'gpt-6.1-terra'], 'gpt-6.2-sol');
    expect(await (await fetch(url('codex'))).json()).toEqual({
      modelos: ['gpt-6.2-sol', 'gpt-6.1-terra'],
      predeterminadoCli: 'gpt-6.2-sol',
      razonamientos: {
        'gpt-6.2-sol': ['low', 'medium', 'high'],
        'gpt-6.1-terra': ['low', 'medium', 'high'],
      },
    });
  });

  it('guarda perfiles independientes y los aplica al abrir y reanudar una terminal', async () => {
    const sessionId = '33333333-3333-4333-8333-333333333333';
    guardar(`.claude/projects/proj/${sessionId}.jsonl`,
      JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: 'hola' } }));
    guardar('.codex/sessions/rollout-previo.jsonl', [
      { type: 'session_meta', payload: { id: sessionId, cwd, source: 'cli' } },
      { type: 'event_msg', payload: { type: 'user_message', message: 'hola' } },
    ].map(evento => JSON.stringify(evento)).join('\n'));
    guardar('.config/orquestar-agentes/config', `ORQ_OPENAI_API_KEY=${keyFalsa}`);

    const perfil = (proveedor: string) => base + '/orquestador-perfil/' + proveedor;
    const guardarPerfil = (proveedor: string, perfilId: unknown) => fetch(perfil(proveedor), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ perfilId }),
    });
    const continuar = (proveedor: string, cadena = false) => fetch(base + '/' + proveedor + '-continue', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId, cadena }),
    });
    const lanzamiento = () => {
      const [, args, options] = vi.mocked(spawn).mock.lastCall!;
      return { comando: args.join(' '), env: options?.env };
    };

    expect(await (await fetch(perfil('claude'))).json()).toEqual({ perfilId: null });
    expect((await iniciar({ modo: 'claude', cwd })).status).toBe(200);
    expect(lanzamiento().comando).not.toContain('--model');
    expect((await guardarPerfil('otro', 1)).status).toBe(404);
    expect((await guardarPerfil('claude', 'programador')).status).toBe(400);
    expect((await guardarPerfil('claude', 999)).status).toBe(404);
    expect((await guardarPerfil('claude', 1)).status).toBe(200);
    expect((await guardarPerfil('codex', 2)).status).toBe(200);
    expect(await (await fetch(perfil('claude'))).json()).toEqual({ perfilId: 1 });
    expect(await (await fetch(perfil('codex'))).json()).toEqual({ perfilId: 2 });

    for (const modo of ['claude', 'labcron', 'codex', 'codex-api']) {
      expect((await iniciar({ modo, cwd })).status).toBe(200);
      const { comando, env } = lanzamiento();
      if (modo.startsWith('codex')) {
        expect(comando).toContain('auto:revision');
        expect(comando).toContain(`${base}/v1`);
        expect(env?.LABCRON_KEY).toBe('freellmapi-fixture');
      } else {
        expect(comando).toContain('auto:programador');
        expect(env?.ANTHROPIC_BASE_URL).toBe(base);
      }
    }
    expect((await continuar('claude')).status).toBe(200);
    expect(lanzamiento().comando).toContain('auto:programador');
    expect(lanzamiento().comando).toContain(sessionId);
    expect((await continuar('codex', true)).status).toBe(200);
    expect(lanzamiento().comando).toContain('auto:revision');
    expect(lanzamiento().comando).toContain(sessionId);

    getDb().prepare("UPDATE profiles SET name = 'renombrado' WHERE id = 2").run();
    expect((await iniciar({ modo: 'codex', cwd, continuar: true })).status).toBe(200);
    expect(lanzamiento().comando).toContain('auto:renombrado');
    expect(lanzamiento().comando).toContain(sessionId);
    getDb().prepare('DELETE FROM profiles WHERE id = 2').run();
    expect(await (await fetch(perfil('codex'))).json()).toEqual({ perfilId: 2 });
    expect((await continuar('codex', true)).status).toBe(200);
    expect(lanzamiento().comando).toContain('auto:balanced');

    expect((await guardarPerfil('codex', null)).status).toBe(200);
    expect(await (await fetch(perfil('codex'))).json()).toEqual({ perfilId: null });
    expect((await iniciar({ modo: 'codex-api', cwd })).status).toBe(200);
    expect(lanzamiento().comando).toContain('https://api.openai.com/v1');
    expect(lanzamiento().comando).not.toContain('auto:');
    guardar('.codex/config.toml', '[profiles.labcron]\nmodel = "auto:balanced"');
    expect((await continuar('codex')).status).toBe(200);
    // Sin perfil elegido: proveedor por opciones -c y modelo por defecto, nunca --profile (Codex >= 0.134).
    expect(lanzamiento().comando).toContain('orq_labcron');
    expect(lanzamiento().comando).toContain('auto:smart');
    expect(lanzamiento().comando).not.toContain('--profile');
  });

  it('rechaza peticiones externas, modos inválidos, carpetas fuera de la lista y API sin clave', async () => {
    for (const [datos, externa, status] of [
      [{ modo: 'claude', cwd }, true, 403],
      [{ modo: 'constructor', cwd }, false, 400],
      [{ modo: 'codex', cwd: home }, false, 400],
      [{ modo: 'claude', cwd, continuar: 'true' }, false, 400],
      [{ modo: 'codex-api', cwd }, false, 400],
    ] as const) {
      const res = await iniciar(datos, externa);
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: { message: expect.any(String) } });
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it('lista directorios existentes sin duplicar sesiones y reserva el indicador de clave al acceso local', async () => {
    const sesion = path.join(home, 'Trabajo anterior');
    fs.mkdirSync(sesion);
    const mensaje = (carpeta: string) => JSON.stringify({ type: 'user', cwd: carpeta, message: { role: 'user', content: 'hola' } });
    guardar('.claude/projects/proj/11111111-1111-4111-8111-111111111111.jsonl', mensaje(cwd));
    guardar('.claude/projects/proj/22222222-2222-4222-8222-222222222222.jsonl', mensaje(sesion));
    guardar('proyectos/no-es-carpeta.txt', '');
    guardar('.config/orquestar-agentes/config', `ORQ_OPENAI_API_KEY="${keyFalsa}"`);
    const local = await fetch(base + '/proyectos');
    expect(await local.json()).toEqual({ carpetas: [cwd, sesion], puedeAbrir: true });
    expect(local.headers.get('X-Orquestador-Codex-Api')).toBe('true');
    const externa = await fetch(base + '/proyectos', { headers: { 'X-Test-Remote': '1' } });
    expect(await externa.json()).toEqual({ carpetas: [cwd, sesion], puedeAbrir: false });
    expect(externa.headers.get('X-Orquestador-Codex-Api')).toBe('false');
  });

  it('pasa la clave solo por entorno y devuelve un error genérico si falla el lanzamiento', async () => {
    guardar('.config/orquestar-agentes/config', `ORQ_OPENAI_API_KEY="${keyFalsa}"`);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await iniciar({ modo: 'codex-api', cwd });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [file, args, options] = vi.mocked(spawn).mock.calls[0]!;
    expect(JSON.stringify([file, args])).not.toContain(keyFalsa);
    expect(options).toMatchObject({ cwd, env: { ORQ_OPENAI_API_KEY: keyFalsa } });
    vi.mocked(spawn).mockImplementationOnce(() => { throw new Error(keyFalsa); });
    const fallo = await iniciar({ modo: 'codex-api', cwd });
    expect(fallo.status).toBe(500);
    expect(await fallo.text()).not.toContain(keyFalsa);
    expect(JSON.stringify([log.mock.calls, error.mock.calls])).not.toContain(keyFalsa);
  });

  it('al cambiar de ChatGPT a API retoma la última sesión de la carpeta por ID', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    guardar('.config/orquestar-agentes/config', `ORQ_OPENAI_API_KEY=${keyFalsa}`);
    guardar('.codex/sessions/rollout-previo.jsonl', [
      { type: 'session_meta', payload: { id, cwd, source: 'cli', model_provider: 'openai' } },
      { type: 'event_msg', payload: { type: 'user_message', message: 'hola' } },
    ].map(evento => JSON.stringify(evento)).join('\n'));
    const res = await iniciar({ modo: 'codex-api', cwd, continuar: true });
    expect(res.status).toBe(200);
    expect(JSON.stringify(vi.mocked(spawn).mock.calls[0]![1])).toContain(id);
  });

  it('construye los cuatro comandos con los argumentos esperados y el prompt de Windows entre comillas', () => {
    const armar = (modo: Parameters<typeof comandoTerminal>[0], continuar = false, plataforma: NodeJS.Platform = 'linux') =>
      comandoTerminal(modo, continuar, cwd, home, false, plataforma);

    expect(armar('claude')).toEqual({ file: 'x-terminal-emulator', args: ['-e', 'claude', '/' + prompt] });
    expect(armar('claude', true).args).toEqual(['-e', 'claude', '--continue', '/' + prompt]);
    expect(armar('labcron').args).toEqual(['-e', 'claude-labcron', '/' + prompt]);
    expect(armar('labcron', true).args).toEqual(['-e', 'claude-labcron', '--continue', '/' + prompt]);
    expect(armar('codex').args).toEqual(['-e', 'codex', '$' + promptCodex]);
    expect(armar('codex', true).args).toEqual(['-e', 'codex', 'resume', '--last']);
    const api = armar('codex-api').args;
    expect(api.slice(0, 3)).toEqual(['-e', 'codex', '--no-daemon']);
    expect(api).toContain('model_provider=orq_openai_api');
    expect(api).toContain('model_providers.orq_openai_api.base_url=https://api.openai.com/v1');
    expect(api).toContain('model_providers.orq_openai_api.env_key=ORQ_OPENAI_API_KEY');
    expect(api.at(-1)).toBe('$' + promptCodex);
    expect(armar('codex-api', true).args.slice(-2)).toEqual(['resume', '--last']);
    expect(armar('codex', false, 'win32').args.at(-1)).toBe(`codex "$${promptCodex}"`);
    expect(armar('labcron', true, 'win32').args.at(-1)).toBe(`claude-labcron --continue "/${prompt}"`);
    expect(armar('codex-api', false, 'darwin').args[1]).toContain('ORQ_OPENAI_API_KEY=');
  });

  it('una consulta nueva arranca con la skill sola en Windows, macOS y Linux', () => {
    const consulta = (modo: Parameters<typeof comandoTerminal>[0], plataforma: NodeJS.Platform) =>
      comandoTerminal(modo, false, cwd, home, true, plataforma).args;

    expect(consulta('claude', 'linux')).toEqual(['-e', 'claude', '/orquestar-agentes']);
    expect(consulta('labcron', 'linux')).toEqual(['-e', 'claude-labcron', '/orquestar-agentes']);
    expect(consulta('codex', 'linux')).toEqual(['-e', 'codex', '$orquestar-codex']);
    expect(consulta('codex-api', 'linux').at(-1)).toBe('$orquestar-codex');
    expect(consulta('claude', 'win32').at(-1)).toBe('claude /orquestar-agentes');
    expect(consulta('codex', 'win32').at(-1)).toBe('codex $orquestar-codex');
    for (const [modo, orden] of [['labcron', '/orquestar-agentes'], ['codex', '$orquestar-codex']] as const) {
      expect(consulta(modo, 'darwin')[1]).toContain(orden);
      expect(consulta(modo, 'darwin')[1]).not.toContain('Lee docs');
    }
    expect(comandoTerminal('codex', false, cwd, home, false, 'darwin').args[1]).toContain('$' + promptCodex);
    expect(comandoTerminal('claude', false, cwd, home, false, 'darwin').args[1]).toContain('/' + prompt);
  });

  it('devuelve motivos si faltan lecturas y toma el último evento con límites del rollout más reciente', async () => {
    const get = async () => (await fetch(base + '/limites')).json();
    expect(await get()).toEqual({
      claude: { disponible: false, motivo: 'claudeMissing', statusLine: 'ninguna' },
      codex: { disponible: false, motivo: 'codexMissing' },
    });
    const viejo = new Date(Math.floor(Date.now() / 1000) * 1000 - 7 * 60 * 60 * 1000).toISOString();
    guardar('.claude/orq-limites.json', JSON.stringify({ actualizado: viejo, cincoHoras: { usado: 99 } }));
    const actualizado = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000).toISOString();
    const tokenCount = (rate_limits: unknown) => JSON.stringify({
      type: 'event_msg', timestamp: actualizado, payload: { type: 'token_count', rate_limits },
    });
    const anterior = guardar('.codex/sessions/a/rollout-viejo.jsonl', tokenCount({ primary: { used_percent: 10 } }));
    fs.utimesSync(anterior, 1, 1);
    guardar('.codex/sessions/b/rollout-reciente.jsonl', [
      tokenCount({ primary: { used_percent: 20 } }),
      tokenCount({ primary: { used_percent: 90, resets_in_seconds: 3600 }, secondary: { used_percent: 0 } }),
      tokenCount(null),
      '{incompleto',
    ].join('\n'));
    expect(await get()).toEqual({
      claude: { disponible: true, viejo: true, actualizado: viejo, cincoHoras: { usado: 99 }, statusLine: 'ninguna' },
      codex: {
        disponible: true, actualizado,
        cincoHoras: { usado: 90, renueva: new Date(Date.parse(actualizado) + 3_600_000).toISOString() },
        semanal: { usado: 0 },
      },
    });
    const ahora = new Date().toISOString();
    guardar('.claude/orq-limites.json', JSON.stringify({ actualizado: ahora, semanal: { usado: 85 } }));
    expect((await get()).claude).toEqual({ disponible: true, actualizado: ahora, semanal: { usado: 85 }, statusLine: 'ninguna' });
    // Una ventana que ya se renovó después de la lectura vuelve a 0 %; la que sigue vigente se conserva.
    const pasado = new Date(Date.now() - 60_000).toISOString(), futuro = new Date(Date.now() + 3_600_000).toISOString();
    guardar('.claude/orq-limites.json', JSON.stringify({
      actualizado: viejo, cincoHoras: { usado: 99, renueva: pasado }, semanal: { usado: 77, renueva: futuro },
    }));
    expect((await get()).claude).toEqual({
      disponible: true, viejo: true, actualizado: viejo, cincoHoras: { usado: 0 }, semanal: { usado: 77, renueva: futuro }, statusLine: 'ninguna',
    });
  });

  it('Codex cortado por créditos: muestra las ventanas de la última sesión que las trae y el bloqueo (T34)', async () => {
    const get = async () => (await (await fetch(base + '/limites')).json()).codex;
    const reloj = Math.floor(Date.now() / 1000) * 1000;
    const hace = (min: number) => new Date(reloj - min * 60_000).toISOString();
    const tokenCount = (timestamp: string, rate_limits: unknown) => JSON.stringify({
      type: 'event_msg', timestamp, payload: { type: 'token_count', rate_limits },
    });
    const enUnaHora = Math.floor(Date.now() / 1000) + 3600;
    const enUnaSemana = Math.floor(Date.now() / 1000) + 7 * 86400;
    // Sesión anterior: ventanas reales; dentro del archivo, un evento posterior sin ventanas no las borra.
    const anterior = guardar('.codex/sessions/2026/12/02/rollout-anterior.jsonl', [
      tokenCount(hace(60), {
        limit_id: 'codex', primary: { used_percent: 53, window_minutes: 300, resets_at: enUnaHora },
        secondary: { used_percent: 8, window_minutes: 10080, resets_at: enUnaSemana }, rate_limit_reached_type: null,
      }),
      tokenCount(hace(59), { limit_id: 'codex', primary: null, secondary: null, rate_limit_reached_type: null }),
    ].join('\n'));
    fs.utimesSync(anterior, new Date(Date.now() - 60 * 60_000), new Date(Date.now() - 60 * 60_000));
    // Sesión más reciente: cortada por créditos, sin ventanas.
    guardar('.codex/sessions/2026/12/02/rollout-reciente.jsonl', tokenCount(hace(5), {
      limit_id: 'premium', primary: null, secondary: null, credits: { has_credits: false },
      rate_limit_reached_type: 'workspace_member_credits_depleted',
    }));
    expect(await get()).toEqual({
      disponible: true,
      actualizado: hace(60),
      cincoHoras: { usado: 53, renueva: new Date(enUnaHora * 1000).toISOString() },
      semanal: { usado: 8, renueva: new Date(enUnaSemana * 1000).toISOString() },
      bloqueo: { tipo: 'workspace_member_credits_depleted', desde: hace(5) },
    });
  });

  it('Codex: una ventana que ya se renovó después de la lectura vuelve a 0 %; sin ventanas en ningún rollout, codexMissing con bloqueo', async () => {
    const get = async () => (await (await fetch(base + '/limites')).json()).codex;
    const reloj = Math.floor(Date.now() / 1000) * 1000;
    const hace = (min: number) => new Date(reloj - min * 60_000).toISOString();
    const tokenCount = (timestamp: string, rate_limits: unknown) => JSON.stringify({
      type: 'event_msg', timestamp, payload: { type: 'token_count', rate_limits },
    });
    const solo = guardar('.codex/sessions/x/rollout-solo.jsonl', tokenCount(hace(10), {
      primary: null, secondary: null, rate_limit_reached_type: 'workspace_member_credits_depleted',
    }));
    expect(await get()).toEqual({
      disponible: false, motivo: 'codexMissing',
      bloqueo: { tipo: 'workspace_member_credits_depleted', desde: hace(10) },
    });
    fs.rmSync(solo);
    guardar('.codex/sessions/x/rollout-vencido.jsonl', tokenCount(hace(400), {
      primary: { used_percent: 97, resets_at: Math.floor(Date.now() / 1000) - 60 },
      secondary: { used_percent: 40, resets_at: Math.floor(Date.now() / 1000) + 86400 },
    }));
    const codex = await get();
    expect(codex.cincoHoras).toEqual({ usado: 0 });
    expect(codex.semanal.usado).toBe(40);
    expect(codex.bloqueo).toBeUndefined();
  });

  it('la statusLine convierte el epoch, conserva la captura si faltan límites y termina bien ante JSON inválido', () => {
    const script = fileURLToPath(new URL('../../../../scripts/claude-limites-statusline.mjs', import.meta.url));
    const run = (input: string) => spawnSync(process.execPath, [script], {
      input, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    const res = run(JSON.stringify({ rate_limits: {
      five_hour: { used_percentage: 23, resets_at: 1796086245 },
      seven_day: { used_percentage: 40 },
    } }));
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe('5h 23% · sem 40%');
    const file = path.join(home, '.claude', 'orq-limites.json');
    const antes = fs.readFileSync(file, 'utf8');
    expect(JSON.parse(antes)).toEqual({
      actualizado: expect.any(String),
      cincoHoras: { usado: 23, renueva: new Date(1796086245000).toISOString() },
      semanal: { usado: 40 },
    });
    expect(run('{}')).toMatchObject({ status: 0, stdout: '' });
    expect(run('{')).toMatchObject({ status: 0, stdout: '' });
    expect(fs.readFileSync(file, 'utf8')).toBe(antes);
  });

  it('consulta: true abre una conversación nueva en ~/.labcron/consultas, creada si falta', async () => {
    const consultas = path.join(home, '.labcron', 'consultas');
    expect(fs.existsSync(consultas)).toBe(false);
    const res = await iniciar({ modo: 'claude', consulta: true, cwd: path.join(home, 'fuera-de-la-lista') });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fs.statSync(consultas).isDirectory()).toBe(true);
    const [, args, options] = vi.mocked(spawn).mock.lastCall!;
    expect(options).toMatchObject({ cwd: consultas });
    expect(String(args.at(-1))).toMatch(/(^| )\/orquestar-agentes$/);
    expect(args.join(' ')).not.toContain('--continue');

    expect((await iniciar({ modo: 'codex', consulta: true, continuar: false })).status).toBe(200);
    const [, argsCodex, opcionesCodex] = vi.mocked(spawn).mock.lastCall!;
    expect(opcionesCodex).toMatchObject({ cwd: consultas });
    expect(String(argsCodex.at(-1))).toMatch(/(^| )\$orquestar-codex$/);
    expect(argsCodex.join(' ')).not.toContain('resume');
  });

  it('valida consulta y no la deja retomar', async () => {
    const malo = await iniciar({ modo: 'claude', consulta: 'true' });
    expect(malo.status).toBe(400);
    expect(await malo.json()).toEqual({ error: { message: 'El campo consulta debe ser un booleano.' } });
    const retomar = await iniciar({ modo: 'claude', consulta: true, continuar: true });
    expect(retomar.status).toBe(400);
    expect(await retomar.json()).toEqual({ error: { message: 'Una consulta nueva no se puede retomar.' } });
    const sinKey = await iniciar({ modo: 'codex-api', consulta: true });
    expect(sinKey.status).toBe(400);
    expect(await sinKey.json()).toEqual({ error: { message: 'Configura ORQ_OPENAI_API_KEY en ~/.config/orquestar-agentes/config.' } });
    expect((await iniciar({ modo: 'claude', consulta: true }, true)).status).toBe(403);
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });

  it('la carpeta de consultas no aparece como proyecto', () => {
    const consultas = path.join(home, '.labcron', 'consultas');
    fs.mkdirSync(consultas, { recursive: true });
    const sesiones = [{ cwd: consultas }, { cwd }];
    if (process.platform === 'win32') sesiones.push({ cwd: consultas.toUpperCase() });
    const carpetas = carpetasOrquestador(home, sesiones);
    expect(carpetas).toContain(cwd);
    expect(carpetas.map(c => fs.realpathSync(c))).not.toContain(fs.realpathSync(consultas));
  });

  it('POST /limites/conectar-claude: ninguna -> escribe statusLine, conserva claves y crea copia; otra -> 409; json invalido -> 422; idempotente; no loopback -> 403', async () => {
    const post = async (externa = false) => fetch(base + '/limites/conectar-claude', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(externa && { 'X-Test-Remote': '1' }) },
    });
    // no loopback
    expect((await post(true)).status).toBe(403);

    const claudeDir = path.join(home, '.claude');
    const settingsFile = path.join(claudeDir, 'settings.json');
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify({ foo: 'bar', otraClave: 1 }, null, 2), 'utf8');

    // ninguna (no tiene statusLine) -> escribe
    const r1 = await post(false);
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ ok: true, statusLine: 'conectada' });
    const written = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    expect(written.foo).toBe('bar');
    expect(written.otraClave).toBe(1);
    expect(String(written.statusLine?.command || '')).toContain('claude-limites-statusline.mjs');
    expect(fs.existsSync(path.join(claudeDir, 'settings.json.antes-de-labcron'))).toBe(true);

    // idempotente
    const r2 = await post(false);
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ ok: true, statusLine: 'conectada' });

    // otra -> 409
    fs.writeFileSync(settingsFile, JSON.stringify({ statusLine: { type: 'command', command: 'otra-cosa' } }, null, 2), 'utf8');
    const r3 = await post(false);
    expect(r3.status).toBe(409);
    const body3 = await r3.json();
    expect(body3?.error?.message).toBeTruthy();

    // json invalido -> 422
    fs.writeFileSync(settingsFile, '{no-json', 'utf8');
    const r4 = await post(false);
    expect(r4.status).toBe(422);
  });
});
