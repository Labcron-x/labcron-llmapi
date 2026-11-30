import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

type Ventana = { usado: number; renueva?: string };
type Medidor = { disponible: boolean; motivo?: string; actualizado?: string; cincoHoras?: Ventana; semanal?: Ventana };

function fecha(value: unknown): string | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return;
  const date = new Date(value);
  if (Number.isFinite(date.getTime())) return date.toISOString();
}

function ventana(usado: unknown, renueva?: string): Ventana | undefined {
  if (typeof usado !== 'number' || !Number.isFinite(usado) || usado < 0 || usado > 100) return;
  return { usado, ...(renueva && { renueva }) };
}

export function leerLimitesClaude(home: string): Medidor {
  try {
    const dato = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'orq-limites.json'), 'utf8'));
    const actualizado = fecha(dato?.actualizado);
    if (!actualizado) return { disponible: false, motivo: 'claudeMissing' };
    if (Date.now() - Date.parse(actualizado) > 6 * 60 * 60 * 1000) {
      return { disponible: false, motivo: 'claudeStale' };
    }
    const cincoHoras = ventana(dato.cincoHoras?.usado, fecha(dato.cincoHoras?.renueva));
    const semanal = ventana(dato.semanal?.usado, fecha(dato.semanal?.renueva));
    if (cincoHoras || semanal) return { disponible: true, actualizado, cincoHoras, semanal };
  } catch { /* Archivo ausente o ilegible. */ }
  return { disponible: false, motivo: 'claudeMissing' };
}

function ventanaCodex(dato: any, actualizado?: string): Ventana | undefined {
  const absoluto = typeof dato?.resets_at === 'number' ? fecha(dato.resets_at * 1000) : undefined;
  const relativo = actualizado && typeof dato?.resets_in_seconds === 'number' && dato.resets_in_seconds >= 0
    ? fecha(Date.parse(actualizado) + dato.resets_in_seconds * 1000)
    : undefined;
  return ventana(dato?.used_percent, absoluto ?? relativo);
}

export async function leerLimitesCodex(file?: string): Promise<Medidor> {
  const sinDato = { disponible: false, motivo: 'codexMissing' };
  if (!file) return sinDato;
  let medidor: Medidor = sinDato;
  try {
    const lines = createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.includes('token_count') || !line.includes('rate_limits')) continue;
      let evento;
      try { evento = JSON.parse(line); } catch { continue; }
      const limits = evento?.payload?.rate_limits;
      if (evento?.type !== 'event_msg' || evento.payload?.type !== 'token_count' || !limits) continue;
      const actualizado = fecha(evento.timestamp);
      const cincoHoras = ventanaCodex(limits.primary, actualizado);
      const semanal = ventanaCodex(limits.secondary, actualizado);
      medidor = cincoHoras || semanal ? { disponible: true, actualizado, cincoHoras, semanal } : sinDato;
    }
  } catch { return sinDato; }
  return medidor;
}
