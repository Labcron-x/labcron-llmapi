import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { esIdAgente } from './orquestador-prioridad.js';
import { buscarGitBash } from './instalacion.js';

export type Agotado = { agente: string; hasta: number };
export type FilaRevision = { estado: 'ok' | 'aviso' | 'falla'; nombre: string; detalle: string; arreglable: boolean };
export type Revision = { disponible: boolean; filas: FilaRevision[]; error?: string };

const dirAgotados = (home: string) =>
  process.env.ORQ_AGOTADOS || path.join(home, '.local', 'share', 'orquestar-agentes', 'agotados');
const rutaRevisar = (home: string) => path.join(home, '.claude', 'skills', 'orquestar-agentes', 'scripts', 'revisar.sh');

// Agentes que la skill marcó sin cuota y que aún no se renuevan; `hasta` en milisegundos.
export function leerAgotados(home: string, ahora = Date.now()): Agotado[] {
  let nombres: string[];
  try {
    nombres = fs.readdirSync(dirAgotados(home));
  } catch {
    return [];
  }
  const lista: Agotado[] = [];
  for (const nombre of nombres) {
    if (!esIdAgente(nombre)) continue;
    let segundos = NaN;
    try {
      segundos = Number(fs.readFileSync(path.join(dirAgotados(home), nombre), 'utf8').trim());
    } catch {
      continue;
    }
    if (Number.isSafeInteger(segundos) && segundos * 1000 > ahora) lista.push({ agente: nombre, hasta: segundos * 1000 });
  }
  return lista.sort((a, b) => a.hasta - b.hasta);
}

export function quitarAgotado(home: string, agente: string): boolean {
  if (!esIdAgente(agente)) return false;
  fs.rmSync(path.join(dirAgotados(home), agente), { force: true });
  return true;
}

const ESTADOS: Record<string, FilaRevision['estado']> = { '✔': 'ok', '!': 'aviso', '✘': 'falla' };

export function parsearRevision(salida: string): FilaRevision[] {
  return salida.split(/\r?\n/).flatMap(linea => {
    const [marca, nombre, detalle, arreglable] = linea.split('\t');
    const estado = ESTADOS[marca ?? ''];
    if (!estado || !nombre) return [];
    return [{ estado, nombre, detalle: detalle ?? '', arreglable: arreglable === '1' }];
  });
}

export function revisarSistema(home: string, arreglar = false): Promise<Revision> {
  const script = rutaRevisar(home);
  const bash = buscarGitBash(home);
  if (!bash || !fs.existsSync(script)) return Promise.resolve({ disponible: false, filas: [] });
  return new Promise(resolve => {
    execFile(
      bash,
      [script, '--tsv', ...(arreglar ? ['--arreglar'] : [])],
      { cwd: home, timeout: 120_000, windowsHide: true, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        // revisar.sh sale con 1 cuando hay fallas: si imprimió filas, la revisión sirve igual.
        const filas = parsearRevision(String(stdout ?? ''));
        if (filas.length) resolve({ disponible: true, filas });
        else resolve({ disponible: false, filas: [], ...(error ? { error: 'No se pudo correr la revisión.' } : {}) });
      },
    );
  });
}
