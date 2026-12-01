# INV-T11 — Mapa de lo existente: multi-key OpenAI, perfiles de calidad y administrador de modelos

**Contexto:** el usuario quiere (a) varias keys de OpenAI/ChatGPT (gratis o de pago) sumadas con cambio automático por el router, (b) un módulo "Modelos" para elegir por proveedor modelo principal y secundarios con nivel de calidad y perfiles personalizados, (c) autoajuste por eficiencia.
**Archivos permitidos:** solo `docs/agentes/reportes/INV-T11.md` (no tocar código)
**Depende de:** nada
**Agente / modelo:** labcron · labcron/auto:balanced
**Modo:** lectura

## Objetivo

Investigar el código (server/, client/, shared/) y reportar, con rutas y líneas, qué YA existe y qué falta para:
1. Varias keys del mismo proveedor sumando cuota y rotando solas ante 429/sin saldo (cómo se elige la key, cooldown, estado).
2. Perfiles/modos de calidad: `auto:balanced|reliable|fast|smart|coding`, perfiles de cliente: cómo se definen y guardan.
3. Administrador de modelos: activar/desactivar, orden de fallback (FallbackPage, chain-manager), ranking, tabla de modelos.
4. Métricas por modelo/key (éxito, latencia, tokens, costo) y si hay precios por modelo.
Termina con: propuesta mínima por piezas (a, b, c) con archivos a tocar y riesgos, y si OpenAI ya es proveedor (y si Codex/ChatGPT por suscripción es posible o solo API key).

## Mínimo código (Ponytail)
Solo lectura; usa `rg` para buscar.

## Criterios de aceptación
- [ ] Reporte con las 4 secciones y la propuesta por piezas, con rutas de archivo.

## Reporte
`docs/agentes/reportes/INV-T11.md`
