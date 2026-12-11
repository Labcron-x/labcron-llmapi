## Free / subscription filter in API Keys / Filtro gratis y con suscripción en API Keys

### What's changed
- **API Keys → Providers**: two filter buttons on top of the list, **Free providers (N)** and **Subscription providers (N)**. It opens on the free ones: search, Top 10 Free and Free, as before. The subscription view shows only the 5 pay-per-use providers (ChatGPT, Claude, DeepSeek, Grok and Kimi), with Paste key, key check and **Choose models**. The welcome wizard uses the same list, so it gets the filter too.
- **Gemini and Groq are now listed as free providers**, ranked by performance with the rest, the same way the router already treats them for "Paid keys first".

### Notes
- Interface only: no server or database changes. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **API Keys → Proveedores**: dos botones de filtro arriba de la lista, **Proveedores gratis (N)** y **Proveedores con suscripción (N)**. Abre en los gratis: buscador, Top 10 Free y Free, igual que antes. La vista con suscripción muestra solo los 5 que se cobran por uso (ChatGPT, Claude, DeepSeek, Grok y Kimi), con Pegar key, verificación de la key y **Elegir modelos**. El asistente de bienvenida usa la misma lista, así que también tiene el filtro.
- **Gemini y Groq pasan a la lista de gratis**, ordenados por rendimiento con los demás, igual que el router ya los trataba en «Primero las keys de pago».

### Notas
- Solo cambia el panel: el servidor y la base de datos no cambian. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
