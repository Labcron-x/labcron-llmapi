// Labcron · Orquestador: seguir una conversación de Claude Code con los modelos del router cuando se
// acaban los tokens de Claude. Lista las conversaciones locales (~/.claude/projects) y abre una en una
// terminal nueva con ANTHROPIC_BASE_URL apuntando a este router: misma conversación, mismo historial.
import express, { Router, type Request, type Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { getDb, getUnifiedApiKey } from '../db/index.js';
import { leerLimitesClaude, leerLimitesCodex } from '../lib/orquestador-limites.js';
import { conectarStatusLineClaude } from '../lib/claude-statusline.js';
import {
  abrirInstalador, crearAccesoDirecto, esArchivo, estadoInstalacion, guardarClaveLabcron, rutaInstalador, rutaLanzador,
} from '../lib/instalacion.js';
import { archivosDeRespuesta, carpetaAdjuntos, guardarAdjunto, listarSkills, mensajeParaCodex, rutaPermitida } from '../lib/chat-agente-archivos.js';
import { ejecutarTurno, esIdModeloAgente, motoresDisponibles, modeloLabcron, type Ejecucion, type Evento, type MotorId, type Turno } from '../lib/chat-agente.js';
import {
  aplicarEvento, borrarConversacion, guardarConversacion, leerConversacion, listarConversaciones, mensajeRelevo, nuevaConversacion, type Mensaje,
} from '../lib/chat-agente-historial.js';
import { decidir, guardarReglas, leerRegistro, leerReglas, registrar, validarReglas } from '../lib/chat-agente-reglas.js';
import { archivoConsumo, carpetaFondo, leerConsumo, leerTareas, resumenConsumo } from '../lib/chat-agente-tareas.js';
import { esEndpointDePago } from '../services/router.js';
import { estadoActualizaciones, olvidarActualizaciones } from '../lib/actualizaciones.js';
import { leerRecibos, planActualizacion } from '../lib/actualizaciones-plan.js';
import { guardarPrioridad, leerModelos, leerPrioridad, validarPrioridad } from '../lib/orquestador-prioridad.js';
import { esIdModelo, leerModeloPredeterminado, listarModelos } from '../lib/orquestador-modelos.js';
import { leerAgotados, quitarAgotado, revisarSistema } from '../lib/orquestador-revision.js';
import { abrirTerminal, carpetaConsultas, carpetasOrquestador, leerKeyCodex, modoOrquestador } from '../lib/orquestador-terminal.js';
import { agregar as agregarProyecto, combinar, crearProyecto, examinarCarpeta, leerLista, quitar as quitarProyecto } from '../lib/proyectos-agente.js';
import { publicarAviso, suscribirAvisos } from '../lib/avisos.js';
import { alResponderPermiso, estadoTelegram, esTokenTelegram, guardarToken, nuevoCodigo, olvidarTelegram } from '../lib/avisos-telegram.js';
import { getMotorPrioridadLocal } from '../services/motor-local.js';
import { getMotorPrioridadStrata } from '../services/motor-strata.js';

export const labcronRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projectsDir = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');

export type ClaudeSession = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number; ultimo?: string };

