// Labcron · Orquestador: seguir una conversación de Claude Code con los modelos del router cuando se
// acaban los tokens de Claude. Lista las conversaciones locales (~/.claude/projects) y abre una en una
// terminal nueva con ANTHROPIC_BASE_URL apuntando a este router: misma conversación, mismo historial.
import { Router, type Request, type Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getUnifiedApiKey } from '../db/index.js';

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
labcronRouter.post('/claude-continue', (req: Request, res: Response) => {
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
  const env = {
    ...process.env,
    ANTHROPIC_BASE_URL: routerUrl(req),
    ANTHROPIC_AUTH_TOKEN: getUnifiedApiKey(),
    ANTHROPIC_API_KEY: '',
  };
  try {
    if (process.platform === 'win32') {
      // "start" abre una ventana de consola nueva que hereda env; cmd /k la deja abierta al salir de claude.
      const child = spawn('cmd.exe', ['/c', 'start', '"Labcron Claude"', 'cmd', '/k', `claude --resume ${sessionId}`],
        { cwd: s.cwd, env, detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
      child.unref();
    } else if (process.platform === 'darwin') {
      const script = `cd ${JSON.stringify(s.cwd)} && ANTHROPIC_BASE_URL=${env.ANTHROPIC_BASE_URL} ANTHROPIC_AUTH_TOKEN=${env.ANTHROPIC_AUTH_TOKEN} ANTHROPIC_API_KEY= claude --resume ${sessionId}`;
      spawn('osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(script)}`], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('x-terminal-emulator', ['-e', 'claude', '--resume', sessionId], { cwd: s.cwd, env, detached: true, stdio: 'ignore' }).unref();
    }
  } catch (err: any) {
    res.status(500).json({ error: { message: `No pude abrir la terminal: ${err?.message ?? err}. Usa el comando para copiar.` } });
    return;
  }
  res.json({ ok: true, sessionId, cwd: s.cwd });
});
