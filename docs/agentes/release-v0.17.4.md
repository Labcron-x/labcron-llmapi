## Provider list reordered / Lista de proveedores reordenada

### What's changed
- **Step-by-step provider list** (top of `/keys` and the welcome wizard): the **Free** group now comes first, and the well-known providers (ChatGPT, Gemini, Groq, Mistral, NVIDIA) share a single **More providers** group below it.
- **Retired from the list**: Cerebras, SilvR AI and Zro / MoonMath.ai are no longer offered in the step-by-step list. The router still supports them: anyone who already has them configured keeps working.

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below.

---

### Qué cambia
- **Lista de proveedores del paso a paso** (arriba de `/keys` y asistente de bienvenida): el grupo **Free** va primero, y los proveedores conocidos (ChatGPT, Gemini, Groq, Mistral, NVIDIA) comparten un solo grupo **Más proveedores** debajo.
- **Retirados de la lista**: Cerebras, SilvR AI y Zro / MoonMath.ai ya no se ofrecen en el paso a paso. El router los sigue soportando: quien ya los tenga configurados sigue funcionando.

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo.
