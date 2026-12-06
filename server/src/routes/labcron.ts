// Labcron · Orquestador: seguir una conversación de Claude Code con los modelos del router cuando se
// acaban los tokens de Claude. Lista las conversaciones locales (~/.claude/projects) y abre una en una
// terminal nueva con ANTHROPIC_BASE_URL apuntando a este router: misma conversación, mismo historial.
import { Router, type Request, type Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { getDb, getUnifiedApiKey } from '../db/index.js';
import { leerLimitesClaude, leerLimitesCodex } from '../lib/orquestador-limites.js';
import { comandoStatusLine, leerStatusLineClaude } from '../lib/claude-statusline.js';
import {
  abrirInstalador, crearAccesoDirecto, esArchivo, estadoInstalacion, guardarClaveLabcron, rutaInstalador, rutaLanzador,
} from '../lib/instalacion.js';
import { estadoActualizaciones, olvidarActualizaciones } from '../lib/actualizaciones.js';
import { guardarPrioridad, leerPrioridad, validarPrioridad } from '../lib/orquestador-prioridad.js';
import { abrirTerminal, carpetaConsultas, carpetasOrquestador, leerKeyCodex, modoOrquestador } from '../lib/orquestador-terminal.js';

export const labcronRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projectsDir = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');

export type ClaudeSession = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number };

// Lee lo justo de cada .jsonl: el cwd, el primer mensaje del usuario (título) y cuántos turnos tiene.
function readSession(file: string): ClaudeSession | null {
  const sessionId = path.basename(file, '.jsonl');
  if (!UUID.test(sessionId)) return null;
  let cwd = '', title = '', mensajes = 0;
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    if (!cwd && typeof e.cwd === 'string') cwd = e.cwd;
    if (e.type === 'user' && e.message?.role === 'user') {
      mensajes++;
      if (!title) {
        const c = e.message.content;
        const t = typeof c === 'string' ? c : Array.isArray(c) ? (c.find((p: any) => p?.type === 'text')?.text ?? '') : '';
        // Saltar avisos internos (<command-name>, <system-reminder>...) y quedarse con lo que escribió la persona.
        const limpio = String(t).replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, '').replace(/\[Image[^\]]*\]/g, '').trim();
        if (limpio) title = limpio.slice(0, 140);
      }
    }
  }
  if (!cwd || !mensajes) return null;
  return { sessionId, cwd, updatedAt: fs.statSync(file).mtime.toISOString(), title: title || '(sin texto)', mensajes };
}

export function listClaudeSessions(limit = 15): ClaudeSession[] {
  const dir = projectsDir();
  if (!fs.existsSync(dir)) return [];
  const files: { file: string; mtime: number }[] = [];
  for (const proj of fs.readdirSync(dir)) {
    const p = path.join(dir, proj);
    let entries: string[] = [];
    try { entries = fs.readdirSync(p); } catch { continue; }
    for (const f of entries) {
      if (!f.endsWith('.jsonl')) continue;
      const full = path.join(p, f);
      try { files.push({ file: full, mtime: fs.statSync(full).mtimeMs }); } catch { /* ignore */ }
    }
  }
  files.sort((a, b) => b.mtime - a.mtime);
  const out: ClaudeSession[] = [];
  for (const { file } of files) {
    if (out.length >= limit) break;
    try { const s = readSession(file); if (s) out.push(s); } catch { /* ignore */ }
  }
  return out;
}

function isLoopback(req: Request): boolean {
  const a = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  return a === '127.0.0.1' || a === '::1';
}

function routerUrl(req: Request): string {
  const port = req.socket.localPort ?? Number(process.env.PORT ?? 3001);
  return `http://127.0.0.1:${port}`;
}

type Proveedor = 'claude' | 'codex';
const clavePerfil = (proveedor: Proveedor) => `orquestador_${proveedor}_perfil`;

function perfilElegido(proveedor: Proveedor): number | null {
  const fila = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(clavePerfil(proveedor)) as { value: string } | undefined;
  return Number(fila?.value) || null;
}

