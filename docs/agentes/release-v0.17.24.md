## Claude models list fixed / Arreglada la lista de modelos de Claude

### What's changed
- **Claude (Anthropic) as a paid provider**: **Choose models** and the key check failed with `anthropic-version: header is required`. Labcron now sends `anthropic-version: 2023-06-01` when it lists the models of `api.anthropic.com`, so your account's Claude models show up and the key is verified correctly. Other providers and chat requests are unchanged.

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Claude (Anthropic) como proveedor de pago**: **Elegir modelos** y la verificación de la key fallaban con `anthropic-version: header is required`. Labcron ahora envía `anthropic-version: 2023-06-01` al listar los modelos de `api.anthropic.com`, así que aparecen los modelos de Claude de tu cuenta y la key se verifica bien. Los demás proveedores y las llamadas de chat no cambian.

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
