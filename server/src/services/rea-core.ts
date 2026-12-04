// Núcleo del módulo REA (contrato compartido por routes/rea.ts y services/rea-mcp.ts).
// REA (github.com/morluto/rea, MIT) está copiado en vendor/rea y se compila aparte:
// no es un workspace de npm porque pide Node ^22.23.4 || ^24.22.1 || >=26.12.1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReaClientId, ReaUpstream } from '@freellmapi/shared/rea.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// server/src/services (o server/dist/services) → raíz del repo
const REPO_ROOT = path.resolve(__dirname, '../../..');

/** Ajuste que activa las herramientas rea__* en /mcp ('1' = encendido; apagado por defecto). */
export const REA_MCP_SETTING = 'enable_rea_mcp';
/** Prefijo de las herramientas de REA dentro del MCP de Labcron. */
export const REA_MCP_TOOL_PREFIX = 'rea__';

/** Agentes que el panel puede conectar a REA (`rea setup --client <id>`). */
export const REA_CLIENTS: ReadonlyArray<{ id: ReaClientId; label: string }> = [
  { id: 'claude_code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'gemini_cli', label: 'Gemini CLI' },
  { id: 'antigravity', label: 'Antigravity (agy)' },
  { id: 'qwen_code', label: 'Qwen Code' },
];

export function isReaClientId(id: string): id is ReaClientId {
  return REA_CLIENTS.some(c => c.id === id);
}

export function repoRoot(): string {
  return REPO_ROOT;
}

/** Carpeta de la copia de REA. LABCRON_REA_DIR la cambia (pruebas con un REA falso). */
export function reaDir(): string {
  return process.env.LABCRON_REA_DIR ?? path.join(REPO_ROOT, 'vendor', 'rea');
}

/** Punto de entrada de la CLI de REA (`rea`). */
export function reaScript(): string {
  return path.join(reaDir(), 'scripts', 'rea.mjs');
}

/** Script que compila la copia (npm ci + npm run build en vendor/rea). */
export function reaBuildScript(): string {
  return path.join(REPO_ROOT, 'scripts', 'rea-build.mjs');
}

export function reaPackage(): { version?: string; engines?: { node?: string } } | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(reaDir(), 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** vendor/rea.upstream.json: de qué commit de morluto/rea viene la copia. */
export function reaUpstream(): ReaUpstream | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(reaDir(), '..', 'rea.upstream.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function reaIsVendored(): boolean {
  return fs.existsSync(path.join(reaDir(), 'package.json')) && fs.existsSync(reaScript());
}

export function reaIsBuilt(): boolean {
  return fs.existsSync(path.join(reaDir(), 'dist'));
}

function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

function cmp(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/**
 * ¿`version` cumple el rango `engines.node` de REA? Admite alternativas con `||` de la forma
 * `^x.y.z`, `~x.y.z`, `>=x.y.z` o `x.y.z` (minor y patch opcionales: `>=18` = `>=18.0.0`). Sin rango → true; un rango que no entiende → false.
 */
export function nodeSatisfies(range: string | undefined | null, version: string = process.versions.node): boolean {
  if (!range || !range.trim()) return true;
  const v = parseVersion(version);
  if (!v) return false;
  return range.split('||').some(part => {
    const p = part.trim();
    const op = p.startsWith('>=') ? '>=' : p.startsWith('^') ? '^' : p.startsWith('~') ? '~' : '';
    const base = parseVersion(p.slice(op.length));
    if (!base) return false;
    if (op === '>=') return cmp(v, base) >= 0;
    if (op === '^') return v[0] === base[0] && cmp(v, base) >= 0;
    if (op === '~') return v[0] === base[0] && v[1] === base[1] && cmp(v, base) >= 0;
    return cmp(v, base) === 0;
  });
}

export function reaNodeCheck(): { current: string; required: string | null; ok: boolean } {
  const required = reaPackage()?.engines?.node ?? null;
  return { current: process.versions.node, required, ok: nodeSatisfies(required) };
}

/**
 * Cómo lanzar REA sin shell: `spawn(cmd.command, [...cmd.args, ...argsDeRea])`.
 * null si la copia no está, no está compilada o el Node actual no cumple su `engines`.
 */
export function reaCommand(): { command: string; args: string[] } | null {
  if (!reaIsVendored() || !reaIsBuilt() || !reaNodeCheck().ok) return null;
  return { command: process.execPath, args: [reaScript()] };
}

// ── Estado del proxy MCP: lo escribe services/rea-mcp.ts y lo lee routes/rea.ts ──
export interface ReaMcpState {
  running: boolean;
  tools: number;
  error: string | null;
}

let mcpState: ReaMcpState = { running: false, tools: 0, error: null };

export function setReaMcpState(patch: Partial<ReaMcpState>): void {
  mcpState = { ...mcpState, ...patch };
}

export function getReaMcpState(): ReaMcpState {
  return { ...mcpState };
}
