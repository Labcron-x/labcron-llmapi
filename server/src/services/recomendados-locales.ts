import os from 'node:os';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import {
  buscarArchivosLocal, getCatalogoLocal, getModelosLocales,
  detectarHardware, memoriaUtilizableLocal, calcularEncaje, idLlamaCpp,
} from './motor-local.js';
import type { FitLevel } from './motor-local.js';

export type ModeloRecomendadoSinEncaje = {
  id: string;
  nombre: string;
  repo: string;
  quant: string;
  tamanoMb: number;
  ramMinMb: number;
  contexto: number | null;
  vision: boolean;
  herramientas: true;
  descargas: number;
  likes: number;
  publicado: string;
  nuevo: boolean;
};

export type ModeloRecomendado = ModeloRecomendadoSinEncaje & {
  encaja: FitLevel;
  estado: 'no' | 'descargando' | 'incompleto' | 'descargado' | 'cargado' | 'error';
  progreso: number | null;
  error: string | null;
};

export type ListaRecomendados = {
  fecha: string | null;
  modelos: ModeloRecomendado[];
};

type CacheRecomendados = { fecha: string | null; modelos: ModeloRecomendadoSinEncaje[] };

const autores = ['ggml-org', 'unsloth', 'bartowski'] as const;
const quantsPreferidos = ['Q4_K_M', 'Q4_0', 'MXFP4', 'IQ4_NL'] as const;
const cachePath = () => path.join(os.homedir(), '.labcron', 'motor-local', 'recomendados.json');
let cache: CacheRecomendados = { fecha: null, modelos: [] };
let cacheCargada: Promise<void> | null = null;
let promesaRenovacion: Promise<CacheRecomendados> | null = null;

function extraerRepoBase(repoCompleto: string): string {
  return (repoCompleto.split('/').at(-1) ?? '').replace(/-GGUF$/i, '').toLowerCase();
}

function esNueva(publicado: string): boolean {
  return Date.now() - new Date(publicado).getTime() < 30 * 24 * 60 * 60 * 1000;
}

async function cargarCache(): Promise<void> {
  try {
    const datos = await readFile(cachePath(), 'utf8');
    const guardada = JSON.parse(datos) as CacheRecomendados;
    if (guardada && Array.isArray(guardada.modelos)) {
      cache = { fecha: guardada.fecha ?? null, modelos: guardada.modelos.map(modelo => soloDatosRecomendados(modelo)) };
    }
  } catch {
    // Sin archivo de caché se empieza con una lista vacía.
  }
}

async function guardarCache(lista: CacheRecomendados): Promise<void> {
  const dir = path.dirname(cachePath());
  await mkdir(dir, { recursive: true });
  await writeFile(cachePath(), JSON.stringify(lista, null, 2), 'utf8');
}

function soloDatosRecomendados(modelo: ModeloRecomendadoSinEncaje): ModeloRecomendadoSinEncaje {
  return {
    id: idLlamaCpp(modelo.id),
    nombre: modelo.nombre,
    repo: modelo.repo,
    quant: modelo.quant,
    tamanoMb: modelo.tamanoMb,
    ramMinMb: modelo.ramMinMb,
    contexto: modelo.contexto,
    vision: modelo.vision,
    herramientas: modelo.herramientas,
    descargas: modelo.descargas,
    likes: modelo.likes,
    publicado: modelo.publicado,
    nuevo: modelo.nuevo,
  };
}

async function enriquecerLista(lista: CacheRecomendados): Promise<ListaRecomendados> {
  const [hardware, modelosLocales] = await Promise.all([detectarHardware(), getModelosLocales()]);
  const memoriaUtilizableMb = memoriaUtilizableLocal(hardware);
  const estadosLocales = new Map(modelosLocales.map(modelo => [modelo.id.toLowerCase(), modelo]));
  return {
    fecha: lista.fecha,
    modelos: lista.modelos.map(modelo => {
      const local = estadosLocales.get(modelo.id.toLowerCase());
      return {
        ...modelo,
        encaja: calcularEncaje(modelo.ramMinMb, memoriaUtilizableMb),
        estado: local?.estado ?? 'no',
        progreso: local?.progreso ?? null,
        error: local?.error ?? null,
      };
    }),
  };
}

type ModeloHF = {
  id: string;
  createdAt?: string;
  created_at?: string;
  downloads?: number;
  likes?: number;
  trendingScore?: number;
  pipeline_tag?: string;
  gguf?: { chat_template?: string; context_length?: number };
  siblings?: { rfilename: string }[];
};

type Candidato = { modelo: ModeloRecomendadoSinEncaje; trendingScore: number | undefined; autor: string };

function ordenarCandidatos(a: Candidato, b: Candidato): number {
  const puntajeA = a.trendingScore ?? a.modelo.descargas;
  const puntajeB = b.trendingScore ?? b.modelo.descargas;
  return puntajeB - puntajeA;
}

