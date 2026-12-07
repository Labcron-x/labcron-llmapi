## Strata engine for Qwen4-35B-A3B in Local models, and a Default ranked by real capability / Motor Strata para Qwen4-35B-A3B en Modelos locales y un Default ordenado por capacidad real

### What's changed
- **Strata · Qwen4-35B-A3B** (Local models, Windows x64): a new card installs [Strata](https://github.com/Niko1221/Strata) (MIT) without admin rights and runs Qwen4-35B-A3B (35B MoE) on graphics cards from 6 GB. Pick a pack (**Compact**, **Balanced** or **Ultra**); the card marks the one recommended for your PC and whether it fits.
  - Labcron picks a drive with enough room by itself (download plus 8 GB), or you choose the folder. It warns before downloading when no drive has room.
  - Real download progress ("Downloading X of Y GB") with a **Cancel** button. The first download is 23–40 GB and can take hours; it only fails if nothing moves for 20 minutes.
  - When it is on, the model shows up in Labcron like any other: `/v1/models`, profiles, `auto` and the labcron agent's model list in Agent priority. Optional **Start with Labcron**.
  - llama.cpp is stopped first, because one card cannot hold both.
- **Recommended for agents** (Local models): a list of recent GGUF models with tool calling, refreshed every day from Hugging Face (ggml-org, unsloth, bartowski), with fit and download status for your PC. **Update now** refreshes it on demand.
- **Monthly token budget**: the word "Tokens" now sits next to the big number.
- **Default profile ranked by capability**: 50% Labcron's own test (24 questions, blind judge, **Evaluate models now** button), 30% public benchmarks (LMArena, LiveBench) and 20% reliability, only for providers with an active key. It recalculates every 6 hours and when keys or the catalog change. Running out of quota no longer counts against a model's reliability.
- **Setup assistant**: "By profile (Ranking)" comes first and "Labcron Adaptive AI" second, both recommended. The Default profile is shown as "Ranking".

### Notes
- One additive database migration (`evaluaciones_modelos`); it runs by itself on start. The npm package `labcron` (CLI) is unchanged.
- Strata is opt-in: nothing is downloaded until you press **Install Strata**. Only Windows x64 for now. Labcron reads graphics memory from NVIDIA cards.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Qué cambia
- **Strata · Qwen4-35B-A3B** (Modelos locales, Windows x64): una tarjeta nueva instala [Strata](https://github.com/Niko1221/Strata) (MIT) sin permisos de administrador y corre Qwen4-35B-A3B (35B, MoE) en tarjetas gráficas desde 6 GB. Elige un paquete (**Compact**, **Balanced** o **Ultra**); la tarjeta marca el recomendado para tu PC y si cabe.
  - Labcron elige solo un disco con espacio (la descarga más 8 GB), o eliges tú la carpeta. Avisa antes de descargar si ningún disco alcanza.
  - Avance real de la descarga («Descargando X de Y GB») con botón **Cancelar**. La primera descarga es de 23 a 40 GB y puede tardar horas; solo falla si nada avanza en 20 minutos.
  - Encendido, el modelo aparece en Labcron como cualquier otro: `/v1/models`, perfiles, `auto` y la lista de modelos del agente labcron en Prioridad de agentes. Opción **Arrancar con Labcron**.
  - Primero se apaga llama.cpp, porque la tarjeta no alcanza para los dos.
- **Recomendados para agentes** (Modelos locales): lista de modelos GGUF recientes con herramientas, actualizada cada día desde Hugging Face (ggml-org, unsloth, bartowski), con encaje y estado de descarga para tu PC. **Actualizar ahora** la refresca al momento.
- **Presupuesto mensual de tokens**: la palabra «Tokens» va junto al número grande.
- **Perfil Default ordenado por capacidad**: 50 % prueba propia de Labcron (24 preguntas, juez ciego, botón **Evaluar modelos ahora**), 30 % benchmarks públicos (LMArena, LiveBench) y 20 % fiabilidad, solo con proveedores con key activa. Se recalcula cada 6 horas y al cambiar keys o el catálogo. Agotar la cuota ya no resta fiabilidad al modelo.
- **Asistente de configuración**: «Por perfil (Ranking)» va primero y «Labcron IA Adaptativo» segundo, los dos recomendados. El perfil Default se muestra como «Ranking».

### Notas
- Una migración de base de datos que solo agrega (`evaluaciones_modelos`); corre sola al arrancar. El paquete npm `labcron` (CLI) no cambia.
- Strata es opcional: no se descarga nada hasta pulsar **Instalar Strata**. Por ahora solo Windows x64. Labcron lee la memoria de video de tarjetas NVIDIA.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
