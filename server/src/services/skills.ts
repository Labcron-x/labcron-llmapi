import { execFile as execFileCb } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFile = promisify(execFileCb);

export type SkillType = 'skill' | 'agente' | 'comando';
export type SkillSource = 'ecc' | 'orquestador' | 'propia';

export interface SkillItem {
  tipo: SkillType;
  nombre: string;
  descripcion: string;
  descripcionEs?: string;
  categoria: string;
  fuente: SkillSource;
  activa: boolean;
  tokens: number;
  protegida: boolean;
  uso?: string;
}

type SkillItemBase = Omit<SkillItem, 'descripcionEs' | 'categoria'>;

export const CATEGORIAS = [
  { id: 'ahorro', etiqueta: 'Ahorro de tokens y costos' },
  { id: 'desarrollo', etiqueta: 'Desarrollo y código' },
  { id: 'pruebas', etiqueta: 'Pruebas y calidad' },
  { id: 'seguridad', etiqueta: 'Seguridad' },
  { id: 'frontend', etiqueta: 'Frontend y diseño' },
  { id: 'backend', etiqueta: 'Backend, APIs y datos' },
  { id: 'devops', etiqueta: 'DevOps, despliegue e infraestructura' },
  { id: 'ia', etiqueta: 'IA, agentes y LLM' },
  { id: 'docs', etiqueta: 'Documentación y escritura' },
  { id: 'negocio', etiqueta: 'Negocio, marketing y contenido' },
  { id: 'productividad', etiqueta: 'Productividad y flujo de trabajo' },
  { id: 'otros', etiqueta: 'Otros' },
] as const;

export const CATEGORIA_IDS: ReadonlySet<string> = new Set(CATEGORIAS.map(c => c.id));

export interface SkillsListResult {
  items: SkillItem[];
  totalActivosTokens: number;
  ecc: { instalado: boolean; commit?: string };
}

const NAME_RE = /^[A-Za-z0-9._-]+$/;
const PROTECTED = new Set(['orquestar-agentes']);

type MdTipo = 'agente' | 'comando';
type MdEccDir = 'agents' | 'commands';

const MD_DIRS: Record<MdTipo, { activo: string; inactivo: string; ecc: MdEccDir }> = {
  agente: { activo: 'agents', inactivo: 'agents-desactivados', ecc: 'agents' },
  comando: { activo: 'commands', inactivo: 'commands-desactivados', ecc: 'commands' },
};

const TYPE_ORDER: Record<SkillType, number> = { skill: 0, agente: 1, comando: 2 };

interface CatalogoEntry {
  es?: unknown;
  categoria?: unknown;
}
type Catalogo = Record<string, CatalogoEntry>;

