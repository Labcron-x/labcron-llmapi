## Orchestrator switch inside Model profiles, and a cleaner top bar / Interruptor del orquestador dentro de Perfiles de modelos y barra superior más limpia

### What's new
- **Model profiles → Orchestrator block**: each profile now has Claude and Codex switches with a green/grey status dot. Turning one on makes terminals opened from the dashboard use that profile (`auto:<profile>`); turning it off restores the previous behaviour. If another profile is already active you are told it will be replaced; profile names with spaces or other invalid characters cannot be activated and the reason is shown. The Status card and `/orquestador` stay in sync with it. Global Claude/Codex settings are not modified.
- **Top bar**: *Analytics* and *Logs* moved into the three-dots menu on desktop to free space (the mobile menu is unchanged).
- **Logo**: thicker border (4 px).

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- To update an existing install: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below.

---

### Novedades
- **Perfiles de modelos → bloque Orquestador**: cada perfil tiene interruptores para Claude y Codex con una bolita de estado verde/gris. Al encenderlo, las terminales abiertas desde el panel usan ese perfil (`auto:<perfil>`); al apagarlo vuelve el comportamiento anterior. Si otro perfil ya está activo se avisa que será reemplazado; los perfiles con espacios u otros caracteres no válidos no se pueden activar y se muestra el motivo. La tarjeta Estado y `/orquestador` se mantienen sincronizados. No se modifica la configuración global de Claude ni de Codex.
- **Barra superior**: *Analytics* y *Logs* pasan al menú de tres puntos en escritorio para liberar espacio (el menú móvil no cambia).
- **Logo**: borde más grueso (4 px).

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo.