// Textos que Claude Code mete como si fueran del usuario: el cuerpo de una skill, el resumen al compactar y avisos.
const TEXTO_INTERNO = /^(Base directory for this skill|This session is being continued|Caveat:|\[Request interrupted|<task-notification|<system-reminder)/;
// Títulos que no dicen nada: los que genera Claude Code cuando la conversación arranca con la skill, o los de ramas.
const TITULO_GENERICO = /^(skill\b|\/?orquestar|orquestaci[oó]n de agentes|branched session|new session)/i;

// Lo que escribió la persona en un mensaje, sin avisos internos; si solo invocó un comando, sus argumentos.
function textoPersona(e: any): string {
  if (e.isMeta) return '';
  const c = e.message?.content;
  const t = String(typeof c === 'string' ? c : Array.isArray(c) ? (c.find((p: any) => p?.type === 'text')?.text ?? '') : '');
  if (TEXTO_INTERNO.test(t.trim())) return '';
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(t)?.[1]?.trim() ?? '';
  const limpio = t.replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, '').replace(/\[Image[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  // Git Bash convierte "/orquestar-agentes" escrito en la terminal en "C:/Program Files/Git/orquestar-agentes".
  return (limpio || args).replace(/^[A-Za-z]:\/Program Files\/Git\//, '/');
}

// Lee lo justo de cada .jsonl: el cwd, un título entendible, lo último que escribió la persona y cuántos mensajes suyos hay.
function readSession(file: string): ClaudeSession | null {
  const sessionId = path.basename(file, '.jsonl');
  if (!UUID.test(sessionId)) return null;
  let cwd = '', primero = '', ultimo = '', tituloPropio = '', tituloIA = '', mensajes = 0;
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    if (!cwd && typeof e.cwd === 'string') cwd = e.cwd;
    if (e.type === 'custom-title' && typeof e.customTitle === 'string') tituloPropio = e.customTitle.trim();
    if (e.type === 'ai-title' && typeof e.aiTitle === 'string') tituloIA = e.aiTitle.trim();
    if (e.type === 'user' && e.message?.role === 'user') {
      const t = textoPersona(e);
      if (!t) continue;
      mensajes++;
      if (!primero) primero = t;
      ultimo = t;
    }
  }
  if (!cwd || !mensajes) return null;
  const util = (t: string) => (t && !TITULO_GENERICO.test(t) ? t : '');
  const title = (util(tituloPropio) || util(tituloIA) || primero).slice(0, 140);
  return {
    sessionId, cwd, updatedAt: fs.statSync(file).mtime.toISOString(), title, mensajes,
    ...(ultimo && ultimo !== primero ? { ultimo: ultimo.slice(0, 140) } : {}),
  };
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

async function agentesConModelos(home: string) {
  // El agente local usa el motor que esté encendido: llama.cpp o Strata (nunca los dos a la vez).
  const motor = await getMotorPrioridadLocal() ?? getMotorPrioridadStrata();
  const modelos = leerModelos(home);
  const listaModelosCodex = await listarModelos('codex');
  // El esfuerzo por defecto es el del MODELO_DEF de la skill (p. ej. "@high"), no el del modelo en Codex.
  const defCodex = leerModeloPredeterminado(home, 'codex');
  const esfuerzoCodex = defCodex?.includes('@') ? defCodex.slice(defCodex.lastIndexOf('@') + 1) : '';
  const modeloPredeterminadoCodex = listaModelosCodex.predeterminadoCli
    ? `${listaModelosCodex.predeterminadoCli}${esfuerzoCodex ? ` @${esfuerzoCodex}` : ''}`
    : defCodex;
  return leerPrioridad(home).map(agente => {
    const predeterminado = leerModeloPredeterminado(home, agente.id);
    return {
      ...agente,
      modelo: modelos[agente.id] ?? null,
      predeterminado: agente.id === 'codex' ? modeloPredeterminadoCodex : predeterminado,
      ...(agente.id === 'local' ? { motor } : {}),
    };
  });
}

labcronRouter.route('/orquestador-prioridad')
  .get(async (_req, res) => {
    try {
      res.json({ agentes: await agentesConModelos(os.homedir()) });
    } catch {
      res.status(500).json({ error: { message: 'No se pudo leer la prioridad de agentes.' } });
    }
  })
  .put(async (req, res) => {
    const agentes = validarPrioridad(req.body?.agentes);
    if (!agentes) {
      res.status(400).json({ error: { message: 'Prioridad de agentes inválida.' } });
      return;
    }
    try {
      const home = os.homedir();
      guardarPrioridad(home, agentes);
      res.json({ agentes: await agentesConModelos(home) });
    } catch {
      res.status(500).json({ error: { message: 'No se pudo guardar la prioridad de agentes.' } });
    }
  });

labcronRouter.get('/orquestador-agotados', (_req, res) => {
  res.json({ agotados: leerAgotados(os.homedir()) });
});

labcronRouter.delete('/orquestador-agotados/:id', (req, res) => {
  try {
    if (!quitarAgotado(os.homedir(), req.params.id)) {
      res.status(400).json({ error: { message: 'Agente desconocido.' } });
      return;
    }
    res.json({ agotados: leerAgotados(os.homedir()) });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo quitar la marca.' } });
  }
});

labcronRouter.get('/orquestador-revision', async (_req, res) => {
  res.json(await revisarSistema(os.homedir()));
});

labcronRouter.post('/orquestador-revision/arreglar', async (_req, res) => {
  res.json(await revisarSistema(os.homedir(), true));
});

labcronRouter.get('/orquestador-modelos/:id', async (req, res) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede consultar desde la misma computadora donde corre Labcron.' } });
    return;
  }
  const id = req.params.id;
  if (!esIdModelo(id)) {
    res.status(404).json({ error: { message: 'Agente inválido.' } });
    return;
  }
  res.json(await listarModelos(id));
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
    const usarRouter = req.body?.usarRouter !== false;
    const ruta = usarRouter ? rutaPerfil(req, 'claude') : null;
    if (ruta) {
      await abrirTerminal('claude', true, s.cwd, os.homedir(), false, undefined, sessionId, ruta);
    } else {
      abrirClaudeAnterior(sessionId, s.cwd, routerUrl(req), usarRouter);
    }
  } catch (err: any) {
    res.status(500).json({ error: { message: `No pude abrir la terminal: ${err?.message ?? err}. Usa el comando para copiar.` } });
    return;
  }
  res.json({ ok: true, sessionId, cwd: s.cwd });
});

function abrirClaudeAnterior(sessionId: string, cwd: string, url: string, usarRouter: boolean) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (usarRouter) {
    env.ANTHROPIC_BASE_URL = url;
    env.ANTHROPIC_AUTH_TOKEN = getUnifiedApiKey();
    env.ANTHROPIC_API_KEY = '';
  } else {
    delete env.ANTHROPIC_BASE_URL;
    delete env.ANTHROPIC_AUTH_TOKEN;
    delete env.ANTHROPIC_API_KEY;
  }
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

export type CodexSession = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number; ultimo?: string };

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