function loadCatalogo(): Catalogo {
  const rutas = process.env.LABCRON_SKILLS_CATALOGO
    ? [process.env.LABCRON_SKILLS_CATALOGO]
    : [
        fileURLToPath(new URL('../data/skills-catalogo.json', import.meta.url)),
        path.join(process.cwd(), 'src', 'data', 'skills-catalogo.json'),
      ];
  for (const ruta of rutas) {
    try {
      if (!existsSync(ruta)) continue;
      const parsed: unknown = JSON.parse(readFileSync(ruta, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Catalogo;
      return {};
    } catch {
      return {};
    }
  }
  return {};
}

const CATALOGO = loadCatalogo();

export function claudeDir(): string {
  return process.env.LABCRON_CLAUDE_DIR || path.join(os.homedir(), '.claude');
}

export function eccDir(): string {
  return process.env.LABCRON_ECC_DIR || path.join(os.homedir(), '.labcron', 'ecc');
}

function activeSkillsDir() { return path.join(claudeDir(), 'skills'); }
function inactiveSkillsDir() { return path.join(claudeDir(), 'skills-desactivadas'); }
function activeMdDir(tipo: MdTipo) { return path.join(claudeDir(), MD_DIRS[tipo].activo); }
function inactiveMdDir(tipo: MdTipo) { return path.join(claudeDir(), MD_DIRS[tipo].inactivo); }

export function validateName(nombre: string): void {
  if (
    !nombre ||
    !NAME_RE.test(nombre) ||
    nombre === '.' ||
    nombre === '..' ||
    nombre.includes('..') ||
    nombre.includes('/') ||
    nombre.includes('\\')
  ) {
    const err = new Error('Nombre inválido');
    (err as any).status = 400;
    throw err;
  }
}

function isProtected(nombre: string): boolean {
  return PROTECTED.has(nombre);
}

function parseFrontmatterDescription(content: string): string {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) return '';
  const fm = m[1];
  // simple YAML: description: value (quoted or unquoted, single line or >-/|)
  const lines = fm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const dm = line.match(/^description:\s*(.*)$/);
    if (!dm) continue;
    let val = dm[1].trim();
    if (val === '>' || val === '>-' || val === '|' || val === '|-') {
      // collect indented continuation lines
      const parts: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j];
        if (/^\s/.test(l) && !/^[A-Za-z0-9_-]+:\s*/.test(l)) {
          parts.push(l.trim());
        } else if (l.trim() === '') {
          if (parts.length) parts.push('');
        } else {
          break;
        }
      }
      val = parts.join(val.startsWith('>') ? ' ' : '\n').replace(/\s+/g, ' ').trim();
      return val;
    }
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    return val.trim();
  }
  return '';
}

function tokenCount(name: string, description: string): number {
  return Math.ceil((name + description).length / 4);
}

async function readDirSafe(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

async function isDir(p: string): Promise<boolean> {
  try { return (await fs.stat(p)).isDirectory(); } catch { return false; }
}
async function isFile(p: string): Promise<boolean> {
  try { return (await fs.stat(p)).isFile(); } catch { return false; }
}

async function readSkillDescription(skillDir: string): Promise<string> {
  const p = path.join(skillDir, 'SKILL.md');
  try {
    return parseFrontmatterDescription(await fs.readFile(p, 'utf8'));
  } catch {
    return '';
  }
}

function markdownBody(content: string): string {
  const lines = content.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return content;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') return lines.slice(i + 1).join('\n');
  }
  return lines.slice(1).join('\n');
}

function fallbackDescription(content: string): string {
  for (const line of markdownBody(content).split(/\r?\n/)) {
    const text = line.trim();
    if (!text || text.startsWith('#') || text === '---') continue;
    return text;
  }
  return '';
}

async function readMarkdownDescription(file: string): Promise<string> {
  try {
    const content = await fs.readFile(file, 'utf8');
    return parseFrontmatterDescription(content) || fallbackDescription(content);
  } catch {
    return '';
  }
}

function eccRoot(kind: string): string | null {
  const base = eccDir();
  if (!existsSync(base)) return null;
  if (existsSync(path.join(base, kind))) return path.join(base, kind);
  if (existsSync(path.join(base, 'ECC', kind))) return path.join(base, 'ECC', kind);
  return path.join(base, kind);
}

async function listEccSkillNames(): Promise<Map<string, string>> {
  const root = eccRoot('skills');
  const map = new Map<string, string>(); // name -> dir
  if (!root) return map;
  for (const name of await readDirSafe(root)) {
    const dir = path.join(root, name);
    if (await isDir(dir) && await isFile(path.join(dir, 'SKILL.md'))) {
      map.set(name, dir);
    }
  }
  return map;
}

async function listEccMarkdownNames(kind: MdEccDir): Promise<Map<string, string>> {
  const root = eccRoot(kind);
  const map = new Map<string, string>(); // name -> file
  if (!root) return map;
  for (const entry of await readDirSafe(root)) {
    if (!entry.endsWith('.md')) continue;
    const name = entry.slice(0, -3);
    const file = path.join(root, entry);
    if (await isFile(file)) map.set(name, file);
  }
  return map;
}

