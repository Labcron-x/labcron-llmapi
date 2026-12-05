import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import type { Server } from 'node:http';
import { connectDb, getDb } from '../../db/index.js';
import { compararVersiones, olvidarActualizaciones } from '../../lib/actualizaciones.js';
import { labcronRouter } from '../../routes/labcron.js';

vi.mock('node:child_process', async (original) => ({
  ...await original<typeof import('node:child_process')>(),
  spawn: vi.fn(),
  execFile: vi.fn(),
}));

const plataforma = Object.getOwnPropertyDescriptor(process, 'platform')!;
const windows = process.platform === 'win32';
let home: string;
let bin: string;
let server: Server;
let base: string;
let gitFalla: boolean;

type Respuesta = { items: { id: string; actual: string | null; nueva: string | null; hay: boolean; detalle?: string }[]; aplicar: boolean };

function crear(archivo: string, datos = '') {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, datos, { mode: 0o755 });
  return archivo;
}

// Un CLI de npm: el atajo (codex o codex.cmd) y su package.json en <bin>/node_modules/<paquete>.
function cliNpm(comando: string, paquete: string, version: string) {
  crear(path.join(bin, windows ? comando + '.cmd' : comando));
  crear(path.join(bin, 'node_modules', paquete, 'package.json'), JSON.stringify({ name: paquete, version }));
}

function usarPlataforma(valor: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { ...plataforma, value: valor });
}

const pedir = (ruta: string, init: RequestInit = {}, externa = false) =>
  fetch(base + ruta, { ...init, headers: { ...(externa && { 'X-Test-Remote': '1' }) } });

const respuestaGit: Record<string, string> = {
  'rev-parse --short HEAD': 'aaa1111',
  'rev-parse --abbrev-ref HEAD': 'main',
  'status --porcelain': '',
  'fetch -q': '',
  'rev-parse --short @{u}': 'bbb2222',
  'rev-list --count HEAD..@{u}': '3',
};

beforeEach(async () => {
  connectDb(':memory:').exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'actualizaciones-t47-'));
  bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  vi.spyOn(os, 'homedir').mockReturnValue(home);
  vi.stubEnv('PATH', bin);
  vi.stubEnv('APPDATA', path.join(home, 'AppData'));
  vi.stubEnv('CODEX_HOME', path.join(home, '.codex'));
  olvidarActualizaciones();
  gitFalla = false;
  vi.mocked(execFile).mockReset();
  vi.mocked(execFile).mockImplementation(((archivo: string, args: string[], _opciones: unknown, listo: (err: Error | null, stdout: string) => void) => {
    if (archivo === 'git') {
      if (gitFalla) listo(Object.assign(new Error('timeout'), { killed: true }), '');
      else listo(null, respuestaGit[args.slice(2).join(' ')] ?? '');
    } else {
      listo(null, '2.1.0 (Claude Code)\n');
    }
    return new EventEmitter();
  }) as unknown as typeof execFile);
  vi.mocked(spawn).mockReset();
  vi.mocked(spawn).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    queueMicrotask(() => child.emit('exit', 0));
    return child as unknown as ReturnType<typeof spawn>;
  });
  const fetchReal = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith('https://registry.npmjs.org/')) return fetchReal(url, init);
    const versiones: Record<string, string> = { '@openai%2Fcodex': '0.174.0', '@anthropic-ai%2Fclaude-code': '2.1.0' };
    const paquete = String(url).slice('https://registry.npmjs.org/'.length).replace(/\/latest$/, '');
    return new Response(JSON.stringify({ version: versiones[paquete] ?? '1.0.0' }), { headers: { 'Content-Type': 'application/json' } });
  }));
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
  Object.defineProperty(process, 'platform', plataforma);
  await new Promise<void>(resolve => server.close(() => resolve()));
  getDb().close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(home, { recursive: true, force: true });
});

const llamadasGit = () => vi.mocked(execFile).mock.calls.filter(([archivo]) => archivo === 'git').length;

