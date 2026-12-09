## Real availability from your network, AI without API in the budget and a clearer Start page / Disponibilidad real desde tu red, IA Sin API en el presupuesto y un Arranque más claro

### What's changed
- **Real availability from your network**: the router now learns which models actually answer from your connection (country only, never your IP; kept in memory). Blocked or retired models (region block, 404, no access with your key) leave automatic routing for 6 h; rate-limited ones (429/503) stay but drop in the ranking. The chain is never emptied. A short probe can run on its own every 30 min (opt-in: `MODEL_PROBE_ENABLED=1`).
- **Start page** (Arranque):
  - **AI Health (No API)** replaces «Context»: it counts the active models and opens the availability list, which runs a fresh probe every time you open it.
  - **Speed** is now a large 2×2 card (Router and Strata, each with its line) with GPU and VRAM on its right. The Router figure is the tokens per second of the answers of the last minute, so it no longer drops to 0 three seconds after each answer, and several open tabs no longer split it.
  - **Monthly token budget** shows 6 models and a new pink **AI Without API** row: the month's estimate for the keyless providers (Kilo, OVH, AI Horde…), from what they actually served so far. It is not added to the published budget.
  - The remaining budget now discounts only the usage of models that publish a quota; usage of models without a quota is shown next to «+N without a published quota».
  - The Strata card explains what **Use in the Labcron LLM Router** does.
- **Routing strategy**: a warning when the strategy is «By profile (Ranking)» or the active chain is on «Manual order», because then the availability filter does not apply; one button switches to Labcron Adaptive AI or to the global strategy.
- **Reasoning models**: a reasoning trace cut off by the token limit is no longer shown as the answer («Okay, the user wants…»); the router moves on to another model.
- **Router**: credible speed (answers under 32 tokens or 250 ms no longer inflate the speed score), a reasoning-effort ceiling applied before the token budget, and new compression filters for `git diff`, `pip install` and Maven/Gradle output.
- **Translations**: only Spanish and English must be complete; other languages fall back to English.

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Disponibilidad real desde tu red**: el router aprende qué modelos responden de verdad desde tu conexión (solo el país, nunca tu IP; se guarda en memoria). Los bloqueados o retirados (bloqueo por región, 404, sin acceso con tu key) salen del enrutado automático por 6 h; los limitados (429/503) se siguen usando pero bajan en el ranking. La cadena nunca queda vacía. Una prueba corta puede correr sola cada 30 min (opcional: `MODEL_PROBE_ENABLED=1`).
- **Arranque**:
  - **Salud IA Sin API** reemplaza a «Contexto»: cuenta los modelos activos y abre la lista de disponibilidad, que lanza una prueba nueva cada vez que la abres.
  - **Velocidad** es ahora una tarjeta grande de 2×2 (Router y Strata, cada uno con su línea) con GPU y VRAM a la derecha. La cifra del Router son los tokens por segundo de las respuestas del último minuto: ya no vuelve a 0 a los 3 s de cada respuesta, y varias pestañas abiertas ya no se la reparten.
  - **Presupuesto mensual de tokens** muestra 6 modelos y una fila rosada nueva, **IA Sin API**: el estimado del mes de los proveedores sin key (Kilo, OVH, AI Horde…), según lo que sirvieron hasta hoy. No se suma al presupuesto publicado.
  - El restante del presupuesto ahora descuenta solo lo usado por modelos que publican cuota; lo usado por modelos sin cuota se muestra junto a «+N sin cuota publicada».
  - La tarjeta de Strata explica qué hace **Usar en el Labcron LLM Router**.
- **Estrategia de enrutado**: aviso cuando la estrategia es «Por perfil (Ranking)» o la cadena activa está en «Orden manual», porque así el filtro de disponibilidad no actúa; un botón cambia a Labcron IA Adaptativo o a la estrategia global.
- **Modelos de razonamiento**: un razonamiento cortado por el límite de tokens ya no se muestra como respuesta («Okay, the user wants…»); el router pasa a otro modelo.
- **Router**: velocidad creíble (las respuestas de menos de 32 tokens o 250 ms ya no inflan la velocidad), techo de razonamiento aplicado antes del presupuesto de tokens y filtros de compresión nuevos para `git diff`, `pip install` y Maven/Gradle.
- **Traducciones**: solo español e inglés deben estar completos; los demás idiomas usan el inglés donde falte.

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). El escritorio se actualiza desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
