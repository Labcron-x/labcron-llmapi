import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Tareas que el orquestador lanza con fondo.sh y su consumo (consumo.jsonl), para el panel del chat agente.
export type Tarea = {
  clave: string; repo: string; id: string; agente: string | null; modelo: string | null; base: string | null;
  estado: 'corriendo' | 'ok' | 'fallo' | 'cortada'; codigo: number | null; inicio: number; seg: number; tokens: number | null; ultimo: string;
};
export type Consumo = { fecha: string; repo: string; id: string; agente?: string; entrada?: number; salida?: number; seg?: number };
export type FilaConsumo = { agente: string; tareas: number; tokens: number; seg: number };

export const carpetaFondo = (home = os.homedir()) => process.env.ORQ_FONDO || path.join(home, '.cache', 'orquestar-agentes', 'fondo');
export const archivoConsumo = (home = os.homedir()) => path.join(home, '.local', 'share', 'orquestar-agentes', 'consumo.jsonl');

const leer = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return undefined; } };

export function procesoVivo(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

export function leerConsumo(archivo: string, desde: number): Consumo[] {
  const texto = leer(archivo);
  if (!texto) return [];
  const filas: Consumo[] = [];
  for (const linea of texto.split('\n')) {
    if (!linea.trim()) continue;
    try {
      const c = JSON.parse(linea) as Consumo;
      if (Date.parse(c.fecha) >= desde) filas.push(c);
    } catch { /* Línea rota. */ }
  }
  return filas;
}

export function leerTareas(dir: string, consumo: Consumo[], ahora = Date.now(), vivo = procesoVivo): Tarea[] {
  let nombres: string[] = [];
  try { nombres = fs.readdirSync(dir).filter(n => n.endsWith('.inicio')); } catch { return []; }
  const tareas: Tarea[] = [];
  for (const n of nombres) {
    const clave = n.slice(0, -'.inicio'.length);
    const base = path.join(dir, clave);
    const inicio = Number(leer(base + '.inicio')?.trim()) * 1000;
    if (!inicio || ahora - inicio > 24 * 3600_000) continue;
    const partes = clave.match(/^(.*)-([^-]+)$/);
    const repo = partes?.[1] ?? clave;
    const id = partes?.[2] ?? clave;
    const salida = leer(base + '.salida') ?? '';
    const lanzado = salida.match(/^Lanzando \S+ con (\S+) \((\S+)\)(?: desde (\S+?))?\.*$/m);
    const finTexto = leer(base + '.fin');
    const codigo = finTexto === undefined ? null : Number(finTexto.trim());
    let estado: Tarea['estado'];
    let fin = ahora;
    if (codigo !== null) {
      estado = codigo === 0 ? 'ok' : 'fallo';
      try { fin = fs.statSync(base + '.fin').mtimeMs; } catch { /* Sin fecha. */ }
    } else {
      const pid = Number(leer(base + '.pid')?.trim());
      estado = pid && vivo(pid) ? 'corriendo' : 'cortada';
    }
    const uso = consumo.filter(c => c.repo === repo && c.id === id && Date.parse(c.fecha) >= inicio).pop();
    const lineas = salida.split('\n').map(l => l.trim()).filter(Boolean);
    tareas.push({
      clave, repo, id, agente: lanzado?.[1] ?? null, modelo: lanzado?.[2] ?? null, base: lanzado?.[3] ?? null, estado, codigo, inicio,
      seg: Math.max(0, Math.round((fin - inicio) / 1000)),
      tokens: uso ? (uso.entrada ?? 0) + (uso.salida ?? 0) : null,
      ultimo: (lineas[lineas.length - 1] ?? '').slice(0, 200),
    });
  }
  return tareas.sort((a, b) => b.inicio - a.inicio).slice(0, 20);
}

export function resumenConsumo(consumo: Consumo[], desde: number): FilaConsumo[] {
  const porAgente = new Map<string, FilaConsumo>();
  for (const c of consumo) {
    if (Date.parse(c.fecha) < desde) continue;
    const agente = c.agente ?? '?';
    const fila = porAgente.get(agente) ?? { agente, tareas: 0, tokens: 0, seg: 0 };
    fila.tareas++;
    fila.tokens += (c.entrada ?? 0) + (c.salida ?? 0);
    fila.seg += c.seg ?? 0;
    porAgente.set(agente, fila);
  }
  return [...porAgente.values()].sort((a, b) => b.tokens - a.tokens);
}