describe('GET /actualizaciones', () => {
  it('lista solo lo instalado, en orden, con versión actual y nueva', async () => {
    fs.mkdirSync(path.join(home, '.claude', 'skills', 'orquestar-agentes', '.git'), { recursive: true });
    fs.mkdirSync(path.join(home, '.codex', 'skills', 'orquestar-codex', '.git'), { recursive: true });
    cliNpm('codex', '@openai/codex', '0.173.0');
    crear(path.join(bin, windows ? 'claude.exe' : 'claude'));

    const res = await pedir('/actualizaciones');
    expect(res.status).toBe(200);
    const { items, aplicar } = await res.json() as Respuesta;
    expect(items.map(item => item.id)).toEqual(['skill-orquestador', 'skill-codex', 'codex', 'claude']);
    expect(items[0]).toEqual({ id: 'skill-orquestador', actual: 'aaa1111', nueva: 'bbb2222', hay: true });
    expect(items[2]).toEqual({ id: 'codex', actual: '0.173.0', nueva: '0.174.0', hay: true });
    expect(items[3]).toEqual({ id: 'claude', actual: '2.1.0', nueva: '2.1.0', hay: false });
    expect(aplicar).toBe(false);
    // git corre sin shell, con argumentos fijos.
    expect(vi.mocked(execFile).mock.calls.some(([archivo, args]) =>
      archivo === 'git' && (args as string[]).includes('HEAD..@{u}'))).toBe(true);
  });

  it('no ofrece actualizar la skill del orquestador fuera de main', async () => {
    fs.mkdirSync(path.join(home, '.claude', 'skills', 'orquestar-agentes', '.git'), { recursive: true });
    respuestaGit['rev-parse --abbrev-ref HEAD'] = 'feat/prueba';
    try {
      const { items } = await (await pedir('/actualizaciones')).json() as Respuesta;
      expect(items).toEqual([{ id: 'skill-orquestador', actual: 'aaa1111', nueva: null, hay: false, detalle: 'está en la rama feat/prueba' }]);
    } finally {
      respuestaGit['rev-parse --abbrev-ref HEAD'] = 'main';
    }
  });

  it('si git se pasa del tope, el item queda sin actualización y la ruta responde 200', async () => {
    fs.mkdirSync(path.join(home, '.codex', 'skills', 'orquestar-codex', '.git'), { recursive: true });
    gitFalla = true;
    const res = await pedir('/actualizaciones');
    expect(res.status).toBe(200);
    const { items } = await res.json() as Respuesta;
    expect(items).toEqual([{ id: 'skill-codex', actual: null, nueva: null, hay: false, detalle: 'sin rama remota o sin conexión' }]);
  });

  it('guarda el resultado y ?forzar=1 vuelve a revisar', async () => {
    fs.mkdirSync(path.join(home, '.codex', 'skills', 'orquestar-codex', '.git'), { recursive: true });
    await pedir('/actualizaciones');
    const primera = llamadasGit();
    expect(primera).toBeGreaterThan(0);
    await pedir('/actualizaciones');
    expect(llamadasGit()).toBe(primera);
    await pedir('/actualizaciones?forzar=1');
    expect(llamadasGit()).toBe(primera * 2);
  });

  it('aplicar es true solo en Windows con el instalador', async () => {
    usarPlataforma('win32');
    crear(path.join(home, '.claude', 'skills', 'orquestar-agentes', 'instalar.ps1'));
    expect(((await (await pedir('/actualizaciones?forzar=1')).json()) as Respuesta).aplicar).toBe(true);
    usarPlataforma('linux');
    expect(((await (await pedir('/actualizaciones?forzar=1')).json()) as Respuesta).aplicar).toBe(false);
  });

  it('rechaza pedidos desde otra computadora', async () => {
    expect((await pedir('/actualizaciones', {}, true)).status).toBe(403);
  });
});

describe('POST /actualizaciones/aplicar', () => {
  const aplicar = (externa = false) => pedir('/actualizaciones/aplicar', { method: 'POST' }, externa);

  it('rechaza otra computadora, otra plataforma y la falta del instalador', async () => {
    usarPlataforma('win32');
    expect((await aplicar(true)).status).toBe(403);
    expect((await aplicar()).status).toBe(404);
    usarPlataforma('linux');
    crear(path.join(home, '.claude', 'skills', 'orquestar-agentes', 'instalar.ps1'));
    expect((await aplicar()).status).toBe(400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('abre el instalador con -Actualizar y la ruta como variable de entorno', async () => {
    usarPlataforma('win32');
    const ruta = crear(path.join(home, '.claude', 'skills', 'orquestar-agentes', 'instalar.ps1'));
    const res = await aplicar();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [, args, opciones] = vi.mocked(spawn).mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }];
    const comando = args.join(' ');
    expect(comando).toContain("@('-Actualizar')");
    expect(comando).not.toContain(home);
    expect(opciones.env.LABCRON_INSTALADOR).toBe(ruta);
  });
});

describe('compararVersiones', () => {
  it('compara por números', () => {
    expect(compararVersiones('0.174.0', '0.173.9')).toBeGreaterThan(0);
    expect(compararVersiones('2.1.0', '2.1.0')).toBe(0);
    expect(compararVersiones('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compararVersiones('1.2.0-rc1', '1.2.0')).toBe(0);
  });
});