function nombrePerfil(id: number): string | undefined {
  const perfil = getDb().prepare('SELECT name FROM profiles WHERE id = ?').get(id) as { name: string } | undefined;
  // El nombre acaba en una línea de cmd.exe. Aceptar el mismo alfabeto que /api/profiles.
  return perfil && /^[a-zA-Z0-9_-]+$/.test(perfil.name) ? perfil.name : undefined;
}

function rutaPerfil(req: Request, proveedor: Proveedor) {
  const id = perfilElegido(proveedor);
  if (id === null) return undefined;
  return { url: routerUrl(req), modelo: `auto:${nombrePerfil(id) ?? 'balanced'}`, clave: getUnifiedApiKey() };
}

labcronRouter.route('/orquestador-prioridad')
  .get((_req, res) => {
    try {
      res.json({ agentes: leerPrioridad(os.homedir()) });
    } catch {
      res.status(500).json({ error: { message: 'No se pudo leer la prioridad de agentes.' } });
    }
  })
  .put((req, res) => {
    const agentes = validarPrioridad(req.body?.agentes);
    if (!agentes) {
      res.status(400).json({ error: { message: 'Prioridad de agentes inválida.' } });
      return;
    }
    try {
      guardarPrioridad(os.homedir(), agentes);
      res.json({ agentes });
    } catch {
      res.status(500).json({ error: { message: 'No se pudo guardar la prioridad de agentes.' } });
    }
  });

labcronRouter.route('/orquestador-perfil/:proveedor')
  .all((req, res, next) => {
    if (req.params.proveedor !== 'claude' && req.params.proveedor !== 'codex') {
      res.status(404).json({ error: { message: 'Orquestador inválido.' } });
      return;
    }
    next();
  })
  .get((req, res) => {
    res.json({ perfilId: perfilElegido(req.params.proveedor as Proveedor) });
  })
  .put((req, res) => {
    const { perfilId } = req.body ?? {};
    if (perfilId !== null && (typeof perfilId !== 'number' || !Number.isSafeInteger(perfilId) || perfilId < 1)) {
      res.status(400).json({ error: { message: 'Perfil inválido.' } });
      return;
    }
    if (perfilId !== null && !nombrePerfil(perfilId)) {
      res.status(404).json({ error: { message: 'El perfil de modelos ya no existe.' } });
      return;
    }
    getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(clavePerfil(req.params.proveedor as Proveedor), perfilId === null ? '' : String(perfilId));
    res.json({ perfilId });
  });

// Comando para pegar a mano (PowerShell y bash). La clave no se muestra: se lee de la variable de entorno.
export function continueCommands(sessionId: string, cwd: string, url: string) {
  return {
    bash: `cd "${cwd}" && ANTHROPIC_BASE_URL=${url} ANTHROPIC_AUTH_TOKEN="$LABCRON_KEY" ANTHROPIC_API_KEY= claude --resume ${sessionId}`,
    powershell: `cd "${cwd}"; $env:ANTHROPIC_BASE_URL="${url}"; $env:ANTHROPIC_AUTH_TOKEN=$env:LABCRON_KEY; $env:ANTHROPIC_API_KEY=""; claude --resume ${sessionId}`,
    orquestador: `cd "${cwd}" && claude-labcron --resume ${sessionId}`,
  };
}

labcronRouter.get('/claude-sessions', (req: Request, res: Response) => {
  const sessions = listClaudeSessions(15).map(s => ({ ...s, comandos: continueCommands(s.sessionId, s.cwd, routerUrl(req)) }));
  res.json({ sessions, puedeAbrir: isLoopback(req) });
});

