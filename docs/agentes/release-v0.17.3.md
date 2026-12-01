## One-click agent setup and an easier provider registration / Configuración de agentes con un botón y registro de proveedores más fácil

### What's new
- **Keys page → "Step by step" on top**: the provider list from the welcome wizard (how to get each key, *Sacar key*, *Pegar key*, and a status light: green connected, orange missing, red error) now sits at the top of `/keys`. A provider that already has a key offers *Añadir otra key* to add a second account. The welcome wizard looks and works the same: both use the same component.
- **Keys page header**: the title now has its own row, and the tabs plus the action buttons sit on a second full-width row so nothing is squeezed on narrow screens. The single "Add key" button is replaced by **Import keys** and **Custom endpoint** buttons, each opening its own pane. Adding another key to one provider from a provider row still works.
- **Agents page → "Open Codex with Labcron"** (Codex CLI card): opens a terminal with Codex connected to your router through `-c` options, in a folder you pick. It does not write any Codex configuration file, so your normal Codex and ChatGPT login stay untouched.
- **Agents page → "Configure"** (the other file-based agents: Claude Code, Cline, Continue, OpenCode…): shows which files will change, asks for confirmation, then writes the agent's configuration with a backup of the previous file and lists where the backup went. It runs the same `labcron setup-<agent>` the CLI runs, only from the computer where the router runs; the API key is passed through the environment and redacted from the output.

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- The new buttons only work from the same computer where Labcron runs.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below.

---

### Novedades
- **Keys → "Paso a paso" arriba**: la lista de proveedores del asistente de bienvenida (cómo sacar cada key, *Sacar key*, *Pegar key* y una luz de estado: verde conectado, naranja falta, roja error) ahora está arriba de `/keys`. Si un proveedor ya tiene una key, ofrece *Añadir otra key* para sumar otra cuenta. El asistente de bienvenida se ve y funciona igual: los dos usan el mismo componente.
- **Cabecera de Keys**: el título tiene su propia fila, y las pestañas con los botones de acción van en una segunda fila a todo el ancho para que nada se comprima en pantallas estrechas. El botón único "Añadir clave" se reemplaza por **Importar claves** y **Endpoint personalizado**, cada uno abre su propia pantalla. Añadir otra clave a un proveedor desde su fila sigue funcionando.
- **Agents → "Abrir Codex con Labcron"** (caja de Codex CLI): abre una terminal con Codex conectado a tu router mediante opciones `-c`, en la carpeta que elijas. No escribe ningún archivo de configuración de Codex, así que tu Codex normal y tu sesión de ChatGPT quedan intactos.
- **Agents → "Configurar"** (los demás agentes de tipo archivo: Claude Code, Cline, Continue, OpenCode…): muestra qué archivos cambiarán, pide confirmación y escribe la configuración del agente con copia de seguridad del archivo anterior, indicando dónde quedó. Ejecuta el mismo `labcron setup-<agente>` del CLI, solo desde la computadora donde corre el router; la clave viaja por variable de entorno y se redacta de la salida.

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Los botones nuevos solo funcionan desde la misma computadora donde corre Labcron.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo.
