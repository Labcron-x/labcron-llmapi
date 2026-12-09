// «IA Sin API» en el presupuesto mensual: los proveedores sin API key (provider.keyless) no publican cuota, así que se
// muestra un estimado del mes a partir de lo que realmente sirvieron hasta hoy. No se suma al presupuesto publicado.
import type { Db } from '../db/types.js';

export interface KeylessEstimate {
  /** Tokens servidos este mes (UTC) por modelos de proveedores sin key. */
  used: number;
  /** Proyección al mes completo: used / días transcurridos × días del mes. Nunca menor que used. */
  estimate: number;
  /** Modelos habilitados de esos proveedores. */
  models: number;
}

const DIA_MS = 24 * 60 * 60 * 1000;

export function keylessMonthlyEstimate(db: Db, keylessPlatforms: readonly string[], now = new Date()): KeylessEstimate {
  if (keylessPlatforms.length === 0) return { used: 0, estimate: 0, models: 0 };
  const marcas = keylessPlatforms.map(() => '?').join(',');

  // Mismo mes que usa model_monthly_usage (strftime('%Y-%m','now') → UTC).
  const month = now.toISOString().slice(0, 7);
  const inicioMes = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const diasDelMes = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const diasTranscurridos = Math.max(1, (now.getTime() - inicioMes) / DIA_MS);

  const { models } = db.prepare(
    `SELECT COUNT(*) AS models FROM models WHERE enabled = 1 AND platform IN (${marcas})`,
  ).get(...keylessPlatforms) as { models: number };
  const { used } = db.prepare(
    `SELECT COALESCE(SUM(tokens), 0) AS used FROM model_monthly_usage WHERE month = ? AND platform IN (${marcas})`,
  ).get(month, ...keylessPlatforms) as { used: number };

  const estimate = Math.max(used, Math.round((used / diasTranscurridos) * diasDelMes));
  return { used, estimate, models };
}
