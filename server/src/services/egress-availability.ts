// Disponibilidad real desde la salida de red del usuario (INV-T91). Cada prueba de modelo (model-probe) deja aquí un
// veredicto que dice POR QUÉ un modelo responde o no desde esta PC: bloqueo por región, límite de peticiones,
// carril cerrado por el proveedor, modelo caído. El router lo usa como guardrail (availabilityFactor).
//
// Solo en memoria, por decisión del usuario: nada se guarda en la base y se pierde al reiniciar (las pruebas vuelven
// a llenarlo). Un veredicto viejo cuenta como 'unknown', que es neutro: nunca se castiga un modelo por un dato rancio.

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

export function recordEgressVerdict(entry: EgressVerdictEntry): void {
  verdicts.set(clave(entry.platform, entry.modelId, entry.keyId), entry);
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
}

export interface ClassifyEgressInput {
  ok: boolean;
  httpStatus: number | null;
  message: string;
}

export function classifyEgress(input: ClassifyEgressInput): Exclude<EgressVerdict, 'unknown'> | null {
  if (input.ok) return 'available';

  const msg = input.message.toLowerCase();
  const status = input.httpStatus;

  if (status === 429 || /rate\s*limit|quota|too\s*many\s*requests/i.test(msg)) return 'throttled';
  if (status === 403 || status === 451) {
    if (/country|region|location|not available in your region|unsupported_country/i.test(msg)) return 'region_blocked';
    if (/freetiererror|free tier can only be used|client not allowed/i.test(msg)) return 'lane_locked';
  }
  if (status === 404 || /model not found|does not exist|decommissioned|deprecated/i.test(msg)) return 'unavailable';
  if (status !== null && status >= 500) return 'unavailable';
  if (status !== null && status >= 400) return 'unavailable';

  if (status === null || /fetch failed|network|econnrefused|enotfound|etimedout|eai_again|certificate|tls|timeout/i.test(msg)) return null;

  return null;
}

let egressCountry: string | null = null;
let egressCountryCheckedAt: number | null = null;
const EGRESS_COUNTRY_TTL_MS = 6 * 60 * 60 * 1000;

export async function detectEgressCountry(fetchImpl: typeof fetch = fetch): Promise<string | null> {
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

export function resetEgressCountry(): void {
  egressCountry = null;
  egressCountryCheckedAt = null;
}

export function getEgressVerdicts(): EgressVerdictEntry[] {
  return listEgressVerdicts() as EgressVerdictEntry[];
}
