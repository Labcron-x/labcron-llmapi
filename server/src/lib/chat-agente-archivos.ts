import fs from 'node:fs';
import path from 'node:path';
import { carpetaHistorial } from './chat-agente-historial.js';

export type Skill = { nombre: string; descripcion: string };

export const carpetaAdjuntos = (dir?: string) => path.join(carpetaHistorial(dir), 'adjuntos');
const carpetaSkills = (home: string, codex: boolean) =>
  codex ? path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'skills') : path.join(home, '.claude', 'skills');

// Lee name y description del encabezado YAML de cada SKILL.md (una línea cada uno).
export function listarSkills(home: string, codex: boolean): Skill[] {
  const raiz = carpetaSkills(home, codex);
  let carpetas: string[] = [];
  try { carpetas = fs.readdirSync(raiz, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name); } catch { return []; }
  const skills: Skill[] = [];
  for (const carpeta of carpetas) {
    let texto: string;
    try { texto = fs.readFileSync(path.join(raiz, carpeta, 'SKILL.md'), 'utf8'); } catch { continue; }
    const encabezado = texto.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    const nombre = encabezado.match(/^name:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, '') || carpeta;
    if (!/^[\w-]{1,64}$/.test(nombre)) continue;
    const descripcion = (encabezado.match(/^description:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, '') ?? '');
    skills.push({ nombre, descripcion: descripcion.length > 160 ? descripcion.slice(0, 160) + '…' : descripcion });
  }
  return skills.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

// Codex llama a las skills con $nombre; Claude Code con /nombre.
export function mensajeParaCodex(mensaje: string, skills: Skill[]): string {
  const m = mensaje.match(/^\/([\w-]+)(\s[\s\S]*)?$/);
  if (!m || !skills.some(s => s.nombre === m[1])) return mensaje;
  return `Usa la skill $${m[1]}.${m[2] ?? ''}`;
}

export function guardarAdjunto(nombre: string, datos: Buffer, dir = carpetaAdjuntos()): string {
  fs.mkdirSync(dir, { recursive: true });
  const limpio = (path.basename(nombre).replace(/[^\w.\- ]/g, '_').trim() || 'archivo').slice(-100);
  const destino = path.join(dir, `${Date.now()}-${limpio}`);
  fs.writeFileSync(destino, datos);
  return destino;
}

const EXT = 'png|jpe?g|gif|webp|svg|mp4|webm|mov|pdf|docx|xlsx|pptx|csv|md|html|txt';
// Las rutas de Windows suelen tener espacios («C:\\Users\\Juan Pérez\\...»): se aceptan, pero no saltos de línea ni tabuladores.
const RUTA = new RegExp(String.raw`(?:[A-Za-z]:[\\/]|/)[^\r\n\t"'\`<>|*?()\[\]]+?\.(?:${EXT})(?![\w.])`, 'gi');

export function rutasEnTexto(texto: string): string[] {
  return [...new Set(texto.match(RUTA) ?? [])];
}

// true si la ruta (ya resuelta, sin enlaces) queda dentro de alguna raíz.
export function rutaPermitida(ruta: string, raices: string[]): string | undefined {
  let real: string;
  try { real = fs.realpathSync(path.resolve(ruta)); } catch { return undefined; }
  for (const raiz of raices) {
    let base: string;
    try { base = fs.realpathSync(raiz); } catch { continue; }
    const rel = path.relative(base, real);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return real;
  }
  return undefined;
}

// Archivos que el agente creó o nombró, que existen y están dentro de las raíces permitidas (máximo 12).
export function archivosDeRespuesta(textos: string[], raices: string[]): string[] {
  const vistos = new Set<string>();
  for (const t of textos) {
    for (const r of rutasEnTexto(t)) {
      const real = rutaPermitida(r, raices);
      if (real && fs.statSync(real).isFile()) vistos.add(real);
      if (vistos.size === 12) return [...vistos];
    }
  }
  return [...vistos];
}
