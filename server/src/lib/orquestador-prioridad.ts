import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { restrictToOwner } from './file-permissions.js';

export const IDS = ['codex', 'agy', 'opencode', 'gemini-cli', 'labcron', 'local'] as const;
export type IdAgente = (typeof IDS)[number];
const RAZONAMIENTOS = ['off', 'low', 'medium', 'high', 'xhigh'] as const;
type Razonamiento = (typeof RAZONAMIENTOS)[number];
export type Agente = { id: IdAgente; activo: boolean; modelo?: string | null; razonamiento?: Razonamiento; predeterminado?: string | null };
type Variable =
  | 'ORQ_PRIORIDAD' | 'ORQ_DESACTIVADOS' | 'LOCAL_RAZONAMIENTO'
  | 'CODEX_MODELO' | 'AGY_MODELO' | 'OPENCODE_MODELO' | 'GEMINI_CLI_MODELO' | 'LABCRON_MODELO' | 'LOCAL_MODELO';
const VARIABLE_MODELO: Record<IdAgente, Variable> = {
  codex: 'CODEX_MODELO',
  agy: 'AGY_MODELO',
  opencode: 'OPENCODE_MODELO',
  'gemini-cli': 'GEMINI_CLI_MODELO',
  labcron: 'LABCRON_MODELO',
  local: 'LOCAL_MODELO',
};
const VARIABLES: readonly Variable[] = ['ORQ_PRIORIDAD', 'ORQ_DESACTIVADOS', ...Object.values(VARIABLE_MODELO), 'LOCAL_RAZONAMIENTO'];
const ASIGNACION = new RegExp(
  `^([ \\t]*(?:export[ \\t]+)?)(${VARIABLES.join('|')})([ \\t]*=[ \\t]*)("(?:\\\\.|[^"\\\\])*"|'[^']*'|[\\w.:/@-]*)([ \\t]+#[^\\r\\n]*|[ \\t]*)$`,
);
const MODELO = /^[\w.:/@-]{1,120}$/;
const ORDEN = / # orq-orden=([\w -]+)$/;
const FUNCION = /^[ \t]*(?:function[ \t]+[\w.-]+(?:[ \t]*\(\))?|[\w.-]+[ \t]*\(\))[ \t]*(?:\{[ \t]*)?(?:#.*)?$/;
const FIN_FUNCION = /^[ \t]*}(?=[ \t;]|$)/;
const VALOR_MULTILINEA = /^[ \t]*(?:export[ \t]+)?[A-Za-z_]\w*[ \t]*=[ \t]*(?:(')[^']*|"(?:\\.|[^"\\])*\\?)$/;
const FIN_COMILLAS_DOBLES = /^(?:\\.|[^"\\])*"/;
const rutaConfig = (home: string) => path.join(home, '.config', 'orquestar-agentes', 'config');

function esId(id: unknown): id is IdAgente {
  return IDS.some(permitido => permitido === id);
}

export function esIdAgente(id: unknown): id is IdAgente {
  return esId(id);
}

function esRazonamiento(valor: unknown): valor is Razonamiento {
  return RAZONAMIENTOS.some(permitido => permitido === valor);
}

export function validarPrioridad(valor: unknown): Agente[] | null {
  if (!Array.isArray(valor) || valor.length !== IDS.length) return null;
  const agentes: Agente[] = [];
  for (const fila of valor) {
    if (!esId(fila?.id) || typeof fila.activo !== 'boolean' || agentes.some(a => a.id === fila.id)) return null;
    let modelo: string | null | undefined;
    if (fila.modelo === undefined) modelo = undefined;
    else if (fila.modelo === null) modelo = null;
    else if (typeof fila.modelo === 'string' && (fila.modelo === '' || MODELO.test(fila.modelo))) modelo = fila.modelo;
    else return null;
    const agente: Agente = { id: fila.id, activo: fila.activo };
    if (modelo !== undefined) agente.modelo = modelo;
    if (fila.razonamiento !== undefined) {
      if (fila.id !== 'local' || !esRazonamiento(fila.razonamiento)) return null;
      agente.razonamiento = fila.razonamiento;
    }
    if (fila.predeterminado !== undefined) {
      if (typeof fila.predeterminado === 'string') agente.predeterminado = fila.predeterminado;
    }
    agentes.push(agente);
  }
  return agentes;
}

function leerConfig(archivo: string): string {
  // Latin-1 maps every byte to one character so untouched lines survive even with mixed encodings.
  try { return fs.readFileSync(archivo, 'latin1'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

function asignaciones(lineas: string[]) {
  const ultimas = new Map<Variable, { indice: number; partes: RegExpExecArray }>();
  let nivelFuncion = 0;
  let finComillas: RegExp | undefined;
  // Match standalone settings outside function bodies and multi-line values.
  for (let indice = 0; indice < lineas.length; indice += 2) {
    const linea = lineas[indice];
    if (finComillas) {
      if (finComillas.test(linea)) finComillas = undefined;
      continue;
    }
    const valorMultilinea = VALOR_MULTILINEA.exec(linea);
    if (valorMultilinea) {
      finComillas = valorMultilinea[1] ? /'/ : FIN_COMILLAS_DOBLES;
      continue;
    }
    if (FUNCION.test(linea)) {
      nivelFuncion++;
      continue;
    }
    if (nivelFuncion) {
      if (FIN_FUNCION.test(linea)) nivelFuncion--;
      continue;
    }
    const partes = ASIGNACION.exec(linea);
    if (partes) ultimas.set(partes[2] as Variable, { indice, partes });
  }
  return ultimas;
}

const separar = (valor = '') => valor.trim().split(/\s+/).filter(Boolean);

export function leerPrioridad(home: string): Agente[] {
  const lineas = leerConfig(rutaConfig(home)).replace(/^\xef\xbb\xbf/, '').split(/(\r?\n)/);
  const guardadas = asignaciones(lineas);
  const env = parseEnv([...guardadas.values()].map(({ partes }) => partes[0]).join('\n'));
  const valor = env.LOCAL_RAZONAMIENTO;
  const razonamiento = esRazonamiento(valor) ? valor : 'low';
  const fila = (id: IdAgente, activo: boolean): Agente => id === 'local' ? { id, activo, razonamiento } : { id, activo };
  const activos = separar(env.ORQ_PRIORIDAD);
  const inactivos = separar(env.ORQ_DESACTIVADOS);
  const localFaltante = !activos.includes('local') && !inactivos.includes('local');
  if (localFaltante) inactivos.push('local');
  const lista = [...activos, ...inactivos];
  if (!lista.every(esId) || new Set(lista).size !== lista.length) {
    return IDS.map(id => fila(id, id !== 'local'));
  }

  const orden = separar(guardadas.get('ORQ_PRIORIDAD')?.partes[5].match(ORDEN)?.[1]);
  // Conserva el orden intercalado de las configuraciones anteriores a local.
  if (localFaltante) orden.push('local');
  if (orden.length === IDS.length && new Set(orden).size === IDS.length && orden.every(esId)
    && orden.filter(id => activos.includes(id)).join(' ') === activos.join(' ')
    && orden.filter(id => inactivos.includes(id)).join(' ') === inactivos.join(' ')
    && lista.length === IDS.length) {
    return orden.map(id => fila(id, !inactivos.includes(id)));
  }
  const faltantes = IDS.filter(id => !lista.includes(id));
  return [...activos.filter(esId), ...faltantes, ...inactivos.filter(esId)].map(id => fila(id, !inactivos.includes(id)));
}

/** Modelo elegido por agente en la config; `null` si no hay línea (se usa el predeterminado). */
export function leerModelos(home: string): Record<IdAgente, string | null> {
  const lineas = leerConfig(rutaConfig(home)).replace(/^\xef\xbb\xbf/, '').split(/(\r?\n)/);
  const guardadas = asignaciones(lineas);
  const env = parseEnv([...guardadas.values()].map(({ partes }) => partes[0]).join('\n'));
  const modelos = {} as Record<IdAgente, string | null>;
  for (const id of IDS) modelos[id] = env[VARIABLE_MODELO[id]]?.trim() || null;
  return modelos;
}

export function guardarPrioridad(home: string, agentes: Agente[], soloRazonamiento = false): void {
  const archivo = rutaConfig(home);
  const config = leerConfig(archivo);
  const bom = config.startsWith('\xef\xbb\xbf') ? config.slice(0, 3) : '';
  const lineas = config.slice(bom.length).split(/(\r?\n)/);
  const guardadas = asignaciones(lineas);
  const eol = lineas[1] ?? '\n';
  const activos = agentes.filter(a => a.activo).map(a => a.id).join(' ');
  const inactivos = agentes.filter(a => !a.activo).map(a => a.id).join(' ');
  const orden = agentes.map(a => a.id).join(' ');
  // The two Bash values encode each group's order. A comment retains interleaved positions for the panel.
  const comentarioOrden = orden === [activos, inactivos].filter(Boolean).join(' ') ? '' : ` # orq-orden=${orden}`;
  const valores = new Map<Variable, string>(soloRazonamiento ? [] : [
    ['ORQ_PRIORIDAD', activos],
    ['ORQ_DESACTIVADOS', inactivos],
  ]);
  for (const agente of agentes) {
    if (!soloRazonamiento && agente.modelo !== undefined) valores.set(VARIABLE_MODELO[agente.id], agente.modelo ?? '');
    if (agente.id === 'local' && agente.razonamiento !== undefined) valores.set('LOCAL_RAZONAMIENTO', agente.razonamiento);
  }
  const nuevas: string[] = [];
  for (const variable of VARIABLES) {
    if (!valores.has(variable)) continue;
    const valor = valores.get(variable)!;
    const esPrioridad = variable === 'ORQ_PRIORIDAD';
    const esModelo = variable.endsWith('_MODELO');
    const comentario = esPrioridad ? comentarioOrden : '';
    const guardada = guardadas.get(variable);
    if (guardada) {
      const [, prefijo, , igual, , sufijo] = guardada.partes;
      // Vaciar un modelo comenta la línea para que vuelva a mandar el MODELO_DEF de la skill.
      if (esModelo && valor === '') lineas[guardada.indice] = `# ${lineas[guardada.indice]}`;
      else lineas[guardada.indice] = `${prefijo}${variable}${igual}"${valor}"${esPrioridad ? sufijo.replace(ORDEN, '') : sufijo}${comentario}`;
    } else if (!(esModelo && valor === '')) {
      nuevas.push(`${variable}="${valor}"${comentario}`);
    }
  }

  let actualizado = lineas.join('');
  if (nuevas.length) actualizado += (actualizado && !actualizado.endsWith('\n') ? eol : '') + nuevas.join(eol) + eol;
  fs.mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 });
  const temporal = `${archivo}.${randomUUID()}.tmp`;
  const fd = fs.openSync(temporal, 'wx', 0o600);
  try {
    try {
      if (process.platform === 'win32' && !restrictToOwner(temporal)) throw new Error('No se pudo proteger la configuración.');
      fs.writeFileSync(fd, bom + actualizado, 'latin1');
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporal, archivo);
  } catch (error) {
    fs.rmSync(temporal, { force: true });
    throw error;
  }
}
