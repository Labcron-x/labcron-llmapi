## Turn each key on and off / Encender y apagar cada key

### What's changed
- **API Keys → Providers**: every saved key now has a switch next to its status ("● Correct"). Turn a key off and the router stops using it without deleting it; turn it back on whenever you want. Only the key being saved is locked while the change is stored.
- **Provider light**: keys that are turned off no longer count. If every key of a provider is off, its light shows **Off** (orange) instead of **Connected**.

### Notes
- Interface only: no server or database changes. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **API Keys → Proveedores**: cada key guardada tiene ahora un interruptor junto a su estado («● Correcta»). Si apagas una key, el router deja de usarla sin borrarla; vuelve a encenderla cuando quieras. Mientras se guarda el cambio, solo se bloquea esa key.
- **Luz del proveedor**: las keys apagadas ya no cuentan. Si todas las keys de un proveedor están apagadas, su luz dice **Apagado** (naranja) en vez de **Conectado**.

### Notas
- Solo cambia el panel: el servidor y la base de datos no cambian. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
