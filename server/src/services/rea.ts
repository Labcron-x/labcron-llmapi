import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getSetting, setSetting } from '../db/index.js';
import { isMcpServerEnabled } from '../routes/mcp.js';
import type {
  ReaAgentStatus,
  ReaAnalyzeResponse,
  ReaBuildState,
  ReaConnectResponse,
  ReaMcpSetting,
  ReaStatus,
} from '@freellmapi/shared/rea.js';
import {
  REA_CLIENTS,
  REA_MCP_SETTING,
  getReaMcpState,
  isReaClientId,
  reaBuildScript,
  reaCommand,
  reaDir,
  reaIsBuilt,
  reaIsVendored,
  reaNodeCheck,
  reaPackage,
  reaUpstream,
  repoRoot,
} from './rea-core.js';
import { stopReaMcp } from './rea-mcp.js';

const MAX_LOG_TAIL = 4000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const BUILD_TIMEOUT_MS = 20 * 60 * 1000;
const DOCTOR_TIMEOUT_MS = 30 * 1000;
const SETUP_TIMEOUT_MS = 3 * 60 * 1000;
const configuredAnalyzeTimeout = Number(process.env.LABCRON_REA_ANALYZE_TIMEOUT_MS);
const ANALYZE_TIMEOUT_MS = Number.isInteger(configuredAnalyzeTimeout)
  && configuredAnalyzeTimeout > 0 && configuredAnalyzeTimeout <= 2_147_483_647
  ? configuredAnalyzeTimeout : 15 * 60 * 1000;

let buildState: ReaBuildState = {
  running: false,
  startedAt: null,
  finishedAt: null,
  ok: null,
  logTail: '',
};

let analyzeRunning = false;

function appendLogTail(current: string, chunk: string): string {
  const next = current + chunk;
  if (next.length <= MAX_LOG_TAIL) return next;
  return next.slice(next.length - MAX_LOG_TAIL);
}

interface RunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
  truncated: boolean;
  error?: string;
}

function runCommand(
  command: string,
  args: string[],
  opts: { cwd: string; timeoutMs: number; maxOutputBytes?: number },
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: opts.cwd,
      shell: false,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let timedOut = false;
    let truncated = false;
    let settled = false;
    let killTimer: NodeJS.Timeout | null = null;

    const finish = (result: RunResult) => {
      if (settled) return;
      settled = true;
      if (killTimer) clearTimeout(killTimer);
      resolve(result);
    };

    const addChunk = (target: 'stdout' | 'stderr', chunk: Buffer) => {
      if (truncated) return;
      const text = chunk.toString('utf8');
      outputBytes += chunk.byteLength;
      if (opts.maxOutputBytes && outputBytes > opts.maxOutputBytes) {
        truncated = true;
        if (target === 'stdout') stdout += text;
        else stderr += text;
        try {
          child.kill();
        } catch {
          // ignore
        }
        return;
      }
      if (target === 'stdout') stdout += text;
      else stderr += text;
    };

    child.stdout.on('data', (chunk: Buffer) => addChunk('stdout', chunk));
    child.stderr.on('data', (chunk: Buffer) => addChunk('stderr', chunk));

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
      killTimer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }, 2000);
    }, opts.timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      finish({
        ok: false,
        stdout,
        stderr,
        code: null,
        timedOut,
        truncated,
        error: err.message,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      finish({
        ok: !timedOut && !truncated && code === 0,
        stdout,
        stderr,
        code,
        timedOut,
        truncated,
      });
    });
  });
}

function parseJsonOutput(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return JSON.parse(trimmed);
}

function detailFromDoctorReport(report: unknown, clientId: string): { connected: boolean; detail: string } {
  if (!report || typeof report !== 'object') {
    return { connected: false, detail: 'El doctor no devolvió un resultado válido.' };
  }
  const r = report as {
    identity?: { registrations?: Array<{ client?: string; state?: string; config_path?: string; remediation?: string | null; advisory?: string }> };
    scope_checks?: Array<{ name?: string; ok?: boolean; detail?: string; remediation?: string }>;
    checks?: Array<{ name?: string; ok?: boolean; detail?: string; remediation?: string }>;
  };

  const reg = Array.isArray(r.identity?.registrations)
    ? r.identity!.registrations!.find((entry) => entry?.client === clientId)
    : undefined;
  if (reg) {
    const connected = reg.state === 'aligned';
    if (connected) {
      return { connected: true, detail: reg.config_path || 'Alineado.' };
    }
    const detail = reg.remediation || reg.advisory || reg.config_path || 'No conectado.';
    return { connected: false, detail };
  }

  const checks = Array.isArray(r.scope_checks) && r.scope_checks.length > 0 ? r.scope_checks : r.checks;
  const check = Array.isArray(checks)
    ? checks.find((entry) => entry?.name === `registration:${clientId}`)
    : undefined;
  if (check) {
    const connected = check.ok === true;
    const detail = connected
      ? (check.detail || 'Alineado.')
      : (check.remediation || check.detail || 'No conectado.');
    return { connected, detail };
  }

  return { connected: false, detail: 'No se encontró el estado de registro de este cliente.' };
}

