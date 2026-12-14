import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { buscarEjecutable, loginClaude, loginCodex } from './instalacion.js';

// Quién puede orquestar desde el chat del panel. Los modelos gratis del router no: se pierden en tareas largas.
export type MotorId = 'claude' | 'codex' | 'router' | 'labcron';
export type ModeloPago = { id: string; nombre: string };
export type Motor = { id: MotorId; disponible: boolean; motivo?: 'no-instalado' | 'sin-sesion' | 'sin-modelos-pago'; modelos?: ModeloPago[] };

// «Claude gratis (Labcron)»: Claude Code con los modelos gratuitos del router, como el botón del Orquestador.
// Usa el perfil «claude-primero» si existe (Claude primero y gratuitos de respaldo); si no, el auto del router.
export const modeloLabcron = (perfiles: string[]) => (perfiles.includes('claude-primero') ? 'auto:claude-primero' : 'auto');

export type Evento =
  | { tipo: 'sesion'; id: string }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'herramienta'; id: string; nombre: string; detalle: string }
  | { tipo: 'salida'; id: string; texto: string; error: boolean }
  | { tipo: 'fin'; costo: number | null; tokens: number | null }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'permiso'; id: string; herramienta: string; detalle: string; auto?: boolean }
  | { tipo: 'permiso-respondido'; id: string; aprobado: boolean; origen: 'panel' | 'telegram' | 'regla' }
  | { tipo: 'sin-cuota' }

export type Turno = {
  motor: MotorId; modelo?: string; cwd: string; mensaje: string; sesion?: string; permitirTodo: boolean; leerTambien?: string;
  // Decide un permiso sin preguntar al usuario (reglas del proyecto). Sin esta función, se pregunta todo.
  decidir?: (herramienta: string, entrada: unknown) => 'aprobar' | 'rechazar' | 'preguntar';
};
export type RutaRouter = { url: string; clave: string };

const ID_MODELO = /^[\w.:/@-]{1,120}$/;
const ID_SESION = /^[\w-]{1,80}$/;
export const esIdModeloAgente = (v: unknown): v is string => typeof v === 'string' && ID_MODELO.test(v);
export const esIdSesionAgente = (v: unknown): v is string => typeof v === 'string' && ID_SESION.test(v);

const corto = (texto: string, max: number) => (texto.length > max ? texto.slice(0, max) + '…' : texto);

export function motoresDisponibles(home: string, modelosPago: ModeloPago[]): Motor[] {
  const claude = !!buscarEjecutable('claude', home);
  const codex = !!buscarEjecutable('codex', home);
  const estado = (instalado: boolean, sesion: boolean) =>
    !instalado ? { disponible: false, motivo: 'no-instalado' as const }
      : !sesion ? { disponible: false, motivo: 'sin-sesion' as const } : { disponible: true };
  return [
    { id: 'claude', ...estado(claude, loginClaude(home)) },
    { id: 'codex', ...estado(codex, loginCodex(home)) },
    {
      id: 'router', modelos: modelosPago,
      ...(!claude ? { disponible: false, motivo: 'no-instalado' as const }
        : modelosPago.length ? { disponible: true } : { disponible: false, motivo: 'sin-modelos-pago' as const }),
    },
    // No necesita sesión ni saldo: solo Claude Code instalado y el router encendido.
    { id: 'labcron', ...(claude ? { disponible: true } : { disponible: false, motivo: 'no-instalado' as const }) },
  ];
}

