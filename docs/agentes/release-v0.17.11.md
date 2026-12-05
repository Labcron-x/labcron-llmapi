## Panel tab reads "Labcron · LLM Router" with the Labcron logo / La pestaña del panel dice «Labcron · LLM Router» con el logo de Labcron

### What's changed
- **Tab title**: the panel's browser tab now reads "Labcron · LLM Router" (no more "Unified"). The unified key feature inside the panel keeps its name.
- **Tab icon**: the favicon and the home-screen icon are now the Labcron logo instead of the generic icon.
- **Windows installer** (in the `orquestador-labcron` repo): reinstalling over an existing setup no longer asks you to configure the API key again when the saved key already works. It only lists what is missing: start the router, add provider keys in the panel, or copy the key again if the router rejects it. New installs still see every step. The **Labcron** shortcut now uses the Labcron logo.

### Notes
- No database migrations. The server and the npm package `labcron` (CLI) are unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Qué cambia
- **Título de la pestaña**: la pestaña del panel ahora dice «Labcron · LLM Router» (sin «Unified»). La función «clave unificada» del panel conserva su nombre.
- **Ícono de la pestaña**: el favicon y el ícono de pantalla de inicio son ahora el logo de Labcron en lugar del ícono genérico.
- **Instalador para Windows** (en el repo `orquestador-labcron`): al reinstalar sobre una instalación anterior ya no pide configurar la API key de nuevo si la clave guardada funciona. Solo muestra lo que falta: arrancar el router, agregar keys de proveedores en el panel o copiar otra vez la clave si el router la rechaza. Una instalación nueva sigue viendo todos los pasos. El acceso **Labcron** usa ahora el logo de Labcron.

### Notas
- Sin migraciones de base de datos. El servidor y el paquete npm `labcron` (CLI) no cambian.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
