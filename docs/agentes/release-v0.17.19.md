## Model version next to its name in Local Models / Versión del modelo junto a su nombre en Modelos Locales

### What's changed
- **Version shown in the catalog** (Local Models): each row in **Recommended** and **Recommended by Unsloth** shows the exact file version next to the name, for example **Qwen4 35B · Best quality (UD-Q4_K_XL)**, so you know which file you download.

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Versión visible en el catálogo** (Modelos Locales): cada fila de **Recomendados** y **Recomendados por Unsloth** muestra la versión exacta del archivo junto al nombre, por ejemplo **Qwen4 35B · Máxima calidad (UD-Q4_K_XL)**, para saber qué archivo se descarga.

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
