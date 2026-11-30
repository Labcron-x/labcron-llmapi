import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { listSkills, syncEcc, toggleSkill } from '../services/skills.js';

export const skillsRouter = Router();

const toggleSchema = z.object({
  tipo: z.enum(['skill', 'agente', 'comando']),
  nombre: z.string().min(1).max(200),
  activa: z.boolean(),
}).strict();

function fail(res: Response, err: unknown, fallbackStatus: number, fallbackMessage: string): void {
  const status = (err as { status?: number }).status ?? fallbackStatus;
  res.status(status).json({ error: { message: err instanceof Error ? err.message : fallbackMessage } });
}

skillsRouter.get('/', async (_req: Request, res: Response) => {
  try {
    res.json(await listSkills());
  } catch (err) {
    fail(res, err, 500, 'No se pudieron listar skills');
  }
});

skillsRouter.post('/toggle', async (req: Request, res: Response) => {
  const parsed = toggleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { message: parsed.error.issues.map((e) => e.message).join(', ') } });
    return;
  }
  try {
    const item = await toggleSkill(parsed.data.tipo, parsed.data.nombre, parsed.data.activa);
    res.json({ item });
  } catch (err) {
    fail(res, err, 500, 'No se pudo cambiar el estado');
  }
});

skillsRouter.post('/ecc/sync', async (_req: Request, res: Response) => {
  try {
    const ecc = await syncEcc();
    res.json({ ecc });
  } catch (err) {
    fail(res, err, 500, 'No se pudo sincronizar ECC');
  }
});