// Abre la conversación en una terminal nueva usando este router. Solo desde esta misma PC y solo para
// conversaciones que existen en ~/.claude/projects (nunca un comando ni una carpeta que venga del cliente).
labcronRouter.post('/claude-continue', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede abrir desde la misma computadora donde corre Labcron.' } });
    return;
  }
  const sessionId = String(req.body?.sessionId ?? '');
  if (!UUID.test(sessionId)) {
    res.status(400).json({ error: { message: 'Conversación inválida.' } });
    return;
  }
  const s = listClaudeSessions(200).find(x => x.sessionId === sessionId);
  if (!s || !fs.existsSync(s.cwd)) {
    res.status(404).json({ error: { message: 'No encontré esa conversación o su carpeta ya no existe.' } });
    return;
  }
  try {
    const ruta = rutaPerfil(req, 'claude');
    if (ruta) {
      await abrirTerminal('claude', true, s.cwd, os.homedir(), false, undefined, sessionId, ruta);
    } else {
      abrirClaudeAnterior(sessionId, s.cwd, routerUrl(req));
    }
  } catch (err: any) {
    res.status(500).json({ error: { message: `No pude abrir la terminal: ${err?.message ?? err}. Usa el comando para copiar.` } });
    return;
  }
  res.json({ ok: true, sessionId, cwd: s.cwd });
});

function abrirClaudeAnterior(sessionId: string, cwd: string, url: string) {
  const env = {
    ...process.env,
    ANTHROPIC_BASE_URL: url,
    ANTHROPIC_AUTH_TOKEN: getUnifiedApiKey(),
    ANTHROPIC_API_KEY: '',
  };
  if (process.platform === 'win32') {
    // "start" abre una ventana de consola nueva que hereda env; cmd /k la deja abierta al salir de claude.
    spawn('cmd.exe', ['/c', 'start', '"Labcron Claude"', 'cmd', '/k', `claude --resume ${sessionId}`],
      { cwd, env, detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  } else if (process.platform === 'darwin') {
    const script = `cd ${JSON.stringify(cwd)} && ANTHROPIC_BASE_URL=${env.ANTHROPIC_BASE_URL} ANTHROPIC_AUTH_TOKEN=${env.ANTHROPIC_AUTH_TOKEN} ANTHROPIC_API_KEY= claude --resume ${sessionId}`;
    spawn('osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(script)}`], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('x-terminal-emulator', ['-e', 'claude', '--resume', sessionId], { cwd, env, detached: true, stdio: 'ignore' }).unref();
  }
}

// Igual que Claude Code, pero con las sesiones locales de Codex (~/.codex/sessions).
const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

export type CodexSession = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number };

function archivosRollout(dir: string): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...archivosRollout(full));
    else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name)) out.push(full);
  }
  return out;
}

function textoInput(value: any): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value
    .map((item: any) => (item?.type === 'input_text' && typeof item.text === 'string' ? item.text : ''))
    .filter(Boolean)
    .join(' ');
}

function textoMensajeCodex(mensaje: any): string {
  if (typeof mensaje === 'string') return mensaje;
  if (Array.isArray(mensaje)) return textoInput(mensaje);
  if (!mensaje || typeof mensaje !== 'object') return '';
  return textoInput(mensaje.content) || (typeof mensaje.text === 'string' ? mensaje.text : '');
}

function limpiarTituloCodex(texto: string): string {
  const limpio = String(texto).replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, '').replace(/\[Image[^\]]*\]/g, '').trim();
  return limpio ? limpio.slice(0, 140) : '(sin texto)';
}

function esTextoUsuario(texto: string): boolean {
  const limpio = texto.trim();
  return !!limpio && !/^(# AGENTS\.md|<)/.test(limpio);
}

function readCodexSession(file: string): CodexSession | null {
  let sessionId = '', cwd = '', source = '', tituloEvento = '', tituloItem = '';
  let eventosUsuario = 0, itemsUsuario = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    const payload = e?.payload;
    if (!payload || typeof payload !== 'object') continue;
    if (e.type === 'session_meta') {
      if (typeof payload.id === 'string' && UUID.test(payload.id)) sessionId = payload.id;
      if (typeof payload.cwd === 'string') cwd = payload.cwd;
      if (typeof payload.source === 'string') source = payload.source;
      continue;
    }
    if (e.type === 'event_msg' && payload.type === 'user_message') {
      eventosUsuario++;
      if (!tituloEvento) tituloEvento = limpiarTituloCodex(textoMensajeCodex(payload.message));
      continue;
    }
    if (e.type === 'response_item' && payload.type === 'message' && payload.role === 'user') {
      const texto = textoInput(payload.content);
      if (esTextoUsuario(texto)) {
        itemsUsuario++;
        if (!tituloItem) tituloItem = limpiarTituloCodex(texto);
      }
    }
  }
  if (source === 'exec' || !sessionId || !cwd) return null;
  const mensajes = eventosUsuario || itemsUsuario;
  if (!mensajes) return null;
  return {
    sessionId, cwd, updatedAt: fs.statSync(file).mtime.toISOString(),
    title: tituloEvento || tituloItem || '(sin texto)', mensajes,
  };
}

