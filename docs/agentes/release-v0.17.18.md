## Qwen4 and Unsloth picks for local models, «Local model» agent / Qwen4 y recomendados de Unsloth en Modelos Locales, agente «Modelo local»

### What's changed
- **Recommended by Unsloth** (Local Models): a new card with 15 GGUF models for llama.cpp, led by **Qwen4 35B-A3B** in four versions: Lightest, Balanced, High quality and Best quality. Labcron tags the version that runs best on your computer with **Best for your PC** and shows the graphics card and RAM it used to decide. **Tight fit** means it works if you close other heavy programs.
- **Qwen4 runs the way Unsloth recommends**: its ~20 GB engram stays on the SSD (mmap + lazy loading), with Unsloth's sampling settings, an 8-bit context cache and the built-in MTP layer for faster replies. Other models are unchanged.
- **MoE models on small graphics cards**: models that only use part of their weights per token (Qwen4, Qwen3.6 35B-A3B, Gemma 4 26B-A4B, Qwen3 Coder 30B-A3B, gpt-oss 20B, Nemotron 3.5 Lightning, Inkling 2 Mini) now count most of your RAM when Labcron checks whether they fit, because llama.cpp keeps their experts there. A 6-8 GB card with 16 GB of RAM can run Qwen4.
- **llama.cpp: installed is not on**: installing or removing a model no longer leaves llama.cpp running, installed models stay listed while the engine is off, and **Use in the Labcron LLM Router** starts off.
- **«Local model» in Agent priority** (Orchestrator): the sixth agent is now **Local model** and lists the models of the engine that is on (Strata or llama.cpp), starting with `local/auto`. The model chosen in the **Local model** card is saved on the server.
- **Update works again on older installs**: **Update** no longer stops on installs from before December 8 (a stray `.labcron-node` file blocked it).

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Using llama.cpp as the orchestrator's local agent needs the updated orquestador-labcron skill and a context of at least 32,768 tokens (Local Models › llama.cpp › Context).
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Recomendados por Unsloth** (Modelos Locales): tarjeta nueva con 15 modelos GGUF para llama.cpp, encabezada por **Qwen4 35B-A3B** en cuatro versiones: Liviana, Equilibrada, Alta calidad y Máxima calidad. Labcron marca con **Para tu PC** la versión que mejor corre en tu equipo y muestra la tarjeta gráfica y la RAM con que lo decidió. **Cabe justo** quiere decir que funciona si cierras otros programas pesados.
- **Qwen4 corre como recomienda Unsloth**: su engram de unos 20 GB se queda en el SSD (mmap y carga diferida), con el muestreo de Unsloth, caché de contexto de 8 bits y la capa MTP incluida para responder más rápido. Los demás modelos no cambian.
- **Modelos MoE en tarjetas chicas**: los modelos que usan solo una parte de sus pesos por palabra (Qwen4, Qwen3.6 35B-A3B, Gemma 4 26B-A4B, Qwen3 Coder 30B-A3B, gpt-oss 20B, Nemotron 3.5 Lightning, Inkling 2 Mini) ahora cuentan casi toda la RAM al ver si caben, porque llama.cpp deja ahí sus expertos. Una tarjeta de 6-8 GB con 16 GB de RAM puede correr Qwen4.
- **llama.cpp: instalado no es encendido**: instalar o borrar un modelo ya no deja llama.cpp encendido, los modelos instalados siguen en la lista con el motor apagado y **Usar en el Labcron LLM Router** empieza desactivado.
- **«Modelo local» en Prioridad de agentes** (Orquestador): el sexto agente ahora se llama **Modelo local** y lista los modelos del motor encendido (Strata o llama.cpp), empezando por `local/auto`. El modelo elegido en la tarjeta **Modelo local** se guarda en el servidor.
- **Actualizar vuelve a funcionar en instalaciones antiguas**: **Actualizar** ya no se detiene en instalaciones anteriores al 8 de diciembre (lo bloqueaba un archivo `.labcron-node` que no debía estar en el repositorio).

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para usar llama.cpp como agente local del orquestador hace falta la skill orquestador-labcron actualizada y un contexto de al menos 32 768 tokens (Modelos Locales › llama.cpp › Contexto).
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
