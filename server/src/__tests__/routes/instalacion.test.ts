import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { Server } from 'node:http';
import { connectDb, getDb } from '../../db/index.js';
import { labcronRouter } from '../../routes/labcron.js';

vi.mock('node:child_process', async (original) => ({
  ...await original<typeof import('node:child_process')>(),
  spawn: vi.fn(),
}));

const claveSecreta = 'freellmapi-secreto-t46';
const plataforma = Object.getOwnPropertyDescriptor(process, 'platform')!;
let home: string;
let server: Server;
let base: string;
let salida: number;

type Respuesta = { items: { id: string; ok: boolean; detalle?: string }[]; instalador: boolean };

function guardar(relativa: string, datos = '') {
  const file = path.join(home, relativa);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, datos);
  return file;
}

function usarPlataforma(valor: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { ...plataforma, value: valor });
}

const pedir = (ruta: string, init: RequestInit = {}, externa = false) =>
  fetch(base + ruta, { ...init, headers: { ...(externa && { 'X-Test-Remote': '1' }) } });

const estado = (items: Respuesta['items'], id: string) => items.find(item => item.id === id);

beforeEach(async () => {
  connectDb(':memory:').exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE api_keys (id INTEGER PRIMARY KEY, platform TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1);
  `);
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'instalacion-t46-'));
  vi.spyOn(os, 'homedir').mockReturnValue(home);
  vi.stubEnv('CODEX_HOME', path.join(home, '.codex'));
  salida = 0;
  vi.mocked(spawn).mockReset();
  vi.mocked(spawn).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    queueMicrotask(() => child.emit('exit', salida));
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
  Object.defineProperty(process, 'platform', plataforma);
  await new Promise<void>(resolve => server.close(() => resolve()));
  getDb().close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('GET /instalacion', () => {
  it('lista los items en orden y calcula cada uno desde el HOME sin devolver la clave', async () => {
    guardar('.claude/skills/orquestar-agentes/SKILL.md', '# skill');
    guardar('.codex/auth.json', '{"tokens":"no-se-lee"}');
    guardar('.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'persona@example.com' } }));
    guardar('.config/orquestar-agentes/config', `ORQ_PRIORIDAD="codex"\nLABCRON_KEY=${claveSecreta}\n`);
    fs.mkdirSync(path.join(home, 'proyectos'));
    // kilo no pide key (no cuenta) y la de groq está apagada: queda 1.
    getDb().exec(`INSERT INTO api_keys (platform, enabled) VALUES ('openrouter', 1), ('kilo', 1), ('groq', 0)`);

    const res = await pedir('/instalacion');
    expect(res.status).toBe(200);
    const texto = await res.text();
    expect(texto).not.toContain(claveSecreta);
    expect(texto).not.toContain('persona@example.com');
    expect(texto).not.toContain('no-se-lee');
    const { items } = JSON.parse(texto) as Respuesta;
    expect(items.map(item => item.id)).toEqual([
      'git', 'git-bash', 'node', 'claude', 'codex', 'opencode', 'gemini',
      'skill-orquestador', 'skill-codex', 'login-claude', 'login-codex',
      'clave-labcron', 'keys-proveedores', 'carpeta-proyectos',
    ]);
    for (const id of ['skill-orquestador', 'login-claude', 'login-codex', 'clave-labcron', 'carpeta-proyectos']) {
      expect(estado(items, id)?.ok, id).toBe(true);
    }
    expect(estado(items, 'skill-codex')?.ok).toBe(false);
    expect(estado(items, 'keys-proveedores')).toEqual({ id: 'keys-proveedores', ok: true, detalle: '1' });
  });

  it('marca como faltante lo que no está y una clave vacía', async () => {
    guardar('.config/orquestar-agentes/config', 'LABCRON_KEY=\n');
    guardar('.claude.json', '{}');
    getDb().exec(`INSERT INTO api_keys (platform, enabled) VALUES ('kilo', 1)`);
    const { items } = await (await pedir('/instalacion')).json() as Respuesta;
    for (const id of ['skill-orquestador', 'skill-codex', 'login-claude', 'login-codex', 'clave-labcron', 'carpeta-proyectos']) {
      expect(estado(items, id)?.ok, id).toBe(false);
    }
    expect(estado(items, 'keys-proveedores')).toEqual({ id: 'keys-proveedores', ok: false, detalle: '0' });
  });

  it('cuenta el instalador solo en Windows y si el archivo existe', async () => {
    usarPlataforma('win32');
    expect(((await (await pedir('/instalacion')).json()) as Respuesta).instalador).toBe(false);
    guardar('.claude/skills/orquestar-agentes/instalar.ps1');
    expect(((await (await pedir('/instalacion')).json()) as Respuesta).instalador).toBe(true);
    usarPlataforma('linux');
    expect(((await (await pedir('/instalacion')).json()) as Respuesta).instalador).toBe(false);
  });

  it('rechaza pedidos desde otra computadora', async () => {
    expect((await pedir('/instalacion', {}, true)).status).toBe(403);
  });
});

describe('POST /instalacion/completar', () => {
  const completar = (externa = false) => pedir('/instalacion/completar', { method: 'POST' }, externa);

  it('rechaza pedidos desde otra computadora', async () => {
    usarPlataforma('win32');
    expect((await completar(true)).status).toBe(403);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('solo existe en Windows', async () => {
    usarPlataforma('linux');
    guardar('.claude/skills/orquestar-agentes/instalar.ps1');
    expect((await completar()).status).toBe(400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('responde 404 si el instalador no está', async () => {
    usarPlataforma('win32');
    expect((await completar()).status).toBe(404);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('abre PowerShell con un comando fijo y la ruta como variable de entorno', async () => {
    usarPlataforma('win32');
    const ruta = guardar(".claude/skills/orquestar-agentes/instalar.ps1");
    const res = await completar();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(spawn).toHaveBeenCalledTimes(1);
    const [archivo, args, opciones] = vi.mocked(spawn).mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }];
    expect(path.basename(archivo)).toBe('powershell.exe');
    expect(args.slice(0, 4)).toEqual(['-NoLogo', '-NoProfile', '-NonInteractive', '-Command']);
    expect(args.join(' ')).not.toContain(home);
    expect(args.join(' ')).toContain('$env:LABCRON_INSTALADOR');
    expect(args.join(' ')).not.toContain('-Actualizar');
    expect(opciones.env.LABCRON_INSTALADOR).toBe(ruta);
  });

  it('responde 500 si PowerShell no pudo abrir la ventana', async () => {
    usarPlataforma('win32');
    guardar('.claude/skills/orquestar-agentes/instalar.ps1');
    salida = 1;
    expect((await completar()).status).toBe(500);
  });
});