function rolloutsPorFecha() {
  const dir = path.join(codexHome(), 'sessions');
  const files: { file: string; mtime: number }[] = [];
  for (const file of archivosRollout(dir)) {
    try { files.push({ file, mtime: fs.statSync(file).mtimeMs }); } catch { /* ignore */ }
  }
  return files.sort((a, b) => b.mtime - a.mtime);
}

export function listCodexSessions(limit = 15, cwd?: string): CodexSession[] {
  const out: CodexSession[] = [];
  for (const { file } of rolloutsPorFecha()) {
    if (out.length >= limit) break;
    try {
      const s = readCodexSession(file);
      if (s && (cwd === undefined || path.relative(cwd, s.cwd) === '')) out.push(s);
    } catch { /* ignore */ }
  }
  return out;
}

export function codexTieneperfil(): boolean {
  try {
    return fs.readFileSync(path.join(codexHome(), 'config.toml'), 'utf8')
      .split(/\r?\n/)
      .some(linea => linea.trim() === '[profiles.labcron]');
  } catch { return false; }
}

function cadenaExiste(nombre: string): boolean {
  try {
    return !!getDb().prepare('SELECT id FROM profiles WHERE name = ? LIMIT 1').get(nombre);
  } catch { return false; }
}

// El proveedor viaja en opciones -c y no en `--profile labcron`: Codex >= 0.134 ya no lee
// [profiles.<nombre>] de config.toml y rechaza --profile mientras ese bloque exista.
const opcionesCodexLabcron = (url: string) => [
  '-c', 'model_provider=orq_labcron',
  '-c', 'model_providers.orq_labcron.name=Labcron',
  '-c', `model_providers.orq_labcron.base_url=${url}/v1`,
  '-c', 'model_providers.orq_labcron.env_key=LABCRON_KEY',
  '-c', 'model_providers.orq_labcron.requires_openai_auth=false',
];

function argumentosCodex(url: string, modelo: string, sessionId?: string): string[] {
  return [...(sessionId === undefined ? [] : ['resume', sessionId]), ...opcionesCodexLabcron(url), '-m', modelo,
    '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'];
}

export function codexCommand(sessionId: string, conCadena: boolean, url: string): string {
  return ['codex', ...argumentosCodex(url, conCadena ? 'auto:codex-primero' : 'auto:smart', sessionId)].join(' ');
}

function proyectosOrquestador(home: string): string[] {
  return carpetasOrquestador(home, [...listClaudeSessions(), ...listCodexSessions()]);
}

labcronRouter.get('/limites', async (_req: Request, res: Response) => {
  const claude = leerLimitesClaude(os.homedir());
  const codex = await leerLimitesCodex(rolloutsPorFecha().slice(0, 30).map(r => r.file));
  res.json({ claude, codex });
});