async function orchestratorSkillNames(): Promise<Set<string>> {
  const set = new Set<string>(['orquestar-agentes']);
  const dir = path.join(activeSkillsDir(), 'orquestar-agentes', 'skills');
  for (const name of await readDirSafe(dir)) {
    if (await isDir(path.join(dir, name))) set.add(name);
  }
  // also check deactivated orchestrator location? spec says "está en ~/.claude/skills/orquestar-agentes/skills/"
  return set;
}

function computeFuente(nombre: string, eccNames: Set<string>, orchNames: Set<string>): SkillSource {
  if (eccNames.has(nombre)) return 'ecc';
  if (orchNames.has(nombre)) return 'orquestador';
  return 'propia';
}

async function collectSkills(ecc: Map<string, string>, orch: Set<string>): Promise<SkillItemBase[]> {
  const items = new Map<string, SkillItemBase>();
  const add = (item: SkillItemBase) => { items.set(item.nombre, item); };

  // active
  for (const name of await readDirSafe(activeSkillsDir())) {
    const dir = path.join(activeSkillsDir(), name);
    if (!(await isDir(dir))) continue;
    if (!(await isFile(path.join(dir, 'SKILL.md')))) continue;
    const descripcion = await readSkillDescription(dir);
    add({
      tipo: 'skill', nombre: name, descripcion,
      fuente: computeFuente(name, new Set(ecc.keys()), orch),
      activa: true, tokens: tokenCount(name, descripcion),
      protegida: isProtected(name),
    });
  }
  // inactive
  for (const name of await readDirSafe(inactiveSkillsDir())) {
    const dir = path.join(inactiveSkillsDir(), name);
    if (!(await isDir(dir))) continue;
    if (items.has(name)) continue; // active wins
    const descripcion = await readSkillDescription(dir);
    add({
      tipo: 'skill', nombre: name, descripcion,
      fuente: computeFuente(name, new Set(ecc.keys()), orch),
      activa: false, tokens: tokenCount(name, descripcion),
      protegida: isProtected(name),
    });
  }
  // ecc-only
  for (const [name, dir] of ecc) {
    if (items.has(name)) continue;
    const descripcion = await readSkillDescription(dir);
    add({
      tipo: 'skill', nombre: name, descripcion,
      fuente: 'ecc', activa: false, tokens: tokenCount(name, descripcion),
      protegida: isProtected(name),
    });
  }
  return [...items.values()];
}

async function collectMarkdownItems(tipo: MdTipo, ecc: Map<string, string>, orch: Set<string>): Promise<SkillItemBase[]> {
  const items = new Map<string, SkillItemBase>();
  const eccNames = new Set(ecc.keys());
  const add = (item: SkillItemBase) => { items.set(item.nombre, item); };
  const makeItem = (name: string, descripcion: string, fuente: SkillSource, activa: boolean): SkillItemBase => {
    const item: SkillItemBase = {
      tipo, nombre: name, descripcion, fuente, activa,
      tokens: tokenCount(name, descripcion),
      protegida: tipo === 'comando' ? false : isProtected(name),
    };
    return tipo === 'comando' ? { ...item, uso: `/${name}` } : item;
  };

  for (const entry of await readDirSafe(activeMdDir(tipo))) {
    if (!entry.endsWith('.md')) continue;
    const name = entry.slice(0, -3);
    const file = path.join(activeMdDir(tipo), entry);
    if (!(await isFile(file))) continue;
    add(makeItem(name, await readMarkdownDescription(file), computeFuente(name, eccNames, orch), true));
  }
  for (const entry of await readDirSafe(inactiveMdDir(tipo))) {
    if (!entry.endsWith('.md')) continue;
    const name = entry.slice(0, -3);
    const file = path.join(inactiveMdDir(tipo), entry);
    if (!(await isFile(file))) continue;
    if (items.has(name)) continue;
    add(makeItem(name, await readMarkdownDescription(file), computeFuente(name, eccNames, orch), false));
  }
  for (const [name, file] of ecc) {
    if (items.has(name)) continue;
    add(makeItem(name, await readMarkdownDescription(file), 'ecc', false));
  }
  return [...items.values()];
}

