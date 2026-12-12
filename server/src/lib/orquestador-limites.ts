import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { comandoStatusLine, leerStatusLineClaude, type ClaudeStatusLine } from './claude-statusline.js';

type Ventana = { usado: number; renueva?: string };
type Bloqueo = { tipo: string; desde: string };
type Medidor = {
  disponible: boolean; motivo?: string; actualizado?: string; cincoHoras?: Ventana; semanal?: Ventana; bloqueo?: Bloqueo;
  /** La lectura tiene más de 6 h: se muestra igual (con su hora), no se oculta. */
  viejo?: boolean;
  statusLine?: ClaudeStatusLine; comandoStatusLine?: string;
};

function fecha(value: unknown): string | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return;
  const date = new Date(value);
  if (Number.isFinite(date.getTime())) return date.toISOString();
}

function ventana(usado: unknown, renueva?: string): Ventana | undefined {
  if (typeof usado !== 'number' || !Number.isFinite(usado) || usado < 0 || usado > 100) return;
  return { usado, ...(renueva && { renueva }) };
}

function leerConexionClaude(home: string): Pick<Medidor, 'statusLine' | 'comandoStatusLine'> {
  const statusLine = leerStatusLineClaude(home);
  // Con una statusLine propia, el panel muestra el comando para agregarlo a mano.
  return statusLine === 'otra' ? { statusLine, comandoStatusLine: comandoStatusLine().command } : { statusLine };
}

// Una ventana que ya se renovó después de la lectura vuelve a 0 % (la próxima renovación no se sabe).
function ventanaClaude(dato: any, ahora: number): Ventana | undefined {
  const renueva = fecha(dato?.renueva);
  if (renueva && Date.parse(renueva) <= ahora) return ventana(typeof dato?.usado === 'number' ? 0 : undefined);
  return ventana(dato?.usado, renueva);
}

export function leerLimitesClaude(home: string, ahora = Date.now()): Medidor {
  const conexion = leerConexionClaude(home);
  try {
    const dato = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'orq-limites.json'), 'utf8'));
    const actualizado = fecha(dato?.actualizado);
    if (!actualizado) return { disponible: false, motivo: 'claudeMissing', ...conexion };
    // Sin una sesión de Claude Code con suscripción no llegan lecturas nuevas (p. ej. al prender el router de mañana):
    // se muestra la última con su hora en vez de ocultarla.
    const viejo = ahora - Date.parse(actualizado) > 6 * 60 * 60 * 1000;
    const cincoHoras = ventanaClaude(dato.cincoHoras, ahora);
    const semanal = ventanaClaude(dato.semanal, ahora);
    if (cincoHoras || semanal) return { disponible: true, actualizado, cincoHoras, semanal, ...(viejo && { viejo }), ...conexion };
  } catch { /* Archivo ausente o ilegible. */ }
  return { disponible: false, motivo: 'claudeMissing', ...conexion };
}

function ventanaCodex(dato: any, actualizado?: string, ahora = Date.now()): Ventana | undefined {
  const absoluto = typeof dato?.resets_at === 'number' ? fecha(dato.resets_at * 1000) : undefined;
  const relativo = actualizado && typeof dato?.resets_in_seconds === 'number' && dato.resets_in_seconds >= 0
    ? fecha(Date.parse(actualizado) + dato.resets_in_seconds * 1000)
    : undefined;
  const renueva = absoluto ?? relativo;
  // La ventana ya se renovó después de esta lectura: lo usado vuelve a cero
  // (si se hubiera usado después, habría una lectura más nueva con ventanas).
  if (renueva && Date.parse(renueva) <= ahora) return ventana(typeof dato?.used_percent === 'number' ? 0 : undefined);
  return ventana(dato?.used_percent, renueva);
}

/** Lo que dice el último token_count de un rollout: sus ventanas (si las trae)
 *  y el bloqueo (rate_limit_reached_type) con su hora. */
async function lecturasRollout(file: string, ahora: number): Promise<{ ventanas?: Medidor; bloqueo?: Bloqueo | null }> {
  let ventanas: Medidor | undefined;
  // undefined: el archivo no trae token_count; null: el último no trae bloqueo.
  let bloqueo: Bloqueo | null | undefined;
  const lines = createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.includes('token_count') || !line.includes('rate_limits')) continue;
    let evento;
    try { evento = JSON.parse(line); } catch { continue; }
    const limits = evento?.payload?.rate_limits;
    if (evento?.type !== 'event_msg' || evento.payload?.type !== 'token_count' || !limits) continue;
    const actualizado = fecha(evento.timestamp);
    const tipo = typeof limits.rate_limit_reached_type === 'string' && limits.rate_limit_reached_type
      ? limits.rate_limit_reached_type : undefined;
    bloqueo = tipo && actualizado ? { tipo, desde: actualizado } : null;
    const cincoHoras = ventanaCodex(limits.primary, actualizado, ahora);
    const semanal = ventanaCodex(limits.secondary, actualizado, ahora);
    // Un evento sin ventanas (p. ej. el que avisa que se acabaron los créditos)
    // no borra la última lectura buena del mismo archivo.
    if (cincoHoras || semanal) ventanas = { disponible: true, actualizado, cincoHoras, semanal };
  }
  return { ventanas, bloqueo };
}

/**
 * Límites de la suscripción de Codex leídos de sus rollouts, del más nuevo al
 * más viejo (o uno solo). Las ventanas salen del token_count más reciente que
 * las traiga, aunque el último rollout no las tenga (una sesión cortada por
 * créditos anota primary/secondary en null). El bloqueo (rate_limit_reached_type,
 * p. ej. workspace_member_credits_depleted) sale del token_count más reciente
 * de todos y solo se informa si es más nuevo que la lectura de ventanas.
 */
export async function leerLimitesCodex(files?: string | string[], ahora = Date.now()): Promise<Medidor> {
  const sinDato: Medidor = { disponible: false, motivo: 'codexMissing' };
  const lista = (Array.isArray(files) ? files : files ? [files] : []).filter(Boolean);
  let bloqueo: Bloqueo | null | undefined;
  let medidor: Medidor | undefined;
  for (const file of lista) {
    let lectura: Awaited<ReturnType<typeof lecturasRollout>>;
    try { lectura = await lecturasRollout(file, ahora); } catch { continue; }
    if (bloqueo === undefined && lectura.bloqueo !== undefined) bloqueo = lectura.bloqueo;
    if (lectura.ventanas) { medidor = lectura.ventanas; break; }
  }
  const resultado = medidor ?? sinDato;
  if (bloqueo && (!resultado.actualizado || Date.parse(bloqueo.desde) > Date.parse(resultado.actualizado))) {
    return { ...resultado, bloqueo };
  }
  return resultado;
}
