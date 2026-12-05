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
const configClaude = '.config/orquestar-agentes/config';
const configCodex = '.config/orquestar-codex/config';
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
  fetch(base + ruta, { ...init, headers: { ...init.headers, ...(externa && { 'X-Test-Remote': '1' }) } });

const post = (ruta: string, body?: object, externa = false) => pedir('/instalacion/' + ruta, {
  method: 'POST', ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
}, externa);

const estado = (items: Respuesta['items'], id: string) => items.find(item => item.id === id);

beforeEach(async () => {
  connectDb(':memory:').exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE api_keys (id INTEGER PRIMARY KEY, platform TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1);
  `);
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('unified_api_key', claveSecreta);
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'instalacion-t46-'));
  vi.spyOn(os, 'homedir').mockReturnValue(home);
  vi.stubEnv('CODEX_HOME', path.join(home, '.codex'));
  vi.stubEnv('APPDATA', path.join(home, 'AppData'));
  vi.stubEnv('OneDrive', path.join(home, 'OneDrive'));
  salida = 0;
  vi.mocked(spawn).mockReset();
  vi.mocked(spawn).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    queueMicrotask(() => {
      child.emit('spawn');
      child.emit('exit', salida);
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
  Object.defineProperty(process, 'platform', plataforma);
  await new Promise<void>(resolve => server.close(() => resolve()));
  getDb().close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('GET /instalacion', () => {
  it('lista los items en orden y calcula cada uno desde el HOME sin devolver la clave', async () => {
    usarPlataforma('linux');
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

  it('marca la clave anterior como faltante al regenerar la clave unificada', async () => {
    guardar(configClaude, `LABCRON_KEY="${claveSecreta}"\n`);
    getDb().prepare('UPDATE settings SET value = ? WHERE key = ?').run('labcron-nueva', 'unified_api_key');
    const { items } = await (await pedir('/instalacion')).json() as Respuesta;
    expect(estado(items, 'clave-labcron')?.ok).toBe(false);
  });

  it('acepta una clave local no vacía cuando la base no devuelve la clave', async () => {
    guardar(configClaude, 'LABCRON_KEY="local"\n');
    getDb().prepare('DELETE FROM settings WHERE key = ?').run('unified_api_key');
    const { items } = await (await pedir('/instalacion')).json() as Respuesta;
    expect(estado(items, 'clave-labcron')?.ok).toBe(true);
  });

  it.each([
    'Desktop/Labcron.lnk',
    'AppData/Microsoft/Windows/Start Menu/Programs/Labcron.lnk',
    'OneDrive/Desktop/Labcron.lnk',
    'OneDrive/Escritorio/Labcron.lnk',
  ])('reconoce el ícono en %s solo en Windows', async ruta => {
    usarPlataforma('win32');
    const sinIcono = await (await pedir('/instalacion')).json() as Respuesta;
    expect(estado(sinIcono.items, 'acceso-directo')?.ok).toBe(false);
    guardar(ruta);
    const conIcono = await (await pedir('/instalacion')).json() as Respuesta;
    expect(estado(conIcono.items, 'acceso-directo')?.ok).toBe(true);
    usarPlataforma('linux');
    const fueraDeWindows = await (await pedir('/instalacion')).json() as Respuesta;
    expect(estado(fueraDeWindows.items, 'acceso-directo')).toBeUndefined();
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

describe('POST /instalacion/clave', () => {
  it('crea las dos configs si existe el skill bajo CODEX_HOME y omite la clave en la respuesta', async () => {
    vi.stubEnv('CODEX_HOME', path.join(home, 'codex-alternativo'));
    guardar('codex-alternativo/skills/orquestar-codex/SKILL.md');
    const res = await post('clave', { clave: 'valor-del-cuerpo', ruta: 'otra-config' });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"ok":true,"archivos":2}');
    for (const config of [configClaude, configCodex]) {
      const archivo = path.join(home, config);
      expect(fs.readFileSync(archivo, 'utf8')).toBe(`LABCRON_KEY="${claveSecreta}"\n`);
      if (process.platform !== 'win32') expect(fs.statSync(archivo).mode & 0o777).toBe(0o600);
    }
    expect(fs.existsSync(path.join(home, 'otra-config'))).toBe(false);
  });

  it('reemplaza la clave sin alterar las demás líneas ni crear la config de Codex sin su skill', async () => {
    const archivo = guardar(configClaude, '\uFEFF# Configuración\r\nORQ_PRIORIDAD="codex"\r\nLABCRON_KEY="anterior"\r\n# fin');
    const contenido = `\uFEFF# Configuración\r\nORQ_PRIORIDAD="codex"\r\nLABCRON_KEY="${claveSecreta}"\r\n# fin`;
    for (let i = 0; i < 2; i++) {
      const res = await post('clave');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, archivos: 1 });
      expect(fs.readFileSync(archivo, 'utf8')).toBe(contenido);
    }
    expect(fs.existsSync(path.join(home, configCodex))).toBe(false);
  });

  it('rechaza orígenes remotos antes de escribir', async () => {
    expect((await post('clave', undefined, true)).status).toBe(403);
    expect(fs.existsSync(path.join(home, configClaude))).toBe(false);
  });
});

describe('POST /instalacion/acceso-directo', () => {
  it('rechaza orígenes remotos y plataformas distintas de Windows', async () => {
    usarPlataforma('linux');
    expect((await post('acceso-directo', undefined, true)).status).toBe(403);
    expect((await post('acceso-directo')).status).toBe(400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('requiere el lanzador del orquestador', async () => {
    usarPlataforma('win32');
    const res = await post('acceso-directo', { ruta: 'otro.ps1' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { message: 'Falta el orquestador: usa «Completar instalación».' } });
    expect(spawn).not.toHaveBeenCalled();
  });

  it('pide a PowerShell crear los dos accesos con las rutas en el entorno', async () => {
    usarPlataforma('win32');
    const lanzador = guardar('.claude/skills/orquestar-agentes/scripts/lanzador.ps1');
    const icono = guardar('.claude/skills/orquestar-agentes/assets/labcron.ico');
    const res = await post('acceso-directo', { comando: 'otro-comando' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [archivo, args, opciones] = vi.mocked(spawn).mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }];
    const comando = args.at(-1);
    expect(comando).toContain("@('Desktop', 'Programs')");
    expect(comando).toContain('WScript.Shell');
    expect(comando).toContain('Labcron.lnk');
    expect(comando).not.toContain(home);
    expect(comando).not.toContain('otro-comando');
    expect(opciones.env).toMatchObject({
      LABCRON_PS: archivo, LABCRON_LANZADOR: lanzador, LABCRON_HOME: home, LABCRON_ICONO: icono,
    });
  });
});

describe('POST /instalacion/login', () => {
  it('rechaza orígenes remotos y agentes inválidos', async () => {
    expect((await post('login', { agente: 'claude' }, true)).status).toBe(403);
    expect((await post('login', { agente: 'gemini' })).status).toBe(400);
    expect((await post('login')).status).toBe(400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each([['claude', 'claude'], ['codex', 'codex login']])('abre %s en una terminal en el HOME', async (agente, comando) => {
    usarPlataforma('win32');
    const res = await post('login', { agente, cwd: 'otra-carpeta', comando: 'otro-comando' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(spawn).toHaveBeenCalledWith(expect.stringMatching(/cmd\.exe$/),
      ['/d', '/c', 'start', expect.any(String), 'cmd', '/d', '/k', comando], expect.objectContaining({ cwd: home, detached: true }));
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
