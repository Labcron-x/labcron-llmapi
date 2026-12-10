## More Strata models, a Local model card with tabs and a clearer menu / Más modelos en Strata, tarjeta Modelo local con pestañas y un menú más claro

### What's changed
- **Strata picks the model**: besides Qwen4-35B-A3B you can choose Inkling-2-Mini, Ornith, Qwen3.6, Ling-3.2-Air and Gyro, each with its sizes and whether it fits your PC. Models can now be **uninstalled** from Local Models (Strata turned off).
- **Download progress**: the Strata bar shows «Downloading X of Y GB · N%» for the model being downloaded (other models in the folder no longer count), and the Local Models bars show their percentage.
- **Start page** (Arranque):
  - New **Local model** card with two tabs, **Strata** and **llama.cpp**. Only one engine runs at a time: starting one stops the other. The llama.cpp tab lists the recommended models, installed first, each marked «Installed» or «Not installed», and has its own «Use in the Labcron LLM Router» switch.
  - **Try now** in AI Health (No API) runs once by itself 5 s after opening the page.
  - After restarting the router, a Strata that was already running is detected as on.
- **llama.cpp models folder**: choose the disk where the models are saved (Local Models › Recommended).
- **Menu**: Start, Cloud Models, Local Models, API Keys, Agents, Orchestrator, Skills, REA and Tests, in that order. «Open orchestrator in a new terminal» now lives only on the Start page.
- **Subscription limits** show times in 12-hour format.
- **AI Health (No API)** verdicts are kept across router restarts (6 h).
- The browser no longer offers to translate the dashboard (it is already in 60 languages).

### Notes
- Includes a database migration (`egress_verdicts`), applied automatically on start. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Novedades
- **Strata elige el modelo**: además de Qwen4-35B-A3B puedes elegir Inkling-2-Mini, Ornith, Qwen3.6, Ling-3.2-Air y Gyro, cada uno con sus tamaños y si cabe en tu PC. Los modelos ahora se pueden **desinstalar** desde Modelos Locales (con Strata apagado).
- **Avance de descarga**: la barra de Strata muestra «Descargando X de Y GB · N%» del modelo que se baja (los otros modelos de la carpeta ya no cuentan), y las barras de Modelos Locales muestran su porcentaje.
- **Arranque**:
  - Nueva tarjeta **Modelo local** con dos pestañas, **Strata** y **llama.cpp**. Solo un motor encendido a la vez: al encender uno se apaga el otro. La pestaña llama.cpp lista los modelos recomendados, primero los instalados, cada uno con «Instalado» o «Sin instalar», y tiene su propio interruptor «Usar en el Labcron LLM Router».
  - **Probar ahora** de Salud IA Sin API se lanza solo una vez, 5 s después de abrir la página.
  - Al reiniciar el router, un Strata que ya estaba encendido se reconoce como encendido.
- **Carpeta de modelos de llama.cpp**: elige el disco donde se guardan los modelos (Modelos Locales › Recomendados).
- **Menú**: Arranque, Modelos en Nube, Modelos Locales, API Keys, Agentes, Orquestador, Skills, REA y Pruebas, en ese orden. «Abrir orquestador en terminal nueva» queda solo en Arranque.
- **Límites de suscripción** con horas en formato de 12 horas.
- Los resultados de **Salud IA Sin API** se conservan al reiniciar el router (6 h).
- El navegador ya no ofrece traducir el panel (ya viene en 60 idiomas).

### Notas
- Incluye una migración de base de datos (`egress_verdicts`) que se aplica sola al arrancar. El paquete npm `labcron` (CLI) no cambia.
- Actualiza una instalación con `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reinicia). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
