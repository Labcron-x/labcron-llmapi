## Model profiles and orchestrator controls / Perfiles de modelos y controles del orquestador

### Model profiles (new page `/perfiles-modelos`)
- Create, rename and delete profiles; pick the models of each profile from the providers that already have keys, and order them by drag and drop (top = primary, the rest are backups).
- Per-profile connection block with ready-to-copy commands for Claude Code and Codex (`auto:<profile>`), plus an in-page explanation of how profiles work.
- **Status** card: active router profile and its routing strategy, orchestrator state for Claude and Codex (green/grey dot), last model that answered.
- **Performance** tab: success rate, latency, tokens and cost per provider, model and key, with adjustable weights and a ranking.

### Orchestrator (`/orquestador`)
- Switch + profile selector for Claude and Codex: when on, terminals opened from the panel use `auto:<profile>`; off keeps the previous behaviour. Global Claude/Codex settings are not modified.
- **Agent priority**: one global, draggable list (`codex`, `agy`, `opencode`, `gemini-cli`, `labcron`) with an on/off switch per agent. It is stored as `ORQ_PRIORIDAD` / `ORQ_DESACTIVADOS` in `~/.config/orquestar-agentes/config`; the rest of that file is left untouched.

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- New help text and the Performance tab are translated to Spanish and English; other languages fall back to English.

---

### Perfiles de modelos (página nueva `/perfiles-modelos`)
- Crea, renombra y borra perfiles; elige los modelos de cada perfil entre los proveedores con key y ordénalos arrastrando (arriba = principal, el resto son respaldo).
- Bloque de conexión por perfil con comandos listos para Claude Code y Codex (`auto:<perfil>`) y una explicación de cómo funcionan los perfiles.
- Tarjeta **Estado**: perfil activo del router y su estrategia, estado del orquestador de Claude y Codex (bolita verde/gris) y último modelo que respondió.
- Pestaña **Rendimiento**: éxito, latencia, tokens y costo por proveedor, modelo y key, con pesos ajustables y ranking.

### Orquestador (`/orquestador`)
- Interruptor y selector de perfil para Claude y Codex: activado, las terminales abiertas desde el panel usan `auto:<perfil>`; desactivado, todo igual que antes. No se modifica la configuración global de Claude ni de Codex.
- **Prioridad de agentes**: una lista global que se arrastra (`codex`, `agy`, `opencode`, `gemini-cli`, `labcron`) con interruptor por agente. Se guarda como `ORQ_PRIORIDAD` / `ORQ_DESACTIVADOS` en `~/.config/orquestar-agentes/config`, sin tocar el resto del archivo.

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- El texto de ayuda y la pestaña Rendimiento están en español e inglés; los demás idiomas muestran inglés.