export function argumentosTurno(t: Turno): { programa: 'claude' | 'codex'; args: string[] } {
  if (t.motor === 'codex') {
    const args = ['exec', '--json', '--skip-git-repo-check'];
    args.push(...(t.permitirTodo ? ['--dangerously-bypass-approvals-and-sandbox'] : ['-s', 'workspace-write', '-c', 'approval_policy=never']));
    if (t.sesion) args.push('resume', t.sesion);
    if (t.leerTambien && /^[^\s"&|<>^%]+$/.test(t.leerTambien)) args.push('--add-dir', t.leerTambien);
    args.push('-');
    return { programa: 'codex', args };
  }
  // stream-json de entrada: el panel contesta por stdin las preguntas de permiso (--permission-prompt-tool stdio).
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
  if (t.modelo) args.push('--model', t.modelo);
  if (t.sesion) args.push('--resume', t.sesion);
  // Carpeta extra que Claude Code puede leer (adjuntos). Solo sin espacios ni caracteres de shell: puede ir por cmd.exe.
  if (t.leerTambien && /^[^\s"&|<>^%]+$/.test(t.leerTambien)) args.push('--add-dir', t.leerTambien);
  // Siempre pregunta al panel: «Permitir todo» lo resuelve el servidor, que así puede seguir rechazando lo bloqueado.
  args.push('--permission-prompt-tool', 'stdio');
  return { programa: 'claude', args };
}

export function entornoTurno(t: Turno, base: NodeJS.ProcessEnv, ruta: RutaRouter): NodeJS.ProcessEnv {
  const env = { ...base };
  for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'CLAUDECODE']) delete env[k];
  if (t.motor === 'router' || t.motor === 'labcron') Object.assign(env, { ANTHROPIC_BASE_URL: ruta.url, ANTHROPIC_AUTH_TOKEN: ruta.clave, CLAUDE_CODE_AUTO_MODE_SERVER: '0' });
  return env;
}

function resumenEntrada(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const o = input as Record<string, unknown>;
  const valor = [o.command, o.file_path, o.pattern, o.url, o.query, o.description, o.prompt].find(v => typeof v === 'string');
  return corto(typeof valor === 'string' ? valor : JSON.stringify(input), 300);
}

function textoResultado(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(c => (c && typeof c === 'object' && typeof c.text === 'string' ? c.text : '')).join('\n');
  return '';
}

type Control = { id: string; subtipo: string; herramienta: string; entrada: unknown };

// Mensajes de Claude Code, Codex y las APIs de pago cuando se acaba la cuota o el saldo.
const FALTA_CUOTA = /usage limit|limit reached|hit your limit|quota|rate.?limit|insufficient_quota|credit balance|out of credits|\b429\b/i;
export const esFaltaDeCuota = (mensaje: string) => FALTA_CUOTA.test(mensaje);

// Pedido de control de Claude Code (stdout). Solo can_use_tool se contesta con aprobar o rechazar.
export function pedidoControl(linea: string): Control | undefined {
  let e: any;
  try { e = JSON.parse(linea); } catch { return undefined; }
  if (e?.type !== 'control_request' || typeof e.request_id !== 'string') return undefined;
  return {
    id: e.request_id, subtipo: String(e.request?.subtype ?? ''),
    herramienta: String(e.request?.display_name ?? e.request?.tool_name ?? ''), entrada: e.request?.input,
  };
}

// Lee la salida stream-json de Claude Code, una línea por llamada.
export function lectorClaude() {
  let conDeltas = false;
  return (linea: string): Evento[] => {
    let e: any;
    try { e = JSON.parse(linea); } catch { return []; }
    if (!e || typeof e !== 'object') return [];
    if (e.type === 'system' && e.subtype === 'init' && typeof e.session_id === 'string') return [{ tipo: 'sesion', id: e.session_id }];
    if (e.type === 'stream_event' && e.event?.type === 'content_block_delta' && e.event.delta?.type === 'text_delta') {
      conDeltas = true;
      return [{ tipo: 'texto', texto: String(e.event.delta.text ?? '') }];
    }
    if (e.type === 'assistant' && Array.isArray(e.message?.content)) {
      const eventos: Evento[] = [];
      for (const c of e.message.content) {
        if (c?.type === 'text' && !conDeltas && c.text) eventos.push({ tipo: 'texto', texto: String(c.text) });
        if (c?.type === 'tool_use') eventos.push({ tipo: 'herramienta', id: String(c.id), nombre: String(c.name), detalle: resumenEntrada(c.input) });
      }
      conDeltas = false;
      return eventos;
    }
    if (e.type === 'user' && Array.isArray(e.message?.content)) {
      return e.message.content
        .filter((c: any) => c?.type === 'tool_result')
        .map((c: any): Evento => ({ tipo: 'salida', id: String(c.tool_use_id), texto: corto(textoResultado(c.content), 2000), error: c.is_error === true }));
    }
    if (e.type === 'result') {
      const u = e.usage ?? {};
      const tokens = typeof u.input_tokens === 'number' ? u.input_tokens + (u.output_tokens ?? 0) : null;
      const fin: Evento = { tipo: 'fin', costo: typeof e.total_cost_usd === 'number' ? e.total_cost_usd : null, tokens };
      return e.is_error || e.subtype !== 'success'
        ? [{ tipo: 'error', mensaje: corto(String(e.result || e.subtype || 'error'), 500) }, fin]
        : [fin];
    }
    return [];
  };
}

// Lee la salida --json de `codex exec`, una línea por llamada.
export function lectorCodex() {
  const vistos = new Set<string>();
  const herramienta = (item: any, nombre: string, detalle: string): Evento[] => {
    const id = String(item.id ?? '');
    if (vistos.has(id)) return [];
    vistos.add(id);
    return [{ tipo: 'herramienta', id, nombre, detalle: corto(detalle, 300) }];
  };
  return (linea: string): Evento[] => {
    let e: any;
    try { e = JSON.parse(linea); } catch { return []; }
    if (!e || typeof e !== 'object') return [];
    if (e.type === 'thread.started' && typeof e.thread_id === 'string') return [{ tipo: 'sesion', id: e.thread_id }];
    if (e.type === 'turn.completed') {
      const u = e.usage ?? {};
      return [{ tipo: 'fin', costo: null, tokens: typeof u.input_tokens === 'number' ? u.input_tokens + (u.output_tokens ?? 0) : null }];
    }
    if (e.type === 'turn.failed') return [{ tipo: 'error', mensaje: corto(String(e.error?.message ?? 'error'), 500) }];
    if (e.type === 'error') return [{ tipo: 'error', mensaje: corto(String(e.message ?? 'error'), 500) }];
    const item = e.item;
    if (!item || typeof item !== 'object') return [];
    if (e.type === 'item.started' && item.type === 'command_execution') return herramienta(item, 'comando', String(item.command ?? ''));
    if (e.type !== 'item.completed') return [];
    switch (item.type) {
      case 'agent_message': return item.text ? [{ tipo: 'texto', texto: String(item.text) + '\n' }] : [];
      case 'command_execution': return [
        ...herramienta(item, 'comando', String(item.command ?? '')),
        { tipo: 'salida', id: String(item.id ?? ''), texto: corto(String(item.aggregated_output ?? ''), 2000), error: typeof item.exit_code === 'number' && item.exit_code !== 0 },
      ];
      case 'file_change': return herramienta(item, 'archivo', (Array.isArray(item.changes) ? item.changes : []).map((c: any) => `${c?.kind ?? ''} ${c?.path ?? ''}`.trim()).join(', '));
      case 'mcp_tool_call': return herramienta(item, 'mcp', `${item.server ?? ''} ${item.tool ?? ''}`.trim());
      case 'web_search': return herramienta(item, 'web', String(item.query ?? ''));
      case 'error': return [{ tipo: 'error', mensaje: corto(String(item.message ?? 'error'), 500) }];
      default: return [];
    }
  };
}

export type Ejecucion = { detener: () => void; responder: (id: string, aprobar: boolean, origen?: 'panel' | 'telegram' | 'regla') => boolean; terminado: Promise<void> };

export function ejecutarTurno(t: Turno, ruta: RutaRouter, home: string, alEvento: (e: Evento) => void): Ejecucion {
  const { programa, args } = argumentosTurno(t);
  const ejecutable = buscarEjecutable(programa, home);
  if (!ejecutable) {
    alEvento({ tipo: 'error', mensaje: 'no-instalado' });
    return { detener: () => {}, responder: () => false, terminado: Promise.resolve() };
  }
  // Los .cmd de npm solo arrancan con shell. Los argumentos ya están validados (sin espacios ni comillas).
  const conShell = /\.(cmd|bat)$/i.test(ejecutable);
  const hijo = spawn(conShell ? `"${ejecutable}"` : ejecutable, args, {
    cwd: t.cwd, env: entornoTurno(t, process.env, ruta), shell: conShell, windowsHide: true,
  });
  const leer = programa === 'claude' ? lectorClaude() : lectorCodex();
  const pendientes = new Map<string, Control>();
  let cerrado = false;
  let detenido = false;
  let errores = '';
  const escribir = (o: unknown) => { if (hijo.stdin.writable) hijo.stdin.write(JSON.stringify(o) + '\n'); };
  const emitir = (e: Evento) => {
    if (e.tipo === 'fin' || e.tipo === 'error') cerrado = true;
    // Claude Code espera más mensajes por stdin: al terminar el turno se cierra.
    if (e.tipo === 'fin' && programa === 'claude') hijo.stdin.end();
    alEvento(e);
    if (e.tipo === 'error' && esFaltaDeCuota(e.mensaje)) alEvento({ tipo: 'sin-cuota' });
  };
  function responder(id: string, aprobar: boolean, origen: 'panel' | 'telegram' | 'regla' = 'panel'): boolean {
    const control = pendientes.get(id);
    if (!control) return false;
    pendientes.delete(id);
    escribir({
      type: 'control_response',
      response: {
        subtype: 'success', request_id: id,
        response: aprobar ? { behavior: 'allow', updatedInput: control.entrada } : { behavior: 'deny', message: origen === 'regla' ? 'Una regla de este proyecto en Labcron lo bloquea; no lo intentes de otra forma.' : 'El usuario lo rechazó desde el panel de Labcron.' },
      },
    });
    alEvento({ tipo: 'permiso-respondido', id, aprobado: aprobar, origen });
    return true;
  }
  readline.createInterface({ input: hijo.stdout }).on('line', linea => {
    const control = programa === 'claude' ? pedidoControl(linea) : undefined;
    if (!control) { leer(linea).forEach(emitir); return; }
    if (control.subtipo !== 'can_use_tool') {
      escribir({ type: 'control_response', response: { subtype: 'error', request_id: control.id, error: 'No disponible en el panel.' } });
      return;
    }
    pendientes.set(control.id, control);
    const decision = t.decidir?.(control.herramienta, control.entrada) ?? 'preguntar';
    alEvento({ tipo: 'permiso', id: control.id, herramienta: control.herramienta, detalle: resumenEntrada(control.entrada), ...(decision !== 'preguntar' ? { auto: true } : {}) });
    if (decision !== 'preguntar') responder(control.id, decision === 'aprobar', 'regla');
  });
  hijo.stderr.on('data', (d: Buffer) => { errores = (errores + d.toString()).slice(-2000); });
  hijo.stdin.on('error', () => { /* El proceso terminó antes de leer. */ });
  if (programa === 'claude') {
    escribir({ type: 'control_request', request_id: 'inicio', request: { subtype: 'initialize' } });
    escribir({ type: 'user', message: { role: 'user', content: t.mensaje } });
  } else {
    hijo.stdin.end(t.mensaje);
  }
  const terminado = new Promise<void>(resolve => {
    hijo.on('error', err => { if (!cerrado) emitir({ tipo: 'error', mensaje: err.message }); resolve(); });
    hijo.on('close', code => {
      if (!cerrado) emitir(detenido ? { tipo: 'error', mensaje: 'detenido' } : { tipo: 'error', mensaje: corto(errores.trim() || `terminó con código ${code}`, 500) });
      resolve();
    });
  });
  const detener = () => {
    detenido = true;
    if (process.platform === 'win32' && hijo.pid) spawn('taskkill', ['/pid', String(hijo.pid), '/T', '/F'], { windowsHide: true });
    else hijo.kill('SIGTERM');
  };
  return { detener, responder, terminado };
}
