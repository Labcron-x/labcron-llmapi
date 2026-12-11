## Choose the models of each paid provider / Elige los modelos de cada proveedor de pago

### What's changed
- **Paid providers in Start** (ChatGPT, Claude, DeepSeek, Grok, Kimi): **Paste key** no longer asks for a model. Paste the key and **Save**: Labcron verifies it, and if it works, the list of your account's models opens so you can tick the ones you want to use.
- Under each paid provider with an active key, **Models the router uses** lists its models with a checkbox to turn each one on or off, plus **Choose models** to add more. If none is on, a notice says the router won't use that key.
- If saving a paid key fails, the provider's real error is shown (for example `invalid x-api-key`) instead of a generic "try again in a few minutes".
- The first key of a paid provider can now be saved without a model (server side), so verifying comes first and models come after. Any other new custom endpoint still needs a model, as before.

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Proveedores de pago en Arranque** (ChatGPT, Claude, DeepSeek, Grok, Kimi): **Pegar key** ya no pide modelo. Pegas la key y **Guardar**: Labcron la verifica y, si funciona, se abre la lista de modelos de tu cuenta para marcar los que quieres usar.
- Bajo cada proveedor de pago con una key activa, **Modelos que usa el router** lista sus modelos con una casilla para encender o apagar cada uno, y **Elegir modelos** para agregar más. Si ninguno está encendido, un aviso indica que el router no usará esa key.
- Si falla el guardado de una key de pago, se muestra el error real del proveedor (por ejemplo `invalid x-api-key`) en lugar de un genérico «vuelve a probar en unos minutos».
- La primera key de un proveedor de pago ya se puede guardar sin modelo (en el servidor): primero se verifica y después se eligen los modelos. Cualquier otro endpoint personalizado nuevo sigue pidiendo un modelo, como antes.

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