labcronRouter.post('/limites/conectar-claude', (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede conectar desde la misma computadora donde corre Labcron.' } });
    return;
  }
  const home = os.homedir();
  const estado = leerStatusLineClaude(home);
  if (estado === 'otra') {
    res.status(409).json({ error: { message: 'otra' } });
    return;
  }
  const { command, script } = comandoStatusLine();
  if (!fs.existsSync(script)) {
    res.status(500).json({ error: { message: 'No se encontró el script de statusLine.' } });
    return;
  }
  const claudeDir = path.join(home, '.claude');
  const settingsFile = path.join(claudeDir, 'settings.json');
  let data: any = {};
  if (fs.existsSync(settingsFile)) {
    try {
      const raw = fs.readFileSync(settingsFile, 'utf8');
      data = JSON.parse(raw);
    } catch {
      res.status(422).json({ error: { message: 'settings.json inválido' } });
      return;
    }
  }
  // Si ya conectada, idempotente
  if (leerStatusLineClaude(home) === 'conectada') {
    res.json({ ok: true, statusLine: 'conectada' });
    return;
  }
  try {
    fs.mkdirSync(claudeDir, { recursive: true });
    const backup = path.join(claudeDir, 'settings.json.antes-de-labcron');
    if (fs.existsSync(settingsFile) && !fs.existsSync(backup)) {
      fs.copyFileSync(settingsFile, backup);
    }
    data = data && typeof data === 'object' ? data : {};
    data.statusLine = { type: 'command', command };
    const tmp = path.join(claudeDir, `.settings-${Date.now()}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, settingsFile);
    res.json({ ok: true, statusLine: 'conectada' });
  } catch (err: any) {
    res.status(500).json({ error: { message: `No se pudo escribir settings.json: ${err?.message ?? err}` } });
  }
});

labcronRouter.get('/proyectos', (req: Request, res: Response) => {
  const home = os.homedir();
  const puedeAbrir = isLoopback(req);
  // El indicador va en la cabecera para mantener el contrato JSON de /proyectos.
  res.set('X-Orquestador-Codex-Api', puedeAbrir && leerKeyCodex(home) ? 'true' : 'false');
  res.json({ carpetas: proyectosOrquestador(home), puedeAbrir });
});

labcronRouter.post('/iniciar-orquestador', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede abrir desde la misma computadora donde corre Labcron.' } });
    return;
  }
  const { modo, cwd, continuar, consulta } = req.body ?? {};
  if (consulta !== undefined && typeof consulta !== 'boolean') {
    res.status(400).json({ error: { message: 'El campo consulta debe ser un booleano.' } });
    return;
  }
  if (!modoOrquestador(modo)) {
    res.status(400).json({ error: { message: 'Modo de orquestador inválido.' } });
    return;
  }
  const home = os.homedir();
  const nueva = consulta === true;
  if (nueva && continuar === true) {
    res.status(400).json({ error: { message: 'Una consulta nueva no se puede retomar.' } });
    return;
  }
  if (!nueva && (typeof cwd !== 'string' || !proyectosOrquestador(home).includes(cwd))) {
    res.status(400).json({ error: { message: 'Selecciona una carpeta de proyecto de la lista.' } });
    return;
  }
  if (continuar !== undefined && typeof continuar !== 'boolean') {
    res.status(400).json({ error: { message: 'La opción de continuar debe ser un booleano.' } });
    return;
  }
  const key = modo === 'codex-api' ? leerKeyCodex(home) : undefined;
  if (modo === 'codex-api' && !key) {
    res.status(400).json({ error: { message: 'Configura ORQ_OPENAI_API_KEY en ~/.config/orquestar-agentes/config.' } });
    return;
  }
  try {
    // Codex filtra --last por proveedor. El ID permite retomar también una
    // conversación creada con ChatGPT al cambiar al proveedor de API.
    const codex = modo === 'codex' || modo === 'codex-api';
    const ruta = rutaPerfil(req, codex ? 'codex' : 'claude');
    const sesion = codex && continuar && (ruta || modo === 'codex-api') ? listCodexSessions(1, cwd)[0]?.sessionId : undefined;
    // Una consulta nueva no tiene proyecto: abre siempre una conversación nueva en ~/.labcron/consultas.
    const carpeta = nueva ? carpetaConsultas(home) : cwd;
    await abrirTerminal(modo, continuar === true, carpeta, home, nueva, ruta ? undefined : key, sesion, ruta);
  } catch {
    res.status(500).json({ error: { message: 'No pude abrir la terminal del orquestador.' } });
    return;
  }
  res.json({ ok: true });
});

labcronRouter.get('/codex-sessions', (req: Request, res: Response) => {
  const conCadena = cadenaExiste('codex-primero');
  const sessions = listCodexSessions(15).map(s => ({
    ...s, comandos: { orquestador: `cd "${s.cwd}" && ${codexCommand(s.sessionId, conCadena, routerUrl(req))}` },
  }));
  // Ya no hace falta el perfil labcron de Codex: el proveedor va en opciones -c (ver codexCommand).
  res.json({ sessions, puedeAbrir: isLoopback(req), perfilLabcron: true });
});

labcronRouter.post('/codex-nuevo', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede abrir desde la misma computadora donde corre Labcron.' } });
    return;
  }
  try {
    const home = os.homedir();
    const { cwd } = req.body ?? {};
    const carpeta = typeof cwd === 'string' && proyectosOrquestador(home).includes(cwd) ? cwd : home;
    const ruta = rutaPerfil(req, 'codex');
    const args = argumentosCodex(ruta?.url ?? routerUrl(req), ruta?.modelo ?? 'auto:smart');
    await esperarTerminal(lanzarTerminal('codex', args, carpeta, ruta?.clave ?? getUnifiedApiKey()));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo abrir la terminal de Codex.' } });
  }
});

// Solo desde esta PC y solo para sesiones leídas del disco: el cliente nunca elige carpeta ni comando.
labcronRouter.post('/codex-continue', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede abrir desde la misma computadora donde corre Labcron.' } });
    return;
  }
  const sessionId = String(req.body?.sessionId ?? '');
  if (!UUID.test(sessionId)) {
    res.status(400).json({ error: { message: 'Conversación inválida.' } });
    return;
  }
  const s = listCodexSessions(200).find(x => x.sessionId === sessionId);
  if (!s || !fs.existsSync(s.cwd)) {
    res.status(404).json({ error: { message: 'No encontré esa conversación o su carpeta ya no existe.' } });
    return;
  }
  try {
    const ruta = rutaPerfil(req, 'codex');
    if (ruta) {
      await abrirTerminal('codex', true, s.cwd, os.homedir(), false, undefined, sessionId, { ...ruta, seguir: true });
    } else {
      abrirCodexAnterior(sessionId, s.cwd, cadenaExiste('codex-primero') || req.body?.cadena === true, routerUrl(req));
    }
  } catch (err: any) {
    res.status(500).json({ error: { message: `No pude abrir la terminal: ${err?.message ?? err}. Usa el comando para copiar.` } });
    return;
  }
  res.json({ ok: true, sessionId, cwd: s.cwd });
});

function abrirCodexAnterior(sessionId: string, cwd: string, conCadena: boolean, url: string) {
  const args = argumentosCodex(url, conCadena ? 'auto:codex-primero' : 'auto:smart', sessionId);
  lanzarTerminal('codex', args, cwd, getUnifiedApiKey()).unref();
}

function lanzarTerminal(agente: Proveedor, args: string[], cwd: string, clave?: string) {
  const env = { ...process.env, ...(clave !== undefined && { LABCRON_KEY: clave }) };
  const options = { cwd, env, detached: true, stdio: 'ignore' as const };
  const comando = [agente, ...args].join(' ');
  if (process.platform === 'win32') {
    const cmd = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
    return spawn(cmd, ['/d', '/c', 'start', agente === 'codex' ? '"Labcron Codex"' : '"Labcron Claude"', 'cmd', '/d', '/k', comando], {
      ...options, env: { ...env, NoDefaultCurrentDirectoryInExePath: '1' }, windowsVerbatimArguments: true,
    });
  }
  if (process.platform === 'darwin') {
    if (clave === undefined) {
      const script = 'tell application "Terminal" to do script ("cd " & quoted form of (system attribute "LABCRON_LOGIN_HOME") & " && ' + comando + '")';
      return spawn('osascript', ['-e', script], { ...options, env: { ...env, LABCRON_LOGIN_HOME: cwd } });
    }
    const citarSh = (arg: string) => "'" + arg.replaceAll("'", "'\\''") + "'";
    const script = `cd ${citarSh(cwd)} && LABCRON_KEY=${citarSh(clave)} ${[agente, ...args].map(citarSh).join(' ')}`;
    const linea = '/bin/sh -c ' + citarSh(script);
    return spawn('osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(linea)}`], options);
  }
  return spawn('x-terminal-emulator', ['-e', agente, ...args], options);
}