// Nombres que Codex le pone a cada conversación (session_index.jsonl: { id, thread_name }); el último gana.
function nombresCodex(): Map<string, string> {
  const nombres = new Map<string, string>();
  let texto = '';
  try { texto = fs.readFileSync(path.join(codexHome(), 'session_index.jsonl'), 'utf8'); } catch { return nombres; }
  for (const line of texto.split('\n')) {
    try {
      const e = JSON.parse(line);
      if (typeof e?.id === 'string' && typeof e.thread_name === 'string' && e.thread_name.trim()) nombres.set(e.id, e.thread_name.trim());
    } catch { /* línea incompleta */ }
  }
  return nombres;
}

function readCodexSession(file: string, nombres = new Map<string, string>()): CodexSession | null {
  let sessionId = '', cwd = '', source = '', tituloEvento = '', tituloItem = '', ultimoEvento = '', ultimoItem = '';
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
      const texto = limpiarTituloCodex(textoMensajeCodex(payload.message));
      if (!tituloEvento) tituloEvento = texto;
      ultimoEvento = texto;
      continue;
    }
    if (e.type === 'response_item' && payload.type === 'message' && payload.role === 'user') {
      const texto = textoInput(payload.content);
      if (esTextoUsuario(texto)) {
        itemsUsuario++;
        if (!tituloItem) tituloItem = limpiarTituloCodex(texto);
        ultimoItem = limpiarTituloCodex(texto);
      }
    }
  }
  if (source === 'exec' || !sessionId || !cwd) return null;
  const mensajes = eventosUsuario || itemsUsuario;
  if (!mensajes) return null;
  const primero = tituloEvento || tituloItem || '(sin texto)';
  const ultimo = eventosUsuario ? ultimoEvento : ultimoItem;
  return {
    sessionId, cwd, updatedAt: fs.statSync(file).mtime.toISOString(),
    title: (nombres.get(sessionId) ?? primero).slice(0, 140), mensajes,
    ...(ultimo && ultimo !== primero ? { ultimo } : {}),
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
  const nombres = nombresCodex();
  for (const { file } of rolloutsPorFecha()) {
    if (out.length >= limit) break;
    try {
      const s = readCodexSession(file, nombres);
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

// Carpetas del sistema y temporales no son proyectos: el agente no debe trabajar ahí por error.
// Si la carpeta personal está dentro de una de ellas (pruebas con un home temporal), esa no cuenta.
function esCarpetaDeProyecto(carpeta: string, home: string): boolean {
  const normal = path.resolve(carpeta).toLowerCase();
  const casa = path.resolve(home).toLowerCase();
  const prohibidas = [os.tmpdir(), process.env.SystemRoot, process.env.windir, 'C:\\Program Files', 'C:\\Program Files (x86)']
    .filter((x): x is string => !!x).map(x => path.resolve(x).toLowerCase())
    .filter(p => casa !== p && !casa.startsWith(p + path.sep));
  return !prohibidas.some(p => normal === p || normal.startsWith(p + path.sep)) && !/[\\/]wt-[^\\/]+$/.test(normal);
}

function proyectosOrquestador(home: string): string[] {
  const detectadas = carpetasOrquestador(home, [...listClaudeSessions(), ...listCodexSessions()]).filter(c => esCarpetaDeProyecto(c, home));
  return combinar(detectadas, leerLista());
}

// «Sin proyecto»: la carpeta de consultas, como hace Hermes con su carpeta de trabajo fija.
function carpetaValidaAgente(home: string, cwd: unknown): cwd is string {
  return typeof cwd === 'string' && (proyectosOrquestador(home).includes(cwd) || cwd === carpetaConsultas(home));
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
  try {
    const { estado, statusLine, error } = conectarStatusLineClaude(os.homedir());
    if (error) res.status(estado).json({ error: { message: error }, ...(statusLine && { statusLine }) });
    else res.json({ ok: true, statusLine });
  } catch {
    res.status(500).json({ error: { message: 'No se pudo escribir ~/.claude/settings.json.' } });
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
    const usarRouter = req.body?.usarRouter !== false;
    const ruta = usarRouter ? rutaPerfil(req, 'codex') : null;
    if (!usarRouter) {
      // Con su propia cuenta de ChatGPT: codex resume sin perfil ni modelos del router.
      lanzarTerminal('codex', ['resume', sessionId], s.cwd).unref();
    } else if (ruta) {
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

labcronRouter.get('/actualizaciones/plan', async (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede ver desde la misma computadora donde corre Labcron.' } });
    return;
  }
  res.json({ planes: await planActualizacion(os.homedir()) });
});

labcronRouter.get('/actualizaciones/recibos', (req: Request, res: Response) => {
  if (!isLoopback(req)) {
    res.status(403).json({ error: { message: 'Solo se puede ver desde la misma computadora donde corre Labcron.' } });
    return;
  }
  res.json({ recibos: leerRecibos() });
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

// ── Chat agente (página Pruebas → Agente Labcron). Solo desde la misma PC. ──
const turnosEnCurso = new Map<string, Ejecucion>();
const soloLocal = (req: Request, res: Response) => {
  if (isLoopback(req)) return true;
  res.status(403).json({ error: { message: 'El chat agente solo se puede usar desde la misma computadora donde corre Labcron.' } });
  return false;
};

function modelosDePago() {
  const filas = getDb().prepare("SELECT model_id, display_name, endpoint_scope FROM models WHERE platform = 'custom' AND enabled = 1")
    .all() as { model_id: string; display_name: string; endpoint_scope: string | null }[];
  return filas
    .filter(f => f.endpoint_scope && esEndpointDePago(f.endpoint_scope) && esIdModeloAgente(f.model_id))
    .map(f => ({ id: f.model_id, nombre: f.display_name || f.model_id }));
}

// Perfiles del router (para elegir el modelo de «Claude gratis (Labcron)»).
function perfilesRouter(): string[] {
  try {
    return (getDb().prepare('SELECT name FROM profiles').all() as { name: string }[]).map(p => p.name.toLowerCase());
  } catch { return []; }
}

labcronRouter.get('/agente/motores', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const home = os.homedir();
  res.json({ motores: motoresDisponibles(home, modelosDePago()), proyectos: proyectosOrquestador(home), sinProyecto: carpetaConsultas(home) });
});

labcronRouter.get('/agente/conversaciones', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  res.json({ conversaciones: listarConversaciones().map(c => ({ ...c, enCurso: turnosEnCurso.has(c.id) })) });
});

labcronRouter.get('/agente/conversaciones/:id', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const c = leerConversacion(String(req.params.id));
  if (!c) { res.status(404).json({ error: { message: 'No existe esa conversación.' } }); return; }
  const { sesion: _sesion, ...resto } = c;
  res.json({ ...resto, enCurso: turnosEnCurso.has(c.id) });
});

labcronRouter.delete('/agente/conversaciones/:id', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const id = String(req.params.id);
  if (turnosEnCurso.has(id)) { res.status(409).json({ error: { message: 'Detén la conversación antes de borrarla.' } }); return; }
  res.status(borrarConversacion(id) ? 204 : 404).end();
});

labcronRouter.post('/agente/detener/:id', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const turno = turnosEnCurso.get(String(req.params.id));
  if (!turno) { res.status(404).end(); return; }
  turno.detener();
  res.status(204).end();
});

labcronRouter.post('/agente/permiso/:id', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const turno = turnosEnCurso.get(String(req.params.id));
  const { permisoId, aprobar } = req.body ?? {};
  if (!turno || typeof permisoId !== 'string' || typeof aprobar !== 'boolean' || !turno.responder(permisoId, aprobar, 'panel')) {
    res.status(404).json({ error: { message: 'Esa pregunta ya no está pendiente.' } });
    return;
  }
  res.status(204).end();
});

labcronRouter.get('/agente/tareas', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const ahora = Date.now();
  res.json({ tareas: leerTareas(carpetaFondo(), leerConsumo(archivoConsumo(), ahora - 24 * 3600_000), ahora) });
});

