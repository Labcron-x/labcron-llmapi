import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Tareas que el orquestador lanza con fondo.sh y su consumo (consumo.jsonl), para el panel del chat agente.
export type Tarea = {
  clave: string; repo: string; id: string; agente: string | null; modelo: string | null; base: string | null;
  estado: 'corriendo' | 'ok' | 'fallo' | 'cortada'; codigo: number | null; inicio: number; seg: number; tokens: number | null; ultimo: string;
};
export type Consumo = {
  fecha: string; repo: string; id: string; agente?: string; modelo?: string; tipo?: string;
  entrada?: number; cache?: number; salida?: number; seg?: number; codigo?: number;
};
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

// Tokens que de verdad se procesaron: la caché es contexto repetido que el proveedor no vuelve a cobrar.
export const tokensNuevos = (c: Consumo) => Math.max(0, (c.entrada ?? 0) - (c.cache ?? 0)) + (c.salida ?? 0);

// Última frase útil de la salida: sin encabezados, viñetas, bloques de código ni secciones vacías.
export function ultimaFrase(salida: string): string {
  const lineas = salida.split('\n').map(l => l.trim()).filter(Boolean);
  for (let i = lineas.length - 1; i >= 0; i--) {
    if (lineas[i].startsWith('```')) continue;
    const limpia = lineas[i].replace(/^[#>*\-+\d.)\s]+/, '').replace(/[*_`]/g, '').trim();
    if (limpia.length >= 12 && !/^(dudas|verificaci[oó]n|resumen|lint|tests?|build)\b.{0,20}$/i.test(limpia)) return limpia.slice(0, 200);
  }
  return '';
}

export function leerTareas(dir: string, consumo: Consumo[], ahora = Date.now(), vivo = procesoVivo): Tarea[] {
  let nombres: string[] = [];
  try { nombres = fs.readdirSync(dir).filter(n => n.endsWith('.inicio')); } catch { nombres = []; }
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
    tareas.push({
      clave, repo, id, agente: lanzado?.[1] ?? null, modelo: lanzado?.[2] ?? null, base: lanzado?.[3] ?? null, estado, codigo, inicio,
      seg: Math.max(0, Math.round((fin - inicio) / 1000)),
      tokens: uso ? tokensNuevos(uso) : null,
      ultimo: ultimaFrase(salida),
    });
  }
  // Las lanzadas con lanzar.sh (sin fondo) solo dejan su fila en consumo.jsonl: también se muestran.
  const vistas = new Set(tareas.map(t => `${t.repo}-${t.id}`));
  for (const c of consumo) {
    const clave = `${c.repo}-${c.id}`;
    const fin = Date.parse(c.fecha);
    if (c.tipo !== 'lanzar' || vistas.has(clave) || !fin || ahora - fin > 24 * 3600_000) continue;
    vistas.add(clave);
    tareas.push({
      clave, repo: c.repo, id: c.id, agente: c.agente ?? null, modelo: c.modelo ?? null, base: null,
      estado: c.codigo === undefined || c.codigo === 0 ? 'ok' : 'fallo', codigo: c.codigo ?? null,
      inicio: fin - (c.seg ?? 0) * 1000, seg: c.seg ?? 0, tokens: tokensNuevos(c), ultimo: '',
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
    fila.tokens += tokensNuevos(c);
    fila.seg += c.seg ?? 0;
    porAgente.set(agente, fila);
  }
  return [...porAgente.values()].sort((a, b) => b.tokens - a.tokens);
}