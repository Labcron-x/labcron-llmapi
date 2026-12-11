## Paid keys first and a direct link to the Strata panel / Primero las keys de pago y acceso directo al panel de Strata

### What's changed
- **Paid keys first** (Routing → More options, on by default): if you have active **ChatGPT, Claude, DeepSeek, Grok or Kimi** keys, the router tries them before every other model, in every strategy. Among the paid ones, the active strategy still decides the order. Without paid keys, routing works exactly as before.
  - A paid key that runs out of quota or goes down steps aside until it recovers, then goes first again. Paid models don't pile up failure penalties and the reliability floor doesn't drop them.
  - A paid model that can't hold the request's context, or that rejects tool calls, keeps waiting behind the models that can serve it.
  - A model the client asks for by name, or a sticky conversation, keeps its place.
- **Strata card** (Start and Local models): **Open Strata** opens Strata's own web panel (`http://127.0.0.1:<port>/`) in a new tab (disabled while Strata is off). **Copy API key** copies the key Labcron starts Strata with, to paste under **About > Settings > API key** in that panel. The key is only served to a signed-in session on the same computer and is never shown on screen.

### Notes
- No database migration. The new setting is stored as `pagados_primero` and defaults to on. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Primero las keys de pago** (Enrutamiento → Más opciones, activado por defecto): si tienes keys activas de **ChatGPT, Claude, DeepSeek, Grok o Kimi**, el router las prueba antes que cualquier otro modelo, en todas las estrategias. Entre los de pago, el orden lo sigue decidiendo la estrategia activa. Sin keys de pago, el enrutamiento funciona igual que antes.
  - Una key de pago que se queda sin cuota o se cae baja hasta reactivarse y luego vuelve a ir primero. Los modelos de pago no acumulan castigo por fallos y el piso de fiabilidad no los saca.
  - Un modelo de pago al que no le cabe el contexto del pedido, o que rechaza herramientas, sigue esperando detrás de los que sí pueden atenderlo.
  - Un modelo que el cliente pide por nombre, o una conversación fijada a un modelo, conserva su lugar.
- **Tarjeta de Strata** (Arranque y Modelos locales): **Abrir Strata** abre el panel web propio de Strata (`http://127.0.0.1:<puerto>/`) en otra pestaña (desactivado con Strata apagado). **Copiar API key** copia la clave con la que Labcron arranca Strata, para pegarla en **About > Settings > API key** de ese panel. La clave solo se entrega a una sesión iniciada en la misma computadora y nunca se muestra en pantalla.

### Notas
- Sin migración de base de datos. El ajuste nuevo se guarda como `pagados_primero` y viene activado. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
