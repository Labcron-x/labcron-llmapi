import { createRequire } from 'node:module';
import { Router } from 'express';
import type Catalog from '../data/proveedores-catalogo.json';

const catalog: typeof Catalog = createRequire(import.meta.url)('../data/proveedores-catalogo.json');

export const modelConfigRouter = Router();

modelConfigRouter.get('/', (_req, res) => {
  res.json(catalog);
});
