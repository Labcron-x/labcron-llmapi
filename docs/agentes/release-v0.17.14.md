## New look, a redesigned Start page, real activity in the PC monitor and Strata only when you turn it on / Nuevo estilo, Arranque renovado, actividad real en el monitor de la PC y Strata solo cuando lo enciendes

### What's changed
- **New look** (same name and logo): translucent glass cards over a night-blue background with soft brand glows, bigger titles in Inter Tight, pill-shaped buttons with an orange gradient, a gradient underline on the active menu tab and a green outline on the selected conversation filter.
- **Start page** (Arranque), now the control center:
  - The **Router** and a compact **Strata** card side by side, with **Updates** in the corner and a **Setup step by step** button on the router card.
  - **Monthly token budget**, compact, with four models visible.
  - **PC monitor**, always on (GPU, VRAM, temperature, power, CPU, RAM, context) with the latest requests in a panel. **Speed** now draws two lines over time, **Router** (blue) and **Strata** (orange), measured every 3 s from the tokens actually delivered: they drop to 0 when nothing is running. The GPU graph is green.
  - **Your conversations** moved here from Orchestrator, next to **Open an agent**, with readable titles and the last message.
- **Strata**:
  - It no longer starts by itself with Labcron: only with **Start**.
  - The switch is now **Use in the Labcron LLM Router**: off, Strata stays on for the orchestrator's local agent but the router does not use it.
  - The card is called **Motor Local Strata** and preselects the recommended pack when the saved one does not fit your PC.
- **Local models**: Strata right below **Your PC**; every recommended list says where it comes from.
- **Skills**: the Lab skills are fetched when Labcron starts and once a day; the **Fetch/update Lab** button stays.
- **Updates** shows the installed version instead of «all up to date». A new-build notice has an orange **Reload** button.
- Menu: «Labcron - LLM Router», «Playground» renamed «Pruebas» in Spanish, Monitor out of the menu (it lives in Start).

### Notes
- No database migration. The npm package `labcron` (CLI) is unchanged.
- To watch the Speed lines move: `node scripts/demo-velocidad.mjs [router|strata|ambos] [seconds]` sends real requests to the router, to Strata or to both.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Nuevo estilo** (mismo nombre y logo): tarjetas de vidrio translúcido sobre un fondo azul-noche con brillos suaves de la marca, títulos más grandes en Inter Tight, botones en pastilla con degradado naranja, subrayado con degradado en la pestaña activa del menú y borde verde en el filtro de conversaciones seleccionado.
- **Arranque**, ahora el centro de control:
  - **Router** y **Strata** compacto lado a lado, **Actualizaciones** en la esquina y el botón **Configuración Paso a Paso** en la tarjeta del router.
  - **Presupuesto mensual de tokens**, compacto, con cuatro modelos visibles.
  - **Monitor de la PC** siempre activo (GPU, VRAM, temperatura, potencia, CPU, RAM, contexto) y las peticiones recientes en un panel. **Velocidad** dibuja dos líneas en el tiempo, **Router** (azul) y **Strata** (naranja), medidas cada 3 s con los tokens entregados de verdad: bajan a 0 cuando no hay actividad. El gráfico de GPU es verde.
  - **Tus conversaciones** pasa aquí desde Orquestador, junto a **Abrir un agente**, con títulos entendibles y el último mensaje.
- **Strata**:
  - Ya no se enciende solo al abrir Labcron: solo con **Encender**.
  - El interruptor ahora es **Usar en el Labcron LLM Router**: apagado, Strata sigue encendido para el agente local del orquestador pero el router no lo usa.
  - La tarjeta se llama **Motor Local Strata** y preselecciona el paquete recomendado si el guardado no cabe en tu PC.
- **Modelos locales**: Strata justo debajo de **Tu PC**; cada lista de recomendados dice de dónde viene.
- **Skills**: las skills del Lab se traen al arrancar Labcron y una vez al día; el botón **Traer/actualizar Lab** se mantiene.
- **Actualizaciones** muestra la versión instalada en vez de «todo al día». El aviso de versión nueva tiene un botón **Recargar** naranja.
- Menú: «Labcron - LLM Router», «Entorno de pruebas» pasa a «Pruebas», el Monitor sale del menú (vive en Arranque).

### Notas
- Sin migración de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para ver moverse las líneas de Velocidad: `node scripts/demo-velocidad.mjs [router|strata|ambos] [segundos]` manda peticiones reales al router, a Strata o a ambos.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). El escritorio se actualiza desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
