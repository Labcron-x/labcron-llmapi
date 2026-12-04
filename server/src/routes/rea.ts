import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  analyzeReaPath,
  connectReaAgent,
  getReaAgents,
  getReaMcpSetting,
  getReaStatus,
  setReaMcpEnabled,
  startReaBuild,
} from '../services/rea.js';

export const reaRouter = Router();

const analyzeSchema = z.object({
  path: z.string().min(1).max(8192),
}).strict();

const mcpSchema = z.object({
  enabled: z.boolean(),
}).strict();

reaRouter.get('/status', async (_req: Request, res: Response) => {
  res.json(await getReaStatus());
});

reaRouter.post('/build', async (_req: Request, res: Response) => {
  const result = await startReaBuild();
  if (!result.started && result.reason === 'running') {
    res.status(409).json({ error: { message: 'La compilación de REA ya está en curso.', type: 'conflict' }, state: result.state });
    return;
  }
  if (!result.started && result.reason === 'not-vendored') {
    res.status(400).json({ error: { message: 'REA no está copiado en vendor/rea.', type: 'invalid_request_error' }, state: result.state });
    return;
  }
  res.status(202).json(result.state);
});

reaRouter.get('/agents', async (_req: Request, res: Response) => {
  res.json(await getReaAgents());
});

reaRouter.post('/agents/:id/connect', async (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const result = await connectReaAgent(id ?? '');
  res.status(result.status).json(result.body);
});

reaRouter.post('/analyze', async (req: Request, res: Response) => {
  const parsed = analyzeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        message: `Cuerpo inválido: ${parsed.error.issues.map((issue) => issue.message).join(', ')}`,
        type: 'invalid_request_error',
      },
    });
    return;
  }
  const result = await analyzeReaPath(parsed.data.path);
  res.status(result.status).json(result.body);
});

reaRouter.get('/mcp', (_req: Request, res: Response) => {
  res.json(getReaMcpSetting());
});

reaRouter.put('/mcp', (req: Request, res: Response) => {
  const parsed = mcpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        message: `Cuerpo inválido: ${parsed.error.issues.map((issue) => issue.message).join(', ')}`,
        type: 'invalid_request_error',
      },
    });
    return;
  }
  res.json(setReaMcpEnabled(parsed.data.enabled));
});
