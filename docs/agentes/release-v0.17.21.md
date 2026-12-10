## Cleaner Start and Agent priority / Arranque y Prioridad de agentes más limpios

### What's changed
- **Agent priority** (Orchestrator): the **Local model** row no longer shows **Model: … + selector**. The model is chosen in the **Local model** card in Start, and the row shows **Engine: llama.cpp · model**. The other agents keep their selector.
- **Start**: removed the line **To get started: 1) … 2) … 3) …** under the page description.

### Notes
- The orchestrator skill (`Labcron-x/orquestador-labcron`) now uses **llama.cpp** as the **Local model** agent, not only Strata. It reads llama.cpp's real context even while the model is still loading, so OpenCode no longer gets stuck compacting. It updates itself at the start of the next orchestrator session.
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Prioridad de agentes** (Orquestador): la fila **Modelo local** ya no muestra **Modelo: … + selector**. El modelo se elige en la tarjeta **Modelo local** de Arranque, y la fila muestra **Motor: llama.cpp · modelo**. Los demás agentes conservan su selector.
- **Arranque**: se quitó la línea **Para empezar: 1) … 2) … 3) …** debajo de la descripción.

### Notas
- La skill del orquestador (`Labcron-x/orquestador-labcron`) ahora usa **llama.cpp** como agente **Modelo local**, no solo Strata. Lee el contexto real de llama.cpp aunque el modelo todavía esté cargando, así OpenCode ya no se queda compactando. Se actualiza sola al iniciar la siguiente sesión del orquestador.
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
