## Uninstall Strata models one size at a time / Desinstalar modelos de Strata por tamaño

### What's changed
- **Uninstall per size** (Local Models › Strata): each downloaded size has its own **Uninstall** button next to its tags. Removing one size keeps the files shared with the other sizes (support data and vision); removing the last size of a model also removes the shared files. It asks for confirmation and is disabled while Strata is on.

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Desinstalar por tamaño** (Modelos Locales › Strata): cada tamaño descargado tiene su botón **Desinstalar** junto a sus etiquetas. Al quitar un tamaño se conservan los archivos compartidos con los otros (datos de apoyo y visión); al quitar el último tamaño de un modelo se borran también los compartidos. Pide confirmación y se desactiva mientras Strata está encendido.

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