async function getEccInfo(): Promise<{ instalado: boolean; commit?: string }> {
  const dir = eccDir();
  if (!existsSync(path.join(dir, '.git'))) return { instalado: existsSync(dir) };
  try {
    const { stdout } = await execFile('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'], { windowsHide: true });
    return { instalado: true, commit: stdout.trim() };
  } catch {
    return { instalado: true };
  }
}

export async function listSkills(): Promise<SkillsListResult> {
  const [eccSkills, eccAgents, eccComandos, orch, ecc] = await Promise.all([
    listEccSkillNames(),
    listEccMarkdownNames('agents'),
    listEccMarkdownNames('commands'),
    orchestratorSkillNames(),
    getEccInfo(),
  ]);
  const [skills, agents, comandos] = await Promise.all([
    collectSkills(eccSkills, orch),
    collectMarkdownItems('agente', eccAgents, orch),
    collectMarkdownItems('comando', eccComandos, orch),
  ]);
  const ordenados = [...skills, ...agents, ...comandos].sort((a, b) =>
    Number(b.activa) - Number(a.activa) || TYPE_ORDER[a.tipo] - TYPE_ORDER[b.tipo] || a.nombre.localeCompare(b.nombre),
  );
  const items: SkillItem[] = ordenados.map(item => {
    const entrada = CATALOGO[`${item.tipo}:${item.nombre}`];
    const es = entrada && typeof entrada === 'object' && typeof entrada.es === 'string' && entrada.es.length > 0
      ? entrada.es
      : undefined;
    const categoria = entrada && typeof entrada === 'object'
      && typeof entrada.categoria === 'string' && CATEGORIA_IDS.has(entrada.categoria)
      ? entrada.categoria
      : 'otros';
    return {
      ...item,
      ...(es !== undefined ? { descripcionEs: es } : {}),
      categoria,
    };
  });
  const totalActivosTokens = items.filter(i => i.activa).reduce((s, i) => s + i.tokens, 0);
  return { items, totalActivosTokens, ecc };
}

async function ensureDir(p: string) {
  await fs.mkdir(p, { recursive: true });
}

async function movePath(src: string, dest: string) {
  await ensureDir(path.dirname(dest));
  try {
    await fs.rename(src, dest);
  } catch (err: any) {
    if (err?.code === 'EXDEV') {
      await fs.cp(src, dest, { recursive: true });
      await fs.rm(src, { recursive: true, force: true });
    } else {
      throw err;
    }
  }
}

async function copyPath(src: string, dest: string) {
  await ensureDir(path.dirname(dest));
  await fs.cp(src, dest, { recursive: true });
}