async function esperarTerminal(child: ReturnType<typeof spawn>) {
  const usaLanzador = process.platform === 'win32' || process.platform === 'darwin';
  const lanzamiento = once(child, usaLanzador ? 'exit' : 'spawn');
  child.unref();
  const [code] = await lanzamiento;
  if (usaLanzador && code !== 0) throw new Error('Falló el lanzador de terminal.');
}

labcronRouter.get('/instalacion', (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede ver desde la misma computadora donde corre Labcron.' } });
    return;
  }
  res.json(estadoInstalacion(os.homedir()));
});

labcronRouter.post('/instalacion/clave', (req, res) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede guardar desde la misma computadora donde corre Labcron.' } });
    return;
  }
  try {
    const archivos = guardarClaveLabcron(os.homedir());
    res.json({ ok: true, archivos });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo guardar la clave para el orquestador.' } });
  }
});

labcronRouter.post('/instalacion/acceso-directo', async (req, res) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede crear desde la misma computadora donde corre Labcron.' } });
    return;
  }
  if (process.platform !== 'win32') {
    res.status(400).json({ error: { message: 'El ícono Labcron solo está disponible en Windows.' } });
    return;
  }
  const home = os.homedir();
  const lanzador = rutaLanzador(home);
  if (!esArchivo(lanzador)) {
    res.status(404).json({ error: { message: 'Falta el orquestador: usa «Completar instalación».' } });
    return;
  }
  try {
    await crearAccesoDirecto(home, lanzador);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo crear el ícono Labcron.' } });
  }
});