export function getReaBuildState(): ReaBuildState {
  return { ...buildState };
}

export async function getReaStatus(): Promise<ReaStatus> {
  const pkg = reaPackage();
  const node = reaNodeCheck();
  return {
    vendored: reaIsVendored(),
    built: reaIsBuilt(),
    version: typeof pkg?.version === 'string' ? pkg.version : null,
    upstream: reaUpstream(),
    node,
    available: reaIsVendored() && reaIsBuilt() && node.ok,
    build: getReaBuildState(),
    mcp: {
      enabled: getSetting(REA_MCP_SETTING) === '1',
      labcronMcpEnabled: isMcpServerEnabled(),
      ...getReaMcpState(),
    },
  };
}

export async function startReaBuild(): Promise<{ started: boolean; state: ReaBuildState; reason?: 'running' | 'not-vendored' }> {
  if (buildState.running) {
    return { started: false, state: getReaBuildState(), reason: 'running' };
  }
  if (!reaIsVendored()) {
    return { started: false, state: getReaBuildState(), reason: 'not-vendored' };
  }

  buildState = {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    ok: null,
    logTail: '',
  };

  const child = spawn(process.execPath, [reaBuildScript()], {
    cwd: repoRoot(),
    shell: false,
    windowsHide: true,
  });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    buildState.logTail = appendLogTail(buildState.logTail, '\n[build] Tiempo agotado (20 min).');
    try {
      child.kill();
    } catch {
      // ignore
    }
  }, BUILD_TIMEOUT_MS);

  child.stdout.on('data', (chunk: Buffer) => {
    buildState.logTail = appendLogTail(buildState.logTail, chunk.toString('utf8'));
  });
  child.stderr.on('data', (chunk: Buffer) => {
    buildState.logTail = appendLogTail(buildState.logTail, chunk.toString('utf8'));
  });
  child.on('error', (err) => {
    clearTimeout(timer);
    buildState.running = false;
    buildState.finishedAt = new Date().toISOString();
    buildState.ok = false;
    buildState.logTail = appendLogTail(buildState.logTail, `\n[build] Error: ${err.message}`);
  });
  child.on('close', (code) => {
    clearTimeout(timer);
    buildState.running = false;
    buildState.finishedAt = new Date().toISOString();
    buildState.ok = !timedOut && code === 0;
  });

  return { started: true, state: getReaBuildState() };
}

export async function getReaAgents(): Promise<ReaAgentStatus[]> {
  const cmd = reaCommand();
  if (!cmd) {
    return REA_CLIENTS.map((client) => ({
      id: client.id,
      label: client.label,
      connected: false,
      detail: 'REA no está disponible: compílalo primero.',
    }));
  }

  return Promise.all(REA_CLIENTS.map(async (client) => {
    const result = await runCommand(cmd.command, [...cmd.args, 'doctor', '--client', client.id, '--json'], {
      cwd: reaDir(),
      timeoutMs: DOCTOR_TIMEOUT_MS,
    });

    if (result.timedOut) {
      return { id: client.id, label: client.label, connected: false, detail: 'Tiempo agotado al consultar el doctor de REA.' };
    }
    if (result.error) {
      return { id: client.id, label: client.label, connected: false, detail: `No se pudo ejecutar el doctor: ${result.error}` };
    }

    const raw = result.stdout.trim() || result.stderr.trim();
    try {
      const parsed = parseJsonOutput(raw);
      const { connected, detail } = detailFromDoctorReport(parsed, client.id);
      return { id: client.id, label: client.label, connected, detail };
    } catch {
      const fallback = raw.slice(0, 300).trim();
      return {
        id: client.id,
        label: client.label,
        connected: false,
        detail: fallback || `El doctor terminó con código ${result.code ?? 'desconocido'}.`,
      };
    }
  }));
}

