# Estado de la orquestación

**Retomar:** `/orquestar-agentes Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.`

## Notas del proyecto

- Monorepo npm (workspaces `shared`, `server`, `client`, `cli`; `desktop/` aparte, con Electron). Node 20-24
  (better-sqlite3 no acepta 25+).
- Instalar en un worktree: `npm ci` (estándar).
- Verificar (cambios en el panel): `npm run test -w client`, `npm run lint -w client`, `npm run build -w client`.
  Servidor: `npm run test -w server`, `npm run lint -w server`. Todo: `npm test`, `npm run build`.
- Rama base de los lotes: `main`.
- Carpetas que los agentes no tocan: `.env`, `server/data/`, `node_modules/`, `*/dist/`, `desktop/` salvo que la tarea lo pida.
- Integración: merge local en `main`; push solo si el usuario lo pide. Esta instalación es la que corre el router
  (`~/labcron-llmapi`): tras integrar un cambio del panel, `npm run build -w client` para que se vea en
  http://localhost:3001.

## Tablero

| ID | Tarea | Agente | Modelo | Estado |
|---|---|---|---|---|
| T01 | Quitar la sección "Inicio rápido" de /agents | opencode (agy sin cuota) | opencode/big-pickle | Hecha |
| T02 | CLI `freellmapi` → `labcron` (paquete, bin, textos, panel) | codex | @high | Hecha |
| T03 | Documentación: `npx freellmapi` → `npx labcron` | opencode | opencode/big-pickle | Hecha |

Estados: Pendiente → En curso → En validación → Hecha / Devuelta (motivo).

- `npm run lint -w client` ya fallaba en `main` antes de T01 (38 problemas en otros archivos): compara contra esa base.
- `npm run test -w cli` ya fallaba en `main` antes de T02 (2 pruebas: golden de setup-zero y sync de agent-tools.json).
- agy sin cuota individual hasta ~2026-12-03; mientras tanto, código y UI a `opencode` / `labcron`.

## Siguiente paso

1. Usuario: publicar el CLI en npm (`npm login` y `npm publish -w cli --access public`) para que `npx labcron` funcione en cualquier PC. Push de `main` solo si lo pide.
2. Pendiente de decisión: quitar el botón `setup-claude` de la tarjeta de Claude Code en /agents.
