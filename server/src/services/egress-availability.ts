// Disponibilidad real desde la salida de red del usuario (INV-T91). Cada prueba de modelo (model-probe) deja aquí un
// veredicto que dice POR QUÉ un modelo responde o no desde esta PC: bloqueo por región, límite de peticiones,
// carril cerrado por el proveedor, modelo caído. El router lo usa como guardrail (availabilityFactor).
//
// En memoria para la lectura rápida (la usa el router) y write-through a `egress_verdicts` en la base: al arrancar se
// cargan los veredictos vigentes y se borran los vencidos, así sobreviven al reinicio. El país de salida sigue solo en
// memoria. Un veredicto viejo cuenta como 'unknown', que es neutro: nunca se castiga un modelo por un dato rancio.
import type { Db } from '../db/types.js';

export type EgressVerdict =
  | 'available'       // respondió bien desde esta salida
  | 'region_blocked'  // el proveedor rechaza por país/región
  | 'throttled'       // 429 / cuota o límite de peticiones
  | 'unavailable'     // modelo inexistente, retirado o caído (404, 5xx persistente, «model not found»)
  | 'lane_locked'     // el proveedor cerró el acceso gratuito a este cliente (p. ej. 403 FreeTierError)
  | 'unknown';        // sin dato fresco

export interface EgressVerdictEntry {
  platform: string;
  modelId: string;
  keyId: number | null;
  verdict: Exclude<EgressVerdict, 'unknown'>;
  httpStatus: number | null;
  detail: string;          // mensaje corto y saneado (sin claves ni cuerpos completos)
  probedAtMs: number;
}

/** Un veredicto más viejo que esto se trata como 'unknown'. */
export const EGRESS_VERDICT_TTL_MS = 6 * 60 * 60 * 1000;
/** 'available' más reciente que esto da el pequeño bonus. */
export const EGRESS_FRESH_BONUS_MS = 60 * 60 * 1000;

const verdicts = new Map<string, EgressVerdictEntry>();
const clave = (platform: string, modelId: string, keyId: number | null) => `${platform}\u0000${modelId}\u0000${keyId ?? ''}`;

let store: Db | null = null;

interface EgressVerdictRow {
  platform: string;
  model_id: string;
  key_id: number;
  verdict: Exclude<EgressVerdict, 'unknown'>;
  http_status: number | null;
  detail: string;
  probed_at_ms: number;
}

/** Carga los veredictos vigentes de la base al Map y borra los vencidos. Best-effort: un error deja solo memoria. */
export function initEgressPersistence(db: Db, now = Date.now()): void {
  try {
    db.prepare('DELETE FROM egress_verdicts WHERE probed_at_ms < ?').run(now - EGRESS_VERDICT_TTL_MS);
    const rows = db.prepare('SELECT platform, model_id, key_id, verdict, http_status, detail, probed_at_ms FROM egress_verdicts').all() as EgressVerdictRow[];
    for (const row of rows) {
      verdicts.set(clave(row.platform, row.model_id, row.key_id === 0 ? null : row.key_id), {
        platform: row.platform,
        modelId: row.model_id,
        keyId: row.key_id === 0 ? null : row.key_id,
        verdict: row.verdict,
        httpStatus: row.http_status,
        detail: row.detail,
        probedAtMs: row.probed_at_ms,
      });
    }
    store = db;
  } catch {
    // La base no está lista: el router arranca igual y queda solo en memoria, como antes.
  }
}

export function recordEgressVerdict(entry: EgressVerdictEntry): void {
  verdicts.set(clave(entry.platform, entry.modelId, entry.keyId), entry);
  if (!store) return;
  try {
    store.prepare(`
      INSERT INTO egress_verdicts (platform, model_id, key_id, verdict, http_status, detail, probed_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(platform, model_id, key_id) DO UPDATE SET
        verdict = excluded.verdict,
        http_status = excluded.http_status,
        detail = excluded.detail,
        probed_at_ms = excluded.probed_at_ms
    `).run(entry.platform, entry.modelId, entry.keyId ?? 0, entry.verdict, entry.httpStatus, entry.detail, entry.probedAtMs);
  } catch {
    // Persistir es best-effort: el veredicto ya está en el Map.
  }
}

/** Veredicto vigente de un modelo en una key; con keyId null, el más reciente de cualquiera de sus keys. Viejo = null. */
export function getEgressVerdictEntry(platform: string, modelId: string, keyId: number | null, now = Date.now()): EgressVerdictEntry | null {
  let entry = verdicts.get(clave(platform, modelId, keyId)) ?? null;
  if (!entry && keyId === null) {
    for (const e of verdicts.values()) {
      if (e.platform === platform && e.modelId === modelId && (!entry || e.probedAtMs > entry.probedAtMs)) entry = e;
    }
  }
  if (!entry || now - entry.probedAtMs > EGRESS_VERDICT_TTL_MS) return null;
  return entry;
}

