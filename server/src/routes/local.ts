import { Router, type Response } from 'express';
import { z } from 'zod';
import path from 'node:path';
import { isLoopbackRequest } from '../lib/loopback.js';
import {
  actualizarAjustesLocal,
  apagarMotorLocal,
  borrarModeloLocal,
  buscarArchivosLocal,
  buscarRepositoriosLocal,
  descargarModeloLocal,
  encenderMotorLocal,
  getCatalogoLocal,
  getEstadoLocal,
  getModelosLocales,
  getServidorLocal,
  instalarMotorLocal,
  MotorSinInstalarError,
  nivelesRazonamientoLocal,
} from '../services/motor-local.js';
import { getRecomendadosLocal } from '../services/recomendados-locales.js';
import { leerMonitorPc } from '../services/monitor-pc.js';
import {
  actualizarAjustesStrata, actualizarStrata, apagarStrata, claveStrata, desinstalarModeloStrata, ClaveStrataRechazadaError, encenderStrata, getEstadoStrata, instalarStrata, leerMonitorStrata, nivelesRazonamientoStrata, revisarActualizacionesStrata, strataActivo,
} from '../services/motor-strata.js';

const forzarSchema = z.object({ forzar: z.string().optional() });

export const localRouter = Router();

const instalacion = z.object({ backend: z.string().optional() }).strict();
const idModelo = z.string().regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?::[A-Za-z0-9._-]+)?$/);
const ajustes = z.object({
  autoArranque: z.boolean().optional(),
  contexto: z.number().int().min(2048).max(131072).optional(),
  enRouter: z.boolean().optional(),
  carpeta: z.string().max(240).refine(ruta => path.isAbsolute(ruta) && !ruta.split(/[\\/]/).includes('..')).nullable().optional(),
  modelo: idModelo.optional(),
  razonamiento: z.enum(nivelesRazonamientoLocal).optional(),
}).strict();
const repoModelo = idModelo.refine(repo => !repo.includes(':') && repo.split('/').every(parte => parte !== '.' && parte !== '..'));
const textoBusqueda = z.string().trim().min(2).max(80);

function responderError(res: Response, status: number, message: string) {
  res.status(status).json({ error: { message } });
}

function errorMotor(res: Response, error: unknown) {
  if (error instanceof MotorSinInstalarError) return responderError(res, 409, error.message);
  throw error;
}

function errorExterno(res: Response, error: unknown) {
  responderError(res, 502, error instanceof Error ? error.message : String(error));
}

localRouter.use((req, res, next) => {
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && !isLoopbackRequest(req)) {
    return responderError(res, 403, 'Solo se puede gestionar desde la misma computadora donde corre Labcron.');
  }
  next();
});

localRouter.get('/estado', async (req, res) => {
  res.json(await getEstadoLocal(isLoopbackRequest(req)));
});

localRouter.get('/strata', async (_req, res) => res.json(await getEstadoStrata()));
localRouter.get('/strata/actualizaciones', async (_req, res) => {
  try { res.json(await revisarActualizacionesStrata()); }
  catch (error) { errorExterno(res, error); }
});
localRouter.post('/strata/actualizar', async (_req, res) => {
  try { actualizarStrata(); res.status(202).json(await getEstadoStrata()); }
  catch (error) { responderError(res, 409, error instanceof Error ? error.message : String(error)); }
});
localRouter.get('/strata/clave', (req, res) => {
  if (!isLoopbackRequest(req)) {
    return responderError(res, 403, 'Solo se puede gestionar desde la misma computadora donde corre Labcron.');
  }
  res.set('Cache-Control', 'no-store').json({ clave: claveStrata() });
});
localRouter.get('/pc', async (_req, res) => res.json(await leerMonitorPc()));
localRouter.get('/strata/monitor', async (_req, res) => {
  try { res.json(await leerMonitorStrata()); }
  catch (error) {
    responderError(res, 502, error instanceof ClaveStrataRechazadaError
      ? 'Strata rechazó la clave de Labcron.' : 'Strata no responde.');
  }
});
localRouter.post('/strata/instalar', async (_req, res) => {
  try { instalarStrata(); res.status(202).json(await getEstadoStrata()); }
  catch (error) { responderError(res, 409, error instanceof Error ? error.message : String(error)); }
});
localRouter.post('/strata/encender', async (_req, res) => {
  try { await encenderStrata(); res.status(202).json(await getEstadoStrata()); }
  catch (error) { responderError(res, 409, error instanceof Error ? error.message : String(error)); }
});
localRouter.post('/strata/apagar', async (_req, res) => { await apagarStrata(); res.json(await getEstadoStrata()); });
localRouter.delete('/strata/modelos/:familia', async (req, res) => {
  const familia = z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/).safeParse(req.params.familia);
  if (!familia.success) return responderError(res, 400, 'Modelo inválido.');
  const tamano = z.string().regex(/^[A-Za-z0-9_.-]{1,120}$/).optional().safeParse(req.query.tamano);
  if (!tamano.success) return responderError(res, 400, 'Tamaño inválido.');
  try { res.json(await desinstalarModeloStrata(familia.data, tamano.data)); }
  catch (error) { responderError(res, 409, error instanceof Error ? error.message : String(error)); }
});
localRouter.put('/strata/ajustes', async (req, res) => {
  const entrada = z.object({
    enRouter: z.boolean().optional(),
    puerto: z.number().int().min(1024).max(65535).optional(),
    modelo: z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/).optional(),
    paquete: z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/).optional(),
    carpeta: z.string().max(240).regex(/^[A-Za-z]:\\/).refine(ruta => !ruta.split(/[\\/]/).includes('..')).nullable().optional(),
    razonamiento: z.enum(nivelesRazonamientoStrata).optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return responderError(res, 400, 'Ajustes inválidos.');
  try { res.json(await actualizarAjustesStrata(entrada.data)); }
  catch (error) { responderError(res, 409, error instanceof Error ? error.message : String(error)); }
});