export async function toggleSkill(tipo: SkillType, nombre: string, activa: boolean): Promise<SkillItem> {
  validateName(nombre);
  if (tipo === 'skill' && !activa && isProtected(nombre)) {
    const err = new Error('Esta skill es necesaria para el orquestador');
    (err as any).status = 403;
    throw err;
  }

  if (tipo === 'skill') {
    const srcActive = path.join(activeSkillsDir(), nombre);
    const srcInactive = path.join(inactiveSkillsDir(), nombre);
    if (activa) {
      if (await isDir(srcActive)) {
        // already active
      } else if (await isDir(srcInactive)) {
        if (await isDir(srcActive)) { const e: any = new Error('Ya existe en destino'); e.status = 409; throw e; }
        await movePath(srcInactive, srcActive);
      } else {
        const ecc = (await listEccSkillNames()).get(nombre);
        if (!ecc) { const e: any = new Error('No se encontró la skill para activar'); e.status = 404; throw e; }
        if (await isDir(srcActive)) { const e: any = new Error('Ya existe en destino'); e.status = 409; throw e; }
        await copyPath(ecc, srcActive);
      }
    } else {
      if (!(await isDir(srcActive))) {
        if (!(await isDir(srcInactive))) { const e: any = new Error('No se encontró la skill para desactivar'); e.status = 404; throw e; }
      } else {
        if (await isDir(srcInactive)) { const e: any = new Error('Ya existe en destino'); e.status = 409; throw e; }
        await movePath(srcActive, srcInactive);
      }
    }
  } else {
    const dirs = MD_DIRS[tipo];
    const srcActive = path.join(activeMdDir(tipo), `${nombre}.md`);
    const srcInactive = path.join(inactiveMdDir(tipo), `${nombre}.md`);
    if (activa) {
      if (await isFile(srcActive)) {
        // already active
      } else if (await isFile(srcInactive)) {
        if (await isFile(srcActive)) { const e: any = new Error('Ya existe en destino'); e.status = 409; throw e; }
        await movePath(srcInactive, srcActive);
      } else {
        const ecc = (await listEccMarkdownNames(dirs.ecc)).get(nombre);
        if (!ecc) { const e: any = new Error(`No se encontró el ${tipo} para activar`); e.status = 404; throw e; }
        if (await isFile(srcActive)) { const e: any = new Error('Ya existe en destino'); e.status = 409; throw e; }
        await copyPath(ecc, srcActive);
      }
    } else {
      if (!(await isFile(srcActive))) {
        if (!(await isFile(srcInactive))) { const e: any = new Error(`No se encontró el ${tipo} para desactivar`); e.status = 404; throw e; }
      } else {
        if (await isFile(srcInactive)) { const e: any = new Error('Ya existe en destino'); e.status = 409; throw e; }
        await movePath(srcActive, srcInactive);
      }
    }
  }

  const list = await listSkills();
  const item = list.items.find(i => i.tipo === tipo && i.nombre === nombre);
  if (!item) {
    const e: any = new Error('No se encontró el elemento tras el cambio');
    e.status = 404;
    throw e;
  }
  return item;
}

// Trae (clone) o actualiza (pull) las skills del Lab sola: al arrancar Labcron y luego una vez al día, en segundo
// plano. Un fallo (sin internet, sin git) solo se anota: el panel sigue con lo que ya hay.
const CADA_DIA_MS = 24 * 60 * 60_000;
let sincronizacion: ReturnType<typeof setInterval> | undefined;
export function sincronizarEccAlArrancar(): void {
  if (sincronizacion || process.env.VITEST || process.env.NODE_ENV === 'test') return;
  const sincronizar = () => {
    syncEcc().catch(error => console.warn(`[skills] No se pudo traer/actualizar el Lab: ${error instanceof Error ? error.message : String(error)}`));
  };
  setImmediate(sincronizar);
  sincronizacion = setInterval(sincronizar, CADA_DIA_MS);
  sincronizacion.unref();
}

export async function syncEcc(): Promise<{ instalado: boolean; commit?: string }> {
  const dir = eccDir();
  const parent = path.dirname(dir);
  await ensureDir(parent);
  if (!existsSync(path.join(dir, '.git'))) {
    if (existsSync(dir)) {
      const entries = await readDirSafe(dir);
      if (entries.length > 0) {
        const e: any = new Error('El directorio ECC existe pero no es un repositorio git');
        e.status = 409;
        throw e;
      }
    }
    await execFile('git', ['clone', '--depth', '1', 'https://github.com/affaan-m/ECC', dir], { windowsHide: true, timeout: 120000 });
  } else {
    await execFile('git', ['-C', dir, 'pull', '--ff-only'], { windowsHide: true, timeout: 120000 });
  }
  return getEccInfo();
}
