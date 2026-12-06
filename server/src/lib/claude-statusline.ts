import fs from 'node:fs';
import path from 'node:path';

export type ClaudeStatusLine = 'conectada' | 'ninguna' | 'otra';

const NOMBRE_SCRIPT = 'claude-limites-statusline.mjs';

export function rutaScriptStatusLine(): string {
  return path.resolve(process.cwd(), 'scripts', NOMBRE_SCRIPT);
}

export function leerStatusLineClaude(home: string): ClaudeStatusLine {
  const archivo = path.join(home, '.claude', 'settings.json');
  try {
    if (!fs.existsSync(archivo)) return 'ninguna';
    const json = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    const comando = json?.statusLine?.command;
    if (typeof comando !== 'string' || comando.trim() === '') return 'ninguna';
    if (comando.includes(NOMBRE_SCRIPT)) return 'conectada';
    return 'otra';
  } catch {
    return 'ninguna';
  }
}

export function comandoStatusLine(): { command: string; script: string } {
  const script = rutaScriptStatusLine();
  const node = process.execPath;
  // Rutas con barras y entre comillas para Git Bash/cmd con espacios
  const command = `"${node}" "${script}"`;
  return { command, script };
}
