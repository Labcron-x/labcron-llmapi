## Strata monitor, default reasoning for Strata, a local agent for the orchestrator and model origin in the Playground / Monitor de Strata, razonamiento por defecto, agente local en el orquestador y origen de los modelos en el Entorno de pruebas

### What's changed
- **Strata monitor**: a new **Monitor** page in the menu (also **View monitor** on the Strata card) shows Strata while it works: what it is doing (reading the prompt or writing), progress, speed, graphics card use and the latest requests. Labcron reads it with its own key; the key never reaches the browser.
- **Strata card**:
  - It says **Start** when the pack is already on disk, and **Download and start** only when it still has to download.
  - While starting, a visible message and an animated bar show that the model is loading into memory.
  - **Default reasoning** (Off, Low — recommended, High): Labcron adds it to every request to Strata that does not ask for its own level. Low keeps answers thoughtful without spending minutes thinking on 8 GB cards; a request with its own `reasoning_effort` keeps it.
- **Orchestrator → Agent priority**:
  - New **local** agent: Strata straight from your graphics card, without the router, quota or internet. It comes off; turn it on to try it on small tasks.
  - **Reasoning** selector for the local agent (Off, Low — recommended, High, Very high).
- **Playground**: the model picker shows where each model runs (**Cloud**, **Local** or **Strata**), finds models by typing «strata», «local» or «cloud», and has quick filters with counts.

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- The local agent and the new watchdog come with the orchestrator skill (orquestador-labcron #15), which updates itself when a session starts. The watchdog no longer stops healthy agents that read text about quotas, and it does not stop the local agent while Strata is still making progress (limit: 120 min).
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Qué cambia
- **Monitor de Strata**: una página nueva **Monitor** en el menú (y **Ver monitor** en la tarjeta de Strata) muestra a Strata mientras trabaja: qué hace (leyendo el prompt o escribiendo), avance, velocidad, uso de la tarjeta gráfica y las últimas peticiones. Labcron lo lee con su propia clave; la clave nunca llega al navegador.
- **Tarjeta de Strata**:
  - Dice **Encender** cuando el paquete ya está en el disco, y **Descargar y encender** solo cuando falta descargarlo.
  - Al encender, un mensaje y una barra animada muestran que el modelo se está cargando en memoria.
  - **Razonamiento por defecto** (Apagado, Bajo — recomendado, Alto): Labcron lo agrega a cada petición a Strata que no pide un nivel propio. Bajo mantiene respuestas pensadas sin gastar minutos pensando en tarjetas de 8 GB; una petición con su propio `reasoning_effort` lo conserva.
- **Orquestador → Prioridad de agentes**:
  - Agente nuevo **local**: Strata directo desde tu tarjeta gráfica, sin router, cuota ni internet. Viene apagado; actívalo para probarlo en tareas chicas.
  - Selector de **Razonamiento** del agente local (Apagado, Bajo — recomendado, Alto, Muy alto).
- **Entorno de pruebas**: el selector de modelos muestra dónde corre cada uno (**Nube**, **Local** o **Strata**), los encuentra al escribir «strata», «local» o «nube» y tiene filtros rápidos con la cantidad de cada uno.

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- El agente local y el vigilante nuevo llegan con la skill del orquestador (orquestador-labcron #15), que se actualiza sola al iniciar sesión. El vigilante ya no corta agentes sanos que leen textos sobre cuotas, y no corta al agente local mientras Strata siga avanzando (tope: 120 min).
- Para actualizar una instalación: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). La app de escritorio se actualiza sola o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
