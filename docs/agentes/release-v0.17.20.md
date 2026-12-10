## llama.cpp: installed Unsloth models, speed meter, automatic «Local model» and default reasoning / llama.cpp: modelos de Unsloth reconocidos, medidor de velocidad, «Modelo local» automático y razonamiento por defecto

### What's changed
- **Unsloth models are recognized once installed**: Labcron now names models the same way llama.cpp does (without «UD-»), so a downloaded Unsloth model shows as **Installed**, gets its own options (Qwen4: engram on the SSD and MTP) and can be picked. The UD version is still shown next to the name, for example **Qwen4 35B · Best quality (UD-Q4_K_XL)**. A model already chosen with the old name is migrated automatically.
- **Local model card** (Start › Local model › llama.cpp): each model shows its version next to the name, and the **Best for your PC** chip now marks the same version as Local Models (it used to mark the smallest model).
- **Default reasoning for llama.cpp** in that card: **Low (recommended)**, **Medium** or **High** (a thinking budget of 1,024 tokens, 4,096 tokens or unlimited). It applies without restarting llama.cpp; the model reloads on its next request.
- **llama.cpp speed meter** (monitor, **Speed** card): Router on top and, below, **Strata | llama.cpp** side by side, each with its live tokens per second.
- **Local model turns on with llama.cpp** (Orchestrator › Agent priority): when llama.cpp is on, **Local model** is activated with the model chosen in the Start card and shows **Engine: llama.cpp · model**. When llama.cpp is turned off, the agent goes back to how it was.
- **Agent priority** no longer has a **Reasoning** selector for Local model; the agent with Strata uses Strata's **Default reasoning**.

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Los modelos de Unsloth se reconocen al instalarlos**: Labcron ahora nombra los modelos igual que llama.cpp (sin «UD-»), así que un modelo de Unsloth descargado aparece **Instalado**, recibe sus opciones (Qwen4: engram en el SSD y MTP) y se puede elegir. La versión UD se sigue viendo junto al nombre, por ejemplo **Qwen4 35B · Máxima calidad (UD-Q4_K_XL)**. Un modelo ya elegido con el nombre anterior se migra solo.
- **Tarjeta Modelo local** (Arranque › Modelo local › llama.cpp): cada modelo muestra su versión junto al nombre, y el chip **Para tu PC** ahora marca la misma versión que Modelos Locales (antes marcaba el modelo más chico).
- **Razonamiento por defecto de llama.cpp** en esa tarjeta: **Bajo (recomendado)**, **Medio** o **Alto** (un tope para pensar de 1 024 tokens, 4 096 tokens o sin límite). Se aplica sin reiniciar llama.cpp; el modelo se recarga en su siguiente pedido.
- **Medidor de velocidad de llama.cpp** (monitor, tarjeta **Velocidad**): el Router arriba y, debajo, **Strata | llama.cpp** lado a lado, cada uno con sus tokens por segundo en vivo.
- **«Modelo local» se activa con llama.cpp** (Orquestador › Prioridad de agentes): al encender llama.cpp, **Modelo local** se activa con el modelo elegido en la tarjeta de Arranque y muestra **Motor: llama.cpp · modelo**. Al apagar llama.cpp, el agente vuelve a como estaba.
- **Prioridad de agentes** ya no tiene el selector **Razonamiento** en Modelo local; el agente con Strata usa el **Razonamiento por defecto** de Strata.

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