labcronRouter.get('/agente/consumo', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const ahora = Date.now();
  const medianoche = new Date(ahora);
  medianoche.setHours(0, 0, 0, 0);
  const semana = ahora - 7 * 24 * 3600_000;
  const filas = leerConsumo(archivoConsumo(), semana);
  res.json({ hoy: resumenConsumo(filas, medianoche.getTime()), semana: resumenConsumo(filas, semana) });
});

const esMotor = (v: unknown): v is MotorId => v === 'claude' || v === 'codex' || v === 'router' || v === 'labcron';

labcronRouter.post('/agente/turno', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const home = os.homedir();
  const { conversacionId, motor, modelo, cwd, mensaje, permitirTodo, relevoDe, adjuntos } = req.body ?? {};
  if (typeof mensaje !== 'string' || !mensaje.trim() || mensaje.length > 30_000) {
    res.status(400).json({ error: { message: 'Escribe un mensaje (máximo 30 000 caracteres).' } }); return;
  }
  const listaAdjuntos = Array.isArray(adjuntos) ? adjuntos : [];
  const rutasAdjuntos = listaAdjuntos.slice(0, 10).map(a => (typeof a === 'string' ? rutaPermitida(a, [carpetaAdjuntos()]) : undefined));
  if (listaAdjuntos.length > 10 || rutasAdjuntos.some(r => !r)) {
    res.status(400).json({ error: { message: 'Algún adjunto no es válido (máximo 10).' } }); return;
  }
  let conversacion = typeof conversacionId === 'string' ? leerConversacion(conversacionId) : undefined;
  if (typeof conversacionId === 'string' && !conversacion) { res.status(404).json({ error: { message: 'No existe esa conversación.' } }); return; }
  if (!conversacion) {
    if (!esMotor(motor)) { res.status(400).json({ error: { message: 'Elige un motor.' } }); return; }
    const motores = motoresDisponibles(home, modelosDePago());
    const motorInfo = motores.find(m => m.id === motor);
    if (!motorInfo?.disponible) { res.status(400).json({ error: { message: 'Ese motor no está disponible.' } }); return; }
    if (motor === 'router' && !motorInfo.modelos?.some(m => m.id === modelo)) {
      res.status(400).json({ error: { message: 'Elige un modelo de pago del router.' } }); return;
    }
    // Con «Claude gratis (Labcron)» el modelo lo pone el servidor (modeloLabcron): se ignora el que mande el panel.
    if (motor !== 'labcron' && motor !== 'router' && modelo !== undefined && !esIdModeloAgente(modelo)) { res.status(400).json({ error: { message: 'Modelo no válido.' } }); return; }
    if (!carpetaValidaAgente(home, cwd)) {
      res.status(400).json({ error: { message: 'Selecciona una carpeta de proyecto de la lista.' } }); return;
    }
    const anterior = typeof relevoDe === 'string' ? leerConversacion(relevoDe) : undefined;
    if (relevoDe !== undefined && (!anterior || anterior.cwd !== cwd)) {
      res.status(400).json({ error: { message: 'La conversación a relevar no existe o es de otra carpeta.' } }); return;
    }
    const modeloParaCrear = motor === 'labcron' ? modeloLabcron(perfilesRouter()) : (typeof modelo === 'string' ? modelo : undefined);
    conversacion = nuevaConversacion(motor, cwd, mensaje, modeloParaCrear);
    if (anterior) {
      conversacion.relevoDe = anterior.id;
      conversacion.titulo = anterior.titulo;
      anterior.relevoA = conversacion.id;
      guardarConversacion(anterior);
    }
  }
  const c = conversacion;
  if (turnosEnCurso.has(c.id)) { res.status(409).json({ error: { message: 'Esta conversación ya está trabajando.' } }); return; }

  const ahora = new Date().toISOString();
  c.mensajes.push({ rol: 'usuario', texto: mensaje, pasos: [], fecha: ahora, ...(rutasAdjuntos.length ? { adjuntos: rutasAdjuntos as string[] } : {}) });
  const respuesta: Mensaje = { rol: 'agente', texto: '', pasos: [], fecha: ahora };
  c.mensajes.push(respuesta);
  guardarConversacion(c);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const enviar = (dato: unknown) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(dato)}\n\n`); };
  enviar({ tipo: 'conversacion', id: c.id, titulo: c.titulo });

  const conAdjuntos = rutasAdjuntos.length
    ? `${mensaje}\n\nArchivos adjuntos (léelos con tus herramientas):\n${rutasAdjuntos.map(r => `- ${r}`).join('\n')}`
    : mensaje;
  const turno: Turno = {
    motor: c.motor, modelo: c.modelo, cwd: c.cwd, sesion: c.sesion, permitirTodo: permitirTodo === true, leerTambien: carpetaAdjuntos(),
    decidir: (herramienta, entrada) => decidir(leerReglas(c.cwd), herramienta, entrada, permitirTodo === true),
    mensaje: c.motor === 'codex' ? mensajeParaCodex(conAdjuntos, listarSkills(home, true)) : conAdjuntos,
  };
  const registroBase = { conversacion: c.id, titulo: c.titulo, cwd: c.cwd, motor: c.motor, modelo: c.modelo };
  registrar({ ...registroBase, tipo: 'turno-inicio', detalle: mensaje.slice(0, 300) });
  // Si el panel se cierra, el turno sigue y se guarda: al volver se ve en el historial.
  const ejecucion = ejecutarTurno(turno, { url: routerUrl(req), clave: getUnifiedApiKey() }, home, (e: Evento) => {
    aplicarEvento(c, respuesta, e);
    // La pregunta pendiente también se guarda: así se ve en otra pestaña o tras recargar el panel.
    if (e.tipo === 'herramienta' || e.tipo === 'sesion' || e.tipo === 'permiso' || e.tipo === 'permiso-respondido') guardarConversacion(c);
    if (e.tipo === 'herramienta') registrar({ ...registroBase, tipo: 'herramienta', detalle: `${e.nombre}: ${e.detalle}` });
    if (e.tipo === 'permiso' && !e.auto) publicarAviso({ tipo: 'permiso', ok: true, titulo: `Permiso pedido: ${c.titulo}`, detalle: `${e.herramienta}: ${e.detalle}`, conversacion: c.id, permiso: e.id });
    if (e.tipo === 'permiso-respondido') {
      const paso = respuesta.pasos.find(p => p.id === `permiso-${e.id}`);
      registrar({ ...registroBase, tipo: 'permiso', detalle: paso?.detalle ?? '', aprobado: e.aprobado, origen: e.origen });
    }
    if (e.tipo === 'sin-cuota') publicarAviso({ tipo: 'sin-cuota', ok: false, titulo: `Sin cuota: ${c.titulo}`, detalle: 'Abre el chat agente para seguir con otra cuenta.', conversacion: c.id });
    enviar(e);
  });
  turnosEnCurso.set(c.id, ejecucion);
  void ejecucion.terminado.then(() => {
    const archivos = archivosDeRespuesta(
      [respuesta.texto, ...respuesta.pasos.flatMap(p => [p.detalle, p.salida ?? ''])], [c.cwd, carpetaAdjuntos()],
    );
    if (archivos.length) respuesta.archivos = archivos;
    turnosEnCurso.delete(c.id);
    registrar({ ...registroBase, tipo: 'turno-fin', ok: !respuesta.error, detalle: (respuesta.error ?? respuesta.texto).trim().slice(0, 300) });
    guardarConversacion(c);
    publicarAviso({
      tipo: 'turno-fin', ok: !respuesta.error, conversacion: c.id,
      titulo: `${respuesta.error ? 'El agente se detuvo' : 'El agente terminó'}: ${c.titulo}`,
      detalle: (respuesta.error ?? respuesta.texto).trim().slice(0, 300),
    });
    enviar({ tipo: 'listo' });
    res.end();
  });
});

labcronRouter.get('/agente/relevo/:id', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const c = leerConversacion(String(req.params.id));
  if (!c) { res.status(404).json({ error: { message: 'No existe esa conversación.' } }); return; }
  res.json({ mensaje: mensajeRelevo(c), cwd: c.cwd, motor: c.motor });
});

labcronRouter.get('/agente/skills', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  res.json({ skills: listarSkills(os.homedir(), req.query.motor === 'codex') });
});

labcronRouter.post('/agente/adjuntos', express.raw({ type: () => true, limit: '25mb' }), (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const nombre = typeof req.query.nombre === 'string' ? req.query.nombre : '';
  if (!nombre || !Buffer.isBuffer(req.body) || !req.body.length) {
    res.status(400).json({ error: { message: 'Falta el archivo o su nombre (máximo 25 MB).' } }); return;
  }
  res.json({ ruta: guardarAdjunto(nombre, req.body) });
});

labcronRouter.get('/agente/archivo', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const c = typeof req.query.conversacion === 'string' ? leerConversacion(req.query.conversacion) : undefined;
  const real = c && typeof req.query.ruta === 'string' ? rutaPermitida(req.query.ruta, [c.cwd, carpetaAdjuntos()]) : undefined;
  if (!real) { res.status(404).json({ error: { message: 'No se puede abrir ese archivo.' } }); return; }
  res.sendFile(real);
});

// ── Avisos (navegador por SSE y Telegram). Solo desde la misma PC. ──
alResponderPermiso((conversacion, permiso, aprobar) => turnosEnCurso.get(conversacion)?.responder(permiso, aprobar, 'telegram') ?? false);

labcronRouter.get('/avisos/stream', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const desuscribir = suscribirAvisos(a => res.write(`data: ${JSON.stringify(a)}\n\n`));
  const latido = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { clearInterval(latido); desuscribir(); });
});

labcronRouter.post('/avisos/probar', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  publicarAviso({ tipo: 'prueba', ok: true, titulo: 'Aviso de prueba de Labcron', detalle: 'Si ves esto, los avisos funcionan.' });
  res.status(204).end();
});

labcronRouter.get('/avisos/telegram', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  res.json(estadoTelegram());
});

labcronRouter.put('/avisos/telegram', async (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const token = req.body?.token;
  if (!esTokenTelegram(token)) { res.status(400).json({ error: { message: 'Ese no parece un token de bot de Telegram (número:letras).' } }); return; }
  try {
    await guardarToken(token);
    res.json(estadoTelegram());
  } catch (err) {
    res.status(400).json({ error: { message: `Telegram no aceptó el token: ${(err as Error).message}` } });
  }
});

labcronRouter.delete('/avisos/telegram', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  olvidarTelegram();
  res.json(estadoTelegram());
});

labcronRouter.post('/avisos/telegram/codigo', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  if (!estadoTelegram().configurado) { res.status(400).json({ error: { message: 'Primero guarda el token del bot.' } }); return; }
  nuevoCodigo();
  res.json(estadoTelegram());
});

labcronRouter.get('/agente/reglas', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const cwd = typeof req.query.cwd === 'string' ? req.query.cwd : '';
  if (!carpetaValidaAgente(os.homedir(), cwd)) { res.status(400).json({ error: { message: 'Elige una carpeta de proyecto de la lista.' } }); return; }
  res.json(leerReglas(cwd));
});

labcronRouter.put('/agente/reglas', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const cwd = typeof req.body?.cwd === 'string' ? req.body.cwd : '';
  const reglas = validarReglas(req.body?.reglas);
  if (!carpetaValidaAgente(os.homedir(), cwd) || !reglas) {
    res.status(400).json({ error: { message: 'Reglas no válidas (hasta 50 por lista, 120 caracteres cada una).' } }); return;
  }
  guardarReglas(cwd, reglas);
  res.json(reglas);
});

labcronRouter.get('/agente/registro', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const cwd = typeof req.query.cwd === 'string' && req.query.cwd ? req.query.cwd : undefined;
  const limite = Number(req.query.limite) || 200;
  res.json({ registro: leerRegistro({ cwd, limite }) });
});

labcronRouter.post('/agente/proyectos', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const home = os.homedir();
  const ruta = typeof req.body?.ruta === 'string' ? req.body.ruta.trim().replace(/^"(.*)"$/, '$1') : '';
  let esCarpeta = false;
  try { esCarpeta = path.isAbsolute(ruta) && fs.statSync(ruta).isDirectory(); } catch { /* No existe. */ }
  if (!esCarpeta || !esCarpetaDeProyecto(ruta, home)) {
    res.status(400).json({ error: { message: 'Esa carpeta no existe o es del sistema. Pega la ruta completa, por ejemplo C:\\Users\\tu\\proyecto.' } }); return;
  }
  agregarProyecto(ruta);
  res.json({ proyectos: proyectosOrquestador(home), carpeta: path.resolve(ruta) });
});

labcronRouter.post('/agente/proyectos/nuevo', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const home = os.homedir();
  const r = crearProyecto(home, typeof req.body?.nombre === 'string' ? req.body.nombre : '');
  if ('error' in r) { res.status(400).json({ error: { message: r.error } }); return; }
  agregarProyecto(r.carpeta);
  res.json({ proyectos: proyectosOrquestador(home), carpeta: r.carpeta });
});

labcronRouter.post('/agente/proyectos/examinar', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const ruta = examinarCarpeta();
  if (ruta === undefined) { res.status(501).json({ error: { message: 'El selector de carpetas solo está en Windows: pega la ruta.' } }); return; }
  res.json({ ruta });
});

labcronRouter.delete('/agente/proyectos', (req: Request, res: Response) => {
  if (!soloLocal(req, res)) return;
  const ruta = typeof req.query.ruta === 'string' ? req.query.ruta : '';
  if (!ruta) { res.status(400).json({ error: { message: 'Falta la carpeta.' } }); return; }
  quitarProyecto(ruta);
  res.json({ proyectos: proyectosOrquestador(os.homedir()) });
});
