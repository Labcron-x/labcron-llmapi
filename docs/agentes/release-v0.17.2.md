## Fix: "Continue with Labcron" for Codex works with recent Codex versions / Arreglo: "Seguir con Labcron" en Codex funciona con las versiones nuevas de Codex

### What's fixed
- Codex 0.134 and later refuse `--profile labcron` while `~/.codex/config.toml` still has a `[profiles.labcron]` block or a `profile = "labcron"` line, so "Continue with Labcron" and the copyable command on `/orquestador` failed with *"--profile `labcron` cannot be used while ... contains legacy `profile = ...` or `[profiles.labcron]` config"*.
- The command now passes the provider with `-c` options (`model_provider`, `base_url`, `env_key`) and no longer uses `--profile`, so it works on any Codex version. The Codex `labcron` profile no longer has to be installed, and the "profile missing" warning is gone.

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below.

---

### Qué se arregla
- Codex 0.134 y posteriores rechazan `--profile labcron` mientras `~/.codex/config.toml` conserve un bloque `[profiles.labcron]` o una línea `profile = "labcron"`, por lo que "Seguir con Labcron" y el comando para copiar de `/orquestador` fallaban con el error *"--profile `labcron` cannot be used while ... contains legacy `profile = ...` or `[profiles.labcron]` config"*.
- El comando ahora pasa el proveedor con opciones `-c` (`model_provider`, `base_url`, `env_key`) y ya no usa `--profile`, así que funciona en cualquier versión de Codex. Ya no hace falta instalar el perfil `labcron` de Codex y desaparece el aviso de "falta el perfil".

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo.