labcronRouter.post('/instalacion/login', async (req, res) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede abrir desde la misma computadora donde corre Labcron.' } });
    return;
  }
  const agente: unknown = req.body?.agente;
  if (agente !== 'claude' && agente !== 'codex') {
    res.status(400).json({ error: { message: 'Agente inválido.' } });
    return;
  }
  try {
    await esperarTerminal(lanzarTerminal(agente, agente === 'codex' ? ['login'] : [], os.homedir()));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo abrir la terminal.' } });
  }
});

labcronRouter.post('/instalacion/completar', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede abrir desde la misma computadora donde corre Labcron.' } });
    return;
  }
  if (process.platform !== 'win32') {
    res.status(400).json({ error: { message: 'El instalador solo existe para Windows.' } });
    return;
  }
  const ruta = rutaInstalador(os.homedir());
  if (!fs.existsSync(ruta)) {
    res.status(404).json({ error: { message: 'No encontré el instalador del orquestador en esta PC.' } });
    return;
  }
  try {
    await abrirInstalador(ruta);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo abrir el instalador.' } });
  }
});

labcronRouter.get('/actualizaciones', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede ver desde la misma computadora donde corre Labcron.' } });
    return;
  }
  res.json(await estadoActualizaciones(os.homedir(), req.query.forzar === '1'));
});

labcronRouter.post('/actualizaciones/aplicar', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede actualizar desde la misma computadora donde corre Labcron.' } });
    return;
  }
  if (process.platform !== 'win32') {
    res.status(400).json({ error: { message: 'El instalador solo existe para Windows.' } });
    return;
  }
  const ruta = rutaInstalador(os.homedir());
  if (!fs.existsSync(ruta)) {
    res.status(404).json({ error: { message: 'No encontré el instalador del orquestador en esta PC.' } });
    return;
  }
  try {
    await abrirInstalador(ruta, { actualizar: true });
    olvidarActualizaciones();
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo abrir el instalador.' } });
  }
});