export async function connectReaAgent(id: string): Promise<{ status: number; body: ReaConnectResponse | { error: { message: string; type: string } } }> {
  if (!isReaClientId(id)) {
    return { status: 400, body: { error: { message: 'Cliente de REA no válido.', type: 'invalid_request_error' } } };
  }
  const cmd = reaCommand();
  if (!cmd) {
    return { status: 503, body: { error: { message: 'REA no está disponible: compílalo primero.', type: 'service_unavailable' } } };
  }

  const result = await runCommand(cmd.command, [...cmd.args, 'setup', '--client', id, '--yes', '--json'], {
    cwd: reaDir(),
    timeoutMs: SETUP_TIMEOUT_MS,
  });

  const raw = result.stdout.trim() || result.stderr.trim();
  let output: unknown = null;
  if (raw) {
    try {
      output = parseJsonOutput(raw);
    } catch {
      output = raw.slice(0, 4000);
    }
  }

  if (result.timedOut) {
    return { status: 200, body: { ok: false, detail: 'Tiempo agotado al conectar el agente con REA.', output } };
  }
  if (result.error) {
    return { status: 200, body: { ok: false, detail: `No se pudo ejecutar setup: ${result.error}`, output } };
  }
  if (!result.ok) {
    const detail = typeof output === 'object' && output && 'error' in (output as Record<string, unknown>)
      ? String((output as { error?: { message?: string } }).error?.message || `setup terminó con código ${result.code ?? 'desconocido'}.`)
      : `setup terminó con código ${result.code ?? 'desconocido'}.`;
    return { status: 200, body: { ok: false, detail, output } };
  }

  return { status: 200, body: { ok: true, detail: 'Agente conectado a REA.', output } };
}

export async function analyzeReaPath(inputPath: string): Promise<{ status: number; body: ReaAnalyzeResponse | { error: { message: string; type: string } } }> {
  if (!path.isAbsolute(inputPath)) {
    return { status: 400, body: { error: { message: 'La ruta debe ser absoluta.', type: 'invalid_request_error' } } };
  }

  let stat;
  try {
    stat = await fs.stat(inputPath);
  } catch {
    return { status: 400, body: { error: { message: 'La ruta no existe.', type: 'invalid_request_error' } } };
  }
  const isAsar = stat.isFile() && inputPath.toLowerCase().endsWith('.asar');
  if (!stat.isDirectory() && !isAsar) {
    return { status: 400, body: { error: { message: 'La ruta debe ser una carpeta o un archivo .asar.', type: 'invalid_request_error' } } };
  }

  const cmd = reaCommand();
  if (!cmd) {
    return { status: 503, body: { error: { message: 'REA no está disponible: compílalo primero.', type: 'service_unavailable' } } };
  }
  if (analyzeRunning) {
    return { status: 409, body: { error: { message: 'Ya hay un análisis de REA en curso.', type: 'conflict' } } };
  }

  analyzeRunning = true;
  const started = Date.now();
  try {
    const result = await runCommand(
      cmd.command,
      [...cmd.args, 'analyze-javascript-application', inputPath, '--json'],
      { cwd: reaDir(), timeoutMs: ANALYZE_TIMEOUT_MS, maxOutputBytes: MAX_OUTPUT_BYTES },
    );
    const durationMs = Date.now() - started;
    const raw = result.stdout.trim() || result.stderr.trim();

    if (result.truncated) {
      return {
        status: 200,
        body: {
          ok: false,
          durationMs,
          result: null,
          truncated: true,
          error: 'La salida del análisis superó el límite de 20 MB.',
        },
      };
    }

    let parsed: unknown = null;
    if (raw) {
      try {
        parsed = parseJsonOutput(raw);
      } catch {
        parsed = raw.slice(0, 4000);
      }
    }

    if (result.timedOut) {
      return { status: 200, body: { ok: false, durationMs, result: parsed, error: 'Tiempo agotado al analizar la ruta.' } };
    }
    if (result.error) {
      return { status: 200, body: { ok: false, durationMs, result: parsed, error: `No se pudo ejecutar el análisis: ${result.error}` } };
    }
    if (!result.ok) {
      const error = typeof parsed === 'object' && parsed && 'error' in (parsed as Record<string, unknown>)
        ? String((parsed as { error?: { message?: string } }).error?.message || `El análisis terminó con código ${result.code ?? 'desconocido'}.`)
        : `El análisis terminó con código ${result.code ?? 'desconocido'}.`;
      return { status: 200, body: { ok: false, durationMs, result: parsed, error } };
    }

    return { status: 200, body: { ok: true, durationMs, result: parsed } };
  } finally {
    analyzeRunning = false;
  }
}

export function getReaMcpSetting(): ReaMcpSetting {
  return { enabled: getSetting(REA_MCP_SETTING) === '1' };
}

export function setReaMcpEnabled(enabled: boolean): ReaMcpSetting {
  setSetting(REA_MCP_SETTING, enabled ? '1' : '0');
  if (!enabled) stopReaMcp();
  return { enabled };
}

export function _resetReaServiceStateForTests(): void {
  buildState = { running: false, startedAt: null, finishedAt: null, ok: null, logTail: '' };
  analyzeRunning = false;
}
