## REA's MCP switch now really turns off, and an updated README / El interruptor MCP de REA ahora apaga de verdad, y README al día

### What's changed
- **REA MCP switch** (`/rea`): turning it off now stops the REA process right away. Before, the process kept running until the router restarted, because it was only stopped on the next request to `/mcp`.
- **Clearer REA status**: with the switch on and no agent using it yet, the page now says it starts when an agent connected to Labcron's MCP asks for its tools (instead of "Running: No · Tools: 0"). It refreshes by itself and shows the real tool count (274) as soon as REA starts; with the switch off it no longer shows a stale "Running: Yes".
- **README** (Spanish and English): now covers what v0.17.x added — model profiles and the Performance tab (with failure reasons), guided key setup and provider health, retired models switching off, the `/orquestador` and `/agents` pages, the Vercel AI Gateway and MegaNova providers, and the `/rea` page with its exact Node requirement.

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`. REA remains available on source installs only.

---

### Qué cambia
- **Interruptor MCP de REA** (`/rea`): al apagarlo, el proceso de REA se detiene en el acto. Antes seguía corriendo hasta reiniciar el router, porque solo se detenía con el siguiente pedido a `/mcp`.
- **Estado de REA más claro**: con el interruptor encendido y ningún agente usándolo todavía, la página dice que se inicia cuando un agente conectado al MCP de Labcron pida sus herramientas (en vez de "En ejecución: No · Herramientas: 0"). Se actualiza sola y muestra la cantidad real de herramientas (274) apenas arranca REA; con el interruptor apagado ya no muestra un "En ejecución: Sí" viejo.
- **README** (español e inglés): ahora cuenta lo que agregó v0.17.x: perfiles de modelos y la pestaña Rendimiento (con motivos de fallo), alta de keys guiada y salud de proveedores, el apagado de modelos retirados, las páginas `/orquestador` y `/agents`, los proveedores Vercel AI Gateway y MegaNova, y la página `/rea` con su requisito exacto de Node.

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`. REA sigue disponible solo en instalaciones desde el código fuente.
