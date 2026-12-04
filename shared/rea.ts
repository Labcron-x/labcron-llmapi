// Contrato del módulo REA (Reverse Engineer Anything, copiado en vendor/rea).
// Solo tipos: el servidor no compila @freellmapi/shared en dist, así que las
// constantes de ejecución viven en server/src/services/rea-core.ts.

/** Valores de `rea setup --client <id>` que el panel ofrece conectar. */
export type ReaClientId = 'claude_code' | 'codex' | 'opencode' | 'gemini_cli' | 'antigravity' | 'qwen_code';

/** Copia de REA en el repo (vendor/rea.upstream.json). */
export interface ReaUpstream {
  repo: string;
  commit: string;
  commitDate: string;
  ref?: string;
  version: string;
  license: string;
  copiedAt: string;
  method: string;
}

/** Compilación de vendor/rea (npm ci + npm run build), una a la vez. */
export interface ReaBuildState {
  running: boolean;
  startedAt: string | null; // ISO
  finishedAt: string | null; // ISO
  ok: boolean | null; // null mientras corre o si nunca corrió
  logTail: string; // últimos ~4000 caracteres de stdout+stderr
}

/** GET /api/rea/status */
export interface ReaStatus {
  vendored: boolean; // existe vendor/rea/package.json
  built: boolean; // existe vendor/rea/dist
  version: string | null; // "version" de vendor/rea/package.json
  upstream: ReaUpstream | null;
  node: { current: string; required: string | null; ok: boolean };
  available: boolean; // vendored && built && node.ok
  build: ReaBuildState;
  mcp: {
    enabled: boolean; // ajuste enable_rea_mcp === '1'
    labcronMcpEnabled: boolean; // el MCP de Labcron (/mcp) está encendido
    running: boolean; // el proceso `rea mcp` está vivo
    tools: number; // herramientas rea__* publicadas en /mcp
    error: string | null; // último error del proxy
  };
}

/** GET /api/rea/agents → ReaAgentStatus[] */
export interface ReaAgentStatus {
  id: ReaClientId;
  label: string;
  connected: boolean; // según `rea doctor --client <id> --json`
  detail: string; // texto corto del doctor o del error
}

/** POST /api/rea/agents/:id/connect */
export interface ReaConnectResponse {
  ok: boolean;
  detail: string;
  output: unknown; // JSON de `rea setup ... --json` (o null)
}

/** POST /api/rea/analyze */
export interface ReaAnalyzeRequest {
  path: string; // ruta absoluta a la carpeta de una app JS/Electron o a un .asar
}

export interface ReaAnalyzeResponse {
  ok: boolean;
  durationMs: number;
  result: unknown; // JSON de `rea analyze-javascript-application <path> --json`
  error?: string;
  truncated?: boolean; // la salida superó el tope y se cortó
}

/** GET/PUT /api/rea/mcp */
export interface ReaMcpSetting {
  enabled: boolean;
}
