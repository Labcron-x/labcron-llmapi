import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { carpetaHistorial } from './chat-agente-historial.js';

// Carpetas que el usuario agregó a mano y las que quitó de la lista (la carpeta no se borra).
export type ListaProyectos = { extra: string[]; ocultos: string[] };

const archivo = (dir?: string) => path.join(carpetaHistorial(dir), 'proyectos.json');
const clave = (c: string) => (process.platform === 'win32' ? path.resolve(c).toLowerCase() : path.resolve(c));

export function leerLista(dir?: string): ListaProyectos {
  try {
    const v = JSON.parse(fs.readFileSync(archivo(dir), 'utf8')) as Partial<ListaProyectos>;
    return { extra: Array.isArray(v.extra) ? v.extra : [], ocultos: Array.isArray(v.ocultos) ? v.ocultos : [] };
  } catch { return { extra: [], ocultos: [] }; }
}

function guardarLista(lista: ListaProyectos, dir?: string): void {
  fs.mkdirSync(carpetaHistorial(dir), { recursive: true });
  fs.writeFileSync(archivo(dir), JSON.stringify(lista, null, 2));
}

// Junta las carpetas agregadas con las detectadas, sin repetidas y sin las ocultas.
export function combinar(detectadas: string[], lista: ListaProyectos): string[] {
  const ocultos = new Set(lista.ocultos.map(clave));
  const vistas = new Set<string>();
  const resultado: string[] = [];
  for (const c of [...lista.extra, ...detectadas]) {
    const k = clave(c);
    if (ocultos.has(k) || vistas.has(k)) continue;
    try { if (!fs.statSync(c).isDirectory()) continue; } catch { continue; }
    vistas.add(k);
    resultado.push(c);
  }
  return resultado;
}

export function agregar(carpeta: string, dir?: string): void {
  const lista = leerLista(dir);
  const k = clave(carpeta);
  lista.ocultos = lista.ocultos.filter(c => clave(c) !== k);
  if (!lista.extra.some(c => clave(c) === k)) lista.extra.unshift(path.resolve(carpeta));
  guardarLista(lista, dir);
}

export function quitar(carpeta: string, dir?: string): void {
  const lista = leerLista(dir);
  const k = clave(carpeta);
  lista.extra = lista.extra.filter(c => clave(c) !== k);
  if (!lista.ocultos.some(c => clave(c) === k)) lista.ocultos.push(path.resolve(carpeta));
  guardarLista(lista, dir);
}

// Letras, números, espacios, guion, guion bajo y punto; sin empezar por punto. Evita rutas como «..» o «a/b».
export const NOMBRE_PROYECTO = /^[\p{L}\p{N}_-][\p{L}\p{N} _.-]{0,59}$/u;

// Crea ~/proyectos/<nombre> con git (los agentes trabajan con worktrees). Devuelve la carpeta o un error para el usuario.
export function crearProyecto(home: string, nombre: string): { carpeta: string } | { error: string } {
  const limpio = nombre.trim();
  if (!NOMBRE_PROYECTO.test(limpio)) return { error: 'Usa solo letras, números, espacios, guiones y puntos (hasta 60).' };
  const carpeta = path.join(home, 'proyectos', limpio);
  if (fs.existsSync(carpeta)) return { error: 'Ya existe una carpeta con ese nombre en proyectos.' };
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, 'README.md'), `# ${limpio}\n`);
  // Sin git el proyecto sirve igual; con git, el primer commit permite crear worktrees.
  const git = (args: string[]) => spawnSync('git', args, { cwd: carpeta, windowsHide: true, stdio: 'ignore' }).status === 0;
  if (git(['init', '-q'])) {
    git(['add', 'README.md']);
    if (!git(['commit', '-q', '-m', 'Inicio del proyecto'])) {
      git(['-c', 'user.name=Labcron', '-c', 'user.email=labcron@localhost', 'commit', '-q', '-m', 'Inicio del proyecto']);
    }
  }
  return { carpeta };
}

// Selector de carpetas de Windows (solo en la misma PC). Devuelve la ruta elegida o null si se canceló.
export function examinarCarpeta(): string | null | undefined {
  if (process.platform !== 'win32') return undefined;
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$d.Description = "Elige la carpeta del proyecto"',
    '$d.ShowNewFolderButton = $true',
    'if ($d.ShowDialog((New-Object System.Windows.Forms.Form -Property @{TopMost=$true})) -eq "OK") { [Console]::Out.Write($d.SelectedPath) }',
  ].join('; ');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { encoding: 'utf8', windowsHide: false, timeout: 5 * 60_000 });
  const ruta = (r.stdout ?? '').trim();
  return ruta || null;
}