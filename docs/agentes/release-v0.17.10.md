## New Start page (/inicio) with update check, and support for the Windows installer / Nueva página Inicio (/inicio) con revisión de actualizaciones, y soporte para el instalador de Windows

### What's changed
- **Start page** (`/inicio`, first in the menu): a launcher to open Claude, Claude free (Labcron), orq-code (Codex) or Codex with an API key in a project folder, plus a checklist of what is installed and what is missing (Git, Git Bash, Node, the CLIs, the skills, logins, the Labcron key, provider keys and the projects folder). On Windows, **Complete what's missing** opens the new installer; elsewhere it shows the command to copy.
- **Update check when the page opens**: Labcron looks for new versions of the router, the orchestrator and Codex skills, and the Codex, Claude Code, OpenCode and Gemini CLIs. If there is something new, a dialog lets you choose **Update** or **Not now**; "Not now" is remembered until a newer version appears. **Check for updates** forces a fresh check.
- **Update everything in one click** (Windows): with the installer present, **Update** runs `instalar.ps1 -Actualizar` from the orchestrator skill, which upgrades the router, the skills and the CLIs, and the panel reloads by itself once the router restarts. Without it, the router updates on its own and the other programs show the commands to run.
- **Windows installer** (in the `orquestador-labcron` repo): `irm https://raw.githubusercontent.com/Labcron-x/orquestador-labcron/main/instalar.ps1 | iex` installs or upgrades Git, Node LTS, Claude Code, Codex, the skills, orq-code and the Labcron LLM router, and adds a **Labcron** icon that starts the router if needed and opens this Start page.

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- The new `/api/labcron/instalacion` and `/api/labcron/actualizaciones` routes only answer requests from the same computer.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Qué cambia
- **Página Inicio** (`/inicio`, primera del menú): un lanzador para abrir Claude, Claude gratis (Labcron), orq-code (Codex) o Codex con API key en una carpeta de proyecto, más una lista de lo que está instalado y lo que falta (Git, Git Bash, Node, los CLI, las skills, los inicios de sesión, la clave de Labcron, las keys de proveedores y la carpeta de proyectos). En Windows, **Completar lo que falta** abre el instalador nuevo; en otros sistemas muestra el comando para copiar.
- **Revisión de actualizaciones al abrir la página**: Labcron busca versiones nuevas del router, de las skills del orquestador y de Codex, y de los CLI de Codex, Claude Code, OpenCode y Gemini. Si hay algo nuevo, un diálogo deja elegir **Actualizar** o **Ahora no**; "Ahora no" se recuerda hasta que salga una versión más nueva. **Buscar actualizaciones** vuelve a revisar en el acto.
- **Actualizar todo con un clic** (Windows): con el instalador presente, **Actualizar** corre `instalar.ps1 -Actualizar` de la skill del orquestador, que pone al día el router, las skills y los CLI, y el panel se recarga solo cuando el router se reinicia. Sin él, el router se actualiza por su cuenta y para los demás programas se muestran los comandos.
- **Instalador para Windows** (en el repo `orquestador-labcron`): `irm https://raw.githubusercontent.com/Labcron-x/orquestador-labcron/main/instalar.ps1 | iex` instala o actualiza Git, Node LTS, Claude Code, Codex, las skills, orq-code y el router Labcron LLM, y agrega un ícono **Labcron** que arranca el router si hace falta y abre esta página Inicio.

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Las rutas nuevas `/api/labcron/instalacion` y `/api/labcron/actualizaciones` solo responden a pedidos desde la misma computadora.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
