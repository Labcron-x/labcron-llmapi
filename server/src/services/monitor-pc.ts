// Monitor de la PC para Arranque: GPU, VRAM, temperatura, potencia, CPU y RAM siempre, esté o no encendido Strata.
// Velocidad, contexto y peticiones vienen de Strata cuando está encendido; las últimas 10 peticiones se guardan
// en memoria para seguir viéndolas después de apagarlo.
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { getDb } from '../db/index.js';
import { leerMonitorStrata, type MonitorStrata } from './motor-strata.js';

const ejecutar = promisify(execFile);
type StrataEncendido = Extract<MonitorStrata, { encendido: true }>;
type Peticion = StrataEncendido['peticiones'][number];

export type MonitorPc = {
  hardware: {
    gpu: string | null;
    gpuUso: number | null;
    vramUsadaMb: number | null;
    vramTotalMb: number | null;
    gpuTempC: number | null;
    gpuW: number | null;
    gpuWMax: number | null;
    cpuUso: number | null;
    ramUsadaMb: number | null;
    ramTotalMb: number;
  };
  historial: { gpuUso: number[]; tokS: number[]; routerTokS: number[] };
  // Velocidad de salida del router (todas sus respuestas exitosas, incluida Strata si pasa por él).
  router: { tokS: number | null };
  strata: { encendido: boolean; tokS: number | null; contexto: number | null };
  peticiones: Peticion[];
};

const MAX_HISTORIAL = 60;
const historialGpu: number[] = [];
let peticiones: Peticion[] = [];
let cpuAnterior: { ocupado: number; total: number } | null = null;

function tiemposCpu() {
  let ocupado = 0; let total = 0;
  for (const cpu of os.cpus()) {
    const { user, nice, sys, irq, idle } = cpu.times;
    ocupado += user + nice + sys + irq; total += user + nice + sys + irq + idle;
  }
  return { ocupado, total };
}

// Uso de CPU desde la consulta anterior (la primera vez, en una ventana corta de 200 ms).
async function usoCpu(): Promise<number | null> {
  if (!cpuAnterior) { cpuAnterior = tiemposCpu(); await new Promise(resolve => setTimeout(resolve, 200)); }
  const ahora = tiemposCpu();
  const total = ahora.total - cpuAnterior.total;
  const uso = total > 0 ? ((ahora.ocupado - cpuAnterior.ocupado) / total) * 100 : null;
  cpuAnterior = ahora;
  return uso === null ? null : Math.round(uso * 10) / 10;
}

const numero = (valor: string | undefined) => {
  const n = Number(valor);
  return valor !== undefined && valor.trim() !== '' && Number.isFinite(n) ? n : null;
};

async function leerGpu(): Promise<Omit<MonitorPc['hardware'], 'cpuUso' | 'ramUsadaMb' | 'ramTotalMb'>> {
  const vacio = { gpu: null, gpuUso: null, vramUsadaMb: null, vramTotalMb: null, gpuTempC: null, gpuW: null, gpuWMax: null };
  try {
    const { stdout } = await ejecutar('nvidia-smi', [
      '--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit',
      '--format=csv,noheader,nounits',
    ], { timeout: 3000, windowsHide: true });
    const [nombre, uso, usada, total, temp, vatios, limite] = stdout.trim().split(/\r?\n/)[0].split(',').map(v => v.trim());
    const w = numero(vatios);
    return {
      gpu: nombre || null, gpuUso: numero(uso), vramUsadaMb: numero(usada), vramTotalMb: numero(total),
      gpuTempC: numero(temp), gpuW: w === null ? null : Math.round(w * 10) / 10, gpuWMax: numero(limite),
    };
  } catch { return vacio; /* Sin NVIDIA o sin nvidia-smi: solo CPU y RAM. */ }
}

// t/s de salida de cada respuesta: tokens / tiempo generando (sin la espera al primer token, si se midió).
// Actual: promedio de las últimas 5 de los últimos 10 min; sin tráfico reciente, null.
export function velocidadRouter(): { tokS: number | null; historial: number[] } {
  const filas = getDb().prepare(`
    SELECT output_tokens AS salida, latency_ms AS total, ttfb_ms AS primero,
           created_at >= datetime('now', '-10 minutes') AS reciente
    FROM requests
    WHERE status = 'success' AND output_tokens > 0 AND latency_ms > 0
    ORDER BY id DESC LIMIT 30`).all() as { salida: number; total: number; primero: number | null; reciente: number }[];
  const velocidad = (f: typeof filas[number]) => {
    const ms = f.primero !== null && f.total - f.primero > 0 ? f.total - f.primero : f.total;
    return Math.round((f.salida / (ms / 1000)) * 10) / 10;
  };
  const recientes = filas.filter(f => f.reciente).slice(0, 5).map(velocidad);
  return {
    tokS: recientes.length ? Math.round((recientes.reduce((a, b) => a + b, 0) / recientes.length) * 10) / 10 : null,
    historial: filas.map(velocidad).reverse(),
  };
}

export async function leerMonitorPc(): Promise<MonitorPc> {
  const [gpu, cpuUso, strata] = await Promise.all([
    leerGpu(),
    usoCpu(),
    leerMonitorStrata().catch((): MonitorStrata => ({ encendido: false })),
  ]);
  if (gpu.gpuUso !== null) {
    historialGpu.push(gpu.gpuUso);
    if (historialGpu.length > MAX_HISTORIAL) historialGpu.shift();
  }
  let tokS: number | null = null;
  let contexto: number | null = null;
  let historialTokS: number[] = [];
  if (strata.encendido) {
    // Las de Strata primero; completa hasta 10 con las anteriores (por ejemplo, de antes de reiniciarlo).
    const ids = new Set(strata.peticiones.map(p => p.id));
    peticiones = [...strata.peticiones, ...peticiones.filter(p => !ids.has(p.id))].slice(0, 10);
    tokS = strata.vivo.tokS;
    historialTokS = strata.historial.tokS;
    const { vivo, modelo } = strata;
    if ((vivo.estado === 'reading' || vivo.estado === 'generating') && vivo.promptTotal !== null && modelo.contextoMax > 0) {
      contexto = Math.round(((vivo.promptTotal + (vivo.generados ?? 0)) / modelo.contextoMax) * 1000) / 10;
    }
  }
  const ramTotalMb = Math.round(os.totalmem() / 1048576);
  let router: ReturnType<typeof velocidadRouter> = { tokS: null, historial: [] };
  try { router = velocidadRouter(); } catch { /* Sin base de datos: sin velocidad del router. */ }
  return {
    hardware: { ...gpu, cpuUso, ramUsadaMb: ramTotalMb - Math.round(os.freemem() / 1048576), ramTotalMb },
    historial: { gpuUso: [...historialGpu], tokS: historialTokS, routerTokS: router.historial },
    router: { tokS: router.tokS },
    strata: { encendido: strata.encendido, tokS, contexto },
    peticiones,
  };
}