export function getEgressVerdict(platform: string, modelId: string, keyId: number | null, now = Date.now()): EgressVerdict {
  return getEgressVerdictEntry(platform, modelId, keyId, now)?.verdict ?? 'unknown';
}

/**
 * Multiplicador para el puntaje del router, como headroomFactor/rateLimitFactor:
 * 0 = sacar del enrutado (el router lo vuelve a admitir si no queda otra opción), 1 = neutro.
 */
export function availabilityFactor(platform: string, modelId: string, keyId: number | null, now = Date.now()): number {
  const entry = getEgressVerdictEntry(platform, modelId, keyId, now);
  if (!entry) return 1;
  switch (entry.verdict) {
    case 'available': return now - entry.probedAtMs <= EGRESS_FRESH_BONUS_MS ? 1.05 : 1;
    case 'throttled': return 0.3;
    case 'region_blocked':
    case 'unavailable':
    case 'lane_locked': return 0;
  }
}

export function listEgressVerdicts(now = Date.now()): Array<EgressVerdictEntry & { stale: boolean }> {
  return [...verdicts.values()]
    .map(e => ({ ...e, stale: now - e.probedAtMs > EGRESS_VERDICT_TTL_MS }))
    .sort((a, b) => b.probedAtMs - a.probedAtMs);
}

export function resetEgressVerdicts(): void {
  verdicts.clear();
  store = null;
}

export interface ClassifyEgressInput {
  ok: boolean;
  httpStatus: number | null;
  message: string;
}

export function classifyEgress(input: ClassifyEgressInput): Exclude<EgressVerdict, 'unknown'> | null {
  if (input.ok) return 'available';
  const msg = input.message;
  const status = input.httpStatus;
  // Fallo de red/transporte: no dice nada del proveedor desde esta salida → sin veredicto.
  if (/fetch failed|network|econnrefused|enotfound|etimedout|eai_again|certificate|tls|timeout/i.test(msg)) return null;
  if (status === 429 || /rate\s*limit|quota|too\s*many\s*requests/i.test(msg)) return 'throttled';
  if (/unsupported_country|not available in your (country|region)|(country|region|location) (is )?not supported|user location is not supported/i.test(msg)) return 'region_blocked';
  if (status === 451 || (status === 403 && /\b(region|country|location)\b/i.test(msg))) return 'region_blocked';
  if (/freetiererror|free tier can only be used|client not allowed/i.test(msg)) return 'lane_locked';
  if (status === 404 || /model not found|model\b.*\bdoes not exist|decommissioned|deprecated/i.test(msg)) return 'unavailable';
  // 5xx: el proveedor está mal ahora; se baja en el ranking, no se saca por 6 h por un solo error.
  if (status !== null && status >= 500) return 'throttled';
  // 400/401/403 genéricos: clave mala o parámetro de la prueba; eso ya lo cubren la salud de claves y la prueba
  // de modelos. No es un veredicto de disponibilidad desde esta salida.
  return null;
}

let egressCountry: string | null = null;
let egressCountryCheckedAt: number | null = null;
let egressCountryLastAttemptAt = 0;
const EGRESS_COUNTRY_RETRY_MS = 10 * 60 * 1000;
const EGRESS_COUNTRY_TTL_MS = 6 * 60 * 60 * 1000;

/** Se lee solo `loc=` (código de país); `ip=` y el resto de la respuesta se descartan y nunca se guardan. */
export async function detectEgressCountry(fetchImpl: typeof fetch = fetch): Promise<string | null> {
  egressCountryLastAttemptAt = Date.now();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetchImpl('https://www.cloudflare.com/cdn-cgi/trace', { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const text = await res.text();
    const locMatch = text.match(/^loc=([A-Z]{2})/m);
    if (locMatch) {
      egressCountry = locMatch[1];
      egressCountryCheckedAt = Date.now();
      return egressCountry;
    }
    return null;
  } catch {
    return null;
  }
}

export function getEgressCountry(): { country: string | null; checkedAtMs: number | null } {
  if (egressCountryCheckedAt !== null && Date.now() - egressCountryCheckedAt > EGRESS_COUNTRY_TTL_MS) {
    egressCountry = null;
    egressCountryCheckedAt = null;
  }
  return { country: egressCountry, checkedAtMs: egressCountryCheckedAt };
}

/** true si hay que (re)detectar: sin dato o vencido, y sin otro intento en los últimos 10 min. */
export function egressCountryNeedsRefresh(now = Date.now()): boolean {
  const { checkedAtMs } = getEgressCountry();
  if (checkedAtMs !== null && now - checkedAtMs <= EGRESS_COUNTRY_TTL_MS) return false;
  return now - egressCountryLastAttemptAt >= EGRESS_COUNTRY_RETRY_MS;
}

export function resetEgressCountry(): void {
  egressCountryLastAttemptAt = 0;
  egressCountry = null;
  egressCountryCheckedAt = null;
}
