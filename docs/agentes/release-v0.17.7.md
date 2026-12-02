## Two new free providers and an honest Codex meter / Dos proveedores gratis nuevos y un medidor de Codex que dice la verdad

### What's changed
- **Vercel AI Gateway** (new provider): one key for hundreds of models, with **$5 of free credit every 30 days** on a subset of models. Keys are checked on Vercel's credits endpoint, so a fake key turns **Invalid** without spending tokens.
- **MegaNova AI** (new provider): a free daily quota on its small models (Manta, GLM-4.7-Flash, Mistral Small 3.2…), no card. Keys are checked with the one-token probe.
- Both appear in `/keys` → **Providers** (Free list) with a "Get key" link; fetch and pick their models with **Discover models**, as with LongCat and SiliconFlow.
- **Codex meter** (`/orquestador`): it used to show "No data" whenever the latest Codex session had no subscription limits (for example a session cut short for lack of credits). It now shows the limits from the latest session that has them, with the time they were read, and a red notice when Codex is blocked — e.g. "Codex is out of credits: your user ran out of credits in the ChatGPT workspace".

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Qué cambia
- **Vercel AI Gateway** (proveedor nuevo): una sola key para cientos de modelos, con **$5 de crédito gratis cada 30 días** en una parte de sus modelos. La key se comprueba en el endpoint de créditos de Vercel, así que una key falsa queda **Inválida** sin gastar tokens.
- **MegaNova AI** (proveedor nuevo): cuota diaria gratis en sus modelos chicos (Manta, GLM-4.7-Flash, Mistral Small 3.2…), sin tarjeta. La key se comprueba con la prueba de 1 token.
- Los dos aparecen en `/keys` → **Proveedores** (lista Free) con su enlace "Sacar key"; sus modelos se traen y eligen con **Descubrir modelos**, como en LongCat y SiliconFlow.
- **Medidor de Codex** (`/orquestador`): antes decía "Sin dato" cada vez que la última sesión de Codex no traía límites (por ejemplo, una sesión cortada por falta de créditos). Ahora muestra los límites de la última sesión que los tiene, con la hora de la lectura, y un aviso rojo cuando Codex está bloqueado, por ejemplo "Codex sin créditos: se acabaron los créditos de tu usuario en el espacio de trabajo de ChatGPT".

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
