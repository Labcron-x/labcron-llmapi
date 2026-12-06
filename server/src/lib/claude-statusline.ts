import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type ClaudeStatusLine = 'conectada' | 'ninguna' | 'otra';

const NOMBRE_SCRIPT = 'claude-limites-statusline.mjs';
const barras = (ruta: string) => ruta.replace(/\\/g, '/');

// server/src/lib (tsx) y server/dist/lib (compilado) quedan a tres niveles de la raíz del repo.
export function rutaScriptStatusLine(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts', NOMBRE_SCRIPT);
}

export function leerStatusLineClaude(home: string): ClaudeStatusLine {
  try {
    const json = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
    const comando = json?.statusLine?.command;
    if (typeof comando !== 'string' || comando.trim() === '') return 'ninguna';
    return comando.includes(NOMBRE_SCRIPT) ? 'conectada' : 'otra';
  } catch {
    return 'ninguna';
  }
}

export function comandoStatusLine(): { command: string; script: string } {
  const script = rutaScriptStatusLine();
  // Barras normales y comillas: Claude Code corre la statusLine con Git Bash en Windows y las rutas pueden tener espacios.
  return { command: `"${barras(process.execPath)}" "${barras(script)}"`, script };
}

type Resultado = { estado: number; statusLine?: ClaudeStatusLine; error?: string };

/** Agrega la statusLine de límites a ~/.claude/settings.json sin tocar el resto ni pisar una statusLine ajena. */
export function conectarStatusLineClaude(home: string): Resultado {
  const dir = path.join(home, '.claude');
  const archivo = path.join(dir, 'settings.json');
  const { command, script } = comandoStatusLine();
  if (!fs.existsSync(script)) return { estado: 500, error: 'No se encontró el script de la statusLine de Labcron.' };

  let datos: Record<string, unknown> = {};
  let existe = true;
  try {
    datos = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') existe = false;
    else return { estado: 422, error: 'No pude leer ~/.claude/settings.json (JSON inválido). No lo modifiqué.' };
  }
  if (existe && (!datos || typeof datos !== 'object' || Array.isArray(datos))) {
    return { estado: 422, error: '~/.claude/settings.json no es un objeto JSON. No lo modifiqué.' };
  }
  const actual = (datos.statusLine as { command?: unknown } | undefined)?.command;
  if (typeof actual === 'string' && actual.trim()) {
    if (actual.includes(NOMBRE_SCRIPT)) return { estado: 200, statusLine: 'conectada' };
    return { estado: 409, statusLine: 'otra', error: 'Ya tienes una statusLine propia en Claude; no la cambié.' };
  }

  fs.mkdirSync(dir, { recursive: true });
  const copia = path.join(dir, 'settings.json.antes-de-labcron');
  if (existe && !fs.existsSync(copia)) fs.copyFileSync(archivo, copia);
  const temporal = path.join(dir, `.settings-labcron-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.writeFileSync(temporal, JSON.stringify({ ...datos, statusLine: { type: 'command', command } }, null, 2) + '\n', 'utf8');
    fs.renameSync(temporal, archivo);
  } finally {
    try { fs.unlinkSync(temporal); } catch { /* El rename ya lo movió. */ }
  }
  return { estado: 200, statusLine: 'conectada' };
}
