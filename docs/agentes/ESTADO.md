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
| T04 | CLI: arreglar 2 pruebas + cli-release.yml a `labcron` | codex | @high | Hecha |
| T05 | Servidor: prueba Git Bash de update.test.ts en CI (Linux) | codex | @high | Hecha |
| T06 | Docker: nombre de imagen en minúsculas | opencode | opencode/big-pickle | Hecha |
| T07 | Clave unificada con prefijo `labcron-` (servidor + redacción) | codex | @high | Hecha |
| T08 | Documentación: ejemplos de clave `labcron-` | opencode → gemini-cli → codex | opencode/big-pickle | Hecha |
| T09 | Volver a mostrar "Inicio rápido" en /agents con `npx labcron` (revierte T01) | Claude (git revert) | - | Hecha |

Estados: Pendiente → En curso → En validación → Hecha / Devuelta (motivo).

- `npm run lint -w client` ya fallaba en `main` antes de T01 (38 problemas en otros archivos): compara contra esa base.
- agy sin cuota individual hasta ~2026-12-03; mientras tanto, código y UI a `opencode` / `labcron`.

## Siguiente paso

1. Router con código viejo: el proceso node PID 47600 (puerto 3001) se arrancó como admin y no se puede detener desde aquí; el usuario lo detiene, luego `labcron-llm.sh iniciar` (servidor ya compilado con T07) y el usuario regenera su clave en Keys (saldrá `labcron-`). Esperando también `npm login`. Orden: publicar `labcron@0.8.4` a mano (`npm publish -w cli --access public` en ~/labcron-llmapi) y DESPUÉS push de `main` (pedido por el usuario): así cli-release ve la versión publicada y no intenta publicar sin Trusted Publisher. Vigilar CI, Docker y cli-release con esperar-gh.sh.
2. Después: el usuario configura Trusted Publisher en npmjs.com para `labcron` (Labcron-x / labcron-llmapi / cli-release.yml).
3. El botón `setup-claude` de la tarjeta de Claude Code se queda (decisión del usuario).