localRouter.post('/motor/instalar', async (req, res) => {
  const entrada = instalacion.safeParse(req.body === undefined ? {} : req.body);
  if (!entrada.success) return responderError(res, 400, 'Backend inválido para este sistema.');
  const resultado = await instalarMotorLocal(entrada.data.backend);
  if (resultado.status !== 202) return responderError(res, resultado.status, resultado.error);
  res.status(202).json({ tarea: resultado.tarea });
});

localRouter.post('/servidor/encender', async (_req, res) => {
  try {
    if (strataActivo()) await apagarStrata();
    await encenderMotorLocal();
    res.json({ servidor: getServidorLocal() });
  } catch (error) {
    errorMotor(res, error);
  }
});

localRouter.post('/servidor/apagar', async (_req, res) => {
  await apagarMotorLocal();
  res.json({ servidor: getServidorLocal() });
});

localRouter.put('/ajustes', async (req, res) => {
  const entrada = ajustes.safeParse(req.body);
  if (!entrada.success) return responderError(res, 400, 'Ajustes inválidos. El contexto debe ser un entero entre 2048 y 131072.');
  res.json(await actualizarAjustesLocal(entrada.data));
});

localRouter.get('/catalogo', async (_req, res) => {
  res.json({ modelos: await getCatalogoLocal() });
});

localRouter.get('/modelos', async (_req, res) => {
  try {
    res.json({ modelos: await getModelosLocales() });
  } catch (error) {
    errorExterno(res, error);
  }
});

localRouter.post('/modelos', async (req, res) => {
  const entrada = z.object({ id: idModelo }).strict().safeParse(req.body);
  if (!entrada.success) return responderError(res, 400, 'ID de modelo inválido.');
  try {
    await descargarModeloLocal(entrada.data.id);
    res.status(202).json({ ok: true });
  } catch (error) {
    errorMotor(res, error);
  }
});

localRouter.delete('/modelos', async (req, res) => {
  const entrada = idModelo.safeParse(req.query.id);
  if (!entrada.success) return responderError(res, 400, 'ID de modelo inválido.');
  try {
    if (!await borrarModeloLocal(entrada.data)) {
      return responderError(res, 409, getServidorLocal().error ?? 'No se pudo iniciar el servidor local.');
    }
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof MotorSinInstalarError) return errorMotor(res, error);
    errorExterno(res, error);
  }
});

localRouter.get('/buscar', async (req, res) => {
  const entrada = textoBusqueda.safeParse(req.query.q);
  if (!entrada.success) return responderError(res, 400, 'La búsqueda debe tener entre 2 y 80 caracteres.');
  try {
    res.json({ resultados: await buscarRepositoriosLocal(entrada.data) });
  } catch (error) {
    errorExterno(res, error);
  }
});

localRouter.get('/buscar/archivos', async (req, res) => {
  const entrada = repoModelo.safeParse(req.query.repo);
  if (!entrada.success) return responderError(res, 400, 'Repositorio inválido.');
  try {
    res.json({ opciones: await buscarArchivosLocal(entrada.data) });
  } catch (error) {
    errorExterno(res, error);
  }
});

localRouter.get('/recomendados', async (req, res) => {
  const entrada = forzarSchema.safeParse(req.query);
  try {
    const forzar = entrada.success && entrada.data.forzar === '1';
    const lista = await getRecomendadosLocal({ forzar });
    res.json(lista);
  } catch (error) {
    errorExterno(res, error);
  }
});
