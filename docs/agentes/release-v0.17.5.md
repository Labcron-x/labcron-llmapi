## Clearer API Keys page / Página de API Keys más clara

### What's changed
- **Providers tab** (`/keys`): the provider list is now split into **Top 10 Free** (the free providers that worked best for you in the last 7 days, with their success rate and speed), **Free** (the rest, with a search box and "See all") and **Paid**. Providers that work well move up on their own.
- **More paid providers**: Claude, DeepSeek, Grok (xAI) and Kimi (Moonshot) join ChatGPT, Gemini and Groq. You can paste more than one key per provider.
- **Provider count**: the **Providers** tab shows a red badge with the total number of providers; hover it to see how many you have configured.
- **New "Provider health" tab**: the list of your keys (with the All / Healthy / With problems / Disabled filters and "Check all") now has its own tab, with a red badge showing how many providers have a key with problems.
- **Orchestrator** (`/orquestador`): in "Agent priority", the `labcron` agent now reads **Labcron LLM Router**.

### Notes
- No database migrations and no server changes. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Qué cambia
- **Pestaña Proveedores** (`/keys`): la lista de proveedores se divide en **Top 10 Free** (los gratis que mejor te funcionaron en los últimos 7 días, con su % de éxito y velocidad), **Free** (el resto, con buscador y "Ver todos") y **Pagados**. Los que funcionan bien suben solos.
- **Más proveedores de pago**: Claude, DeepSeek, Grok (xAI) y Kimi (Moonshot) se suman a ChatGPT, Gemini y Groq. Puedes pegar más de una key por proveedor.
- **Total de proveedores**: la pestaña **Proveedores** muestra una píldora roja con el total; al pasar el ratón dice cuántos tienes configurados.
- **Nueva pestaña "Salud de proveedores"**: la lista de tus claves (con los filtros Todos / Correctos / Con problemas / Deshabilitados y "Comprobar todo") tiene ahora su propia pestaña, con una píldora roja con el número de proveedores que tienen alguna clave con problemas.
- **Orquestador** (`/orquestador`): en "Prioridad de agentes", el agente `labcron` ahora se ve como **Labcron LLM Router**.

### Notas
- Sin migraciones de base de datos ni cambios en el servidor. El paquete npm `labcron` (CLI) no cambia.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
