import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { restrictToOwner } from './file-permissions.js';

const IDS = ['codex', 'agy', 'opencode', 'gemini-cli', 'labcron'] as const;
type IdAgente = (typeof IDS)[number];
type Agente = { id: IdAgente; activo: boolean };
type Variable = 'ORQ_PRIORIDAD' | 'ORQ_DESACTIVADOS';
const VARIABLES = ['ORQ_PRIORIDAD', 'ORQ_DESACTIVADOS'] as const;
const ASIGNACION = /^([ \t]*(?:export[ \t]+)?)(ORQ_PRIORIDAD|ORQ_DESACTIVADOS)([ \t]*=[ \t]*)("(?:\\.|[^"\\])*"|'[^']*'|[\w-]*)([ \t]+#[^\r\n]*|[ \t]*)$/;
const ORDEN = / # orq-orden=([\w -]+)$/;
const FUNCION = /^[ \t]*(?:function[ \t]+[\w.-]+(?:[ \t]*\(\))?|[\w.-]+[ \t]*\(\))[ \t]*(?:\{[ \t]*)?(?:#.*)?$/;
const FIN_FUNCION = /^[ \t]*}(?=[ \t;]|$)/;
const VALOR_MULTILINEA = /^[ \t]*(?:export[ \t]+)?[A-Za-z_]\w*[ \t]*=[ \t]*(?:(')[^']*|"(?:\\.|[^"\\])*\\?)$/;
const FIN_COMILLAS_DOBLES = /^(?:\\.|[^"\\])*"/;
const rutaConfig = (home: string) => path.join(home, '.config', 'orquestar-agentes', 'config');

function esId(id: unknown): id is IdAgente {
  return IDS.some(permitido => permitido === id);
}

export function validarPrioridad(valor: unknown): Agente[] | null {
  if (!Array.isArray(valor) || valor.length !== IDS.length) return null;
  const agentes: Agente[] = [];
  for (const fila of valor) {
    if (!esId(fila?.id) || typeof fila.activo !== 'boolean' || agentes.some(a => a.id === fila.id)) return null;
    agentes.push({ id: fila.id, activo: fila.activo });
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
  const activos = separar(env.ORQ_PRIORIDAD);
  const inactivos = separar(env.ORQ_DESACTIVADOS);
  const lista = [...activos, ...inactivos];
  if (!lista.every(esId) || new Set(lista).size !== lista.length) {
    return IDS.map(id => ({ id, activo: true }));
  }

  const orden = separar(guardadas.get('ORQ_PRIORIDAD')?.partes[5].match(ORDEN)?.[1]);
  if (orden.length === IDS.length && new Set(orden).size === IDS.length && orden.every(esId)
    && orden.filter(id => activos.includes(id)).join(' ') === activos.join(' ')
    && orden.filter(id => inactivos.includes(id)).join(' ') === inactivos.join(' ')
    && lista.length === IDS.length) {
    return orden.map(id => ({ id, activo: !inactivos.includes(id) }));
  }
  const faltantes = IDS.filter(id => !lista.includes(id));
  return [...activos.filter(esId), ...faltantes, ...inactivos.filter(esId)].map(id => ({ id, activo: !inactivos.includes(id) }));
}

export function guardarPrioridad(home: string, agentes: Agente[]): void {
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
  const valores = { ORQ_PRIORIDAD: activos, ORQ_DESACTIVADOS: inactivos };
  const nuevas = [];
  for (const variable of VARIABLES) {
    const guardada = guardadas.get(variable);
    const esPrioridad = variable === 'ORQ_PRIORIDAD';
    const comentario = esPrioridad ? comentarioOrden : '';
    if (guardada) {
      const [, prefijo, , igual, , sufijo] = guardada.partes;
      lineas[guardada.indice] = `${prefijo}${variable}${igual}"${valores[variable]}"${esPrioridad ? sufijo.replace(ORDEN, '') : sufijo}${comentario}`;
    } else {
      nuevas.push(`${variable}="${valores[variable]}"${comentario}`);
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
