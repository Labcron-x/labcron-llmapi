import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { reaDir, getReaMcpState, setReaMcpState } from './rea-core.js';
import type { reaCommand } from './rea-core.js';

export const MCP_PROTOCOL_VERSION = '2025-06-18';

type ReaCommand = NonNullable<ReturnType<typeof reaCommand>>;

interface ReaTool {
  name: string;
  description?: string;
  title?: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

interface ReaMessage {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  result?: unknown;
  error?: { message: string };
}

function envMs(name: string, fallback: number): number {
  const configured = Number(process.env[name]);
  return Number.isInteger(configured) && configured > 0 && configured <= 2_147_483_647
    ? configured : fallback;
}

// tools/call can run a long analysis; initialize and tools/list must not keep an
// agent's tools/list waiting that long when REA hangs while starting.
function timeoutMs(): number {
  return envMs('LABCRON_REA_MCP_TIMEOUT_MS', 15 * 60_000);
}

function initTimeoutMs(): number {
  return envMs('LABCRON_REA_MCP_INIT_TIMEOUT_MS', 60_000);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let connection: ReaMcpConnection | undefined;
let starts: number[] = [];
let shuttingDown = false;

class ReaMcpConnection {
  readonly ready: Promise<void>;
  tools: ReaTool[] = [];
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, (error?: Error, result?: unknown) => void>();
  private nextId = 0;
  private stderr = '';
  private failure?: Error;
  private listing?: Promise<void>;
  private listChanged = false;

  constructor(cmd: ReaCommand) {
    this.child = spawn(cmd.command, [...cmd.args, 'mcp'], { cwd: reaDir(), shell: false, windowsHide: true });
    const stdout = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    stdout.on('line', line => this.receive(line));
    stdout.on('error', error => this.close(error));
    this.child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-4000);
    });
    // An EPIPE can precede 'close', which reports why the child exited after stderr is drained.
    this.child.stdin.on('error', () => {});
    this.child.once('error', error => this.close(error));
    this.child.once('close', (code, signal) => {
      this.close(new Error(`El proceso MCP de REA terminó (${signal ?? `código ${code}`}).`));
    });
    setReaMcpState({ running: true, tools: 0, error: null });
    this.ready = this.initialize().catch(error => {
      this.close(error);
      throw this.failure ?? error;
    });
  }

  private async initialize(): Promise<void> {
    const result = await this.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'labcron', version: '1.0.0' },
    }, initTimeoutMs()) as { protocolVersion?: string } | undefined;
    if (result?.protocolVersion !== MCP_PROTOCOL_VERSION) {
      throw new Error(`Versión MCP de REA no compatible: ${result?.protocolVersion ?? 'desconocida'}.`);
    }
    this.send({ method: 'notifications/initialized' });
    await this.refreshTools();
  }

  private refreshTools(): Promise<void> {
    this.listChanged = true;
    return this.listing ??= (async () => {
      do {
        this.listChanged = false;
        const tools: ReaTool[] = [];
        const seen = new Set<string>();
        let cursor: string | undefined;
        do {
          const page = await this.request('tools/list', cursor === undefined ? undefined : { cursor }, initTimeoutMs()) as {
            tools: ReaTool[];
            nextCursor?: string;
          };
          if (!Array.isArray(page?.tools) || page.tools.some(tool => typeof tool?.name !== 'string' || !tool.inputSchema)) {
            throw new Error('Lista de herramientas MCP de REA inválida.');
          }
          tools.push(...page.tools);
          cursor = page.nextCursor;
          if (cursor !== undefined) {
            if (typeof cursor !== 'string' || seen.has(cursor)) throw new Error('Cursor MCP de REA inválido.');
            seen.add(cursor);
          }
        } while (cursor !== undefined);
        if (this.failure) throw this.failure;
        this.tools = tools;
        setReaMcpState({ tools: tools.length, error: null });
      } while (this.listChanged);
    })().finally(() => { this.listing = undefined; });
  }

  private send(message: Record<string, unknown>): void {
    if (this.child.stdin.writable) this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }

  request(method: string, params?: Record<string, unknown>, ms = timeoutMs()): Promise<unknown> {
    if (this.failure) return Promise.reject(this.failure);
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        settle(new Error(`Plazo de REA agotado para ${method} (${ms} ms).`));
        this.send({ method: 'notifications/cancelled', params: { requestId: id, reason: 'Plazo agotado' } });
      }, ms);
      const settle = (error?: Error, result?: unknown) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (error) reject(error);
        else resolve(result);
      };
      this.pending.set(id, settle);
      this.send({ id, method, params });
    });
  }

  private receive(line: string): void {
    if (this.failure) return;
    let message: ReaMessage;
    try { message = JSON.parse(line); } catch { return; }
    if (message?.jsonrpc !== '2.0') return;
    const { id, method, result, error } = message;
    if (typeof method === 'string') {
      if (id !== undefined) {
        this.send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
      } else if (method === 'notifications/tools/list_changed') {
        void this.ready.then(() => this.refreshTools()).catch(error => {
          if (!this.failure) setReaMcpState({ error: errorMessage(error) });
        });
      }
    } else if (typeof id === 'number') {
      this.pending.get(id)?.(error ? new Error(error.message) : undefined, result);
    }
  }

  close(error?: Error): void {
    if (this.failure) return;
    const detail = this.stderr.trim();
    this.failure = new Error(error ? error.message + (detail ? `\n${detail}` : '') : 'El MCP de REA se apagó.');
    connection = undefined;
    setReaMcpState({ running: false, tools: 0, error: error ? this.failure.message : null });
    for (const settle of this.pending.values()) settle(this.failure);
    this.child.kill();
  }
}

async function connect(cmd: ReaCommand): Promise<ReaMcpConnection> {
  if (shuttingDown) throw new Error('El MCP de REA se apagó.');
  if (!connection) {
    const now = Date.now();
    starts = starts.filter(time => now - time < 60_000);
    if (starts.length >= 3) {
      const error = 'Límite de arranques del MCP de REA alcanzado (3 por minuto).';
      setReaMcpState({ error: getReaMcpState().error ?? error });
      throw new Error(error);
    }
    starts.push(now);
    try {
      connection = new ReaMcpConnection(cmd);
    } catch (error) {
      setReaMcpState({ running: false, tools: 0, error: errorMessage(error) });
      throw error;
    }
  }
  const current = connection;
  await current.ready;
  return current;
}

export async function listReaMcpTools(cmd: ReaCommand): Promise<ReaTool[]> {
  return (await connect(cmd)).tools;
}

export async function callReaMcpTool(cmd: ReaCommand, name: string, args: Record<string, unknown>): Promise<unknown> {
  return (await connect(cmd)).request('tools/call', { name, arguments: args });
}

export function stopReaMcp(): void {
  connection?.close();
}

process.once('exit', stopReaMcp);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    shuttingDown = true;
    stopReaMcp();
    // The normal server installs its own graceful shutdown handler in index.ts.
    if (process.listenerCount(signal) === 0) process.exit(signal === 'SIGINT' ? 130 : 143);
  });
}