async function obtenerModelosHF(): Promise<ModeloRecomendadoSinEncaje[]> {
  const catalogo = await getCatalogoLocal();
  const idsCatalogoBase = new Set(catalogo.map(modelo => extraerRepoBase(modelo.id.split(':')[0])));
  const candidatos: Candidato[] = [];
  let consultasExitosas = 0;
  let consultasFallidas = 0;

  for (const autor of autores) {
    const params = new URLSearchParams({
      author: autor,
      filter: 'gguf',
      sort: 'trendingScore',
      direction: '-1',
      limit: '30',
    });
    for (const campo of ['createdAt', 'downloads', 'likes', 'pipeline_tag', 'gguf', 'trendingScore']) {
      params.append('expand[]', campo);
    }

    let respuesta: Response;
    try {
      respuesta = await fetch(`https://huggingface.co/api/models?${params}`, { signal: AbortSignal.timeout(15_000) });
      if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    } catch (error) {
      consultasFallidas++;
      console.warn(`[recomendados] Error al consultar ${autor}:`, error instanceof Error ? error.message : String(error));
      continue;
    }

    let datos: ModeloHF[];
    try {
      datos = await respuesta.json() as ModeloHF[];
      consultasExitosas++;
    } catch (error) {
      consultasFallidas++;
      console.warn(`[recomendados] Respuesta inválida de ${autor}:`, error instanceof Error ? error.message : String(error));
      continue;
    }

    for (const item of datos) {
      if (item.pipeline_tag !== 'text-generation' && item.pipeline_tag !== 'image-text-to-text') continue;
      if (!item.gguf?.chat_template?.toLowerCase().includes('tools')) continue;
      if (!item.id.startsWith(`${autor}/`)) continue;
      if (!/-GGUF$/i.test(item.id.split('/').at(-1) ?? '')) continue;

      const base = extraerRepoBase(item.id);
      if (idsCatalogoBase.has(base)) continue;

      const fechaCruda = item.createdAt ?? item.created_at;
      const fecha = fechaCruda ? new Date(fechaCruda) : null;
      if (!fecha || Number.isNaN(fecha.getTime())) continue;
      const haceUnAno = Date.now() - 365 * 24 * 60 * 60 * 1000;
      if (fecha.getTime() < haceUnAno) continue;
      const publicado = fecha.toISOString();

      let opciones;
      try {
        opciones = await buscarArchivosLocal(item.id);
      } catch {
        continue;
      }
      const opcionPorQuant = new Map(opciones.map(opcion => [opcion.quant.toUpperCase(), opcion]));
      const quant = quantsPreferidos.find(preferido => opcionPorQuant.has(preferido));
      if (!quant) continue;
      const opcion = opcionPorQuant.get(quant)!;
      if (opcion.tamanoMb > 40000) continue;

      candidatos.push({
        autor,
        trendingScore: item.trendingScore,
        modelo: {
          id: `${item.id}:${quant}`,
          nombre: item.id.split('/').at(-1)?.replace(/-GGUF$/i, '') ?? item.id,
          repo: item.id,
          quant,
          tamanoMb: opcion.tamanoMb,
          ramMinMb: opcion.tamanoMb + 1200,
          contexto: item.gguf.context_length ?? null,
          vision: item.pipeline_tag === 'image-text-to-text' || Boolean(item.siblings?.some(archivo => /mmproj/i.test(archivo.rfilename))),
          herramientas: true,
          descargas: item.downloads ?? 0,
          likes: item.likes ?? 0,
          publicado,
          nuevo: esNueva(publicado),
        },
      });
    }
  }

  if (consultasExitosas === 0 || consultasFallidas > 0) throw new Error('No se pudo consultar Hugging Face.');

  const preferenciaAutor = new Map<string, number>(autores.map((autor, indice) => [autor, indice]));
  const porRepoBase = new Map<string, Candidato[]>();
  for (const candidato of candidatos) {
    const base = extraerRepoBase(candidato.modelo.repo);
    const lista = porRepoBase.get(base) ?? [];
    lista.push(candidato);
    porRepoBase.set(base, lista);
  }

  const elegidos = [...porRepoBase.values()].map(grupo => {
    grupo.sort((a, b) => (preferenciaAutor.get(a.autor) ?? Infinity) - (preferenciaAutor.get(b.autor) ?? Infinity));
    return grupo[0];
  });
  elegidos.sort(ordenarCandidatos);
  return elegidos.slice(0, 12).map(candidato => candidato.modelo);
}

async function renovarInterno(): Promise<CacheRecomendados> {
  try {
    const nuevosSinEncaje = await obtenerModelosHF();
    cache = { fecha: new Date().toISOString(), modelos: nuevosSinEncaje.map(soloDatosRecomendados) };
    await guardarCache(cache);
  } catch (error) {
    console.warn('[recomendados] Error al renovar:', error instanceof Error ? error.message : String(error));
  } finally {
    promesaRenovacion = null;
  }
  return cache;
}

export async function getRecomendadosLocal(opciones?: { forzar?: boolean }): Promise<ListaRecomendados> {
  cacheCargada ??= cargarCache();
  await cacheCargada;

  const forzar = opciones?.forzar ?? false;
  const hace24h = Date.now() - 24 * 60 * 60 * 1000;
  if (cache.fecha && new Date(cache.fecha).getTime() > hace24h && !forzar) return enriquecerLista(cache);

  if (!promesaRenovacion) promesaRenovacion = renovarInterno();
  const lista = forzar ? await promesaRenovacion : cache;
  return enriquecerLista(lista);
}
