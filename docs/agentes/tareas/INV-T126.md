# INV-T126 — Qué necesita el motor llama.cpp de Labcron para correr Qwen4-35B-A3B como recomienda Unsloth

**Contexto:** se agrega al catálogo `unsloth/Qwen4-35B-A3B-GGUF` (T125). Según https://unsloth.ai/docs/models/qwen4 (y su
versión `.md`), Qwen4 trae un «engram» (~20 GB de `per_layer_token_embd`) que Unsloth deja en el SSD, y lo corre así:
```
llama-server -hf unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_XL --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU \
  --temp 1.0 --top-p 0.95 --top-k 20 --min-p 0.0          # sin razonamiento: --reasoning off --temp 0.7 --top-p 0.8 --presence-penalty 1.5
```
Con eso, 4 bits pide 21-25 GB de RAM+VRAM (sin eso, el archivo pesa 34,5 GB). Labcron instala llama.cpp `b13023`
(`VERSION` en `server/src/services/motor-local.ts`) y lanza llama-server en **modo router** con argumentos fijos
(`--models-max 1 --ctx-size <n> --no-webui`, ~línea 673), sin opciones por modelo.
**Archivos permitidos:** ninguno (solo lectura). Puedes leer el repo y la web (GitHub de ggml-org/llama.cpp, guía de Unsloth).
**Agente / modelo:** codex · por defecto
**Modo:** lectura

## Preguntas (responde cada una con evidencia: archivo/línea, PR o release de llama.cpp, URL)

1. ¿`b13023` soporta la arquitectura de Qwen4-35B-A3B (engram / `per_layer_token_embd`)? Si no, ¿desde qué release
   de llama.cpp, y cuál es la última release estable?
2. ¿`b13023` (o la release necesaria) tiene `--load-mode`, `--lazy-mode`, `-ot/--override-tensor` y `--reasoning`?
3. En **modo router**, ¿cómo se pasan argumentos distintos por modelo (p. ej. `--models-preset` con un .ini por
   modelo, o lo que exista)? ¿Se pueden fijar ahí el muestreo y las opciones del engram? Muestra el formato exacto.
4. Si hay que subir la versión de llama.cpp: qué cambia en `motor-local.ts` (assets por plataforma, digests, nombres de
   archivos) y qué riesgo hay para los modelos ya instalados (caché `LLAMA_CACHE`, ids).
5. Propuesta mínima de implementación (sin escribir código): campos nuevos del catálogo (p. ej. argumentos por
   modelo), dónde se generan, y cómo se prueba. Incluye cómo debería calcular la RAM mínima la tarjeta «Cabe/Justo».

## Reporte

`docs/agentes/reportes/INV-T126.md`: respuestas 1-5 con evidencia, riesgos y la propuesta. Sin cambios en el repo.
